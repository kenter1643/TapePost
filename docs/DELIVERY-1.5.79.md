# TapePost 1.5.79 交付说明（2026-12-23）

## 本次改什么

1. **流速红光特效启动阈值从 >5/h 改为 >100/h**：流速 ≤100/h 时徽标只显示速度胶囊（`↑/≈…/h`），不发光、不扫光、不闪；**超过 100/h** 才启动红光特效。
2. **越大颜色越鲜红**：流光与外发光颜色从 100/h 的暖橙连续过渡到 2 万/h 的鲜红（`[255,146,60]` → `[255,22,18]`），透明度 0.34→0.84、光晕半径 5px→16px 连续增强；徽标底色仍由浏览量色阶决定，流速只改特效。
3. **闪速越快**：流光扫过周期从 3.4 秒/圈起步，随流速加快平滑缩短到 0.32 秒/圈（2 万/h 到顶）；炽爆档（≥1.2 万/h）的脉冲光环从 2.6 秒/次加快到 0.3 秒/次。
4. **档位**：still（无流速）/ trickle（≤100 不闪）/ flow（>100） / fast（≥2500） / blast（≥12000）。

## 改动细节

- `hot-core.js`
  - `FLOW.tiers` 从 `[5, 2500, 12000]` 改为 `[100, 2500, 12000]`；`flowTier` 仍 `n <= FLOW.tiers[0]` 返回 `trickle`（≤100 不闪，>100 起 flow）。
- `src/content/x-enhance.js` → `content.js`
  - `wbxFlowTier`：`<=100` → trickle、`<2500` → flow、`<12000` → fast、`>=12000` → blast。
  - `wbxFlowGlow(rate)`：`<=100` 返回全 0；颜色按 `Math.log(n/100)/Math.log(20000/100)` 对数插值（暖橙 → 鲜红），alpha 0.34→0.84、blur 5→16px；脉冲周期 `2.6 / (n/100)^0.41`，范围 0.3~2.6 秒（2 万/h 到 0.3 秒）。
  - `wbxFlowDur(rate)`：`<=100` 返回 0；>100 按 `3.4 / (n/100)^0.44` 缩短，范围 0.32~3.4 秒（2 万/h 到约 0.33 秒）。
  - `wbxHeatPaint`：`--wbx-vshine / --wbx-vglow / --wbx-vgb / --wbx-vpulse` 逻辑不变，随新阈值输出；悬停提示改为「流速 >100/h 才启动红光特效，越大越鲜红、闪得越快」；`WBX_FLOW_TIER.trickle` 文案改为「涓流（≤100 不闪）」。
- `src/brand/surfaces.css` → `tapepost.css`
  - 样式规则不变（flow/fast/blast 才扫光与光晕，blast 脉冲用变量），仅更新注释阈值说明。
- 测试：`test-hot.js` 更新 flowTier 分界断言（`[0,1,100,101,2499,2500,11999,12000]`）与 1.5.79 接线断言（含 `Math.pow(n / 100, 0.41)`）；`test-hot` / `test-context` / `test-video-download` / `test-bluev` / `test-follow` 同步版本、首条描述与版本兜底断言。
- 文档：`README.md`、`DEVELOPMENT.md`、`store/listing.json`（全字段前置 1.5.79 说明、`version`）、三份隐私政策（新增 1.5.79 本机条目并升适用版本）、Obsidian 教程新增「十二·四十六、1.5.79」、版本 1.5.78 → 1.5.79。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `hot-core.js` | `FLOW.tiers` 改 `[100, 2500, 12000]`、注释阈值 |
| `src/content/x-enhance.js` → `content.js` | `wbxFlowTier` / `wbxFlowGlow` / `wbxFlowDur` 阈值与缩放起点 5→100、指数 0.41/0.44、提示文案 |
| `src/brand/surfaces.css` → `tapepost.css` | 仅注释阈值更新 |
| `test-hot.js` / `test-context.js` / `test-video-download.js` / `test-bluev.js` / `test-follow.js` | 断言与版本同步 |
| `manifest.json`、7 个 HTML 徽标、静态兜底 js、`connection.js`、`prices.js`、`popup.js` | 版本 1.5.79 |
| `README.md` / `DEVELOPMENT.md` / `store/listing.json` / 三份隐私政策 / Obsidian 教程 | 1.5.79 说明与版本同步 |

## 边界变化

- 9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、后台 7 个 listener 均不变。
- 商店包仍 **68 文件**（无新增 / 删除运行时文件，只更新既有 `content.js` / `tapepost.css`）。
- 不新增存储键、网络请求、外发或第三方接收方；发布与回复仍由用户手动完成。

## 测试结果

- `npm test`：34/34 通过（含 `npm run check`）
- `test-hot.js`：264/264 通过
- `test-context.js`：361 通过 / 0 失败
- `test-video-download.js`：213/213 通过
- `test-bluev.js`：69/69 通过
- `test-growth.js`：273 通过 / 0 失败
- `test-follow.js`：424/424 通过
- `test-tapeup-removed.js`：61/61 通过
- `test-wallet-vote-assets.js`：219 通过 / 0 失败
- `tests/avatar-fire.test.cjs`：6/6、`tests/member-tags.test.cjs`：4/4

## 数值核对（wbxFlowGlow / wbxFlowDur）

| 流速 | 档位 | 特效色 | 光晕半径 | 透明度 | 脉冲周期 | 流光周期 |
| --- | --- | --- | --- | --- | --- | --- |
| ≤100/h | trickle | 无特效 | 0 | 0 | 0 | 0 |
| 101/h | flow | 暖橙 `rgb(255,146,60)` | 5px | 0.34 | 2.59s | 3.39s |
| 150/h | flow | `rgb(255,137,57)` | 6px | 0.38 | 2.2s | 2.84s |
| 500/h | flow | `rgb(255,108,47)` | 8px | 0.49 | 1.34s | 1.67s |
| 1000/h | flow | `rgb(255,92,42)` | 10px | 0.56 | 1.01s | 1.23s |
| 2500/h | fast | `rgb(255,71,34)` | 12px | 0.64 | 0.69s | 0.82s |
| 12000/h | blast | `rgb(255,34,22)` | 15px | 0.79 | 0.37s | 0.41s |
| 20000/h | blast | 鲜红 `rgb(255,22,18)` | 16px | 0.84 | 0.3s | 0.33s |

## 商店包

- `store/TapePost_1.5.79_store.zip`：68 文件（与 1.5.78 文件清单一致），703,246 字节，sha256 `eca954e509bc6e7eab25451dc93e14363eba8d04a1e2220740f6b93072ee26ba`
- 本地交付：`~/Downloads/TapePost_1.5.79/`（zip / unpacked / listing.json / DELIVERY）与 `~/Downloads/TapePost_1.5.79_store.zip`

## 真机确认

1. `chrome://extensions` 重新加载 TapePost。
2. x.com 按 ⌘⇧R 强刷，弹窗底部显示 `v1.5.79`。
3. 看帖子浏览量徽标：流速 ≤100/h 的只有速度胶囊不动效；>100/h 的出现红光流光与外发光，流速越高颜色越鲜红、闪得越快；炽爆档（≥1.2 万/h）带脉冲光环。
4. 权限仍 9 项、固定主机 34 条、content_scripts 3 段、后台 listener 7 个。
