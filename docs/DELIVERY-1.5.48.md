# TapeOut 涨粉神器 1.5.48 · 交付说明与测试报告

**主题**：① 在 YouTube 页面补上「⬇ 下载视频」悬停按钮；② 修复小红书连续下载第二条笔记时提示成功、落盘却是上一条视频。

## 一、真机证据

- `curl http://127.0.0.1:7799/history` 最近记录：`title` 全部为 `营业执照`，`filename` 依次为 `营业执照.mp4`（242,527,353 字节，22:55）、`营业执照_2.mp4`、`营业执照_3.mp4`（2,299,775 字节，23:34）、`营业执照_3.mp4`（2,299,775 字节，23:39）、`营业执照_4.mp4`（4,039,643 字节，23:42）。
- **同一 `id` 出现两次、`营业执照_3.mp4` 被两条记录写成同一个文件**：说明既有「真链取到旧笔记」，也有「并发任务算出同一个文件名互相覆盖」。
- 页面 URL 是不同笔记（`6b0aa612…` / `6afa93ce…` / `6af9ac63…`），但下载内容与标题串台 —— 不是 yt-dlp 下载失败，也不是权限 / 令牌 / CORS 问题。
- YouTube 侧：`manifest.json` 第一段 `content_scripts.matches` 只有 16 条（微博 / 知乎 / 公众号 / B站 / 豆瓣 / 小红书 / X / Twitter），**完全没有 youtube.com / youtu.be**，所以 `video-dl-hover.js` 根本没被注入 —— 1.5.42 当时按「只覆盖已授权站点」实现，YouTube 只能手动贴链接。

## 二、根因

1. **小红书串台**：`__INITIAL_STATE__.note.noteDetailMap` 是整个 SPA 会话**累积**看过的笔记。旧 `grabXhsStream()` 里的 `dig()` 从整棵状态树递归，命中第一个视频流（通常是最旧那条）；标题也会取到任意对象的 `title` 字段（页脚固定文案），导致真链与文件名都串台。
2. **悬停层只认整页地址**：`onClick()` 用 `location.href` 作为 `pageUrl`，信息流里鼠标所在视频属于哪条笔记没有传给后台；YouTube 信息流同理会把首页整页交给 yt-dlp。
3. **daemon 同名覆盖**：`out_path()` 的 `unique_path()` 只检查文件是否已存在，两个并发任务会同时算出 `_3`；历史 `id` 只按 URL 哈希，重复提交得到两条同 id 记录。
4. **YouTube 无按钮**：第一段内容脚本匹配不含 YouTube（见上）。

## 三、修复内容

| 位置 | 改动 |
|---|---|
| `manifest.json` | 第一段 `content_scripts.matches` 增加 `youtube.com` / `*.youtube.com` / `youtu.be` / `*.youtu.be`（16→20 条）。**固定 `host_permissions` 仍 34 条、`permissions` 仍 9 项、`content_scripts` 仍 3 段、后台仍 7 个 listener** |
| `video-dl-hover.js` | 新增纯逻辑 `noteIdOf()` / `cleanId()` / `youtubeUrlOf()`；DOM 层新增 `videoContext(v)`，从鼠标所在 `<video>` 向上只读回溯该视频自己的笔记链接或 watch / shorts / 短链，`payloadOf()` 增加 `noteId` 字段；YouTube 不再把首页整页交给 yt-dlp |
| `background.js` | 注入采集函数与标题函数时带 `args: [noteId]`；`noteId` 只接受 16–32 位字母数字；trace 记录当前笔记 |
| `video-dl-capture.js` | `grabXhsStream(noteId)` **只在当前笔记对象内**递归找流与标题；无 id 时按当前 URL 或 noteDetailMap 里最新一条定位；兜底优先当前活跃 `<video>`、最后一段内联 script、最近一次已加载资源；**不再 `dig(roots[n])` 遍历整棵树**。标题只取该笔记自己的 `title / displayTitle / desc`，或笔记容器内的标题元素，不再取全局 `h1`。`grabPageTitle(noteId)` 同样精确查 `nd[wanted]` |
| `daemon/tapeout-videodl.py` | 新增 `reserve_path()` / `release_path()`（进程内路径预留，finally 释放）、`try_queue()` / `unqueue()`（同地址排队去重）、`append_history()` 每条 `id` 加时间后缀；`run_direct()` 把后缀传给 `out_path()` 后再确认唯一，不再 `with_suffix()` 绕过预留 |
| 文档 / 合规 | README、store/listing.json、三份隐私政策、`docs/index.html`、Obsidian 教程、各测试版本断言全部同步；披露「新增的是第一段内容脚本站点匹配，固定 9 项 / 34 条主机权限一条未加」 |

