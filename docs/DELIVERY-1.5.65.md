# TapePost 1.5.65 交付说明（2026-12-20）

## 本次改什么（两件事合并到 1.5.65）

### 1）彻底兜住 `Uncaught Error: Extension context invalidated`（截图 creator.js:168）

- **定位**：截图第 168 行在当前 1.5.62+ 源码里是 `if (session) factories.forEach(start);`，而 `start()` 内部有 `try/catch`，正常路径不可能从这一行抛出未捕获错误。旧版（1.5.61 及更早）第 168 行正是没有包裹的 `chrome.runtime.sendMessage({type:'CREATOR_ACTIVE',…}).catch(…)`——在扩展重载后，已打开的 X 页面仍运行旧脚本，或错误面板保留了重载前的旧错误记录（Chrome 会按新文件第 168 行重新展示源码上下文），看起来像新错误。
- **加固**（`src/creator/session.js`）：
  1. `start()` 捕获到上下文失效错误时直接置 `dead` 并静默返回，后续所有 `chrome.*` 调用跳过；
  2. `runtime.onMessage` 回调包 `try/catch`；
  3. 非面板页注册 `window` 的 `error` / `unhandledrejection` 捕获监听，只拦截「Extension context invalidated」这一类失效错误（`preventDefault` + 停止继续冒泡），其它错误照常暴露。
- **必须的操作**：重载扩展 → 错误面板点 **Clear all** 清旧记录 → 到已打开的 x.com 页面按 **⌘⇧R** 强制刷新（只重载扩展不会刷新旧页面，旧页面会继续跑旧脚本）。

### 2）浏览量色带改为「浅灰 → 光亮鲜红」

- `src/content/x-enhance.js` 的 `WBX_RAMP` 改为 9 个停靠点：浅灰 → 冷灰 → 灰粉 → 粉红 → 珊瑚红 → 鲜红，终点 `rgb(225,29,46)`；200 步采样亮度严格单调递减（0 反弹），文字按对比度自动选深墨色或白色。

| 浏览量 | 深度 | 底色 | 文字 |
| --- | --- | --- | --- |
| 1,000 | 17% | rgb(218,214,217) 浅灰 | 深墨色 |
| 3,000 | 33% | rgb(229,185,186) 灰粉 | 深墨色 |
| 10,000 | 50% | rgb(246,141,145) 粉红 | 深墨色 |
| 30,000 | 66% | rgb(251,92,102) 珊瑚红 | 深墨色 |
| 100,000 | 83% | rgb(242,46,61) 鲜红 | 深墨色 |
| 300,000 | 99% | rgb(226,29,46) 光亮鲜红 | 白色 |

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `src/creator/session.js`（构建为 `creator.js`） | `start()` 失效即 `dead`、`onMessage` 包 try/catch、全局 error / unhandledrejection 拦截 |
| `src/content/x-enhance.js`（构建为 `content.js`） | `WBX_RAMP` 改为浅灰→光亮鲜红 9 停靠点 |
| `src/brand/surfaces.css`（构建为 `tapepost.css`） | 注释同步 |
| `tests/creator.test.cjs` | 新增 1.5.65 回归测试（工厂失效停用 + 全局拦截只拦失效错误） |
| `manifest.json` 等 7 个 HTML、静态页脚本、`src/content/connection.js`、`src/popup/prices.js` | 版本号 1.5.64 → 1.5.65 |
| `README.md`、`DEVELOPMENT.md`、`store/listing.json`、三份隐私政策、Obsidian 教程 | 新增 1.5.65 说明（教程章节：十二·三十二） |
| `test-hot.js`、`test-follow.js`、`test-video-download.js`、`test-bluev.js`、`test-context.js` | 版本断言升 1.5.65；test-follow 更新色带端点与失效兜底断言 |

边界不变：9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、后台 7 个 listener、商店包 59 文件；不新增请求或外发数据。

## 测试结果

- `npm test`：16/16
- `node test-follow.js`（含 zip 校验）：424/424
- `node test-hot.js`：213/213；`test-video-download.js`：213/0；`test-context.js`：361/0；`test-bluev.js`：48/0；`test-ai-comments.js`：50/50；`test-comment-style.js`：59/0；`test-comment-write.js`：68/68；`test-tapeup-removed.js`：55/55；`test-growth.js`：256/0；`test-bg-reconnect.js`：27/27；`test-deepseek.js`：30/30

## 真机核对（重新加载 1.5.65 后）

1. `chrome://extensions` → TapePost 重新加载；**先点错误面板 Clear all**。
2. 到已打开的 x.com 页面按 ⌘⇧R 强制刷新（不要只重载扩展）。
3. 操作片刻，错误面板不应再新增 `Extension context invalidated`；弹窗底部显示 v1.5.65。
4. 「浏览」徽标应为浅灰（约 1k）→ 灰粉 / 粉红（约 1 万）→ 珊瑚红 → 光亮鲜红（10 万级）连续变化。

## 交付物

- 商店包：`store/TapePost_1.5.65_store.zip`（59 文件，648,392 字节，sha256 `769e6aadc4bcde27318a787f89c36683da50eeb3fdc6d899173072a738b51047`）
- 本机交付目录：`/Users/kentermacbook/Downloads/TapePost_1.5.65/`：zip、`unpacked/`（59 个运行时文件）、`listing.json`、`DELIVERY-1.5.65.md`
