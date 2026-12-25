# TapePost 1.5.89 交付说明

版本：1.5.89　｜　Manifest V3　｜　Chrome 116+　｜　商店包 63 文件

## 本次修复：爆款雷达信息准确性

1. **趋势名被栏目说明顶替**
   - X 中文界面的趋势栏目说明「中国趋势 / 全球趋势 / 体育 · 趋势」等，旧版不认「中国趋势」，会把它当成趋势名；同名去重后，同栏目的其他趋势全部被丢掉。
   - `hot-core.js` 新增 `trendContextLabel()` 统一识别中英文栏目行（Trending / Trending in China / Sports · Trending / 中国趋势 / 全球趋势 / 体育 · 趋势 等），栏目行只作分类、不再当趋势名。
   - `src/core/hot-reader.js` 扫 `[data-testid="trend"]` 时逐行拆分 `[dir="ltr"]` 文本并丢弃「包含其他行的容器文本」，避免整块拼接文本抢走趋势名或帖子量。
   - `hot-capture.js` 只认真实趋势结构（站内 `/search` 或 `/hashtag` 链接、`tweet_count`、`trend_metadata`、`query` 或 `__typename` 含 Trend），普通带 `url` 的对象不再混进榜单；兼容 `trend_url` 为对象。
2. **帖子量解析**
   - 新增 `trendCount()`：支持「超过 1.2万 条帖子」「12.3K posts」「2,345 条帖子」等任意位置取数。
   - 纯计数行 / 纯标点行不入库；趋势名按小写去重（`#AI` 与 `#ai` 只留一条）。
3. **升降 / 新上榜**
   - 只比较 12 小时内相邻快照；超过 12 小时标 `stale`（雷达不显示升降，今日热点页显示「—」），不再拿几天前旧榜算「↑ / 新」。
   - 同一分钟内更少条目的子集扫描（侧栏 2 条 vs 探索页 20 条）不再覆盖更完整的榜单快照。
4. **相关帖子匹配重写**
   - 旧版把趋势名整串当子串匹配：`AI` 会命中 said / wait / train / email，`US` 会命中 because / must / music。
   - 现在按词元 + 英文词边界匹配；2 字全大写缩写（AI / US / EU 等）区分大小写；多词趋势要求关键词全部出现（或作者 handle 为连写形式）；中文只做整词包含；候选池由 120 扩到 200 条本机热帖。
5. **看板「刷新」真正重扫**
   - 点爆款雷达「刷新」先向已打开的 X 标签页发 `HOT_SCAN` 只读扫描，再重读本机榜单，并提示扫描结果；不再只重读旧快照。

## 边界（未变）

- 仍只读页面已渲染内容与本机快照；不发请求、不读凭证、不落盘新键、不外发。
- 权限 9 项 / 固定 host_permissions 34 条 / content_scripts 3 段 / 后台 onMessage listener 7 个 / 第三方接收方 0 / 商店包 63 文件。

## 测试

- `npm test`：54/54（含新增 `tests/radar-trends.test.cjs` 4 项：中国趋势栏目、容器文本 / 推广位、innerText 回退、看板刷新先 HOT_SCAN）。
- `test-hot.js`：278/278（新增 14 项：AI / US / Art 边界、多词趋势、2 字缩写、大小写去重、子集保护、12 小时旧榜、栏目行、帖子量解析）。
- 其他专项：context 361/0、video-download 214/0、bluev 69/0、growth 265/0、tapeup-removed 61/61、wallet 219/0、bg-reconnect 27/27。

## 商店包

- 路径：`store/TapePost_1.5.89_store.zip`
- 63 文件（与 1.5.88 清单一致），641,968 B
- sha256：`4cad6fafafc9426ca8f44eb610a9cfebfd3a87824a6df3b2b02dbc1cfedd8844`

## 真机确认

1. `chrome://extensions` 重载 TapePost → x.com 按 ⌘⇧R 强刷（弹窗底部应显示 v1.5.89）。
2. 打开右侧看板 → 爆款雷达：趋势名与 X 页面一致（不再出现「中国趋势」独占一条），分类与帖子量对得上。
3. 点 AI / US 等趋势：相关帖子确实提到该词，不再混入无关英文帖。
4. 点「刷新」：会先重新扫描已打开的 X 页面再更新榜单，并显示扫描结果提示。
