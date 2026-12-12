# TapeOut 涨粉神器 1.5.41 交付说明与测试报告

> 参考 Xiaoer VideoLab（小耳抓视频）的核心思路做的**可选**多站视频下载增强。插件版本按补丁线仍为 1.5.41。

## 一、交付物

| 用途 | 路径 |
| --- | --- |
| 商店包（54 文件） | `store/TapePost_1.5.41_store.zip` |
| 可直接加载 | `~/Downloads/TapePost_1.5.41/unpacked/` |
| 上架资料 | `~/Downloads/TapePost_1.5.41/listing.json` |
| 本机下载服务（独立目录，**不进商店包**） | `~/Downloads/TapePost_1.5.41/daemon/` |
| 本报告 | `~/Downloads/TapePost_1.5.41/交付说明与测试报告-1.5.41.md` |

包大小 584,576 字节；SHA-256 `d6dbbe8586fc2a8a68313df26202b238f0828823effe5ad6793b841d82a9b660`；54 个文件与源码逐字节一致，`unzip -t` 无错误。历史包（1.5.40 / 1.5.39 …）未改动。

## 二、核心思路（来自小耳抓视频）

**扩展极薄、聪明活全在本机**：扩展只在用户点下载时把「当前页面地址」或「页面已渲染的真实流地址」交给本机服务；本机服务调用 yt-dlp 从目标站取回那一个视频。浏览器扩展本身不解析视频、不主动请求目标站、不读凭证。

三项被采纳的关键设计：

1. **本机 daemon + yt-dlp**：Python 标准库 HTTP 服务，只绑 `127.0.0.1:7799`（刻意错开小耳的 7788），yt-dlp 自带 1872 个提取器覆盖 B站 / YouTube / X / TikTok / Vimeo 等；`ffmpeg` 负责音视频合流。
2. **信息流页找单帖**：X 时间线的 URL 不是视频地址，注入只读脚本找「正在播放 / 露出最多」的 `<video>`，回溯它所在 `<article>` 里带 `<time>` 的 `/status/` 链接，拿到单帖 URL 再交给 yt-dlp。
3. **反爬/MSE 页抠真链**：抖音从 React fiber 里挖 `aweme.playAddr`，**只取不带 `tk=webid` / `signature` / `policy` 的干净链接**（签名链绑登录态，本机无 cookie 会 403）；小红书从 `window.__INITIAL_STATE__.note.noteDetailMap` 按 URL 的 note id 精确匹配 `media.stream.h264.masterUrl`（`<video>` 是 blob MSE，页面无真链）。

## 三、新增/修改文件清单

**新增（进商店包，4 个）**
- `video-dl-core.js`：UMD 纯逻辑，站点识别 / 目标归一化 / daemon 状态 / 历史合并 / 地址安全校验 / 文件名清洗。
- `video-dl-capture.js`：三个自包含注入函数（X 找单帖、抖音抠链、小红书抠链），只读、带重试、不发请求不改 DOM。
- `video-dl.html` / `video-dl.js`：独立下载页，服务检测、安装引导、令牌配置、抓取、两种落点、历史/取消/打开文件夹/送去掉水印。

**新增（不进商店包）**
- `daemon/tapeout-videodl.py`：本机服务，531 行 Python 标准库。
- `daemon/install.sh` / `daemon/uninstall.sh`：macOS launchd 安装/卸载，安装时生成随机共享令牌。
- `test-video-download.js`：121 条专项离线断言。
- `docs/DELIVERY-1.5.41.md`：本报告。

**修改**：`manifest.json`（版本 1.5.41、描述、optional_host_permissions 加 localhost）、`content.js`（现有消息监听器加 `VDL_OPEN_STUDIO` 分支 + 版本兜底）、`popup.html` / `popup.js`（入口卡）、其余版本兜底与发版资料（README、listing.json、三份隐私政策、docs 介绍页、Obsidian 教程、相关测试断言）。**未改** `resolveVideoUrl` / `VIDEO_EDIT` 链路。

## 四、配置与使用

1. 终端：`brew install yt-dlp ffmpeg`
2. 解压交付包，进入 `daemon/` 执行 `./install.sh`；记录它打印的令牌。卸载用 `./uninstall.sh`。
3. 扩展弹窗 →「🎬 多站视频下载」→「授权本机地址」→ 填端口 7799 与令牌 →「检测服务」显示在线。
4. 打开视频页（B站 / YouTube / X 单帖 / 抖音 / 小红书）→「读取当前标签页」→「抓取视频」→ 选「保存到下载目录」或「存入临时目录并送去掉水印」。
5. 下载记录里可「送去掉水印」（切到 X 标签打开现有工作台）、「打开所在文件夹」、取消、清空。
6. 想用登录态 / 会员视频：安装前设 `TAPEOUT_VDL_COOKIES_BROWSER=chrome` 再跑 `install.sh`（令牌随安装脚本落在 `~/Library/Application Support/TapeOut/videodl/token.txt`）。

