# TapePost 1.5.68 交付说明（2026-12-22）

## 本次改什么

在最新源码（后台任务中心 / 头像火焰圈 / BEM 帽子 / TapeOut 成员页）基础上，**把 TapeOut 成员名单从 21 位扩到 70 位**：新增 49 位在 X 公开讨论 TapeOut / BEM 的官方、生态项目与中英文社区账号；老用户升级后自动补入一次，以后手动移除的账号不再回填。

### 1. TapeOut 成员名单扩容（21 → 70 位）

- `members.js`：
  - `initial` 保留首批 21 位（来自 BruceBlue 公开文章）。
  - 新增 `added` 49 位、`allMembers = 去重(initial + added)` 共 70 位，全部小写并按 X 账号规则校验。
  - 新增 49 位：
    - 官方 / 团队 / 生态项目：`Blonskr`、`TapeOutWorld`、`BEMGoGoGo`、`TapeOutCF`、`FirstoAI`、`nat_poprika`、`TapeOutPercy`、`tapeupio`、`TapeAIAgent`、`tapemineworld`、`TapeOutScan`、`TAPELIQUID`、`Icp_chinese`、`ToshProtocol`、`VeZuko_`
    - 中文社区 / 布道者 / 内容作者：`bitcoin2themars`、`web3lgx`、`HanLiDV`、`KyymYu`、`JinShouZhiqywg`、`clotyufu`、`Demain6250`、`scy9191`、`Ciciyingying`、`yztc123`、`ygmharryyy`、`ChKChOw`、`blueshirt666`、`iruletrenches`、`Theairresearch`
    - 英文社区 / 工具 / 讨论账号：`Zorvh87`、`oxrio_`、`sahif727664`、`0xManner`、`honor911`、`berlandId`、`Theleoriven0`、`SohanBTC`、`SamDegenX`、`AnamulHoss2002`、`riaz_btc`、`RubaetRSR`、`PowerArko`、`stave_aibot`、`0xstormx`、`BitGoldKnight`、`Hjx_Rifat`、`Xerexx4`、`Sojibcryptoweb3`
  - `edit()` 新增 `tpTapeOutMembersSeedV2` 标记：首次安装写入完整 70 位；从旧 21 位名单升级时一次性合并 `added` 49 位；`seedKey` 写入后不再自动补回，手动移除永久生效。
  - 成员页「填入初始名单」使用完整 70 位；`members.html` 说明同步为「首次写入 + 升级一次性补入新增 + 手动移除不回填」。
- `tests/members.test.cjs`：断言 21 + 49 = 70、全部合法且去重；新增「旧 21 位名单升级只补一次、之前手动移除的旧成员不会被加回、补入后再移除也不回填」。

### 2. 同批进入 1.5.68 的最新功能

- **BEM 帽子与头像火焰圈**（`avatar-fire.js`）：X 时间线头像按页面已渲染粉丝数叠加火焰圈（火种 → 赤焰分档），本机名单账号额外戴 BEM 成员帽；不查资料接口、不缓存粉丝数；弹窗新增「TapePost · 头像火焰圈」开关与等级预览。
- **后台任务中心**（`tasks.html / tasks.css / tasks.js` + `src/background/tasks.js`）：弹窗顶部入口，统一管理行情监控、BEM 打卡提醒、爆款雷达、增长检查、增长定点提醒 5 个本机定时任务；支持暂停 / 恢复、改周期或时间、立即执行一次、下次执行时间与每项最近 50 条运行日志，按账号 / 结果筛选；不自动发帖或代打卡。
- **爆款雷达只读恢复**（`hot-reader.js` + `src/core/hot-reader.js`）：旧 X 标签页失去接收器时，后台用已声明的 `scripting` 权限在已打开页面只读扫描并核对当前登录账号。
- **移除 X 页面拓宽**：去掉 `xWide` 开关与 `layoutXWide` 列宽改写，恢复 X 原生列宽；帖子访问量徽标保留。

## 边界不变

