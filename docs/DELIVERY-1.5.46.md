# TapeOut 涨粉神器 1.5.46 交付说明与测试报告

- 版本：**1.5.46**（1.5.x 补丁线，未升 1.6 / 2.0）
- 日期：2026-11-29
- 主题：修复小红书「点下载 → 提交中 → 后面没反应 / 没有任何下载」，并让下载结果常驻可见

---

## 1. 真机故障定位：先查证据，再改代码

| # | 检查项 | 实测结果 |
|---|---|---|
| 1 | 本机服务 `http://127.0.0.1:7799/health` | 在线，`{"ok":true,"needToken":false,"downloads":"/Users/kentermacbook/Downloads"}` |
| 2 | 浏览器里实际加载的扩展 | ID `ophhheglggbkkmjdaemogfdekgmiobji`，路径指向工作区源码目录（**解包加载**，改代码后必须在 `chrome://extensions` 点「重新加载」） |
| 3 | 可选主机权限 | `active_permissions.explicit_host` 里 **已包含** `http://127.0.0.1:7799/*`，`withholding_permissions:false` → **不是授权问题** |
| 4 | daemon 日志 `~/Library/Logs/tapeout-videodl.log` 与 `/history` | 只有 1.5.45 E2E 的两条测试记录；**本次点击没有任何 `/download` 或 `/download-direct` 请求到达 daemon** |
| 5 | CORS 预检（带 `Origin: chrome-extension://…`） | daemon 返回 `204` + `Access-Control-Allow-Origin:*`，浏览器侧允许；**不是 CORS 拦截** |

**结论**：链路断在「后台读小红书真链」这一步，而且用户看不到断在哪。

- **根因 A（主因）**：旧 `grabXhsStreamAsync()` 只认
  `__INITIAL_STATE__.note.noteDetailMap[id].video.media.stream.h264[0].masterUrl` 这一条固定数据结构。小红书页面结构一变（或状态尚未水合、视频在信息流里），函数返回空地址，后台立刻 `throw new Error('未读到视频地址，请先播放视频')`，**根本没走到 fetch**。
- **根因 B**：失败提示只在按钮上 `flash()` 2.6 秒，鼠标移开 video 后浮层还会 `hide()`，用户实际只看到「提交中」然后按钮恢复原样；旧采集在页面里等 6 秒，更放大了「没反应」。
- **独立发现的既有缺陷**：`video-dl.html` 只引了 `video-dl-core.js` 与 `video-dl.js`，**从未引入 `video-dl-capture.js`**，因此下载页「读取当前页面」对小红书 / 抖音 / X 信息流一直落到空函数兜底，从来抓不到视频。降级提示里「去下载页手动抓取」在旧版其实是无效建议，本版一并修好。

---

## 2. 修改清单（逐文件）

