# TapePost 1.5.85 交付说明（2026-12-24）

## 本次改什么

按用户要求**删除「互粉管理」整条功能链**：关注分析 / 未回关统计 / 分类明细 / 限速批量取关 / 谁取关了我 / X 关注页互关高亮浮层 / 创作者看板「互粉管理」卡片 / 增长计划的「从互F管理导入大 V」全部下线。

### 删除 / 改动清单

1. **删除 7 个运行时文件**
   - `follow-core.js`、`follow-bridge.js`、`follow-capture.js`、`follow-overlay.js`、`follow-overlay.css`、`follow.html`、`follow.js`；同时删除离线测试 `test-follow.js`。
2. **新增 2 个运行时文件（仍 63 文件）**
   - `avatar-counts.js`：从原采集器只保留「头像下方几万粉」所需的最小能力 —— 只读旁听当前 X 页面自己已加载的公开响应（公开 screen_name → followers_count），仅存当前标签页内存，不主动发请求、不读凭证、不落盘、不外发；消息协议改为 `__tapeAvatar` / `TAPE_AVATAR_COUNTS` / `TAPE_AVATAR_READY`。
   - `growth-hints.css`：把 X 增长计划在发帖 / 回复按钮上的「还差 N」角标与发送结果动画样式 `#tpgHints / .tpg-badge / .tpg-pop / .tpg-spark` 从旧 `follow-overlay.css` 独立出来；manifest 第三段 `css` 改为 `["growth-hints.css"]`。
3. **弹窗 / 页面入口移除**
   - `popup.html` 删掉顶部「互F管理」入口及专属样式；`src/popup/ai-tools.js` 删掉 `openFollow` 绑定。
   - `src/creator/board.js` 删掉「互粉管理」卡片与 `followData` 刷新逻辑，`.tiles` 改为单列；`src/core/creator.js` 面板白名单移除 `follow`；`src/creator/session.js` 的 `getURL` 白名单移除 `follow`。
   - `src/brand/surfaces.css` 去掉 `#openFollow` 选择器。
4. **增长计划改为手动清单**
   - `growth-core.js` 删除 `minBigFollowers` / `verifiedFloorRatio` 默认项、`isBigV`、`importBigV` 及导出；`normalizeTargets` 默认来源改 `manual`。
   - `src/background/growth.js` 删除 `K_FOLLOW` 与 `GROWTH_IMPORT` 分支。
   - `growth.html` 删除「从互F管理导入大 V」「去采集 / 查看关注名单」按钮，并改写说明为手动添加；`growth.js` 删除对应点击处理与 `openPage`。
5. **后台路由与旧缓存清理**
   - `src/background/bootstrap.js` 不再接受 `TAPEFOLLOW_OPEN_PANEL`，只保留 `CREATOR_PANEL` / `CREATOR_ACTIVE`。
   - 新增 `purgeLegacyFollow()`（`onInstalled` / `onStartup`）：清理旧版遗留本机的 `followData`、`followCapture`、`followTask`、`followWhitelist`、`followSettings`、`followScanAnchor`、`followSignals`、`followSelectionDraft`、`followOverlayUi`、`followPageMarks` 及 `tp:<账号>:follow*` 分区键；只删除旧键，不读取也不上传内容。
6. **边界不变**
   - permissions 9 项、固定 host_permissions 34 条、content_scripts 仍 3 段、后台 onMessage listener 仍 7 个、第三方接收方 0；不新增请求、存储键或外发；商店包 68 → **63 文件**。

## 构建与测试

- `npm run build` / `npm run check`：49 modules, 6 entries, 63 runtime files。
- `npm test`：**44/44** 通过（新增 `tests/follow-removed.test.cjs` 4 项：运行时文件已删且清单 63、manifest 段与角标样式、弹窗 / 增长 / 后台无入口且清理旧键、头像粉丝数最小采集保留）。
- 专项回归全绿：`test-hot.js` 267/267、`test-context.js` 361/0、`test-video-download.js` 213/0、`test-bluev.js` 69/0、`test-growth.js` 265/0、`test-tapeup-removed.js` 61/61（含包内 63 文件校验）、`test-wallet-vote-assets.js` 219/0。

## 文档同步

- `README.md`：顶部版本 1.5.85、本版商店包 63 文件、新增「1.5.85：删除互粉管理」章节；当前功能描述去掉互粉人数 / 互粉隔离。
- `DEVELOPMENT.md`：新增 1.5.85 记录。
- `store/listing.json`：`version` 1.5.85，首条 + 权限 / 数据披露 / 表单 / 发布清单前置 1.5.85 说明（提及 63 文件）。
- 三份隐私政策（`docs/privacy.html`、`store/privacy-site/index.html`、`../vote-ledger/privacy.html`）：最近修订 + 条目 + 适用版本 1.5.85。
- Obsidian 教程：`version: 1.5.85`、适用版本 v1.5.85、新增「十二·五十二、1.5.85」。
- 测试断言：`test-hot.js` / `test-context.js` / `test-video-download.js` / `test-bluev.js` / `test-growth.js` / `test-tapeup-removed.js` / `tests/avatar-fire.test.cjs` 同步到 1.5.85 与 63 文件、新分段断言。

## 商店包

- 文件：`store/TapePost_1.5.85_store.zip`
- 大小：**638,707 B**（63 文件）
- sha256：`bf74652e93a34f0f744566e786ba906fbc1d678c269f64d845553ec9520b4a5e`
- 交付目录：`~/Downloads/TapePost_1.5.85/`（含 zip、unpacked/、listing.json、DELIVERY-1.5.85.md）与 `~/Downloads/TapePost_1.5.85_store.zip`

## 真机确认

1. `chrome://extensions` 重新加载 TapePost → x.com 按 ⌘⇧R 强刷（弹窗底部 v1.5.85）。
2. 弹窗顶部不再有「互F管理」；打开 `/following` 不再出现互关高亮浮层或批量取关按钮。
3. 打开增长计划面板（`growth.html`）：不再有「从互F管理导入大 V」「去采集 / 查看关注名单」，可在「手动添加 @用户名」里添加评论对象；旧的手动清单保留。
4. 头像下「几万粉」粉丝数胶囊仍正常显示（`avatar-counts.js` 最小采集 + `avatar-fire.js`）。
5. 发帖 / 回复按钮上的「还差 N」角标与发送动画仍正常（`growth-hints.css`）。
6. 后台控制台可看到旧互粉缓存键在安装 / 启动后已清理（或不再出现）。
