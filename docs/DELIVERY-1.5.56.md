# TapeOut 涨粉神器 1.5.56 · 交付说明与测试报告

**主题**：AI 评论候选面板重排 —— 候选内容放在最上面，设置与选择统一收在下面，方便看完候选直接点选。

## 一、改动内容

| 位置 | 改动 |
|---|---|
| `src/content/comment-picker.js` | 标题栏（`wbx-c-head`）之后先追加候选列表（`wbx-c-grid`，每条候选独占一行）；供应商徽标 / 回复风格下拉 / 候选条数下拉（`wbx-c-tools`）、提示（`wbx-c-tip`）、网页模式诊断（`wbx-c-diag`）、V2 上下文 / 模式切换 / 耗时（`wbx-c-v2`）统一收进 `bottom` 数组，在候选之后追加；底部按钮行（重新生成 / 换一批 / 关闭）与手动兜底仍在最底 |
| `src/content/comment-picker.js` | 提示文案改为「下方『回复风格』可随时切换」 |
| `src/content/styles.js` | `.wbx-c-tools` 分隔线由 `border-bottom` 改为 `border-top`（现在紧贴候选下方） |
| 版本 | manifest / 各页面徽标 / 版本兜底（content.js、context.js、growth.js、hot.js、video-dl.js）/ README / DEVELOPMENT / `store/listing.json` / 三份隐私政策 / Obsidian 教程（新增「十二·二三 1.5.56」）同步到 1.5.56 |
| 测试 | `test-ai-comments.js` 新增「候选紧跟标题排第一、风格/条数/提示在候选下方」顺序断言（50/50）；版本相关断言同步 1.5.56 |

## 二、面板新顺序（从上到下）

1. 标题栏（供应商 + 条数 + ×）
2. **候选列表**（每条一行：候选 n｜正文｜写入回复框｜复制）
3. 回复风格 / 候选条数 / 提示
4. 诊断与 V2 信息（若开启）
5. 重新生成 / 换一批 / 关闭
6. 手动兜底（复制提示词 / 读取回答，仅网页模式）

## 三、边界不变

- 纯本机 DOM 顺序与 CSS 改动：**不新增请求、权限、域名、接收方或外发数据**。
- `permissions` 仍 9 项，固定 `host_permissions` 仍 34 条，`content_scripts` 仍 3 段，后台仍 7 个 listener，商店包仍 59 文件。
- 候选复制到剪贴板，发布与回复仍由用户手动完成。

## 四、测试

| 套件 | 结果 |
|---|---|
| `npm test`（新套件） | 13 / 13 |
| `test-ai-comments.js` | 50 / 50 |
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

1. `chrome://extensions` 重新加载 `unpacked/`，确认版本显示 **1.5.56**。
2. 刷新 X → 点开回复框 → 点「AI 评论」：标题下方直接是候选列表，每条一行。
3. 回复风格 / 候选条数在候选下方；切换仍会保存并重新生成。
4. 「重新生成 / 换一批 / 关闭」在最底；点「写入回复框」正常。
5. 固定权限仍 9 项 / 34 条，后台仍 7 个 listener。
