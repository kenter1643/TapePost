# TapeOut 涨粉神器 1.5.40 交付说明与测试报告

> 本次范围：参考主流 X 热点工具的信息采集思路，在 1.5.38「今日热点」上增量补两项——**X 趋势词榜（含升 / 降 / 新变化）**与**浏览增速（views/小时三档徽标）**。不引入第三方趋势 API、不改造 GraphQL 字段解析、不新增权限、不主动发请求、不读凭证、不自动开标签。

## 一、交付概览

| 项目 | 内容 |
| --- | --- |
| 插件版本 | `1.5.40`（Manifest V3，Chrome 116+；仍固定 1.5.x 补丁线） |
| 商店包（仓库内） | `/Users/kentermacbook/WorkBuddy/2026-11-05-17-11-26/weibo-x-crosspost-ext/store/TapePost_1.5.40_store.zip` |
| 商店包（Downloads） | `/Users/kentermacbook/Downloads/TapePost_1.5.40/TapePost_1.5.40_store.zip` |
| 可直接加载的解包目录 | `/Users/kentermacbook/Downloads/TapePost_1.5.40/unpacked/`（根目录即 `manifest.json`） |
| 上架资料 | `/Users/kentermacbook/Downloads/TapePost_1.5.40/listing.json` |
| 包构成 | **50 文件**（与 1.5.39 相同，本版未新增静态运行时文件） |
| 包大小 | 569,940 字节 |
| SHA-256 | `96605b7e1d20d189e025b03120e33a801b3ffd67389a81a335d5fd0f6a2502b6` |
| 权限 | permissions 9 项 / host_permissions 34 条 / content_scripts 3 段（均未变） |

校验：50 个包内文件与工作区源码**逐字节一致**；`unzip -t` 无错误；不含 `test-*.js`、`tapeup-price.js`、`.DS_Store`；1.5.39 及更早的历史包未改动。

## 二、参考调研与本次取舍

| 参考对象 | 它的采集方式 | 可借鉴点 | 本次采用 |
| --- | --- | --- | --- |
| X 爆款监测（Chrome 扩展） | MAIN world 挂接 X 自己的 GraphQL，本地处理零外发 | **浏览量/小时流速**、三档徽章、当前页面热榜 | ✅ 流速与三档徽标 |
| xTap / x-interceptor（开源） | patch `fetch` + XHR，按 operation name 识别、递归找 Tweet 节点、兼容 `user.core` | 来源识别与改版鲁棒性 | ⏸ 本次不做（字段解析改造留后续） |
| X 官方 Explore 页 | 用户打开时只读 `[data-testid="trend"]` | **真正的 X 热搜榜** | ✅ 趋势词只读采集 |
| Trends24 / GetDayTrends | 24h 快照、跨区域趋势、升 / 降 / 新 | 快照对比模型 | ✅ 本机相邻快照对比 |
| DataXAPI / Sorsa / Mindcase | 付费趋势 API（rank / volume / WOEID） | 字段模型 | ❌ 需付费 Key 与主动请求，本次不做 |

设计取舍：用户已明确的高压边界——**不主动发请求、不重放、不读凭证、不自动开标签、不注入 DOM**——全部保留。趋势词只在用户自己打开 X 探索页时采；增速只用本机对同一帖子多次观察到的公开浏览数计算，不向 X 或第三方要数据。

## 三、新增 / 修改文件清单

| 文件 | 1.5.40 改动 |
| --- | --- |
| `hot-core.js` | 新增 `velocityTier()` / `velocityLabel()`、`viewSamples` 采样与 Δviews/小时计算；`score()` 加小权重增速加成（缺失时为 0，旧分不变）；新增 `cleanTrend()` / `ingestTrends()` / `trendsOf()` / `trendSummary()`；`emptyState()` / `normalizeState()` 增加趋势词快照（最近 7 天 / 24 次）；`rank()` / `summary()` 回传增速与趋势摘要 |
| `hot-watch.js` | 新增 `scanTrends()`：仅 Explore 页只读 `[data-testid="trend"]`，不滚动 / 不点击 / 不发请求；`HOT_SCAN` 同时触发并回包 `trends` 条数 |
| `background.js` | hotModule 新增 `HOT_TRENDS` 路由（复用主监听器，后台仍 7 个），遵守「关闭定时后不落盘」；`HOT_LIST` 回传趋势词与摘要 |
| `hot.html` | 新增「② X 趋势词」区、流速徽标 CSS（升红降绿）、版本徽标 v1.5.40、隐私说明与章节编号调整 |
| `hot.js` | `renderTrends()` 渲染升 / 降 / 新 / 首次与搜索链接；帖子列表加 🌱 / 🚀 / 🔥 徽标与 `/h` 数值；版本兜底 1.5.40 |
| `manifest.json` | 版本 1.5.40；权限与注入清单未改 |
| `popup.html` / `panel.html` / `follow.html` / `content.js` / `popup.js` / `growth.js` / `context.html` / `context.js` | 八处 UI 版本徽标 / catch 兜底统一 1.5.40（功能未改） |
| `README.md` | 顶部版本与包路径 1.5.40；新增「1.5.40：今日热点升级」章节，保留全部历史章节 |
| `store/listing.json` | version 1.5.40；首条描述改为热点升级并保留 1.5.39 / 1.5.38；权限 / 数据 / 第三方 / 一致性 / 发布清单全部补 1.5.40 口径，包路径改 1.5.40 |
| `docs/privacy.html`、`store/privacy-site/index.html`、`vote-ledger/privacy.html` | 适用版本 1.5.40；新增趋势词与浏览增速的本机数据边界段落 |
| `docs/index.html` | 新增 card 09「热点更懂趋势」，页脚版本 1.5.40 |
| Obsidian 教程 | `version: 1.5.40`；新增「十二·七、1.5.40 新玩法」章节 |
| `test-hot.js` | 新增 4b 节 28 条纯逻辑断言 + 界面 / 采集 / 后台路由断言，共 **195/195** |
| `test-context.js` / `test-follow.js` / `test-tapeup-removed.js` | 同步 1.5.40 版本、包路径与描述断言 |

