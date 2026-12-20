# TapePost 1.5.63 交付说明（2026-12-20）

## 本次改什么

用户反馈：浏览量徽标在 1k 到 10k 之间颜色过于相似，希望颜色按数值从浅到深变化，其他区间同理。

- 原实现：`src/content/x-enhance.js` 的 `wbxHeatTier()` 只分 4 档（<1k 灰 / 1k 蓝 / 10k 橙 / 10 万红橙），同档内 1.0k 与 9.9k 颜色完全相同，相邻档也偏接近。
- 新实现：改为**连续色阶**（浅 → 深）：
  - `wbxRampPos()`：按 `log10(浏览量)` 在 316 → 316000 之间均匀取位置（1k≈17%、10k=50%、100k≈83%），互动量按对数权重参与取较大值。
  - `WBX_RAMP` + `wbxRampColor()`：11 个停靠点插值，极浅蓝 → 天蓝 → 宝蓝 → 靛蓝 → 深紫 → 酒红 → 暗红，亮度（WCAG 相对亮度）经 200 步采样验证**严格单调递减**，0 处反弹。
  - `wbxRgbLum()` + `wbxHeatPaint()`：文字按与底色的对比度自动取白或深墨色（浅底深字、深底白字），边框 / 柔光随深度递增。
  - `decorateXViews()`：把底色 / 文字 / 边框 / 柔光写进 CSS 变量 `--wbx-vbg / --wbx-vfg / --wbx-vbd / --wbx-vsh`，并记录 `data-depth`；悬停提示新增「深度 xx%」。
  - `src/brand/surfaces.css` 末尾新增 `.wbx-x-views[data-wbx-ramp="1"]` 变量规则覆盖原四档固定色；原 `data-tier` 标签与旧规则保留作兜底。

### 实测各浏览量对应的颜色

| 浏览量 | 深度 | 底色 | 文字 |
| --- | --- | --- | --- |
| 1,000 | 17% | rgb(176,214,244) 浅蓝 | 深墨色 |
| 3,000 | 33% | rgb(106,177,236) 天蓝 | 深墨色 |
| 10,000 | 50% | rgb(39,117,218) 中蓝 | 白色 |
| 30,000 | 66% | rgb(75,49,177) 靛蓝 | 白色 |
| 100,000 | 83% | rgb(98,13,37) 酒红 | 白色 |
| 300,000 | 99% | rgb(60,10,14) 暗红 | 白色 |

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `src/content/x-enhance.js`（构建为 `content.js`） | 新增 `WBX_RAMP / wbxRampPos / wbxRgbMix / wbxRampColor / wbxRgbLum / wbxHeatPaint`；`decorateXViews` 写 CSS 变量与 `data-depth`，提示加「深度 xx%」 |
| `src/brand/surfaces.css`（构建为 `tapepost.css`） | 末尾新增 `.wbx-x-views[data-wbx-ramp="1"]` 变量覆盖规则与颜色过渡 |
| `manifest.json` 等 7 个 HTML、`content.js`/`popup.js`/静态页脚本、`src/content/connection.js`、`src/popup/prices.js` | 版本号 1.5.62 → 1.5.63 |
| `README.md`、`DEVELOPMENT.md`、`store/listing.json`、三份隐私政策、Obsidian 教程 | 新增 1.5.63 说明（教程章节：十二·三十） |
| `test-hot.js`、`test-follow.js`、`test-video-download.js`、`test-bluev.js`、`test-context.js` | 版本断言升 1.5.63；test-follow 新增连续色阶断言 |

边界不变：9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、后台 7 个 listener、商店包 59 文件；不新增请求或外发数据，发布与回复仍由用户手动完成。

## 测试结果

- `npm test`：15/15 通过（含 creator 2 条 1.5.62 回归）
- `node test-follow.js`：423/423
- `node test-hot.js`：213/213
- `node test-video-download.js`：213/0
- `node test-context.js`：361/0
- `node test-bluev.js`：48/0
- `node test-ai-comments.js`：50/50
- `node test-comment-style.js`：59/0
- `node test-comment-write.js`：68/68
- `node test-tapeup-removed.js`：55/55
- `node test-growth.js`：256/0
- `node test-bg-reconnect.js`：27/27
- `node test-deepseek.js`：30/30

## 真机核对（重新加载 1.5.63 后）

1. `chrome://extensions` 重新加载 TapePost，刷新 x.com/home。
2. 观察不同帖子的「浏览」徽标：1k 左右浅蓝底深字、10k 左右中蓝底白字、10 万级酒红底白字，数值越大底色越深，相邻量级一眼可分。
3. 悬停徽标提示应包含「访问量 … · 热度：… · 深度 xx%」。
4. 关闭弹窗「帖子访问量」开关后徽标消失，重新打开恢复。

## 交付物

- 商店包：`store/TapePost_1.5.63_store.zip`（59 文件，647,996 字节，sha256 `91c46d82d287063f8001c6ac6f156496f6293e8e7c7d3fd55e3546b6f88c9ab7`）
- 本机交付目录：`/Users/kentermacbook/Downloads/TapePost_1.5.63/`：zip、`unpacked/`（59 个运行时文件）、`listing.json`、`DELIVERY-1.5.63.md`
