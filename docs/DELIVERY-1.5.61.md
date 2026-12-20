# TapePost 1.5.61 交付说明（2026-12-20）

## 这次解决什么

1. **X 改版后操作栏找不到 → 访问量徽标没插进去（主因）**
   - 2026-12-19 起 X 的帖子操作栏按钮改挂 `data-engagement-action="reply"/"like"` 等，外面套了多层等宽包装；1.5.60 的徽标定位只认旧 `[role="group"]` + `[data-testid="reply"]`，找不到操作栏就直接跳过。
   - 1.5.61 定位顺序：`data-engagement-action` → 旧 `data-testid` → `aria-label`（中英文：`… Reply` / `… Like` / `回复` / `喜欢`）。从回复按钮往上找到同时含点赞按钮、且不含正文的那一行作为操作栏；徽标插在点赞那一格之后、书签 / 分享之前（与 X 原生顺序一致）。
2. **首页时间线帖子浏览量没被收集到**
   - 1.5.61 参考同样能显示浏览量的扩展 Refreshing（8.8）的做法：不依赖帖子正文解析，被动旁听 X 的任意 GraphQL 响应，凡是对象带 `rest_id` 与 `views.count` 就记成「帖子 id → 浏览量」；新增 `TAPEHOT_VIEWS` 消息给 `hot-watch.js` 写入 `window.__tapeViews`。
   - 首屏 / 详情页为服务端渲染（SSR、没有 GraphQL 响应）时，只读页面**已经加载**的内联 `<script>` 文本里 `value:"{...}"` 的 Relay 数据，提取同款 `rest_id + views.count`——不额外发请求（Refreshing 是再 fetch 一次当前页，我们换成只读已加载脚本文本）。
3. **X 页面拓宽没真正变宽**
   - 只改 `[data-testid="primaryColumn"]` 自身宽度会被祖先固定宽度包装层和内部 `.r-1ye8kvj` 容器挡住。
   - 1.5.61 按 X 原生几何量出列中心点、左侧导航宽、右栏占位，再给 `primaryColumn`、其祖先包装层（`data-tpw-group`）、`header` 导航（`data-tpw-nav`）、`sidebarColumn` 与 `.r-1ye8kvj` 一起套 CSS 变量宽度；窗口不够宽或 Chat / Grok 原生宽列保持原样。

## 改动的文件

| 文件 | 改动 |
| --- | --- |
| `hot-capture.js` | 新增 `pushView()/collectViews()` 按 `rest_id + views.count`（兼容 `ext_views.count`）收集 id→浏览量；新增 `TAPEHOT_VIEWS` 消息；新增 `extractSsrHtml()/scanSsrViews()` 只读已加载内联 script 的 `value:"…"`；`handleText()` 即使正文解析为空也继续发浏览量；诊断加 `vw` 计数 |
| `hot-watch.js` | 接收 `TAPEHOT_VIEWS` → `noteViews()` 写入 `window.__tapeViews` 并派发 `tp-views-updated` |
| `src/content/x-enhance.js` | 操作栏新选择器（`WBX_SEL_REPLY/LIKE/REPOST`）、`wbxActionBar()` 改为从回复往上找含点赞行、新增 `wbxLikeSlot()/wbxTrailingSlot()` 把徽标插在点赞后；`wbxReadMetric()` 改收选择器；新增 `layoutXWide()/wbxClearWide()` 列宽计算；临时诊断 `tapeXDiagV1`（本机，下版清理） |
| `src/brand/surfaces.css` | 拓宽规则改为 `--tpw-col-w/--tpw-extra/--tpw-nav-w` 变量驱动，新增 `[data-tpw-group]`、`header[data-tpw-nav]`、`sidebarColumn`、`.r-1ye8kvj` 规则 |
| `manifest.json` 等 7 个 HTML、`content.js`/`popup.js`/静态页脚本、`src/content/connection.js`、`src/popup/prices.js` | 版本号 1.5.60 → 1.5.61 |
| `README.md`、`DEVELOPMENT.md`、`store/listing.json`、三份隐私政策、Obsidian 教程 | 新增 1.5.61 说明（教程章节：十二·二八） |
| `test-hot.js`、`test-follow.js`、`test-video-download.js`、`test-bluev.js`、`test-context.js` | 版本断言升 1.5.61，并新增 1.5.61 行为断言 |

## 边界不变

- 权限仍 **9 项**，固定主机仍 **34 条**，`content_scripts` 仍 **3 段**，后台仍 **7 个 listener**，商店包仍 **59 文件**。
- 不主动向 X 发请求、不重放、不改参数、不读 Cookie / Authorization / 登录凭证；数据只在本机处理、不外发；发布与回复仍由用户手动完成。

## 测试

- `npm test`：13/13
- `test-hot.js` 213/213、`test-follow.js` 421/421（含 zip 内 59 文件与工作区逐字节一致）、`test-video-download.js` 213/213、`test-context.js` 361/361、`test-ai-comments.js` 50/50、`test-bluev.js` 48/48、`test-comment-style.js` 59/59、`test-comment-write.js` 68/68、`test-tapeup-removed.js` 61/61、`test-growth.js` 256/256、`test-bg-reconnect.js` 27/27、`test-deepseek.js` 通过。

## 真机核对清单（重新加载扩展后刷新 x.com/home）

1. 每条帖子操作栏点赞图标后面应出现「浏览 X」小徽标，四档颜色按浏览量与互动变化。
2. 弹窗关闭「帖子访问量 · 按热度分色」→ 徽标全部消失；再打开恢复。
3. 打开「拓宽 X 页面」在宽屏下时间线列应明显变宽且右栏仍可见；关闭恢复 600px 原宽。
4. 本机 `chrome.storage.local` 的 `tapeXDiagV1` 会记录 `ver / wide / win / colW / arts / bars / badges / mapn / s`（前 4 条帖子：id 尾 6 位:浏览量:是否找到操作栏），用于复查。

## 交付物

- 商店包：`store/TapePost_1.5.61_store.zip`
  - 59 文件，645,613 字节
  - sha256 `421f8aa65553c9a3acb857c2a7303784a9d297a711fa8d7b79395a0b74ae80ae`
- `/Users/kentermacbook/Downloads/TapePost_1.5.61/`：zip、`unpacked/`、`listing.json`、`DELIVERY-1.5.61.md`
