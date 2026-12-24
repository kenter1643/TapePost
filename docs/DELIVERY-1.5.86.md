# TapePost 1.5.86 交付说明（2026-12-24）

## 本次改什么

**修复 1.5.85 引入的头像火圈消失**：头像下方「几万粉」标签与信息流 / 列表头像的 1~6 星火焰圈都依赖 `avatar-counts.js` 提供公开粉丝数；该文件在 MAIN world 启动即抛 `ReferenceError`，粉丝数一条也没收到，`avatar-fire.js` 因 `total` 为空不画火圈。

### 原因

1.5.85 把互粉采集器精简为 `avatar-counts.js` 时，UMD 外层写了 `runCapture(api)`，但 `runCapture` 定义在 factory 内部、且没有随返回对象导出：浏览器里执行到这一行直接 `ReferenceError: runCapture is not defined`（Node 测试只走 `module.exports` 分支，提前 return，没暴露）。于是 `window.fetch` / `XMLHttpRequest` 都没被包装、`TAPE_AVATAR_READY` 也没人应答，`avatar-fire.js` 收不到 `TAPE_AVATAR_COUNTS`，信息流 / 列表头像的 `tier` 为 `undefined` → 不画火焰圈、也不显示「几万粉」（个人主页大头像可走页面 DOM 兜底，所以只有部分页面还有）。

### 改动清单

1. **`avatar-counts.js`**
   - factory 返回对象增加 `runCapture`：`{ pickCounts, apiUrl, runCapture }`。
   - 外层启动改为 `if (api && typeof api.runCapture === 'function') api.runCapture(api);`。
   - 只读旁听逻辑不变：仅观察当前 X 页面自己已加载的 `/i/api/` 或 `/graphql/` 公开响应，只取 `screen_name → followers_count`，只存当前标签页内存，不主动发请求、不读凭证、不落盘、不外发。
2. **`tests/avatar-fire.test.cjs`**
   - 新增 1.5.86 vm 沙箱回归：在页面主环境上下文加载 `avatar-counts.js` 不抛错、`window.fetch` 被包装、收到 `TAPE_AVATAR_READY` 后调用 X API 地址能发回含 `alice → 12345` 的 `TAPE_AVATAR_COUNTS`。
3. **版本与文档全链同步 1.5.86**：`manifest.json`、6 个 HTML 徽标、静态兜底 `content.js / context.js / growth.js / hot.js / video-dl.js`、`src/content/connection.js`、`src/popup/prices.js`、`README.md`、`DEVELOPMENT.md`、`store/listing.json` 全字段、三份隐私政策、Obsidian 教程（新增「十二·五十三、1.5.86」）、旧测试断言。
4. **边界不变**：permissions 9 项、固定 host_permissions 34 条、content_scripts 3 段、后台 onMessage listener 7 个、第三方接收方 0；不新增请求、存储键或外发；商店包仍 **63 文件**。

## 构建与测试

- `npm run build` / `npm run check`：49 modules, 6 entries, 63 runtime files。
- `npm test`：**45/45** 通过（含新增 1.5.86 沙箱回归）。
- 专项回归全绿：`test-hot.js` 267/267、`test-context.js` 361/0、`test-video-download.js` 213/0、`test-bluev.js` 69/0、`test-growth.js` 265/0、`test-tapeup-removed.js` 61/61（含包内 63 文件校验）、`test-wallet-vote-assets.js` 219/0。

## 文档同步

- `README.md`：顶部版本 1.5.86、本版商店包说明、新增「1.5.86：修复头像火圈消失」章节。
- `DEVELOPMENT.md`：新增 1.5.86 记录。
- `store/listing.json`：`version` 1.5.86，详细描述首条 + 单一用途 / 权限 / 数据披露 / 表单 / 发布清单 / 核对记录前置 1.5.86 说明。
- 三份隐私政策（`docs/privacy.html`、`store/privacy-site/index.html`、`../vote-ledger/privacy.html`）：最近修订说明 + 新条目 + 适用版本 1.5.86。
- Obsidian 教程：`version: 1.5.86`、适用版本 v1.5.86、新增「十二·五十三、1.5.86」。
- 测试断言：`test-hot.js` / `test-context.js` / `test-video-download.js` / `test-bluev.js` / `tests/follow-removed.test.cjs` / `tests/avatar-fire.test.cjs` 同步到 1.5.86。

## 商店包

- 文件：`store/TapePost_1.5.86_store.zip`
- 大小：**638,858 B**（63 文件）
- sha256：`bf09c3bc1574c69da39becece88560540ada63eb6bc53d9640b4d965c1beb365`
- 交付目录：`~/Downloads/TapePost_1.5.86/`（含 zip、unpacked/、listing.json、DELIVERY-1.5.86.md）与 `~/Downloads/TapePost_1.5.86_store.zip`

## 真机确认

1. `chrome://extensions` 重新加载 TapePost → x.com 按 ⌘⇧R 强刷（弹窗底部 v1.5.86）。
2. 信息流帖子作者头像重新出现 1~6 星火焰圈，头像下显示「几万粉」（≥1 万粉为红底胶囊）。
3. 个人主页大头像、侧栏账号头像、X 账号列表头像下的标签与火焰圈 / BEM 成员帽正常。
4. 悬浮资料卡里头像右侧星级仍显示、不压住名字。
5. 控制台不再出现 `runCapture is not defined` 报错。
