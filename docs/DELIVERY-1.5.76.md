# TapePost 1.5.76 交付说明（2026-12-23）

## 本次改什么

1. **给 TapeOut 成员名单加「类别 + 关键词」自动标注**：新增 `member-tags.js`，按账号名与本机规则把 70 位成员分成 6 类并生成关键词（只在本机计算，不联网、不发请求）。
2. **成员管理页（`members.html`）**：名单改成头像卡片——本地字母头像下面直接显示类别胶囊 + 关键词标签；顶部新增类别筛选（带人数），搜索框同时匹配账号 / 类别 / 关键词；每张卡片可点「改标注」修改类别、增删关键词或「恢复自动」，手动标注只存本机 `tpMemberTagsV1`。
3. **X 账号列表（UserCell：关注 / 粉丝 / 搜索 / 推荐关注）**：名单里的成员头像下方、粉丝胶囊之下显示一枚类别 + 关键词小标签（如 `生态｜TapeOut·World`），不同类别用不同颜色圆点；带标签的列表行底部多留 48px 空白避免压到下一行头像；鼠标悬浮资料卡（HoverCard）与普通信息流不显示。

## 自动分类规则（内置，可手动覆盖）

| 类别 | 识别规则（按账号名 / 初始名单） | 名单人数 | 示例 |
| --- | --- | --- | --- |
| TapeOut 生态 | 含 tapeout / bem / tapeup / tapemine / tapeliquid / tapeai | 9 | `TapeOutWorld` → `#TapeOut #World`、`BEMGoGoGo` → `#BEM`、`TapeOutScan` → `#TapeOut #Scan` |
| 社区建设者 | 公开文章列出的初始 21 位 | 21 | `BruceBlue`、`YikunChen1983`、`aibtctap` → `#BTC` |
| AI / Agent | 含独立 ai / agent / bot | 2 | `FirstoAI` → `#AI`、`stave_aibot` → `#AI #Bot` |
| 项目 / 协议 | 含 protocol / labs / dao / chain | 1 | `ToshProtocol` → `#Protocol` |
| Web3 / 加密 | 含 bitcoin / btc / crypto / web3 / 0x / degen / gold / eth / coin | 9 | `SohanBTC` → `#BTC`、`0xManner` → `#0x`、`SamDegenX` → `#Degen` |
| 社区成员 | 其余社区账号 | 28 | `icp_chinese` → `#中文` |

关键词规则覆盖 TapeOut / TapeUp / TapeLiquid / TapeMine / TapeAI / BEM / Protocol / BTC / Crypto / Web3 / 0x / Degen / Gold / AI / Agent / Bot / Scan / World / Labs / DAO / 中文 等，最多保留 4 个；手动可改类别并添删关键词（每条最多 8 个），「恢复自动」会删除该账号的本地覆盖。

## 改动细节

- 新增 `member-tags.js`（UMD，独立运行时文件，68 文件）
  - `KEY = 'tpMemberTagsV1'`、`BUILDERS`（初始 21 位）、`CATEGORIES`（6 类，含颜色与说明）、`KW_RULES`（关键词规则）。
  - `normalize()` / `parseKeywords()` / `keywordsOf()` / `autoMeta()` / `meta(handle, override)` / `edit(handle, patch)`。
  - 浏览器侧挂 `globalThis.TapeMemberTags`；Node 侧 `module.exports` 供测试。
- `members.js`
  - 浏览器段新增 `tagOf()`、`initials()`、`renderCats()`、`openEditor()`；`render()` 改为成员卡片（`.member-card` / `.m-avatar` / `.m-cat` / `.m-kw` / `.m-actions`），支持类别筛选、账号 + 类别 + 关键词搜索与「改标注 / 恢复自动 / 移除」。
  - 启动读取 `tpMemberTagsV1`，`storage.onChanged` 监听名单与标注变化重绘；模块导出仍保留 `parse / initial / added / allMembers / edit`。
- `members.html` / `members.css`
  - 引入 `member-tags.js`（排在 `avatar-fire.js` 前）；新增 `#cats` 类别筛选条、标注说明文字；卡片样式、类别胶囊、关键词标签、行内编辑表单样式。
- `avatar-fire.js`
  - 新增 `tagKey = 'tpMemberTagsV1'`、`tagApi = globalThis.TapeMemberTags`、`tagStore`；`ring(..., tags)` 增 `data-tags`。
  - `paint()`：仅当 `member && inList && tagApi` 且不在 HoverCard 时计算 `tagInfo = tagApi.meta(handle, tagStore[handle])`，文本 `类别｜前 2 个关键词`；头像下方追加 `.tp-fire-tags`（设置 `data-cat`、`--tp-cat`、完整标题）；重绘比对增加 `old.dataset.tags === tagText`；关闭时清理 `.tp-fire-tags`。
  - 同时读取 `tpTapeOutMembersV1` 与 `tpMemberTagsV1`，监听 `tpMemberTagsV1` 变化重绘。
