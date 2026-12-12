# TapeOut 涨粉神器 1.5.49 · 交付说明与测试报告

**主题**：① 修复 X 改版后评论区「AI 评论 / T」按钮整组消失；② 评论/回复区新增「蓝V新人合规回复术语」随机话料（含「蓝V」按钮 + 设置页自定义/预览）。

## 一、真机问题与根因

- 反馈：X 页面修改后，回复框右侧按钮显示不出来。
- 根因：`sites.js` 只认旧的 `aria-label="Post text"` / `tweetTextarea_0` / `Replying to` 线索；X 改版换了标识（如 `composer*` / `tweetTextarea_N` / 新多语言 placeholder），`findReplyComposers()` 严格判定一个都命不中，整组按钮不挂。
- 同时按需求为「刚认证的蓝V新人」准备一组本地合规回复术语，随机抽取，点一下带入回复框。

## 二、改动内容

| 位置 | 改动 |
|---|---|
| `sites.js` | X.reply 的 `inputSelectors` 扩展（`tweetTextarea*` / `composer*` / `aria-label*[reply/回复]` / `data-placeholder` / 兜底 textbox）；`sendSelectors` 加 `^tweetButton`；`replyHints` 加 `Replying` / `Reply to` / 中文多语言；`postHints` 加 `What's happening?!`；新增 `sendTexts`（Reply / 回复 / 发布 / 回覆 / 发送） |
| `content.js` | 新增 `replySendTexts()` / `replyButtonMatches()`，重写 `hasReplySendButton()`（按钮文字 + `aria-label` + `tweetButton*`）；`isReplyInput()` 增加主框强特征排除（`isMainById`）与 `relaxed` 参数；`findReplyComposers()` 改两轮（严格 → 无结果再放宽一层）；`WBX_UI_WORDS` 加 `蓝V`，`textOfNode` 按钮清理加 `.wbx-bluev-btn`，`isOurs` 正则加 `bluev` |
| `bluev.js`（新增） | 本地静态合规语料层 `TapeBlueV`：四类（感谢/欢迎/提示/新号）共 20 句；`parseCustom` / `pool` / `pick`（可排除上一句、可注入 rng）/ `contains`；内置语料无链接、无收益承诺、无导流、无诱导互动 |
| `content.js` | 新增 `wbx-bluev-bar` / `wbx-bluev-btn`（蓝色「蓝V」，排在 T 左侧 `right:166px`）；`applyQuickBluev()` 复用 `rewriteReplyOnce` 一次全量替换 + 写后校验 + 异常恢复原文 + 复制兜底；左键随机带入、再点换一句、右键去掉；`injectIntoReplyComposers()` 统一只保留一组按钮 |
| `popup.html` / `popup.js` | 引入 `bluev.js`；新增「🅥 蓝V新人合规回复术语」设置区（开关 / 随机预览 / 自定义每行一句 / 清空）；设置读写 `bluevQuickButtons` / `bluevCustom`；storage.onChanged 即时生效 |
| `manifest.json` | 第一段 content_scripts 加静态 `bluev.js`（在 content.js 之前）；版本 1.5.49 |
| 文档/合规 | README、`store/listing.json`、三份隐私政策、`docs/index.html`、Obsidian 教程、各测试版本断言同步；披露「仅新增一段静态脚本，固定 9 项 / 34 条权限一条未加」 |

## 三、合规边界

- 只在本机：话术抽取、写回、自定义保存都在本机 `chrome.storage.sync`，不联网、不发请求。
- 不读 Cookie / 授权头 / 登录凭证；不改页面 DOM 结构（只在编辑区挂自己的按钮）。
- 主发推框明确排除，按钮只跟随当前正在编辑的回复框。
- 写入异常立即恢复原文并复制兜底，绝不留下半截状态。
- 发布与回复始终由用户手动完成；内置话术不做价格/收益承诺、不导流、不诱导互动。
- 权限不变量：permissions 9 项、host_permissions 34 条、content_scripts 3 段、后台 7 个 listener 全部未变。

## 四、验证结果（打包后）

- `test-bluev.js` **31/31**：语料合规（无链接/收益/导流/诱导）、四类各 5 句、无重复、长度上限、自定义覆盖、rng 可注入；X 旧版 / 新版 / 内联 / 中文发送 / 主框排除五种 DOM 桩判定；接线与权限不变量。
- `test-ai-comments.js` 46/46、`test-comment-write.js` 68/68、`test-deepseek.js` 30/30、`test-bg-reconnect.js` 27/27、`test-context.js` 361/361、`test-video-download.js` 213/213、`test-follow.js` 405/405、`test-growth.js` 256/256、`test-wallet-vote-assets.js` 219/219、`test-video-entry.js` 18/18、`test-video-watermark.js` 49/49、`test-video-caption.js` 58/58、`test-tapeup-removed.js` 55/55。
- `test-hot.js` 180/185 —— 5 条为 `background.js` 今日热点模块的既有基线失败（HOT_INGEST / HOT_LIST / HOT_REWRITE 等；本版未改动该模块，重跑两次结果一致）。
- `test-vdl-hover-e2e.js` 跳过：本机 daemon（127.0.0.1:7799）未运行。
- 全 JS `node --check` 通过；商店包 **57 文件** / 610,163 字节 / sha256 `16c07285d39a550504a7cde0205b65667159b8a4695f8c93904991ba2146f167`，manifest 版本 1.5.49，daemon / 测试脚本 / docs 均未进包。

## 五、交付物

- `store/TapePost_1.5.49_store.zip` — 57 文件 / 610,163 字节
- `~/Downloads/TapePost_1.5.49/` — zip、`listing.json`、`unpacked/`（57 文件）、`daemon/`、`test-bluev.js`、本报告
- 历史交付包 1.5.1~1.5.48 全部保留未覆盖

## 六、真机生效步骤

1. `chrome://extensions` → 找到扩展 → 点「重新加载」，确认显示 1.5.49。
2. 刷新 X 页面 → 点开任一推文的「回复」→ 编辑区上方外侧应出现三个按钮：紫色「AI 评论」、橙色「T」、蓝色「蓝V」。
3. 点「蓝V」→ 随机带入一句合规话术；再点换一句；右键去掉。你写的正文不会被改动。
4. 想换话术：弹窗 →「🅥 蓝V新人合规回复术语」→ 开关 / 自定义（每行一句）/ 随机预览 → 保存 → 刷新 X 页面。
5. 若按钮仍不出现：弹窗最下方「X 回复框选择器」填入当前页面实际选择器（开发者工具里看编辑区 `div[role="textbox"][contenteditable="true"]`），保存后刷新 X 页面。

未执行 `git commit/push`、未上传 Chrome Web Store、未重部署线上隐私政策与账本。