## 五、测试报告

全 JS `node --check` 通过；daemon Python `ast.parse` 通过；安装脚本 `bash -n` 通过。

| 测试 | 结果 |
| --- | --- |
| `test-video-download.js`（新增） | **121 / 121** |
| `test-context.js` | 361 / 361 |
| `test-hot.js` | 195 / 195 |
| `test-follow.js`（含 zip 断言） | 411 / 411 |
| `test-tapeup-removed.js`（含 zip 断言） | 61 / 61 |
| `test-growth.js` | 256 / 0 失败 |
| `test-wallet-vote-assets.js` | 219 / 0 失败 |
| `test-ai-comments.js` | 46 / 46 |
| `test-comment-write.js` | 68 / 68 |
| `test-video-caption.js` | 58 / 58 |
| `test-video-watermark.js` | 49 / 49 |
| `test-video-entry.js` | 18 / 18 |
| `test-deepseek.js` | 30 / 30 |
| `test-bg-reconnect.js` | 27 / 27 |
| `vote-ledger/test-ledger.js` | 51 / 0 失败 |
| `test-harness.js` | 489 / 532；43 条失败全是 1.4.x 历史版本 / 已下线 TapeUP 资产旧断言，**1.5.41 新增失败 0** |

专项覆盖：站点识别与 X 时间线/单帖分流、9 类内网/非 http(s) 地址拒绝、令牌请求头、历史合并与状态映射、采集函数只读边界、daemon 十一个路由与安全闸门、可选权限基线、发版资料一致性。

自检中发现并修掉两个真实缺陷：
- `video-dl-core.js` 的 YouTube 短链正则把 `youtu.be` 写成 `youtu.be.com`，短链会失配；
- `phaseOf()` 对 daemon 明确写的 `queued` 未早返回，本地 pending 清空后会误显示「下载中」。

## 六、安全与合规边界

- daemon 只绑 `127.0.0.1:7799`；所有会触发下载的请求拒绝带 `http(s) Origin`（恶意网页 JS 无法偷偷触发），并校验可选共享令牌 `X-TVD-Token`。
- `/file` 是只读端点，仅挡网页 Origin + 目录白名单（`TapePost_tmp/` 与下载目录），不要求令牌；这样离屏文档能在扩展上下文取流，规避 X 页面 HTTPS 直接嵌 localhost 的混合内容问题。
- localhost 只写进 `optional_host_permissions`，**固定权限仍 9 项 / 34 条主机不变**，用户不授权就没有本机访问能力。
- 页面采集只读已渲染内容，不点击、不滚动、不发请求、不读 Cookie / 授权头、不改 DOM。
- 令牌只存 `storage.local`，不写日志、不进 URL、不上传；无新增第三方接收方、无遥测。
- 默认不读浏览器 Cookie；只有用户主动设 `TAPEOUT_VDL_COOKIES_BROWSER` 才启用登录态下载。
- 下载与去水印都在本机完成；**发布到任何网站始终由用户手动完成**。

## 七、已知问题与后续优化

- **daemon 需用户自行安装**（Python + yt-dlp + ffmpeg + launchd），是可选增强；没装时其余功能完全不受影响。Chrome Web Store 上架包不含 daemon，用户需从交付包 `daemon/` 目录取。
- **微博 / 知乎信息流**没有干净的「单条视频地址」，本期未做专门采集入口，建议用 7 站转发动线；抖音/小红书需要在视频**打开并播放后**再抓取（React / `__INITIAL_STATE__` 异步水合，脚本会重试约 6 秒）。
- 抖音 / 小红书的抠链依赖页面数据结构，站点改版后可能失效；本期未做自动降级到 yt-dlp（抖音 a_bogus 会挡），但失败只影响本功能。
- `yt-dlp` 对 B站等反爬较快的站点，stable 版可能滞后；安装脚本优先探测 `yt-dlp-nightly`，必要时用户可自行升级内核。
- X 时间线找单帖按「正在播放 / 露出最多」启发式选取，快速滚动时可能抓到相邻帖子；建议停在目标视频上再点。
- 未做批量下载队列与断点续传（单次单条）；未做第三方趋势 API（上期明确不做）。
- 未执行 git commit/push、Chrome Web Store 上传/审核、线上隐私政策与账本重部署（改动全部留在本地工作区）。
