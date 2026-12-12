# TapeOut 涨粉神器 · 1.5.42 交付说明与测试报告

## 版本与范围

- 版本 **1.5.42**（1.5.x 补丁线顺延，未升 1.6 / 2.0）。
- 需求：真机反馈「在小红书浏览视频看不到下载按钮」——1.5.41 只有独立下载页手动贴链接，本版在**已获固定授权的站点**给视频加悬停下载按钮。
- 覆盖范围：微博 / 知乎 / 微信公众号 / B站 / 豆瓣 / 小红书 / X（第一段 content_scripts 已授权站点）。
- 不覆盖：YouTube / 抖音不在 34 条固定主机权限内，保持不注入，仍走下载页手动贴链接。

## 改动内容

| 项 | 说明 |
| --- | --- |
| `video-dl-hover.js` | 新增 ISOLATED 常驻脚本：hover `<video>` 浮出「⬇ 下载视频」按钮；UMD 纯逻辑 `VdlHoverCore` 可离线自检；只读 DOM，不 fetch / 不读凭证 / 不点击 / 不滚动 / 不改页面 DOM 结构。 |
| `video-dl-hover.css` | 新增样式，全部选择器带 `tpd-vdl-hover-` 前缀。 |
| `manifest.json` | 第一段 content_scripts 追加 2 个静态文件（js + css），**仍 3 段、权限仍 9 项 / 34 条主机不变**；版本 → 1.5.42。 |
| `background.js` | 主监听器新增 `VDL_HOVER_DOWNLOAD` 分支：读 `vdlConfig`，page 模式交 `/download`，direct 站点按需注入采集函数抠真链交 `/download-direct`；带令牌、后台仍 **7 个 listener**。 |
| `video-dl.html` / `video-dl.js` | 新增「悬停下载按钮」开关（存 `chrome.storage.local` 的 `vdlHoverEnabled`，默认开）。 |
| 文档 | README、listing.json、三份隐私政策、介绍页、Obsidian 教程同步 1.5.42 与悬停按钮数据边界。 |

## 安全不变量

- 悬停按钮只读 `<video>` 元素与页面公开地址；X 信息流只回溯所在帖子的公开单帖链接。不改页面 DOM、不 fetch、不读 Cookie / 凭证。
- HTTPS 页面直连 `127.0.0.1` 会被混合内容拦截：按钮只发 runtime 消息给后台，由后台代发本机请求，沿用 1.5.41 的服务协议与令牌；令牌只存 `storage.local`、只作请求头、不进 URL / 日志。
- 未安装 / 未授权 / 未连接本机 daemon 时按钮仅提示，不影响其他功能；发布永远由用户手动完成。
- 不改 `resolveVideoUrl` / `VIDEO_EDIT` 链路；daemon 目录不进商店包。

## 测试报告

| 测试 | 结果 |
| --- | --- |
| 全 JS `node --check` | 通过 |
| `test-video-download.js` | **141 / 141** |
| `test-context.js` | **361 / 361** |
| `test-hot.js` | **195 / 195** |
| `test-follow.js`（含 zip 断言） | **411 / 411** |
| `test-tapeup-removed.js`（含 zip 断言） | **61 / 61** |
| `test-growth.js` / `test-wallet.js` | 256 / 219（基线） |
| `test-ai-comments.js` / `test-comment-write.js` | 46 / 68 |
| `test-video-caption.js` / `test-video-watermark.js` / `test-video-entry.js` | 58 / 49 / 18 |
| `test-deepseek.js` / `test-bg-reconnect.js` | 30 / 27 |
| `vote-ledger/test-ledger.js` | **51 / 51** |
| `test-harness.js` | 489 / 532（43 条 1.4.x 历史基线失败，新增失败 0） |

zip 逐字节校验：56 文件与源码逐一比对一致；daemon / 测试脚本未进包。

## 交付包

- 商店包：`store/TapePost_1.5.42_store.zip`，56 文件，595135 字节，sha256 `31792e307a3e62e94f6419dfc3389229f751a19a289d20a7ca0d6d45843c2ee0`。
- Downloads 交付目录：`~/Downloads/TapePost_1.5.42/`（zip + listing.json + unpacked/）。
- 本机下载服务沿用上一次已装好的 `~/Library/Application Support/TapeOut/videodl/`（端口 7799），本版无需重装 daemon。

## 未执行的动作（需单独授权）

- 未 `git commit` / `git push`。
- 未上传 Chrome Web Store、未提交审核。
- 未重部署线上隐私政策网页与线上账本服务。
