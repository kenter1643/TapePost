# TapePost 1.5.67 交付说明（2026-12-21）

## 本次改什么：打开评论弹窗自动复制一句蓝V回复；不满意双击「蓝V」换一句

### 目标体验

点开 X 的回复弹窗（评论弹窗）后，右侧回复区的「蓝V」回复内容默认就复制好了——**不用先点蓝V，直接在回复框按 ⌘V / Ctrl+V 粘贴即可**。内容不满意时，**双击「蓝V」**换一句（新句同步替换回复框里刚粘贴的旧句，并重新复制到剪贴板）。

### 实现（只改本机内容脚本 `src/content/bluev.js` → 构建进 `content.js`）

1. **自动复制**
   - `injectBluevBar()` 注入 / 更新蓝V栏后调用 `maybeAutoCopyBluev(c, bar)`：当回复框在 X 回复弹窗内（识别 `[role="dialog"]`、`[aria-modal="true"]`、`[data-testid="modalDialog"]`，以及 `/compose/post` 页面），或用户刚点击过 X 的回复按钮、按过 `R` 快捷键（`bluevArmAuto()`，5 秒内有效），用 `nextBluevLine('', '')` 取一句带「蓝V新人，」前缀的合规语料，经 `copyBluevAuto()` 写入系统剪贴板。
   - **只复制，不往回复框写文字，也不自动发送**。提示：`已自动复制蓝V回复，直接按 ⌘V / Ctrl+V 粘贴；不满意双击「蓝V」换一句。` 自动复制失败时退回手动复制提示。
   - **不抢剪贴板**：普通打开页面（如帖子详情页自带的内联回复框）不会自动复制；同一个弹窗 DOM 节点只自动复制一次，配合 1 秒全局冷却，X 重渲染 / 轮询扫描不会反复覆盖剪贴板；设置里关掉蓝V按钮则不触发。

2. **双击「蓝V」换句**
   - click 处理器新增 `Number(e.detail) > 1` 直接忽略（仍 `preventDefault` / `stopPropagation`）：双击的第一下已完成「换下一句 + 复制（已粘贴旧蓝V句则替换 / 空框则写入）」，第二下被忽略，**双击只换一次**，不会连换两句。
   - 换句沿用原有 `applyQuickBluev()`：写入经 `rewriteReplyOnce()` + 写后校验 + 异常恢复原文；富文本 / 无输入框时降级为仅复制。Shift 点击只复制、右键移除、`已复制，可按 ⌘V / Ctrl+V 粘贴` 文案与单句池保护均保持原样。
   - 按钮 title 更新为 `打开回复弹窗会自动复制一句蓝V回复，直接粘贴即可；双击换一句，Shift 点击只复制，右键移除`。

### 边界不变

只改本机内容脚本，只读取本地蓝V语料并写系统剪贴板；不新增请求、权限（仍 9 项 / 34 条固定 host_permissions）、content_scripts（仍 3 段）、后台 listener（仍 7 个）或第三方接收方；不保存正文、不读凭证、不自动发送，发布与回复仍由用户手动完成；商店包仍 59 文件（无新增文件）。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `src/content/bluev.js`（构建进 `content.js`） | 新增 `bluevArmAuto()`（捕获回复按钮点击 / R 键）、`bluevDialogOf()`、`copyBluevAuto()`、`maybeAutoCopyBluev()`；click 处理器忽略 `detail > 1`；`injectBluevBar()` 末尾调用 `maybeAutoCopyBluev(c, bar)`；更新按钮 title |
| `test-bluev.js` | 新增 1.5.67 断言：弹窗打开自动复制 1 句（带前缀、不写回复框、提示文案）、同一弹窗不重复复制、粘贴后双击第一下换句并替换 / 第二下忽略、普通内联框不自动复制且单击照旧、点击回复按钮后内联框也自动复制 |
| `manifest.json`、7 个 HTML（popup / context / growth / hot / follow / panel / video-dl）、`context.js`、`growth.js`、`hot.js`、`video-dl.js`、`src/content/connection.js`、`src/popup/prices.js`（构建为 `popup.js`） | 版本号 1.5.66 → 1.5.67 |
| `README.md`、`DEVELOPMENT.md`、`store/listing.json`、三份隐私政策（`docs/privacy.html`、`store/privacy-site/index.html`、`../vote-ledger/privacy.html`）、Obsidian 教程 | 新增 1.5.67 说明（教程章节：十二·三十四） |
| `test-hot.js`、`test-video-download.js`、`test-context.js`、`test-bluev.js` | 版本断言升 1.5.67；上架资料 / 教程章节断言按本版更新 |

## 测试结果

- `npm test`：16/16
- `node test-bluev.js`：61 通过 / 0 失败（含新增 1.5.67 自动复制 + 双击换句断言）
- `node test-growth.js`：263 通过 / 0 失败
- `node test-hot.js`：221/221
- `node test-follow.js`：418/418
- `node test-context.js`：361/361
- `node test-video-download.js`：213/213
- `node test-tapeup-removed.js`：55/55；`test-ai-comments.js`：50/50；`test-comment-style.js`：59/0；`test-comment-write.js`：68/68；`test-wallet-vote-assets.js`：219/0；`test-bg-reconnect.js`：27/27
- 已知：`test-harness.js` 452/532（与干净 HEAD 基线完全一致，属既有的视频下载 / 旧 1.4.x 按钮历史断言，不是本版回归）

## 真机核对（重新加载 1.5.67 后）

1. `chrome://extensions` → TapePost 重新加载；回到已打开的 x.com 页面按 **⌘⇧R** 强制刷新（只重载扩展不刷新页面，旧页面仍跑旧脚本）。
2. 弹窗底部应显示 **v1.5.67**。
3. 点任一条推文下的回复图标，打开评论弹窗（此时右侧回复区出现「蓝V」「AI 评论」按钮）。
4. **什么都不点**，直接在回复框按 ⌘V / Ctrl+V：应粘贴出一句带「蓝V新人，…」前缀的蓝V回复；同时出现 toast「已自动复制蓝V回复，直接按 ⌘V / Ctrl+V 粘贴；不满意双击「蓝V」换一句。」
5. 若不满意，**双击「蓝V」**：回复框里刚粘贴的那句应换成另一句（带前缀），剪贴板同步为新句；双击只换一次。
6. 打开普通页面 / 刷新帖子详情页时不会自动复制；同一弹窗内反复扫描也不会重复覆盖剪贴板。

## 交付物

- 商店包：`store/TapePost_1.5.67_store.zip`（59 文件，652,524 字节，sha256 `a332b3db6df735fbd608613e4d7e53a6fb4dd1aa19c63f2774e1fb0c732d9798`）
- 本机交付目录：`/Users/kentermacbook/Downloads/TapePost_1.5.67/`（含 `TapePost_1.5.67_store.zip`、`unpacked/`、`listing.json`、`DELIVERY-1.5.67.md`）
- 另拷贝：`/Users/kentermacbook/Downloads/TapePost_1.5.67_store.zip`
- GitHub Release：`v1.5.67`（tag `v1.5.67`，附件同商店包 + 本说明 + `listing.json`）
