# TapeOut 涨粉神器 1.5.47 · 交付说明与测试报告

**主题**：修复「下载文件名不对，不是视频页面标题」——文件名错用站点通用标题并被拼成 `小红书_小红书_沪ICP备_20261129.mp4`。

## 一、真机证据

- `~/Downloads/小红书_小红书_沪ICP备_20261129.mp4`（27,114,566 字节，22:35 落盘）。
- `curl http://127.0.0.1:7799/history` 两条记录的 `title` 都是 `小红书_沪ICP备`，`filename` 都是 `小红书_小红书_沪ICP备_20261129.mp4`。
- 历史里另有 `00后靠AI赚了110亿 - 小红书.mp4` 等正常标题命名的文件，说明只有「站点通用标题」这条路径出错。
- 扩展是真机源码目录解包加载（ID `ophhheglggbkkmjdaemogfdekgmiobji`），localhost 可选权限已授权，daemon 在线且免令牌 —— **不是权限、CORS 或下载失败**。

## 二、根因（两段拼接）

1. 悬停按钮 `payloadOf(pageUrl, document.title, hint)` 直接拿 `document.title`。小红书 `pc_feed` 信息流页的 `document.title` 是站点通用名 `小红书_沪ICP备…`，不是笔记标题。
2. daemon `out_path()` 又按 `平台名_标题_日期` 拼一次：`小红书` + `小红书_沪ICP备` + `20261129`，于是出现两次平台名和日期尾巴。
3. 附加：下载页「读取当前页面」用 `tab.title`，同样会拿到站点通用名。

## 三、修复内容

| 位置 | 改动 |
|---|---|
| `video-dl-core.js` / `video-dl-hover.js` | 新增纯逻辑 `cleanTitle()`：剔除备案号尾巴、结尾站点后缀、站点通用标题（小红书 / 抖音精选电脑版 / 抖音旗下优质视频平台…），站点名只在标题结尾才剥离，不误伤「我在小红书学到的 3 招」 |
| `video-dl-hover.js` | 新增 `titleFromDom()`：只读已渲染 `og:title` / `#detail-title` / `[data-testid=note-title]` / `h1` / X 推文正文；点击时不再直接用 `document.title`。结果条新增「文件名：xxx.mp4」 |
| `video-dl-capture.js` | 新增**完全自包含**的 MAIN world 同步函数 `grabPageTitle()`（executeScript 注入用，不引用模块外部符号）：meta / 标题元素 / `__INITIAL_STATE__.note.noteDetailMap` 按当前 note id 取标题。`grabXhsStream()` 内部也清洗状态树标题并用 `domTitle()` 兜底 |
| `background.js` | `VDL_HOVER_DOWNLOAD` 统一解析 `fileTitle`：先清洗传入标题 → 取采集结果标题 → 仍为空则注入 `grabPageTitle()`；`filename` / `body.title` 只来自真实标题；成功后回传 `filename` 给结果条 |
| `video-dl.js` / `video-dl.html` | 下载页 `tab.title` 先清洗，「读取当前页面」标题无效时注入 `grabPageTitle()`；提交前再次清洗；未取到标题时界面明确提示「将按平台名 + 时间命名」 |
| `daemon/tapeout-videodl.py` | 新增 `clean_title()`（服务端再洗一次，兼容旧客户端）、`unique_path()`（同名加 `_2`，不覆盖）；`out_path()` 改为**标题即文件名**，不再加平台前缀与日期，标题为空才回退 `平台名_日期_时间`；标题里的 `%` 换成 `_` 防止被 yt-dlp 当输出模板占位符；history 的 `title` 同步清洗 |

数据安全：只读页面已渲染的公开标题文字，只发往本机 `127.0.0.1:7799` 用于命名；不上传远程服务、不写日志正文、不落盘保存、不读 Cookie / 授权头 / 登录凭证、不主动发请求、不点击、不滚动、不改页面 DOM。三份隐私政策、上架资料与教程已同步披露。

## 四、验证结果（打包后）

- `test-vdl-hover-e2e.js` **27/27**（真实 background + 真实 daemon 排队 + curl 真实落盘）：站点通用标题被剔除、MAIN world 真实笔记标题注入、真实文件名 `TAPEOUT_E2E_TEST_DIRECT.mp4` 无平台前缀/日期、结果条回传文件名。
- `test-video-download.js` **192/192**（新增 20 条命名断言，含 daemon Python 单测：`小红书_沪ICP备… → 空`、`00后靠AI赚了110亿 - 小红书 → 00后靠AI赚了110亿`、`教科书级别送礼 → 教科书级别送礼.mp4`）。
- 专项全绿：context 361、hot 195、follow 411、growth 256、tapeup-removed 61、wallet-vote-assets 219、ai-comments 46、comment-write 68、video-caption 58、video-watermark 49、video-entry 18、deepseek 30、bg-reconnect 27、vote-ledger 51。
- `test-harness.js` 489/532 —— 43 条为 1.4.x 历史基线失败，**新增失败 0**；全 JS `node --check` 通过；`BemQuotes.validate()` 10000 唯一 / 头像 32；daemon `py_compile` 通过。
- 商店包 56 文件逐字节一致，无目录条目，manifest 版本 1.5.47，daemon / 测试脚本 / docs 均未进包。
- 本机 daemon 已按新版脚本**重启并验证在线**：`/health` 返回 `needToken:false`；已安装副本 `~/Library/Application Support/TapeOut/videodl/tapeout-videodl.py` 同步更新（plist 下次登录加载同一份）。

## 五、交付物

- `store/TapePost_1.5.47_store.zip` — 56 文件 / 601,535 字节 / sha256 `6d637bfeab51a1bd513555040786fd3bebdf1ea07000d0c223103e53ef047445`
- `~/Downloads/TapePost_1.5.47/` — zip、`listing.json`、`unpacked/`（56 文件）、`daemon/`（三脚本）、`test-vdl-hover-e2e.js`、本报告
- 历史交付包 1.5.41~1.5.46 **全部保留未覆盖**

## 六、真机生效步骤

1. `chrome://extensions` 找到扩展 → 点「重新加载」，确认显示 1.5.47。
2. 刷新小红书页面，打开一条视频笔记并让它播放，鼠标移到视频上点「⬇ 下载视频（原片）」。
3. 右下角结果条会显示「文件名：笔记标题.mp4」；文件落在 `~/Downloads`，例如 `00后靠AI赚了110亿.mp4`。同名再次下载会得到 `标题_2.mp4`，不会覆盖旧文件。
4. 若显示「（未取到页面标题）」或平台名 + 时间，说明该页没渲染出可读标题；可在「视频下载」页点「读取当前页面」手动抓取。

## 七、不变量与边界

- 9 项 permissions / 34 条固定 host_permissions / 3 段 content_scripts / 后台 7 个 `onMessage` listener / 默认免令牌 / `VIDEO_EDIT` 与 `resolveVideoUrl` 链路全部未动。
- `daemon/` 仍是可选项、不进商店包；localhost 仍只在 `optional_host_permissions`。
- 发布到任何网站始终由用户手动完成。
- 未执行 `git commit/push`、未上传 Chrome Web Store、未重部署线上隐私政策与账本。
