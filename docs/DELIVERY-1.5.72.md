# TapePost 1.5.72 交付说明（2026-12-22）

## 本次改什么

帖子**浏览量徽标**在原有「颜色随浏览量变深」的基础上，加入**浏览流速**：流速越大，徽标流光扫得越快、越亮，并显示速度小字 `↑…/h`。

### 设计

- **浏览量 → 底色（总量）**：沿用 1.5.63 起的连续色阶（浅灰 → 粉 → 珊瑚红 → 鲜红），按浏览量 + 可见互动量对数位置计算，文字自动取深墨或白色以保证对比度；数字越大底色越深越红。
- **流速 → 动效 + 速度小字（增量）**：
  - 在浏览量右侧显示速度胶囊 `↑1.2k/h`（10 以下保留小数，1k / 1万缩写；没有足够样本时不显示）。
  - 徽标内部一条斜向流光带按流速循环扫过：`--wbx-vdur` 从 7 秒（很慢）连续缩到 0.55 秒（炽爆）。
  - 流速档位五档：静止（无动效）→ 涓流（<200/时）→ 流动（200~2000/时）→ 疾速（2000~2 万/时，加火色外发光）→ 炽爆（≥2 万/时，0.55 秒扫一圈 + 脉冲光环）。
  - 悬停提示显示完整流速 / 档位与说明；系统开启「减少动态效果」时停用扫光与脉冲。

### 流速怎么算（只读页面已加载的公开浏览量，不猜、不补）

- 内容脚本在本机记住同一条帖子的浏览量变化：同帖 2 分钟内只抬高最后一个点的值（不新增点），2 分钟后浏览量确实上涨才追加样本；每条帖最多 12 个时间点。
- 流速 = 最近 60 分钟窗口内的平均每小时新增浏览；窗口内跨度不足 10 分钟就向前多带一个参照点，避免两点间隔太短把速度放大；最新样本超过 45 分钟没更新或窗口内没有增长则归 0。
- 样本按账号存本机 `tapeViewFlowV1`（最多 200 帖 × 12 个点），多标签写盘前先合并；刷新 / 重开 X 页面后自动续接并立即重绘。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `hot-core.js` | 新增 `FLOW` 与 `flowTier()` / `flowClean()` / `flowAppend()` / `flowRate()`（流速采样与计算纯函数，导出供测试） |
| `hot-watch.js` | 新增 `window.__tapeFlow`、`noteFlow()`、`flowMerge()`、`flushFlow()`、`persistFlowSoon()`：记样本、2.5 秒防抖写入 `tapeViewFlowV1`、加载时续接并触发 `tp-views-updated` |
| `src/content/x-enhance.js`（构建进 `content.js`） | 新增 `WBX_FLOW_TIER`、`wbxFlowTier()`、`wbxFlowDur()`、`wbxFmtRate()`、`wbxArticleFlow()`；`wbxHeatPaint()` 增加流速参数输出 `--wbx-vshine` / `--wbx-vrc` / `--wbx-vrate-bg` / `--wbx-vdur`；徽标改为「浏览数 + 速度小字」两段并设 `data-flow`，每 30 秒轻量重绘处理过期 |
| `src/brand/surfaces.css`（构建进 `tapepost.css`） | 新增 `wbxFlowSweep` 流光、`wbxFlowPulse` 脉冲、疾速 / 炽爆外发光、速度胶囊与 `prefers-reduced-motion` 规则 |
| `test-hot.js` | 新增 1.5.72 纯函数断言（采样合并 / 窗口 / 过期 / 上限 / 档位）+ hot-watch 采样持久化 / 刷新续接离线模拟 + 静态接线断言 |
| `manifest.json`、7 个 HTML 徽标、`hot.js` / `context.js` / `growth.js` / `video-dl.js`、`src/content/connection.js`、`src/popup/prices.js` | 版本号 1.5.71 → 1.5.72，构建 49 modules / 6 entries / 67 files |
| `README.md`、`DEVELOPMENT.md`、`store/listing.json`、三份隐私政策、Obsidian 教程 | 新增 1.5.72 说明（教程章节：十二·三十九），listing 全字段同步并披露本机键 `tapeViewFlowV1` |
| `test-video-download.js`、`test-context.js`、`test-bluev.js`、`test-follow.js` | 版本号 / 上架资料 / 教程断言同步 1.5.72 |

## 边界不变

- 9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、后台 7 个 listener。
- 只读 X 页面已加载 / 已渲染的公开浏览量，只在已声明的 x.com 内容脚本与本机 `chrome.storage.local`（新键 `tapeViewFlowV1`）处理，不主动向 X 发请求、不读凭证、不新增外发或第三方接收方。
- 商店包仍 **67 文件**；发布与回复仍由用户手动完成。

## 测试结果

- `npm test`：26/26
- `node test-bluev.js`：69/69
- `node test-hot.js`：251/251（含 1.5.72 纯函数 + hot-watch 采样 / 持久化 / 刷新续接模拟）
- `node test-growth.js`：273/0
- `node test-context.js`：361/0
- `node test-follow.js`：424/424
- `node test-video-download.js`：213/213
- `node test-tapeup-removed.js`：61/61
- `node test-wallet-vote-assets.js`：219/0
- 本地 mock 页实测（Chrome 真实渲染，冻结动画逐帧截图）：120k 浏览 + 6 万/时 → 鲜红底 + 速度胶囊 `↑6.0万/h` + 脉冲光晕；8k 浏览 + 1200/时 → 粉底 + `↑1.2k/h`；1.2k 浏览 + 3000/时 → 浅底红流光 + `↑3.0k/h`；600 浏览 + 120/时 → 灰底微光 + `↑120/h`；300 浏览无样本 → 灰底、无速度字、无动效；浅色 / 深色页面下均可读。

## 真机核对（重新加载 1.5.72 后）

1. `chrome://extensions` → TapePost 重新加载；已打开的 x.com 页面按 **⌘⇧R** 强制刷新（弹窗底部应显示 v1.5.72）。
2. 帖子操作栏的浏览徽标：底色仍按浏览深浅；有样本时在浏览量右侧出现 `↑…/h` 速度小字，扫光带按流速快慢扫过。
3. 同一条帖停留几分钟（或刷新几次时间线 / 打开帖子详情页让浏览量更新），速度数字与扫光应随之变快；长时间没变化（45 分钟）会回到静止、速度小字消失。
4. 悬停徽标可看到完整流速与档位；确认固定 34 条主机 / 9 项 permissions / 3 段 content_scripts / 后台 7 个 listener 未加，商店包仍 67 文件。

## 交付物

- 商店包：`store/TapePost_1.5.72_store.zip`（67 文件，693,419 字节，sha256 `6d6cc90da39b59fd995a147e4101365f6098416a4a0322b9d09f94b7ecd3490c`）
- 开发包：`dist/TapePost-1.5.72-dev.zip`
- 本机交付目录：`/Users/kentermacbook/Downloads/TapePost_1.5.72/`（含 `TapePost_1.5.72_store.zip`、`unpacked/`、`listing.json`、`DELIVERY-1.5.72.md`）
- 另拷贝：`/Users/kentermacbook/Downloads/TapePost_1.5.72_store.zip`
- GitHub Release：`v1.5.72`（tag `v1.5.72`，附件同商店包 + 本说明 + `listing.json`）
