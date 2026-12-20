# TapeOut 涨粉神器 1.5.54 · 交付说明与测试报告

**主题**：借鉴 Refreshing「AI Reply」的预设思路，AI 评论新增 **7 种单风格预设**（默认「多风格混搭」提示词不变）；同时本包为 1.5.53（源码分层重构 + X 侧栏运营看板）之后的第一个交付包，包含 1.5.53 的全部累积改动。

## 一、这一版解决什么

- 反馈：`请参考 Refreshing — AI Reply 的实现方式，特别是它的 AI reply，借鉴过来`。
- 拆包 Refreshing v8.6 后提炼到的关键设计：**单风格预设**（简洁 / 详细 / 友好 / 专业 / 幽默 / 观点 / 提问）+ 默认 quick，配合候选面板让用户「先挑风格、再看多条候选」，而不是一条条改写。
- 本版在 TapePost 的 AI 评论候选面板上落成：
  1. 新增 7 种单风格 + 1 个默认「多风格混搭」（与 1.5.53 的提示词逐字节一致，老用户无感）。
  2. 弹窗 AI 设置新增「评论风格」下拉；候选面板顶部新增「回复风格」下拉，**切换即保存并重新生成**。
  3. 四条生成链路全部生效：API 模式、V2 富上下文、站内直连 / 页面模式（只追加一句短风格要求，避免 Grok 拒答）、自定义提示词（追加风格块）。

## 二、改动内容

| 位置 | 改动 |
|---|---|
| `src/core/` / `grok.js` | 新增 `COMMENT_STYLE_OPTIONS` / `commentStyleBlock` / `commentStyleRule` / `commentStyleNow` / `commentStyleLabel` 等风格定义与拼装函数；`buildCommentPrompt` / V2 / 站内直连 / 自定义提示词按 `settings.commentStyle` 切换风格块；`auto` 走原提示词不变 |
| `src/content/comment-picker.js` | 候选面板顶部新增「回复风格」下拉（`wbx-c-style`），切换即写 `chrome.storage.sync.commentStyle` 并调用 `onAiComment` 重新生成 |
| `src/popup/settings.js` / `popup.html` | AI 设置新增「评论风格」下拉与保存/读取；「预览实际发送内容」按当前风格构造提示词 |
| `src/content/styles.js` | 下拉样式（浅/深色跟随现有变量） |
| 1.5.53 累积 | 源码分层（`src/` + `scripts/build.cjs`，47 模块 / 5 入口 / 59 运行时文件）；X 侧栏运营看板（当日发帖/评论进度、互粉人数、热点收录，按 X 用户名本机隔离，弹窗可关） |
| 测试 | 新增 `test-comment-style.js`（59 条，7 预设 / 归一化 / 四条链路 / 弹窗与面板静态断言）；`test-ai-comments.js` 同步 1.5.54 断言；`test-comment-write.js` 沙箱补风格桩（68/68） |
| 版本与文档 | manifest / 各页面版本徽标 / README（新增 1.5.54 changelog）/ `store/listing.json`（1.5.54 详细描述与各合规字段）/ 三份隐私政策 / `DEVELOPMENT.md` / Obsidian 教程（新增「十二·二十 1.5.53」「十二·二一 1.5.54」）/ 各测试版本断言同步 |
| 边界不变 | 9 项 permissions / 34 条固定主机 / 3 段 content_scripts / 后台 7 个 listener / 59 文件商店包全部不变；只在本机拼提示词，不新增请求、权限或外发数据 |

## 三、合规边界

- 风格选择只存浏览器同步设置 `commentStyle`，不新增权限、域名、接收方或外发数据种类。
- 提示词在本机拼装；AI 请求的接收方与 1.5.53 相同（xAI / DeepSeek / X 站内 Grok / 用户自填网关）。
- 发布与回复仍由用户手动点击完成；不代发、不自动点发送。

## 四、验证结果

- `npm run build`：47 modules, 5 entries, 59 runtime files。
- `npm test`（新测试套件）：**13 / 13** 通过。
- `test-comment-style.js` **59 / 59**、`test-ai-comments.js` **46 / 46**、`test-bluev.js` **46 / 46**、`test-comment-write.js` **68 / 68**。
- `test-context.js` **361 / 361**、`test-hot.js` **195 / 195**、`test-video-download.js` **213 / 213**、`test-follow.js` **411 / 411**、`test-tapeup-removed.js` **61 / 61**、`test-growth.js` **256 / 256**。
- `test-comment-write.js` 初跑报 `commentStyleNow is not defined`：旧沙箱只截取 `showCommentPicker` 函数体，未带 1.5.54 新增的风格常量；补桩后 **68 / 68**。
- `scripts/regression.cjs`：`test-harness.js` 仍为 **482 / 532**（50 条为既有基线失败：1.4.x 旧版本号断言、视频工作台流程等，本版未改该链路；改动前后数量一致）。
- 商店包 `store/TapePost_1.5.54_store.zip`：**59 文件 / 631,619 字节** / sha256 `2be7b4207b4ea43a786cfa6a1257a9a14a006e6e269954a04c2fd17cdd7e9754`，manifest 版本 1.5.54，包内文件与工作区逐字节一致，包内 `manifest.json` 版本校验通过。

## 五、交付物

- `store/TapePost_1.5.54_store.zip` — 59 文件 / 631,619 字节
- `~/Downloads/TapePost_1.5.54/` — zip、`unpacked/`（59 文件，可直接「加载已解压的扩展程序」）、`listing.json`、本报告
- 历史交付包 1.5.1~1.5.52 全部保留未覆盖

## 六、真机生效步骤

1. `chrome://extensions` → 重新加载扩展（或加载 `unpacked/`），确认版本显示 **1.5.54**。
2. 刷新 X，点开任一推文回复框 → 点紫色「AI 评论」（或蓝色「AI 评论」按钮）→ 候选面板顶部出现「回复风格」下拉。
3. 选「幽默轻松」→ 面板自动关闭并重新生成，新候选按该风格给出；再切「专业洞察」同理；切回「多风格混搭」即恢复原行为。
4. 也可在弹窗 → AI 设置 → 「评论风格」里预先选好，点「预览实际发送内容」核对提示词里带上了所选风格。
5. 候选仍可一键复制到剪贴板，发布与回复由你手动完成；宽屏 X 首页右栏的运营看板（1.5.53）照常显示，可在弹窗顶部关闭。

未执行 `git commit/push`、未上传 Chrome Web Store、未重部署线上隐私政策与账本。