| 文件 | 改动 |
|---|---|
| `video-dl-capture.js` | 小红书采集重写为四条只读兜底：① 页面状态树递归找 `masterUrl` / `backupUrls` / `playAddr`（`WeakSet` 防循环、深度与节点数上限）② 内联 `script` 文本里的 `masterUrl` ③ `<video>` / `<source>` 的 src ④ `performance.getEntriesByType('resource')` 已加载资源名。新增**同步** `grabXhsStream()`（唯一用于注入），`grabXhsStreamAsync()` 降级为离线包装。返回 `source` 与 `diag`（只含命中路径与计数，不含页面正文）。全程不发请求、不点击、不滚动、不改 DOM、不读凭证。 |
| `background.js` | `VDL_HOVER_DOWNLOAD` 路由：① 先 `chrome.permissions.contains()` 校验可选本机地址，未授权给明确提示；② 小红书改用同步采集函数 + 后台逐次注入最多 8 次（约 3.2 秒），不依赖浏览器是否等待注入函数返回的 Promise；③ 直链未命中**降级为 `/download` 页面模式**，让请求一定到达 daemon，并回传 `fallback` + 可执行提示；④ `fetch` 带 12 秒 `AbortSignal.timeout`；⑤ 连不上时把 `Failed to fetch` 翻成中文可执行提示；⑥ 每一步写 `vdlLastTrace` 本机诊断并把 `trace / error` 原样回传。 |
| `video-dl-hover.js` | 新增独立结果条 `tpd-vdl-hover-status`（不参与 hover 显隐、不随鼠标移开消失），成功 / 降级 / 失败 / 15 秒无响应四类文案；`showStatus()` 失败保留 18 秒、成功 9 秒，可点 × 关闭；`pending` 防重复点击；新增纯逻辑 `resultTextOf()` / `timeoutTextOf()` 供离线自检。 |
| `video-dl-hover.css` | 结果条 wait / ok / warn / err 四态样式，右下角固定、可换行显示完整错误、z-index 高于按钮。 |
| `video-dl.html` | 补 `<script src="video-dl-capture.js"></script>`；版本徽标同步 1.5.46。 |
| `video-dl.js` | 小红书 / 抖音分支改用同步采集函数 + 最多 8 次逐次注入重试；版本兜底同步 1.5.46。 |
| `daemon/tapeout-videodl.py` | `_cors()` 增 `Access-Control-Allow-Private-Network: true`（防 Chrome 私有网络预检拦截，防御性），服务仍只绑回环、仍拒绝 http(s) 网页 Origin。已同步到 `~/Library/Application Support/TapeOut/videodl/tapeout-videodl.py`。 |
| `test-vdl-hover-e2e.js` | 新增场景：直链失败降级、未授权明确报错、小红书四条采集路径离线单测（真实执行 `video-dl-capture.js`）、采集全空耗时上限、结果文案与超时兜底。**22 项**。 |
| `test-video-download.js` | 版本断言同步 1.5.46；新增 13 条 1.5.46 链路断言（权限校验 / 降级 / 超时 / 诊断 / 同步注入 / 下载页引模块 / 结果条 / PNA 头 / listener 仍 7）。**172 项**。 |
| 发版资料 | `manifest.json`、12 处 UI 版本兜底、`README.md`（新增 1.5.46 章节，保留 1.5.45 / 1.5.41 历史）、`store/listing.json`、三份隐私政策（`docs/privacy.html`、`store/privacy-site/index.html`、`../vote-ledger/privacy.html`）、`docs/index.html`、Obsidian 教程（新增「十二·十三、1.5.46」章节）、`test-hot.js` / `test-context.js` 版本断言。 |

**未改**：`resolveVideoUrl` / `VIDEO_EDIT` 链路、AI 评论链路、互F与增长计划、热点模块、固定权限清单、daemon 的 `/download` / `/download-direct` 协议、免令牌默认行为、发布永远手动。

---

## 3. 实测结果（全部本机真实执行）

| 测试 | 结果 |
|---|---|
| `test-vdl-hover-e2e.js`（真后台 vm + 真 daemon + 真落盘） | **22 / 22 PASS**，包含普通站点 `/download`、小红书 `/download-direct`、直链失败降级、未授权提示、四条采集路径、全空 3209ms 返回、结果文案；daemon 真实排队并把 276 字节文件落盘到 `~/Downloads` |
| `test-video-download.js` | **172 / 172** |
| `test-context.js` | **361 / 361** |
| `test-hot.js` | **195 / 195** |
| `test-follow.js`（含 zip 断言） | **411 / 411** |
| `test-growth.js` | **256 / 256** |
| `test-wallet-vote-assets.js` | **219 / 219** |
| `test-tapeup-removed.js`（含 zip 断言） | **61 / 61** |
| `test-video-caption.js` | **58 / 58** |
| `test-video-watermark.js` | **49 / 49** |
| `test-comment-write.js` | **68 / 68** |
| `test-ai-comments.js` | **46 / 46** |
| `test-deepseek.js` | **30 / 30** |
| `test-bg-reconnect.js` | **27 / 27** |
| `test-video-entry.js` | **18 / 18** |
| `../vote-ledger/test-ledger.js` | **51 / 51** |
| `test-harness.js` | **489 / 532**，43 条为 1.4.x 历史基线断言失败（与 1.5.40 起各版完全一致），**新增失败 0** |
| `BemQuotes.validate()` / `BemAvatars.COUNT` | 10000 条 / 10000 唯一 / `ok:true`；头像 32 |
| 全仓 `node --check` | 全部通过 |
| 商店包校验 | 56 文件，逐字节与工作区源码一致，包内 `manifest.version = 1.5.46` |
| daemon | `/health` 在线、`needToken:false`；已安装副本含 PNA 头；**未重启当前进程**（协议一致，下次重启 / 登录自动生效） |

