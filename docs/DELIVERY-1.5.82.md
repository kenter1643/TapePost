# TapePost 1.5.82 交付说明（2026-12-24）

## 本次改什么

1. **类别与关键字分开**：原来挤在一个胶囊里的 `类别｜关键词1·关键词2`（且只显示前 2 个关键词）改为：**类别一个胶囊 + 每个关键字各自一个独立胶囊**，全部关键字都显示，胶囊之间留 3px 间距。
2. **长度根据字数显示**：去掉 `max-width:122px/138px` 与 `overflow:hidden` / `text-overflow:ellipsis` 截断，每个胶囊 `width:auto; max-width:none; white-space:nowrap`，按文字长度自动撑开——`AI` 短、`TapeLiquid` 长。
3. **不同关键字不同颜色**：本机 8 色调色板按关键字文本哈希取色，**同一标签内互不重复并避开类别色**；同一关键字每次颜色一致。类别胶囊用类别色（生态橙 / 建设者紫 / AI 青 / 项目绿 / Web3 黄 / 成员灰 / 普通用户灰），关键词胶囊用各自颜色做描边 + 染色底 + 彩色文字。
4. **生效位置**：信息流作者名字行（`@handle` 后）、X 账号列表（`UserCell`）头像下、个人主页头像下；成员管理页卡片的 `#关键词` 胶囊也同步用同一套关键词颜色。

## 改动细节

- `member-tags.js`
  - 新增 `KW_PALETTE`（`#60a5fa` 蓝 / `#f472b6` 粉 / `#4ade80` 绿 / `#facc15` 黄 / `#c084fc` 紫 / `#fb923c` 橙 / `#2dd4bf` 青 / `#f87171` 红）、`hashStr`、`hexRgb`、`colorDist`、`kwColors(keywords, categoryColor)`。
  - `kwColors`：以「关键字小写文本的哈希」决定调色板起点，向后扫描；若候选色与已用色（含类别色）RGB 距离 < 100 则跳过，否则取距离最大者，保证同标签内不撞色、不撞类别色。
  - `autoMeta` / `meta` 返回值新增 `keywordColors`（与 `keywords` 等长同序）；导出 `KW_PALETTE`、`kwColors`。
- `avatar-fire.js` → `content.js`
  - 新增 `tagParts(tagInfo)`（过滤与类别同名的关键词，配对 `{text, color}`）与 `tagSig(tagInfo, parts)`（复用比对签名）。
  - `newTag(tagInfo, parts)` 生成透明容器 `.tp-fire-tags`（`data-cat` / `data-sig` / `--tp-cat` / `title`）+ `span.tp-tag.tp-tag-cat`（类别文字）+ 每个关键词一个 `span.tp-tag.tp-tag-kw`（`--tp-kw` 各自颜色）。
  - 复用比对全部改用 `data-sig`（名字行 `nameTags`、相邻兄弟复用、头像下 `oldTags`），不再用拼接文本比较；不再拼 `｜`、不再 `slice(0,2)`。
- `src/brand/surfaces.css` → `tapepost.css`
  - 重写标签样式：`.tp-fire-tags` 改为透明 flex 容器（`gap:3px`、`width:max-content`、`max-width:none`）；`.tp-tag` 单个胶囊 `width:auto; max-width:none; overflow:visible; white-space:nowrap; padding:0 7px`；`.tp-tag-cat` 用 `color-mix` 以 `--tp-cat` 做染色底 + 描边 + 微光；`.tp-tag-kw` 以 `--tp-kw` 做染色底 + 描边 + 彩色文字。
  - 头像下尺寸（14px 高 / 8.5px 字）、个人主页尺寸（18px 高 / 10px 字）分别覆写；普通用户类别胶囊保持中性灰。
- `members.js` / `members.css`
  - 成员卡片 `#关键词` 胶囊写入 `--tp-kw`，`.m-kw` 用 `color-mix` 与 `var(--tp-kw)` 上色，和 X 页面一致。
