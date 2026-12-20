# TapeOut 涨粉神器 1.5.55 · 交付说明与测试报告

**主题**：去掉橙色「T」推广按钮；点「蓝V」生成的每条回复统一以「蓝V新人，」开头；AI 评论候选面板移到回复输入框正下方、每条候选独占一行；注入到 X 页面的浮层标题去掉 TapePost 品牌字样。

## 一、这一版解决什么

- 反馈 1：`请把 T 去掉吧，那个功能不用了`。
- 反馈 2：`点击蓝v，回复内容前面都统一加上"蓝V新人，"`。
- 反馈 3：`考虑下弹窗在输入框的下面，然后每条回复一行这样让他选择，这样便利点`。
- 反馈 4：`TapePost 去掉`（指注入到 X 页面上的浮层标题前缀）。

## 二、改动内容

| 位置 | 改动 |
|---|---|
| `src/content/reply-actions.js` | 只注入「AI 评论」与「蓝V」两个按钮；不再注入 T / 版本标签，升级前残留的 `.wbx-promo-bar` 自动清理 |
| `src/content/promo.js` | 已删除并从 `scripts/entries.json` 移除；`reply-composer.js` 移除 T 专用随机换句函数 |
| `src/content/settings.js` / `src/popup/settings.js` / `popup.html` | 移除 `promoQuickButtons` / `promoCopyOnly` / `one-time migrateCopyOnly151` 与弹窗里的 T 开关；推广设置只保留「AI 候选末尾随机附一句」 |
| `bluev.js` | 新增 `PREFIX = '蓝V新人，'` / `withPrefix()`，`pool()` 输出统一带前缀（内置 120 句与自定义话术都加；自定义已自带前缀不重复加）；`LINES` 原始语料保持干净，`contains()` 带不带前缀都认 |
| `src/content/comment-picker.js` | 新增 `commentPanelAnchor()` / `placeCommentPanel()`：按回复输入框（`btn.__wbxInput`）的 rect 把候选面板贴在输入框正下方，宽度对齐输入框，滚动 / 缩放实时重算，下方空间不够自动限高滚动，算不到位置回退右下角 |
| `src/content/styles.js` | 候选面取消 `!important` 的 left/top 锁定（让内联定位生效）；`.wbx-c-grid` 改纵向单列、`.wbx-c-item` 改横排一行（候选 n｜正文 flex:1｜写入回复框｜复制）；删除 T / 版本标签样式，蓝V 按钮改贴 AI 按钮左侧（`right:76px`） |
| `src/brand/surfaces.css` | 注入浮层标题（候选面板、等待浮层、通知、看板等）不再显示 TapePost 品牌字样；清理 promo-bar / wbx-ver 相关选择器 |
| `src/popup/panels.js` / `popup.html` | 推广 / 蓝V说明文案同步（无 T 按钮、蓝V统一前缀） |
| 测试 | `test-ai-comments.js` 更新为单列 + 输入框下方定位 + T 下线 + 无 TapePost 字样（49/49）；`test-bluev.js` 更新 T 下线与蓝V前缀断言（48/48）；版本兜底断言同步 1.5.55 |
| 文档 | manifest / 各页面版本徽标 / `README.md` / `DEVELOPMENT.md` / `store/listing.json` / 三份隐私政策 / Obsidian 教程（新增「十二·二二 1.5.55」）同步 |

## 三、边界不变

- 全是本机 DOM / CSS / 提示词拼装改动：**不新增请求、权限、域名、接收方或外发数据**。
- `permissions` 仍 9 项，固定 `host_permissions` 仍 34 条，`content_scripts` 仍 3 段，后台仍 7 个 listener，商店包仍 59 文件。
- 蓝V前缀只是本机拼字符串，不上传；发布与回复仍由用户手动完成。

## 四、测试

| 套件 | 结果 |
|---|---|
| `npm test`（新套件） | 13 / 13 |
| `test-ai-comments.js` | 49 / 49 |
| `test-bluev.js` | 48 / 48 |
| `test-comment-style.js` | 59 / 59 |
| `test-comment-write.js` | 68 / 68 |
| `test-context.js` | 361 / 361 |
| `test-hot.js` | 195 / 195 |
| `test-video-download.js` | 213 / 213 |
| `test-follow.js` | 411 / 411 |
| `test-tapeup-removed.js` | 61 / 61 |
| `test-growth.js` | 256 / 256 |
| `test-deepseek.js` | 30 / 30 |

## 五、真机核对清单

1. `chrome://extensions` 重新加载 `unpacked/`，确认版本显示 **1.5.55**。
2. 刷新 X → 点开回复框：右侧只剩「蓝V」「AI 评论」两个按钮，不再有橙色 T 与 TapePost 版本标签；旧注入残留自动消失。
3. 点「AI 评论」：候选面板出现在回复输入框正下方、宽度对齐输入框；每条候选独占一行，点「写入回复框」可用。
4. 点「蓝V」：写入 / 复制的回复以「蓝V新人，」开头；再点换一句仍带前缀；右键移除；Shift 点击只复制也带前缀。
5. 候选面板、等待浮层、通知标题前不再出现 TapePost 字样。
6. 弹窗推广设置无 T 开关；AI 评论风格下拉仍可用。
7. 固定权限仍 9 项 / 34 条，后台仍 7 个 listener，发布与回复仍由用户手动完成。
