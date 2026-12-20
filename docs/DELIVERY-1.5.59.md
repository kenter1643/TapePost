# TapeOut 涨粉神器 1.5.59 · 交付说明与测试报告

**主题**：爆款雷达接入 X 榜单（趋势 + 关联帖子 + 参考改写）· X 页面拓宽 · 帖子访问量按热度分色。

## 一、问题定位

- 右侧看板底部的「爆款雷达」此前只是占位文字，没有数据源；热度采集只在旧路径下抓取，趋势数据未进入本机快照。
- X 页面时间线列默认 600px，宽屏下正文列偏窄；帖子操作栏本身不显示浏览量，也没有按热度区分。

## 二、改动内容

| 位置 | 改动 |
|---|---|
| `hot-core.js` | 新增 `trendKeys()`（去 `#` / 引号 / 括号后按空白与标点拆词，中文≥2 字、英文≥3 字作键）、`relatedPosts()`（按趋势词匹配本机帖子文本与作者）与 `radar(state, now, opts)`：返回 `{trends:[{name,rank,category,count,url,change,delta,posts}], topPosts, summary, updatedAt, lastScanAt}`，每条帖子精简为 id/url/author/text(200)/时间/赞转评览/热度分；`cleanTrend()` 跳过推广位并兼容 `tweet_count` / `tweetCount`、`context` / `category` |
| `src/background/hot.js` | 新增 `HOT_RADAR` 消息（`trendLimit` 默认 8、`postLimit` 默认 3）调用 `HotCore.radar`；`HOT_SCAN` 回包新增 `trends` 计数 |
| `hot-watch.js` | `scanTrends()` 不再限定 `/explore`：遍历任意 X 页面已渲染的 `[data-testid="trend"]`，跳过含 Promoted / 推广 / 赞助 / 广告 的节点，识别排名、趋势名、分类（Trending / Sports / News / 科技 … 及 ` · ` 形式）、帖子量（`posts` / `条帖子`），上限 50 条；监听新增 `TAPEHOT_TRENDS` → `HOT_TRENDS` |
| `hot-capture.js` | 被动旁听 X 响应里的趋势节点（`extractTrendNode`：须有 name，`tweet_count ?? posts_count`，`trend_url || url` 或 `query` 拼搜索链接，跳过 promoted），经 `TAPEHOT_TRENDS` 送入同一链路；帖子与趋势任一未满继续遍历 |
| `src/creator/board.js` | 看板底部「爆款雷达 ›」改成可展开按钮（`aria-expanded` / `aria-controls`），展开 `#radar` 面板：显示「X 榜单 · N 分钟前采集 / 等待采集」、趋势列表（排名 / 趋势名 / 分类 / 帖子量 / 升降，可点选高亮，带原榜链接）、下方「相关帖子 · 趋势名」卡片（作者、正文 3 行截断、赞转评览与热度分、原帖 ↗、复制原文、**参考改写** 调 `HOT_REWRITE` 生成 3 条候选并可逐条复制）；趋势无匹配帖子时用本机最热帖子兜底并注明；无数据时提示滚动采集；`tapeHotStateV1` 变化且面板展开时 600ms 防抖自动重载；底部「今日热点」入口，`dispose` 清理定时器 |
| `src/content/x-enhance.js`（新增，登记 `scripts/entries.json` content 段） | `applyXEnhance()`：按 `xWide` 切换 `html.wbx-x-wide`；`decorateXViews()`：读操作栏 analytics 链接 aria-label / 文案 / `Views` 文本得到浏览量，在每条 `article` 操作栏末尾加 `.wbx-x-views` 徽标，按 `wbxHeatTier(views, likes, reposts, replies)` 分 `low` 普通 / `mid` 活跃 / `warm` 升温 / `hot` 爆款四档写入 `data-tier`，读不到数字不显示；`xViews` 关闭时 `wbxClearViewBadges()` |
| `src/content/settings.js` / `main.js` / `crosspost.js` | `SETTINGS_DEFAULT` 新增 `xWide: true`、`xViews: true`；同步监听 xWide / xViews 变化即时 `applyXEnhance()`；`init()` 与 `scanAndInject()` 接入 `applyXEnhance` / `decorateXViews` |
| `src/brand/surfaces.css` | `html.wbx-x-wide [data-testid="primaryColumn"]` 宽度改为 `clamp(600px, 46vw, 880px)`，内部 `card.wrapper` 同步放宽；`.wbx-x-views` 胶囊徽标四档配色：low 灰、mid 蓝、warm 橙底白字、hot 红橙渐变白字，暗色模式单独调亮 low / mid |
| `popup.html` / `src/popup/settings.js` / `panels.js` | 新增两个开关：「拓宽 X 页面」「帖子访问量 · 按热度分色」，默认开，即时保存并同步 |
| 版本与资料 | 1.5.59：manifest / 7 个页面徽标 / `connection.js` / 4 个静态兜底 JS / README（新增 1.5.59 小节）/ DEVELOPMENT / listing.json 各字段（含详细描述首条）/ 三份隐私政策 / Obsidian 教程（新增 十二·二六 1.5.59 小节） |
| 测试 | `test-hot.js` 新增 4c 爆款雷达用例（趋势解析、推广过滤、`trendKeys`、关联排序、空匹配兜底、字段齐全、真实载荷 `trend_results` 只发非推广趋势）、后台 `HOT_RADAR` 断言、watch 新断言（不限 explore、跳推广、识别分类与帖子量）；`test-follow.js` 新增看板雷达与 X 页面拓宽 / 访问量徽标的静态断言；版本断言统一升到 1.5.59 |

## 三、边界不变

- 只读 X 页面已渲染的 DOM（趋势节点、浏览量数字）与本机 `chrome.storage.local` 快照，被动旁听 X 自身响应；不主动向 X 发请求、不读 Cookie / 授权头、不估算热度、不新增第三方接收方；发布、回复仍由用户手动完成。
- `permissions` 仍 9 项，固定 `host_permissions` 仍 34 条，`content_scripts` 仍 3 段，后台仍 7 个 listener，商店包仍 59 文件。

## 四、测试

`npm test` 13/13；`test-ai-comments` 50/50；`test-bluev` 48/48；`test-comment-style` 59/59；`test-comment-write` 68/68；`test-context` 361/361；`test-hot` 206/206；`test-video-download` 213/213；`test-follow` 419/419（含 zip 逐字节一致）；`test-tapeup-removed` 61/61；`test-growth` 256/256；`test-bg-reconnect` 27/27；`test-deepseek` 30/30。

## 五、真机核对清单

1. `chrome://extensions` 重新加载 TapePost 1.5.59，刷新 x.com/home。
2. 看板底部点「爆款雷达 ›」：展开看到 X 榜单趋势（排名 / 趋势名 / 分类 / 帖子量），点某个趋势看下方关联帖子；点「参考改写」在已配置 DeepSeek / xAI Key 时返回 3 条候选并可复制。
3. X 页面时间线列较旧版变宽；每条帖子操作栏末尾出现「浏览 N」徽标，颜色随浏览量 / 互动由灰 → 蓝 → 橙 → 红橙渐变。
4. 弹窗取消勾选「拓宽 X 页面」「帖子访问量」后即时恢复原状，重新勾选再出现。

## 六、交付物

- `store/TapePost_1.5.59_store.zip`：59 文件，639,022 字节，sha256 `60af871566595ff76a11bbc0d667f254ff4d65e2c9ca24226f0269121545ba3d`。
- 本机副本：`~/Downloads/TapePost_1.5.59/`（zip、unpacked、listing.json、本说明）。
