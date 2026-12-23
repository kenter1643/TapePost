# TapePost 1.5.73 交付说明（2026-12-23）

## 本次改什么

1. **修好「看不到流速」**：找出真实原因并补上均速兜底，让每条有浏览量的帖子一打开就有速度可看。
2. **流量（浏览量）徽标样式重做**：眼睛图标 + 数字 + 速度胶囊，釉面渐变底色、细描边、投影、流光与光晕。
3. **头像下面显示「几万粉」**：火焰圈 / BEM 帽头像下方新增金边粉丝数标签。

## 一、为什么之前看不到流速

从本机真实扩展存储（Chrome `Local Extension Settings` 的 LevelDB）核对：

- `tp:yikunchen1983:tapeViewFlowV1` 当时 200 帖里 **189 帖只有 1 个样本点**，只有 11 帖有 2 个点；
- 首页当前可见的 3 条帖子（`2135608518610973064` 1465 浏览、`2135611425146249468` 4095 浏览、`2135600986328867213` 1001 浏览）各自只有一个 19:07:21 的样本点；
- 1.5.72 的实时流速要求同帖 ≥2 个时间点、间隔 ≥2 分钟且浏览量上涨，`flowRate` 才算得出非 0；只有 1 个点时返回 0，徽标既不显示速度字也不发光；
- 后台热点快照 `tapeHotStateV1.items[].viewSamples` 里已有 79 条多点历史样本，但没有并入本机 `__tapeFlow`；即使并入了，新加载的帖子仍可能只有历史 1 个点。

### 修复

- `hot-watch.js`：启动加载时把 `tapeHotStateV1.items[].viewSamples` 中 ≥2 点的合法公开浏览样本并入 `flowMap` 与既有本机键 `tapeViewFlowV1`（单点不合并为历史），并同步 `viewsMap` 与触发重绘。
- `hot-core.js`：新增 `flowAvg(views, postedAt, now)` —— 按「公开浏览量 ÷ 发帖时长」均摊出每小时均速，至少按 0.5 小时算，避免刚发几秒的帖被放大成虚高。
- `src/content/x-enhance.js`：新增 `wbxPostedAt()`（本条帖 `/status/` 链接里的 `<time datetime>`，避开引用帖）、`wbxArticleFlowInfo()`、`wbxFmtAge()`。流速两级取数：
  - **live 实时**：`HotCore.flowRate(samples, now) > 0` → 显示 `↑1.2k/h`；
  - **avg 均速参考**：只有 1 个样本时 → 显示 `≈300/h`，悬停写明「按发布 X 小时平均估算，多次看到后转为实时流速」；
  - 两者都拿不到才回到静止（不显示速度字）。

## 二、徽标新样式

- 去掉「浏览」二字，改为 `[眼睛 SVG] 12.0万 [↑6万/h]` / `[眼睛 SVG] 1.5k [≈300/h]` 两段式胶囊。
- 底色仍由浏览量 + 互动量按连续色阶（浅灰 → 粉 → 鲜红）决定，改为上亮下深的釉面渐变 + 细描边 + 柔和投影；文字自动取白 / 深墨并加轻投影。
- 实时胶囊（↑）亮白半透，均速胶囊（≈）更淡；右侧流速胶囊通过 `::before` 细竖线与数字分隔。
- 动效沿用并按流速加快：流光 0.55~7 秒一圈，流动 / 疾速 / 炽爆分别加淡光晕、火色外发光、脉冲光环；系统「减少动态效果」时停用扫光与脉冲。

## 三、头像下方显示几万粉