- 测试：`tests/member-tags.test.cjs` 新增每个成员 `keywordColors` 数量 / 唯一性 / 不等于类别色断言与具体样例；`tests/avatar-fire.test.cjs` 更新 1.5.80 断言并新增 1.5.82 用例；`test-hot.js` 新增 1.5.82 接线断言并同步版本 / listing / Obsidian 断言；其余测试同步版本与首条描述。
- 文档：`README.md`、`DEVELOPMENT.md`、`store/listing.json`（全字段前置 1.5.82 说明、`version`）、三份隐私政策（新增 1.5.82 本机条目并升适用版本）、Obsidian 教程新增「十二·四十九、1.5.82」、版本 1.5.81 → 1.5.82。

## 标签判断规则（本机，不联网）

### 类别（按顺序匹配账号名小写，命中第一个即停）

| 顺序 | 类别 | 颜色 | 规则 |
| --- | --- | --- | --- |
| 1 | 生态 | `#ff913d` 橙 | `/tapeout\|bem\|tapeup\|tapemine\|tapeliquid\|tapeai/` |
| 2 | 建设者 | `#a78bfa` 紫 | 在 21 位公开社区建设者名单内：`bruceblue martin23_sen cryptoloser9 93bitmap benson_doge boostbob spongemochi xiaozhanyangx thewhochen zhuoning293 dreamxthat ywweb3 runes_leo yikunchen1983 longsun5991 aibtctap web3xjq xing8047 blmario669 yeerya web3diandian` |
| 3 | AI | `#22d3ee` 青 | `/(^\|[^a-z])ai(?=$\|bot\|agent\|[^a-z])\|ai$\|agent\|(^\|[^a-z])bot($\|[^a-z])/` |
| 4 | 项目 | `#34d399` 绿 | `/protocol\|labs\|dao\|chain/` |
| 5 | Web3 | `#fbbf24` 黄 | `/bitcoin\|btc\|crypto\|web3\|0x\|degen\|gold\|eth\|coin/` |
| 6 | 成员 | `#9aa4b2` 灰 | 在 TapeOut 成员名单内，但未命中 1~5 |
| 7 | 普通用户 | `#8b93a1` 灰 | 不在名单、未命中 1~5（时间线普通账号） |

### 关键词（按顺序匹配账号名小写，去重，最多 4 个）

| 关键词 | 匹配规则 | 关键词 | 匹配规则 |
| --- | --- | --- | --- |
| TapeOut | `/tapeout/` | Agent | `/agent/` |
| TapeUp | `/tapeup/` | Bot | `/bot/` |
| TapeLiquid | `/tapeliquid/` | Scan | `/scan/` |
| TapeMine | `/tapemine/` | World | `/world/` |
| TapeAI | `/tapeai\|aiagent/` | Labs | `/labs/` |
| BEM | `/bem/` | DAO | `/dao/` |
| Protocol | `/protocol/` | 中文 | `/chinese/` |
| BTC | `/bitcoin\|btc/` | Tape | `/tape/` |
| Crypto | `/crypto/` | Degen | `/degen/` |
| Web3 | `/web3/` | Gold | `/gold/` |
| 0x | `/0x/` | AI | `/(^\|[^a-z])ai(?=$\|bot\|agent\|[^a-z])\|ai$/` |
| | | 额外 | 若已有 TapeOut/TapeUp/TapeLiquid/TapeMine/TapeAI，则移除单独的 `Tape` |

- 与类别显示名相同的关键词不再重复显示（例如类别 `AI` 不显示关键词 `AI`；`TapeAIAgent` 类别生态，关键词 `TapeAI`、`Agent` 保留）。
- 手动覆盖优先：成员管理页「改标注」写入本机 `tpMemberTagsV1`，类别与关键词都以手动为准，关键词颜色按同一算法自动分配。

### 关键词配色算法

- 8 色调色板：`#60a5fa` 蓝、`#f472b6` 粉、`#4ade80` 绿、`#facc15` 黄、`#c084fc` 紫、`#fb923c` 橙、`#2dd4bf` 青、`#f87171` 红。
- 起点 = 关键字小写文本的 32 位哈希 mod 8；依次向后找第一个与「已用色（含类别色）」RGB 距离 ≥100 的颜色，找不到则取距离最大者；同一标签内每个关键词颜色必不相同。

### 配色样例（取自测试）