- 9 项 permissions、34 条固定 host_permissions、3 段 content_scripts（第 3 段新增 `avatar-fire.js`）、后台 7 个 listener。
- 不新增外部请求、主机权限或第三方接收方；新增本机存储只有成员名单（`tpTapeOutMembersV1` / `SeedV2`）与任务设置 / 日志（`tpTaskOption:` / `tpTaskLog:`）。
- 头像火焰圈只读当前页已渲染头像与粉丝数，不查资料接口、不持久化；发布与回复仍由用户手动完成。
- 商店包由 59 文件增至 **67 文件**（新增 `avatar-fire.js`、`hot-reader.js`、`members.css`、`members.html`、`members.js`、`tasks.css`、`tasks.html`、`tasks.js`）。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `members.js` / `members.html` / `tests/members.test.cjs` | 名单 21 → 70；新增 `added` / `allMembers` / `seedKey` 一次性补入；更新文案与测试 |
| `avatar-fire.js`、`src/brand/surfaces.css`、`tapepost.css`、`popup.html`、`src/popup/*` | 头像火焰圈 + BEM 帽子 + 开关 / 预览 |
| `tasks.html/css/js`、`src/background/tasks.js`、`src/background/{price,growth,hot,wallet-vote,router,bootstrap}.js`、`src/core/hot-reader.js`、`hot-reader.js`、`tests/tasks.test.cjs` | 后台任务中心、爆款雷达只读恢复 |
| `src/content/x-enhance.js`、`src/content/settings.js`、`src/background/creator.js` 等 | 移除 X 拓宽开关与列宽改写 |
| `manifest.json`、7 个 HTML 徽标、`context.js`、`growth.js`、`hot.js`、`video-dl.js`、`src/content/connection.js`、`src/popup/prices.js` | 版本号 1.5.67 → 1.5.68，构建 49 modules / 6 entries / 67 files |
| `README.md`、`DEVELOPMENT.md`、`store/listing.json`、三份隐私政策、Obsidian 教程 | 新增 1.5.68 说明（教程章节：十二·三十五），listing 全字段同步 67 文件口径 |
| `test-bluev.js`、`test-context.js`、`test-video-download.js`、`test-hot.js`、`test-follow.js`、`test-tapeup-removed.js` | 版本号、文件数（59 → 67）与上架资料断言同步 1.5.68 |

## 测试结果

- `npm test`：25/25（含 `tests/members.test.cjs` 3/3、`tests/tasks.test.cjs`、`tests/avatar-fire.test.cjs`）
- `node test-follow.js`：424/424
- `node test-context.js`：361/361
- `node test-video-download.js`：213/213
- `node test-hot.js`：221/221
- `node test-growth.js`：263/0
- `node test-bluev.js`：61/61
- `node test-tapeup-removed.js`：61/61
- `node test-ai-comments.js`：50/50；`test-comment-style.js`：59/0；`test-comment-write.js`：68/68；`test-wallet-vote-assets.js`：219/0；`test-bg-reconnect.js`：27/27
- 已知：`test-harness.js` 452/532（与干净 HEAD 基线一致，属既有历史断言，不是本版回归）

## 真机核对（重新加载 1.5.68 后）

1. `chrome://extensions` → TapePost 重新加载；已打开的 x.com 页面按 **⌘⇧R** 强制刷新（弹窗底部应显示 v1.5.68）。
2. 弹窗底部点「BEM 帽子 · TapeOut 成员管理 ↗」：本机名单应显示 **70 位**；搜索 `@Blonskr`、`@TapeOutWorld`、`@HanLiDV` 均能命中；移除一位后刷新页面仍不在；点「填入初始名单」应填入 70 个账号。
3. 回到 x.com 时间线：头像外应有火焰圈；名单内账号（如 `@Blonskr`、`@TapeOutWorld`）头像应戴 BEM 成员帽；在弹窗关掉「TapePost · 头像火焰圈」后消失。
4. 弹窗顶部点「后台任务中心 ↗」：应列出 5 项任务、当前状态 / 下次执行时间 / 设置 / 执行一次 / 最近 50 条运行日志。

## 交付物

- 商店包：`store/TapePost_1.5.68_store.zip`（67 文件，677,435 字节，sha256 `52183952ad5c57fda94e84797dc73c1f5377fff37c0b1ed718b1eecf9796f1ac`）
- 开发包：`dist/TapePost-1.5.68-dev.zip`
- 本机交付目录：`/Users/kentermacbook/Downloads/TapePost_1.5.68/`（含 `TapePost_1.5.68_store.zip`、`unpacked/`、`listing.json`、`DELIVERY-1.5.68.md`）
- 另拷贝：`/Users/kentermacbook/Downloads/TapePost_1.5.68_store.zip`
- GitHub Release：`v1.5.68`（tag `v1.5.68`，附件同商店包 + 本说明 + `listing.json`）