## 四、配置与使用说明

1. 从 `/Users/kentermacbook/Downloads/TapePost_1.5.40/unpacked/` 以「加载已解压的扩展程序」安装，或解压 zip 后加载。
2. 打开插件面板 →「🔥 今日热点」。无需新增设置：定时开关、间隔、时间窗、上限沿用 1.5.38。
3. **采趋势词**：点面板里的「🌐 打开 X 探索页补充热点」（或自己打开 `x.com/explore`），停留几秒；回面板点「🔍 立即检索」，或等下一次定时检索。趋势词区会显示排名、`首次 / 新 / ↑升 / ↓降 / 持平`，点条目只在 X 搜索页打开。
4. **看流速**：热点榜每条帖子互动行末尾显示 🌱 平缓（<1k/h）、🚀 升温（≥1k/h）、🔥 爆发（≥10k/h）与具体 `/h` 值。同一帖子要采到两次（间隔 ≥2 分钟且浏览数增长）才会出现徽标。
5. **清空**：清空按钮会一并删除帖子榜单、趋势词快照、往日归档与改写记录；设置保留。
6. 关闭「开启定时检索」后，被动旁听与趋势词都不再落盘；只有点「立即检索」后的 30 秒窗口会补采（沿用既有口径）。

## 五、测试结果

| 测试 | 结果（打包后） |
| --- | --- |
| `test-hot.js` | **195 / 195，FAIL 0** |
| `test-context.js` | 361 / 0 失败 |
| `test-follow.js` | 411 / 411 全部通过 |
| `test-tapeup-removed.js` | 61 / 61 全部通过 |
| `test-growth.js` | 256 / 0 失败 |
| `test-wallet-vote-assets.js` | 219 / 0 失败 |
| `test-ai-comments.js` | 46 / 46 |
| `test-comment-write.js` | 68 / 68 |
| `test-video-caption.js` | 58 / 58 |
| `test-video-watermark.js` | 49 / 49 |
| `test-video-entry.js` | 18 / 18 |
| `test-deepseek.js` | 30 / 30 |
| `test-bg-reconnect.js` | 27 / 27 |
| `vote-ledger/test-ledger.js` | 51 / 0 失败 |
| 全 JS `node --check` | 全部通过 |
| `test-harness.js` | 489 / 532；43 条失败全为 1.4.x 历史版本与已下线 TapeUP 资产旧断言，**1.5.40 新增失败 0** |

新增专项覆盖：9 变量 / 缺失标识 / 防注入、检索 provider 与超时降级（context 361）；趋势词首次 / 新 / 升 / 降 / 同分钟替换 / 24 次上限、流速两次采样 / 2 分钟节流 / 三档分界 / 热度加成 / rank 回传、`HOT_TRENDS` 落盘与关闭定时不落盘（hot 195）。

## 六、数据边界与合规

- 趋势词只读 X 探索页已渲染的 `[data-testid="trend"]`：名称 / 类别 / 帖子数 / 搜索链接；不滚动、不点击、不发请求、不注入 DOM。
- 浏览增速只由本机对同一帖子多次观察到的公开浏览数计算；2 分钟内重复旁听不记样本，防多标签假爆发。
- 趋势词快照与浏览采样只存 `chrome.storage.local`，最多 7 天 / 24 次，可一键清空；不上传、不共享、不做遥测。
- 升 / 降 / 新是**本机相邻快照对比**，不是平台给出的热度值；X 不给帖子数就不显示，不估算。
- 无新增 permissions（9）/ host_permissions（34）/ 第三方接收方；无远程代码、无动态 `executeScript`；改写与发布仍由用户手动完成。

## 七、已知问题与后续优化建议

1. 趋势词依赖 X 探索页的 `[data-testid="trend"]`；X 改版可能失效，当前降级为空榜并在面板提示，不报错、不猜数据。
2. 浏览增速需要两次有效采样，刚采到的帖子暂无徽标；把 X 页面开着等下一轮即可。
3. 趋势词快照的「新」表示相对上一次本机快照新出现，不等于平台定义的「新上榜」。
4. 本次未做字段解析补全（新版 `user.core`、hashtags、bookmarks、quoteCount、operation name 来源识别）；若后续 X 改版导致旁听漏采，建议按 xTap / x-interceptor 的递归 `__typename==='Tweet'` + operation name 方案单独排期。
5. 第三方趋势 API（DataXAPI / Sorsa 等）需付费 Key、主动请求与新增外发种类，本次按高压边界明确排除；如要做需单独授权并走可选主机授权。
6. 1.5.39 遗留：站内 Grok / 页面 Grok 只注精简上下文；媒体只采 alt / 字幕 / 标题，不做视觉推理；Auto 模式为启发式判定。

## 八、未执行动作

按约定**未执行**：`git commit` / `git push` / GitHub 合并、Chrome Web Store 上传或送审、线上隐私政策与账本重部署。所有改动均留在本地工作区。

## 九、复现命令

```bash
cd /Users/kentermacbook/WorkBuddy/2026-11-05-17-11-26/weibo-x-crosspost-ext
node test-hot.js && node test-context.js && node test-follow.js
shasum -a 256 store/TapePost_1.5.40_store.zip
```