- `manifest.json`：第三段 content_scripts 在 `context-capture.js` 之后、`avatar-fire.js` 之前加入 `member-tags.js`；其余权限 / 主机 / 段数 / 后台 listener 不变。
- `src/brand/surfaces.css` → `tapepost.css`：新增 `.tp-fire-host > .tp-fire-tags`（深色胶囊、类别色圆点、最大宽 122px 省略）、`.tp-fire-fans + .tp-fire-tags`（有粉丝胶囊时排在下面 27px）、`[data-testid="UserCell"]:has(.tp-fire-tags){padding-bottom:48px!important}`、`[data-size="profile"]` 定位。
- 测试：新增 `tests/member-tags.test.cjs`（4 项：全名单分类 / 覆盖与重置 / 存储读写 / 接线）；`tests/avatar-fire.test.cjs` 新增 1.5.76 用例；`test-hot.js` 新增 1.5.76 接线断言；`test-hot` / `test-context` / `test-video-download` / `test-bluev` / `test-follow` / `test-tapeup-removed` 版本与 68 文件断言同步。
- 文档：`README.md`、`DEVELOPMENT.md`、`store/listing.json`（全字段前置 1.5.76 说明、`version`）、三份隐私政策（`docs/privacy.html`、`store/privacy-site/index.html`、`../vote-ledger/privacy.html`，并补本机标注条目）、Obsidian 教程新增「十二·四十三、1.5.76」、版本同步 1.5.75 → 1.5.76。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `member-tags.js`（新增） | 分类 / 关键词规则、`tpMemberTagsV1` 本机标注读写 |
| `members.js` / `members.html` / `members.css` | 成员卡片、头像下类别 + 关键词、类别筛选、改标注 |
| `avatar-fire.js` | X 列表 UserCell 头像下类别关键词标签 |
| `src/brand/surfaces.css` → `tapepost.css` | 标签样式与列表行留白 |
| `manifest.json` / `scripts/files.json` | 新文件注入与 68 文件清单 |
| `tests/member-tags.test.cjs`（新增）、`tests/avatar-fire.test.cjs` | 新增 1.5.76 测试 |
| `test-hot.js` / `test-context.js` / `test-video-download.js` / `test-bluev.js` / `test-follow.js` / `test-tapeup-removed.js` | 版本、上架说明与 68 文件断言 |
| `README.md` / `DEVELOPMENT.md` / `store/listing.json` / 三份隐私政策 / Obsidian 教程 | 1.5.76 说明与版本同步 |

## 边界变化

- 9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、后台 7 个 listener 均不变。
- 新增 1 个运行时文件 `member-tags.js`：商店包 **67 → 68 文件**；第三段 content_scripts 多注入 1 个本机脚本。
- 新增本机存储键 **`tpMemberTagsV1`**：只保存用户手动改过的类别与关键词（不存凭证、不上传）。
- 不新增网络请求、外发或第三方接收方；发布与回复仍由用户手动完成。

## 测试结果

- `npm test`：34/34 通过（含 `npm run check`）
- `tests/avatar-fire.test.cjs`：6/6 通过（新增 1.5.76 用例）
- `tests/member-tags.test.cjs`：4/4 通过
- `test-hot.js`：263/263 通过
- `test-context.js`：361 通过 / 0 失败
- `test-video-download.js`：213/213 通过
- `test-bluev.js`：69/69 通过
- `test-growth.js`：273 通过 / 0 失败
- `test-follow.js`：418/418 通过
- `test-tapeup-removed.js`：55/55 通过
- `test-wallet-vote-assets.js`：219 通过 / 0 失败

## 商店包

- `store/TapePost_1.5.76_store.zip`：68 文件（较 1.5.75 新增 `member-tags.js`），702,656 字节，sha256 `4b505db90116c05060df2a727c973a07c1a51ac716394b58a5570e43199c3daf`
- 本地交付：`~/Downloads/TapePost_1.5.76/`（zip / unpacked / listing.json / DELIVERY）与 `~/Downloads/TapePost_1.5.76_store.zip`

## 真机确认

1. `chrome://extensions` 重新加载 TapePost。
2. 打开弹窗底部「BEM 帽子 · TapeOut 成员管理」：70 位成员显示为头像卡片，头像下方有类别胶囊与关键词标签；顶部类别筛选（全部 70 / TapeOut 生态 9 / 社区建设者 21 / AI / Agent 2 / 项目 / 协议 1 / Web3 / 加密 9 / 社区成员 28）可点击筛选，搜索框输入「TapeOut」「AI」「BTC」可筛出对应成员。
3. 点任意卡片「改标注」：可改类别、修改关键词（空格或逗号分隔）并保存，或点「恢复自动」；刷新页面后手动标注仍在（仅本机 `tpMemberTagsV1`）。
4. 到 x.com 打开关注 / 粉丝列表或搜索页的 People 列表（UserCell）：名单成员头像下方、粉丝胶囊之下出现 `类别｜关键词` 标签（不同类别圆点颜色不同）；鼠标悬浮弹出的资料卡与普通信息流帖子不显示该标签。
5. 弹窗底部显示 `v1.5.76`；权限仍 9 项、固定主机 34 条、content_scripts 3 段、后台 listener 7 个。