---

## 4. 不变量与发布边界

- 固定 `permissions` **9 项**、固定 `host_permissions` **34 条**、`content_scripts` **3 段**、后台 `onMessage` listener **7 个**，一条未加；`http://127.0.0.1:7799/*` 仍只在 `optional_host_permissions`。
- 商店包仍 **56 文件**（本补丁无新增运行时文件）；`daemon/`、所有 `test-*.js`、交付文档均不进包。
- 数据流向不变：只把公开页面地址或页面已渲染的视频流地址经后台发往本机 127.0.0.1，不上传任何远程服务；`vdlLastTrace` 只存命中路径与错误原因，不含页面正文。
- 采集只读，不主动发请求、不重放、不读 Cookie / 授权头 / 凭证、不点击页面按钮、不滚动、不改页面 DOM；发布永远由用户手动完成。
- **未执行**：`git commit` / `git push`、Chrome Web Store 上传或提交审核、线上隐私政策网页重部署、线上账本服务重部署。本地改动均未提交。

---

## 5. 交付物（本机绝对路径）

- `store/TapePost_1.5.46_store.zip` — 56 文件 / **597762 字节** /
  sha256 `bd55ea04b00d88057463a980de89412ecef8f856e59c47ad1623e310e3248940`
- `~/Downloads/TapePost_1.5.46/` — 含上述 zip、`listing.json`、`unpacked/`（56 文件）、`daemon/`（`tapeout-videodl.py` / `install.sh` / `uninstall.sh`）、`test-vdl-hover-e2e.js`、本交付说明。
- 历史交付包（1.5.25 ~ 1.5.45）全部保留，未复用文件名、未覆盖。

---

## 6. 真机验证步骤（请按顺序做）

1. 打开 `chrome://extensions`，找到 TapeOut 涨粉神器，点「**重新加载**」（源码目录解包加载，不重载仍是旧后台）；确认版本显示 **1.5.46**。
2. 刷新小红书页面，**点开一条视频笔记并让它播放**，鼠标移到视频上，右上角浮出「⬇ 下载视频（原片）」。
3. 点击按钮：右下角出现常驻结果条，依次显示「正在提交到本机下载服务…」→「已进入下载队列，文件保存到「下载」目录」或降级 / 失败原因。
4. 到 `~/Downloads` 看 `.mp4` 文件；或打开扩展「视频下载」页查看排队 / 完成 / 失败记录与错误详情。
5. 若显示「已提交到本机服务（页面模式）」：说明原片直链没读到、已自动改走 yt-dlp；可在「视频下载」页点「读取当前页面」手动抓取（本版已修好该入口）。
6. 若显示「尚未授权本机地址」：在「视频下载」页点一次「授权本机地址」，再点「检测服务」。
7. 若显示「后台 15 秒未响应」或「连不上本机服务」：检查 `curl http://127.0.0.1:7799/health`，必要时重跑 `daemon/install.sh`；当前 daemon 已在线且免令牌。
