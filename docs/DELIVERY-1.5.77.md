# TapePost 1.5.77 交付说明（2026-12-23）

## 本次改什么

1. **流速特效阈值改为 >500/h 才启动**：流速 ≤500/h 时徽标只显示速度胶囊（`↑/≈…/h`），不发光、不扫光、不闪；超过 500/h 才启动红光特效。
2. **越大颜色越鲜红**：流光与外发光颜色从 500/h 的暖橙连续过渡到 2 万/h 的鲜红（`[255,146,60]` → `[255,22,18]`），透明度 0.34→0.84、光晕半径 5px→16px 连续增强；徽标底色仍由浏览量色阶决定，流速只改特效。
3. **闪速越快**：流光扫过周期 3.4 秒/圈起步，随流速加快缩到 0.32 秒/圈；炽爆档（≥1.2 万/h）的脉冲光环从 2.6 秒/次加快到 0.3 秒/次。
4. **新档位**：still（无流速）/ trickle（≤500 不闪）/ flow（>500） / fast（≥2500） / blast（≥12000）。

## 改动细节

- `hot-core.js`
  - `FLOW.tiers` 从 `[200, 2000, 20000]` 改为 `[500, 2500, 12000]`；`flowTier` 边界改为 `n <= FLOW.tiers[0]` 返回 `trickle`（500 不闪，501 起 flow）。
- `src/content/x-enhance.js`
  - `wbxFlowTier`：`<=500` → trickle、`<2500` → flow、`<12000` → fast、`>=12000` → blast。
  - 新增 `wbxFlowGlow(rate)`：连续计算鲜红颜色（对数插值）、alpha、光晕 blur、脉冲周期；≤500 返回全 0。
  - `wbxFlowDur`：≤500 返回 0；>500 按 `3.4 / (n/500)^0.42` 缩短，范围 0.32~3.4 秒。
  - `wbxHeatPaint`：流光 `--wbx-vshine` 改用随速度变红的混白颜色，新增输出 `--wbx-vglow`（外发光颜色）、`--wbx-vgb`（光晕半径）、`--wbx-vpulse`（脉冲周期）。
  - `decorateXViews`：写入上述新 CSS 变量；悬停提示改为「流速 >500/h 才启动红光特效，越大越鲜红、闪得越快」。
- `src/brand/surfaces.css` → `tapepost.css`
  - 流光动画只在 `data-flow="flow" / "fast" / "blast"` 时启用（trickle 不再扫光）。
  - flow / fast / blast 外发光改用 `calc(var(--wbx-vgb) * 1px) var(--wbx-vglow)`；blast 脉冲用 `var(--wbx-vpulse)`，光环改鲜红。
- 测试：`test-hot.js` 更新 flowTier 分界断言并新增 1.5.77 接线断言；`test-hot` / `test-context` / `test-video-download` / `test-bluev` / `test-follow` 同步版本、首条描述与版本兜底断言。
- 文档：`README.md`、`DEVELOPMENT.md`、`store/listing.json`（全字段前置 1.5.77 说明、`version`）、三份隐私政策（新增 1.5.77 流速红光特效本机条目并升适用版本）、Obsidian 教程新增「十二·四十四、1.5.77」、版本 1.5.76 → 1.5.77。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `hot-core.js` | `FLOW.tiers` 改 `[500, 2500, 12000]`、`flowTier` 边界 ≤500 |
| `src/content/x-enhance.js` → `content.js` | `wbxFlowTier` / 新增 `wbxFlowGlow` / `wbxFlowDur` / `wbxHeatPaint` 新变量 / 提示文案 |
| `src/brand/surfaces.css` → `tapepost.css` | 仅 flow/fast/blast 扫光与光晕、blast 脉冲用变量 |
| `test-hot.js` / `test-context.js` / `test-video-download.js` / `test-bluev.js` / `test-follow.js` | 断言与版本同步 |
| `manifest.json`、7 个 HTML 徽标、静态兜底 js、`connection.js`、`prices.js`、`popup.js` | 版本 1.5.77 |
| `README.md` / `DEVELOPMENT.md` / `store/listing.json` / 三份隐私政策 / Obsidian 教程 | 1.5.77 说明与版本同步 |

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
- `test-follow.js`：418/418 通过
- `test-tapeup-removed.js`：55/55 通过
- `test-wallet-vote-assets.js`：219 通过 / 0 失败

## 数值核对（wbxFlowGlow / wbxFlowDur）

| 流速 | 档位 | 特效色 | 光晕半径 | 透明度 | 脉冲周期 | 流光周期 |
| --- | --- | --- | --- | --- | --- | --- |
| ≤500/h | trickle | 无特效 | 0 | 0 | 0 | 0 |
| 501/h | flow | 暖橙 `rgb(255,146,60)` | 5px | 0.34 | 2.6s | 3.4s |
| 1000/h | flow | `rgb(255,123,52)` | 7px | 0.43 | 1.84s | 2.54s |
| 2500/h | fast | `rgb(255,92,42)` | 10px | 0.56 | 1.16s | 1.73s |
| 12000/h | blast | `rgb(255,39,24)` | 14px | 0.77 | 0.53s | 0.89s |
| 20000/h | blast | 鲜红 `rgb(255,22,18)` | 16px | 0.84 | 0.41s | 0.72s |

mock（本地 8781 端口，8 档渲染截图）核对：≤500 无光晕、501 起暖橙外发光、越高越红越亮，与表格一致。

## 商店包

- `store/TapePost_1.5.77_store.zip`：68 文件（与 1.5.76 文件清单一致），703,239 字节，sha256 `5c6c22cf2a0583e442f05a77b4681238d82118332d5997e2d582b0a6b6912051`
- 本地交付：`~/Downloads/TapePost_1.5.77/`（zip / unpacked / listing.json / DELIVERY）与 `~/Downloads/TapePost_1.5.77_store.zip`

## 真机确认

1. `chrome://extensions` 重新加载 TapePost。
2. x.com 按 ⌘⇧R 强刷，弹窗底部显示 `v1.5.77`。
3. 看帖子浏览量徽标：流速 ≤500/h 的只有速度胶囊（`≈300/h` 等）不发光不闪；>500/h 的出现红光流光与外发光，流速越高颜色越鲜红、闪得越快；炽爆档（≥1.2 万/h）带脉冲光环。
4. 权限仍 9 项、固定主机 34 条、content_scripts 3 段、后台 listener 7 个。
