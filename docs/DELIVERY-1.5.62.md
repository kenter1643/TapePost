# TapePost 1.5.62 交付说明（2026-12-20）

## 这次解决什么

**扩展重新加载 / 更新后，旧 x.com 页面反复报 `Uncaught Error: Extension context invalidated`**（截图定位：`creator.js:168` 的 `chrome.runtime.sendMessage({type:'CREATOR_ACTIVE', account:owner}).catch(...)`）。

- **根因**：在 `chrome://extensions` 重新加载或扩展自动更新后，已打开页面里的旧内容脚本上下文已失效；此时 `chrome.runtime.sendMessage` / `chrome.storage.*` 会**同步抛错**（不是返回 rejected Promise），旧代码只写了 `.catch()`，抓不到同步异常，于是未捕获错误直接冒到扩展错误面板并反复出现。
- **修复**：
  - `src/creator/session.js`：新增 `noteStale()` / `safe()`，统一包裹 `TapeCreator` 适配器的 `runtime.sendMessage / getManifest / getURL / onMessage`、`storage.local.get/set`、`storage.onChanged`、`tabs.*`、`listen()` 与 `remember()` 的 `CREATOR_ACTIVE` 上报；识别到 `Extension context invalidated` 后置 `dead`，`sync()/activate()` 提前返回，**停止后续 chrome.* 调用**，不再每 100ms 重试抛错；面板页读取 `tpActive` 也走 `safe()`。
  - `src/creator/board.js`：`readSettings()` 的 `chrome.storage.sync.get`、`chrome.storage.onChanged.addListener/removeListener` 加 try/catch。
  - `src/content/clipboard.js`：自动下载备份的 `DOWNLOAD` 通知补同步 try/catch，并兼容非 Promise 返回值。

## 改动的文件

| 文件 | 改动 |
| --- | --- |
| `src/creator/session.js` | `noteStale()/safe()` + 所有 chrome.* 适配调用与 `remember()` 加同步 try/catch；失效后 `dead` 停止调用与 sync/activate |
| `src/creator/board.js` | `readSettings()`、storage 监听注册 / 移除加 try/catch |
| `src/content/clipboard.js` | `DOWNLOAD` sendMessage 加 try/catch，promise 存在才 `.catch` |
| `creator.js`、`content.js` | 由 `npm run build` 重新生成（含上述改动） |
| `manifest.json` 等 7 个 HTML、`content.js`/`popup.js`/静态页脚本、`src/content/connection.js`、`src/popup/prices.js` | 版本号 1.5.61 → 1.5.62 |
| `README.md`、`DEVELOPMENT.md`、`store/listing.json`、三份隐私政策、Obsidian 教程 | 新增 1.5.62 说明（教程章节：十二·二九） |
| `test-hot.js`、`test-follow.js`、`test-video-download.js`、`test-bluev.js`、`test-context.js`、`tests/creator.test.cjs` | 版本断言升 1.5.62；prompt/文档断言同步；新增上下文失效回归测试（2 条） |

## 边界不变

- 权限仍 **9 项**，固定主机仍 **34 条**，`content_scripts` 仍 **3 段**，后台仍 **7 个 listener**，商店包仍 **59 文件**。
- 只改本机错误兜底：不新增请求、不读凭证、不新增外发数据或第三方接收方；发布与回复仍由用户手动完成。

## 测试

- `npm test`：15/15
- `test-hot.js` 213/213、`test-follow.js` 422/422（含 zip 内 59 文件与工作区逐字节一致）、`test-video-download.js` 213/213、`test-context.js` 361/361、`test-ai-comments.js` 50/50、`test-bluev.js` 48/48、`test-comment-style.js` 59/59、`test-comment-write.js` 68/68、`test-tapeup-removed.js` 61/61、`test-growth.js` 256/256、`test-bg-reconnect.js` 27/27、`test-deepseek.js` 30/30。

## 真机核对（重新加载 1.5.62 后）

1. 在 `chrome://extensions` 重新加载 / 更新扩展后，**先不要刷新**已打开的 x.com 页面，等 10 秒以上再打开扩展错误面板点右上角刷新——不应再出现 `Uncaught Error: Extension context invalidated`（creator.js 等）。
2. 刷新 x.com 后，右侧账号看板、帖子「浏览」徽标与 X 页面拓宽照常；面板页（growth/follow/hot）同理。
3. 如果此前错误面板里已有旧错误，点「Clear all」清空后再观察是否新增。

## 交付物

- 商店包：`store/TapePost_1.5.62_store.zip`
  - 59 文件，646,333 字节
  - sha256 `717367b9e6b87e5a1638ad62bc0eaa6e4e82ce27f4addeaafd5606e3ae9f640f`
- `/Users/kentermacbook/Downloads/TapePost_1.5.62/`：zip、`unpacked/`（59 个运行时文件）、`listing.json`、`DELIVERY-1.5.62.md`