数据安全：只读当前视频所属笔记的公开标识与页面已渲染内容，标题与地址仍只发本机 `127.0.0.1:7799`；不读 Cookie / 授权头 / 登录凭证，不主动发请求、不点击、不滚动、不改页面 DOM；本机路径预留与排队去重只记文件名与地址，不含页面正文。发布仍由用户手动完成。

## 四、验证结果（打包后）

- `test-vdl-hover-e2e.js` **35/35**：真实 background + 真实 daemon 排队 + curl 真实落盘；新增「第 2 条笔记返回 NEW 而非 OLD」「第 3 条返回 THIRD」「不传 id 时按当前 URL / 最新笔记定位」「`noteId` 作为注入 args 传入」「标题只取当前笔记」等断言。
- `test-video-download.js` **213/213**（新增 21 条：YouTube 匹配与权限基线、`noteIdOf` / `youtubeUrlOf`、采集函数不再整树递归、daemon 并发 12 线程得到 12 个不同文件名、排队去重、历史 id 唯一等，含 Python 实跑）。
- 专项全绿：context 361、hot 195、follow 411、growth 256、tapeup-removed 61、wallet-vote-assets 219、ai-comments 46、comment-write 68、video-caption 58、video-watermark 49、video-entry 18、deepseek 30、bg-reconnect 27、vote-ledger 51。
- `test-harness.js` 489/532 —— 43 条为 1.4.x 历史基线失败，**新增失败 0**；全 JS `node --check`、`python3 -m py_compile` 通过；`BemQuotes.validate()` 10000 唯一 / 头像 32。
- 商店包 56 文件逐字节一致、无目录条目，manifest 版本 1.5.48，daemon / 测试脚本 / docs 均未进包。
- 本机 daemon 已按新版脚本**重启并验证在线**（`/health` 返回 `needToken:false`）；已安装副本 `~/Library/Application Support/TapeOut/videodl/tapeout-videodl.py` 同步更新（plist 下次登录加载同一份）。

## 五、交付物

- `store/TapePost_1.5.48_store.zip` — 56 文件 / 604,344 字节 / sha256 `6b9f45957cd2d3e5322286f2f1f51b1500250ade3f12cef1872558c1f59da04d`
- `~/Downloads/TapePost_1.5.48/` — zip、`listing.json`、`unpacked/`（56 文件）、`daemon/`（三脚本）、`test-vdl-hover-e2e.js`、本报告
- 历史交付包 1.5.41~1.5.47 **全部保留未覆盖**

## 六、真机生效步骤

1. `chrome://extensions` → 找到扩展 → 点「**重新加载**」（新增 YouTube 站点匹配必须重载才会注入），确认显示 1.5.48。
2. 刷新 YouTube 页面，鼠标移到视频上应出现「⬇ 下载视频」；信息流里会回溯单条 watch 地址。
3. 刷新小红书页面，依次点开两条不同视频笔记并下载，结果条显示各自「文件名：xxx.mp4」，`~/Downloads` 里是两条不同视频且同名标题会自动加 `_2`。
4. 之前的错名 / 串台文件（如 `~/Downloads/营业执照_3.mp4`）**没有改动**，属你的个人文件，可自行处理。

未执行 `git commit/push`、未上传 Chrome Web Store、未重部署线上隐私政策与账本。
