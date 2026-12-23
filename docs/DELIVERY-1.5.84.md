# TapePost 1.5.84 交付说明（2026-12-24）

## 本次改什么

标签胶囊底色从「深底彩字（关键词）/ 深底白字（类别）」改成 **各自颜色的实色渐变底 + 白字**，类别与关键词一眼按颜色区分。

1. **类别胶囊**（`.tp-fire-tags > .tp-tag-cat`）
   - 原来：类别色 44%/20% 混深底的暗底、白字。
   - 现在：类别色 92%+白 → 70%+黑 的上下渐变实色底，白字、浅色描边、同色微光，观感与万粉红底胶囊一致。
2. **关键词胶囊**（`.tp-fire-tags > .tp-tag-kw`）
   - 原来：18% 颜色混深底的透明底 + 彩字。
   - 现在：关键词自身颜色（`--tp-kw`）的实色渐变底 + 白字 + 浅色描边 + 同色微光；每个关键词仍独立配色、宽度随字数。
3. **普通用户**：灰色类别胶囊同步改为同款灰色实底渐变（86%灰+白 → 62%灰+黑），保持低调但仍统一观感。
4. **成员管理页**：`.m-kw` 关键词标签同步改为彩色实底渐变 + 白字。

## 改动文件

- `src/brand/surfaces.css`（源）→ `tapepost.css`（构建产物）
- `members.css`（成员管理页）
- 版本号 1.5.83 → 1.5.84：`manifest.json`、7 个 HTML 徽标、静态兜底 `context.js / growth.js / hot.js / video-dl.js / popup.js`、`src/content/connection.js`、`src/popup/prices.js`
- 文档：`README.md`、`DEVELOPMENT.md`、`store/listing.json` 全字段、三份隐私政策（`docs/privacy.html` / `store/privacy-site/index.html` / `../vote-ledger/privacy.html`）、Obsidian 教程新增「十二·五十一、1.5.84」并升适用版本
- 测试：`tests/avatar-fire.test.cjs` 新增 1.5.84 配色断言；`test-hot.js` / `test-context.js` / `test-video-download.js` / `test-bluev.js` 版本断言同步到 1.5.84

## 边界不变

纯样式改动：不新增请求、权限（仍 9 项）、固定主机（仍 34 条）、content_scripts（仍 3 段）、后台 listener（7 个）、存储键、运行时文件、第三方接收方（0）；商店包仍 **68 文件**。

## 测试与打包

- `npm run build` / `npm run check` / `npm test`：40/40 通过。
- 专项：`test-hot.js` 267/267、`test-context.js` 361/0、`test-video-download.js` 213/0、`test-bluev.js` 69/0、`test-growth.js` 273/0、`test-follow.js` 418/418、`test-tapeup-removed.js` 55/55、`test-wallet-vote-assets.js` 219/0。
- 商店包：`store/TapePost_1.5.84_store.zip`（68 文件，710,582 B，sha256 `915e80098a880576d4c08770235f611c915c29e95ffd365e4cc64f6e2564d87d`）。