- `avatar-fire.js`：新增 `fmtFans(n)`：`<1 万` 显示原数（`3200粉`），`≥1 万` 一位小数（`1.2万粉`，`≥100 万` 取整如 `123万粉`），`≥1 亿` 显示 `1.2亿粉`；`ring()` 增加 `data-fans`，`paint()` 在带火焰圈 / BEM 帽的头像后追加 `<span class="tp-fire-fans">`，数量变化自动重建，关闭 / 失配时清理。
- `src/brand/surfaces.css`：新增 `.tp-fire-host > .tp-fire-fans` 金边深色小胶囊；信息流 / 帖子内贴在头像下方（`top: calc(100% + 11px)`），个人主页大头像贴在头像下沿（`bottom: -9px`、字号更大）。
- 数据只来自当前页面已经加载的公开资料：信息流等来自 `TAPE_AVATAR_COUNTS`（follow-capture 旁听的 X 自身响应里的 `followers_count`），个人主页大头像另可读本页粉丝链接文本；不额外发请求，未知不猜。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `hot-core.js` | 新增 `flowAvg()` 均速参考纯函数并导出 |
| `hot-watch.js` | 加载时合并 `tapeHotStateV1` 历史多点 `viewSamples` 到本机 `tapeViewFlowV1` |
| `src/content/x-enhance.js`（构建进 `content.js`） | 新增 `wbxPostedAt` / `wbxArticleFlowInfo` / `wbxFmtAge`；徽标改为眼睛 + 数字 + 速度胶囊；`wbxHeatPaint` 增加 `mode` 输出釉面渐变 / 投影 / 胶囊透明度变量；`data-mode`、`≈` 均速提示 |
| `src/brand/surfaces.css`（构建进 `tapepost.css`） | 重写 `.wbx-x-views` 徽标样式（眼睛图标、釉面渐变、速度胶囊、flow/fast/blast 光晕）；新增 `.tp-fire-fans` 粉丝标签样式 |
| `avatar-fire.js` | 新增 `fmtFans()` 与头像下 `tp-fire-fans` 标签 |
| `test-hot.js`、`tests/avatar-fire.test.cjs` | 新增 flowAvg、热点历史样本合并、新样式 / 粉丝标签接线断言；版本 / 资料 / 教程断言同步 1.5.73 |
| `manifest.json`、7 个 HTML 徽标、`hot.js` / `context.js` / `growth.js` / `video-dl.js`、`src/content/connection.js`、`src/popup/prices.js` | 版本号 1.5.72 → 1.5.73，构建 49 modules / 6 entries / 67 files |
| `README.md`、`DEVELOPMENT.md`、`store/listing.json`、三份隐私政策、Obsidian 教程 | 新增 1.5.73 说明（教程章节：十二·四十），listing 全字段同步 |

## 边界不变

- 9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、后台 7 个 listener。
- 无新增存储键（流速仍存本机既有 `tapeViewFlowV1`，合并本机热点快照同帖公开浏览样本）；粉丝数只读当前页面已加载的公开资料并在页面显示。
- 不主动向 X 发请求、不读凭证、不新增外发或第三方接收方；商店包仍 **67 文件**；发布与回复仍由用户手动完成。

## 测试结果

- `npm test`：27/27
- `node test-bluev.js`：69/69
- `node test-hot.js`：260/260（新增 flowAvg 4 项、热点历史样本合并 4 项、1.5.73 样式 / 粉丝标签接线 1 项）
- `node test-growth.js`：273/0
- `node test-context.js`：361/0
- `node test-follow.js`：418/418
- `node test-video-download.js`：213/213
- `node test-tapeup-removed.js`：55/55
- `node test-wallet-vote-assets.js`：219/0
- 本地 mock 页（Chrome headless + 真实 CSS/JS，冻结动画逐帧截图）：实时 6 万/时（炽爆 ↑6万/h + 脉冲）、实时 1200/时（流动 ↑1.2k/h）、5 小时 1500 浏览（均速 ≈300/h）、6 小时 4100 浏览（≈683/h）、无发帖时间（静止）、10 小时 40 万浏览（≈4万/h 炽爆）；浅色 / 深色均清晰；信息流与主页大头像下粉丝标签（10.9万粉 / 1.2万粉 / 3200粉 / 80万粉）显示正常。

## 真机核对（重新加载 1.5.73 后）

1. `chrome://extensions` → TapePost 重新加载；已打开 x.com 页面按 **⌘⇧R** 强制刷新（弹窗底部应显示 v1.5.73）。
2. 帖子操作栏徽标变成「眼睛图标 + 数字 + 速度胶囊」，刚打开就应有 `≈…/h` 均速胶囊；停留 / 刷新几次后同帖浏览上涨会切换成 `↑…/h` 实时并加快扫光。
3. 信息流头像、帖子内头像、个人主页大头像、侧栏账号头像下方应出现 `x.x万粉` 标签（未知粉丝数不显示）。
4. 悬停徽标可看到完整「浏览量 / 热度 / 实时或均速流速 / 深度」说明；确认固定 34 条主机 / 9 项 permissions / 3 段 content_scripts / 后台 7 个 listener 未加，商店包仍 67 文件。

## 交付物

- 商店包：`store/TapePost_1.5.73_store.zip`（67 文件，696,438 字节，sha256 `3565516ea6c2a1df3142890bd4732c920d72a891fa9425b19a19f66a450bdfc9`）
- 开发包：`dist/TapePost-1.5.73-dev.zip`
- 本机交付目录：`/Users/kentermacbook/Downloads/TapePost_1.5.73/`（含 `TapePost_1.5.73_store.zip`、`unpacked/`、`listing.json`、`DELIVERY-1.5.73.md`）
- 另拷贝：`/Users/kentermacbook/Downloads/TapePost_1.5.73_store.zip`
- GitHub Release：`v1.5.73`（tag `v1.5.73`，附件同商店包 + 本说明 + `listing.json`）
