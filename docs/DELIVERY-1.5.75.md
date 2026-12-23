# TapePost 1.5.75 交付说明（2026-12-23）

## 本次改什么

1. **悬浮资料卡（HoverCard）里不再被粉丝标签挡住名字**：鼠标停在头像 / 昵称上弹出的个人资料卡中，头像下方不再渲染 `.tp-fire-fans` 粉丝数胶囊（原来 `top: calc(100% + 11px)` 正好压在卡片里的显示名上）。
2. **星级换个位置显示**：卡片里头像下缘不再画 `tp-fire-stars` 星标，改为头像右侧一排小星（`svg.tp-card-stars`，按等级 1~6 颗，配色随等级变化，保留逐颗闪烁动画）。卡片之外（信息流、帖子内、个人主页大头像、侧栏头像）照旧：底部星级与粉丝标签都不变。

## 改动细节

- `avatar-fire.js`
  - `ring(tier, member, size, fans, inCard)` 新增 `inCard` 参数，svg 增 `data-card` 标记；`drawFire()` 在 `inCard` 时 `return` 跳过原下缘星标。
  - 新增 `cardStars(tier)`：生成 `svg.tp-card-stars`，`n = level + 1` 颗星（1~6），`step = 13.5`、`pad = 7`、`h = 16`、`scale = 1.62`，`width = 14 + (n - 1) * 13.5`；沿用 `tp-rank-star` 星形（白描边 + 深色内描边 + 高光面），颜色取该等级的 `ink` / `hot` / `highlight`。
  - `paint()`：`const inCard = !!host.closest?.('[data-testid="HoverCard"],[data-testid="hoverCard"]')`；`const fans = inCard ? '' : fmtFans(total)`；跳过判断与重绘比对加 `old.dataset.card === (inCard ? '1' : '0')`；重绘 / 关闭时清理 `:scope > .tp-card-stars`；`inCard && tier` 时追加 `cardStars(tier)`；粉丝标签 `if (fans)` 自然跳过。
  - `toggle(false)` 清理同步移除 `.tp-card-stars`。
- `src/brand/surfaces.css`（构建生成根目录 `tapepost.css`）
  - 新增 `.tp-fire-host > svg.tp-card-stars`：`position:absolute; left:calc(100% + 9px); top:50%; transform:translateY(-50%)`、`z-index:2`、`pointer-events:none`、轻投影。
  - 新增 `.tp-card-stars .tp-rank-star` 的 `transform-box/origin` 与 `tp-star-shine` 闪烁动画（`prefers-reduced-motion` 下关闭）。
- `tests/avatar-fire.test.cjs`：新增 1.5.75 用例（卡片识别、`data-card`、`cardStars` 尺寸参数、CSS 接线、关闭清理）；旧 1.5.73 断言改为 `const fans = inCard ? '' : fmtFans(total);`。
- `test-hot.js` 新增 1.5.75 接线断言；`test-hot.js` / `test-context.js` / `test-video-download.js` / `test-bluev.js` / `test-follow.js` 当前版本与上架首条说明断言同步 1.5.75。
- 版本号同步：`manifest.json`、7 个 HTML 徽标、`context.js` / `growth.js` / `hot.js` / `video-dl.js`、`src/content/connection.js`、`src/popup/prices.js`、`popup.js`、`README.md`、`DEVELOPMENT.md`、`store/listing.json` 全字段、三份隐私政策、Obsidian 教程（新增「十二·四十二、1.5.75」）。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `avatar-fire.js` | HoverCard 识别、隐藏卡片内粉丝标签、新增 `cardStars()`、数据属性与清理逻辑 |
| `src/brand/surfaces.css` → `tapepost.css` | `.tp-card-stars` 定位样式与星标闪烁动画 |
| `tests/avatar-fire.test.cjs` | 新增 1.5.75 用例并更新 1.5.73 断言表达式 |
| `test-hot.js`、`test-context.js`、`test-video-download.js`、`test-bluev.js`、`test-follow.js` | 1.5.75 版本与上架首条说明断言 |
| `manifest.json`、7 个 HTML 徽标、`hot.js` / `growth.js` / `context.js` / `video-dl.js`、`src/content/connection.js`、`src/popup/prices.js`、`popup.js` | 版本 1.5.74 → 1.5.75，构建 49 modules / 6 entries / 67 files |
| `README.md`、`DEVELOPMENT.md`、`store/listing.json`、三份隐私政策、Obsidian 教程 | 新增 1.5.75 说明，listing 全字段前缀同步 1.5.75 |

## 边界不变

- 9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、后台 7 个 listener。
- 无新增存储键、请求、外发或第三方接收方；商店包仍 **67 文件**；发布与回复仍由用户手动完成。

## 测试结果

- `npm test`：29/29 通过（含 `npm run check`）
- `tests/avatar-fire.test.cjs`：5/5 通过（新增 1.5.75 用例）
- `test-hot.js`：262/262 通过
- `test-context.js`：361 通过 / 0 失败
- `test-video-download.js`：213/213 通过
- `test-bluev.js`：69/69 通过
- `test-growth.js`：273 通过 / 0 失败
- `test-follow.js`：424/424 通过
- `test-tapeup-removed.js`：61/61 通过（含商店包 67 文件断言）

## 商店包

- `store/TapePost_1.5.75_store.zip`：67 文件（与 1.5.74 文件清单一致），697,334 字节，sha256 `07ac3931ee13ddd4bada2c55af214351edda25ece86ef94a69983fe4e2ee9815`
- 本地交付：`~/Downloads/TapePost_1.5.75/`（zip / unpacked / listing.json / DELIVERY）与 `~/Downloads/TapePost_1.5.75_store.zip`

## 真机确认

1. `chrome://extensions` 重新加载 TapePost。
2. x.com 按 ⌘⇧R 强刷，弹窗底部显示 `v1.5.75`。
3. 鼠标停在信息流头像 / 昵称上弹出个人资料卡：头像下方不再出现粉丝胶囊（名字完整露出），头像右侧出现一排与等级对应的星级小星。
4. 移开鼠标：信息流头像下缘星级与头像下方粉丝标签照旧；个人主页大头像与侧栏头像也照旧。