| 账号 | 类别胶囊 | 关键词胶囊 |
| --- | --- | --- |
| `TapeOutWorld` | 生态（橙） | `TapeOut` 紫 `#c084fc`、`World` 绿 `#4ade80` |
| `TapeAIAgent` | 生态（橙） | `TapeAI` 绿 `#4ade80`、`Agent` 蓝 `#60a5fa` |
| `stave_aibot` | AI（青） | `Bot` 橙 `#fb923c`（`AI` 与类别同名不重复显示） |
| `cryptoJane` | Web3（黄） | `Crypto` 粉 `#f472b6` |
| `aibtctap` | 建设者（紫） | `BTC` 黄 `#facc15` |
| `random_timeline_user` | 普通用户（灰） | 无关键词（仅类别胶囊） |

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `member-tags.js` | 新增 8 色调色板与 `kwColors`；`meta` / `autoMeta` 输出 `keywordColors` |
| `avatar-fire.js` → `content.js` | 新增 `tagParts` / `tagSig`；`newTag` 生成类别 + 关键词独立胶囊；复用比对改用 `data-sig` |
| `src/brand/surfaces.css` → `tapepost.css` | 重写标签样式：透明容器、胶囊自适应宽度、类别 / 关键词分色（`color-mix`） |
| `members.js` / `members.css` | 成员卡片关键词胶囊同步分色 |
| `tests/avatar-fire.test.cjs` / `tests/member-tags.test.cjs` / `test-hot.js` / `test-context.js` / `test-video-download.js` / `test-bluev.js` / `test-follow.js` | 新增 1.5.82 断言与版本同步 |
| `manifest.json`、7 个 HTML 徽标、静态兜底 js、`connection.js`、`prices.js`、`popup.js` | 版本 1.5.82 |
| `README.md` / `DEVELOPMENT.md` / `store/listing.json` / 三份隐私政策 / Obsidian 教程 | 1.5.82 说明与版本同步 |

## 边界变化

- 9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、后台 7 个 listener 均不变。
- 商店包仍 **68 文件**（无新增 / 删除运行时文件，只更新既有 `content.js` / `tapepost.css` / `members.js` / `members.css`）。
- 不新增存储键、网络请求、外发或第三方接收方；关键词颜色由本机固定调色板推导。发布与回复仍由用户手动完成。

## 测试结果

- `npm test`：37/37 通过（含 `npm run check`）
- `test-hot.js`：267/267 通过
- `test-context.js`：361 通过 / 0 失败
- `test-video-download.js`：213/213 通过
- `test-bluev.js`：69/69 通过
- `test-growth.js`：273 通过 / 0 失败
- `test-follow.js`：424/424 通过
- `test-tapeup-removed.js`：61/61 通过
- `test-wallet-vote-assets.js`：219 通过 / 0 失败
- `tests/avatar-fire.test.cjs`：9/9、`tests/member-tags.test.cjs`：4/4
- 本机 mock（`/tmp/tp-182-mock`，浏览器截图核对）：类别与关键词独立胶囊、宽度随字数（`TapeOut` 明显长于 `World` / `AI`）、关键词颜色互不相同、普通用户仅灰色类别胶囊。

## 商店包

- `store/TapePost_1.5.82_store.zip`：68 文件（与 1.5.81 文件清单一致），706,183 字节，sha256 `8ffebb1caf4f99f396a90ffbdb44eaa90378e7dedfa3e4d6992c03da4822a635`
- 本地交付：`~/Downloads/TapePost_1.5.82/`（zip / unpacked / listing.json / DELIVERY）与 `~/Downloads/TapePost_1.5.82_store.zip`

## 真机确认

1. `chrome://extensions` 重新加载 TapePost。
2. x.com 按 ⌘⇧R 强刷，弹窗底部显示 `v1.5.82`。
3. 浏览时间线：作者名字行 `@handle` 后，类别一个胶囊，后面每个关键字各一个独立胶囊；字数多的胶囊更长，不同关键字颜色不同（如 `TapeOut` 紫、`World` 绿）。
4. 打开关注 / 粉丝列表：头像下方同样是独立的类别胶囊 + 关键词胶囊；普通账号只有灰色「普通用户」胶囊。
5. 成员管理页：卡片上 `#关键词` 胶囊颜色与 X 页面对应关键词一致。
