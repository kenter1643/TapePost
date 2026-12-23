# TapePost 1.5.83 交付说明（2026-12-24）

## 本次改什么

1. **标签规则通用化，不再依赖 TapeOut 名单**：`member-tags.js` 的类别与关键词规则从「只看账号名」扩展为「账号名 + 当前 X 页面已渲染的简介（bio）」都能识别，普通账号也能打上类别与关键词。
2. **bio 从当前页面读取**：`avatar-fire.js` 的 `collectBios()` 读取 `[data-testid="UserDescription"]`（资料卡 HoverCard、账号列表 UserCell、个人主页），只存当前标签页内存 `bios` Map（上限 3000 条），刷新即清空；不请求、不读取接口、不上传、不新增存储键。
3. **类别 7 类 → 13 类**：保留 生态 / 建设者 / AI / Web3 / 项目 / 成员 / 普通用户，新增 **开发、金融、设计、创作、学术、创业**（各自配色，成员页下拉与筛选自动跟随）。
4. **关键词 20+ 条 → 99 条（98 个关键词）通用词典**：除 TapeOut 原名（TapeOut / TapeUp / TapeLiquid / TapeMine / TapeAI / BEM / Tape）外，覆盖加密、AI、开发、金融、商业、创作、设计、媒体、生活方式、学术、医疗、法律等；每个账号最多显示 **5 个**关键词（原 4 个），仍各自独立配色。

## 改动细节

- `member-tags.js`
  - 新增 `MAX_KEYWORDS = 5`、`cleanBio()`、`keywordsOf(handle, bio)`。
  - `CATEGORIES` 每项 `test(h, b)` 同时看账号名小写与 bio 小写；bio 用词边界 / 中文词，避免词内误判（如 `bemused` 不会误中 `BEM`、`worldview` 不会误中 `World`）。
  - `KW_RULES` 条目为 `[regex, 关键词]` 或 `[regex, 关键词, bioRegex]`（第 3 项是 bio 里更严格的词边界匹配）。
  - `autoMeta(handle, isMember, bio)` / `meta(handle, override, isMember, bio)` 增加 bio 参数；手动标注（`tpMemberTagsV1`）仍优先于自动规则。
  - 导出新增 `MAX_KEYWORDS`、`cleanBio`。
- `avatar-fire.js` → `content.js`
  - 新增 `bios` Map、`RESERVED_PATHS`、`collectBios()`；`paint()` 开头调用 `collectBios()`，`tagApi.meta(handle, tagStore[handle], member, bios.get(handle) || '')`。
  - `MutationObserver` 额外监听 `[data-testid="UserDescription"]` 新增，资料卡打开 / 列表刷新后自动重算标签。
  - 仅当页面已渲染出 bio 时才参与计算（例如先悬停头像弹出资料卡，该账号在时间线名字行的标签随后按 bio 更新）。
- 样式未改（仍沿用 1.5.82 的独立胶囊 + 关键词分色）；`members.js` / `members.css` 无需改动。
- 边界不变：9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、7 个后台 listener、第三方接收方 0；无新增运行时文件，商店包仍 68 文件。

## 标签判断规则（本机，不联网）

### 类别（按顺序匹配，命中第一个即停；`h` = 账号名小写，`b` = bio 小写）

| 顺序 | 类别 | 颜色 | 命中条件（账号名 或 bio） |
| --- | --- | --- | --- |
| 1 | 生态（TapeOut 生态） | `#ff913d` | 账号名含 tapeout / bem / tapeup / tapemine / tapeliquid / tapeai；bio 出现这些词或「BEM 生态 / 社区 / builder」 |
| 2 | 建设者（社区建设者） | `#a78bfa` | 公开文章点名的 21 位 handle，或 bio 写「社区建设者 / TapeOut builder / BEM 建设者」 |
| 3 | AI | `#22d3ee` | 账号名：独立 ai / aibot / *AI 结尾 / agent / 独立 bot；bio：ai、aigc、agi、llm、gpt、chatgpt、openai、claude、gemini、agent、prompt、machine learning、deep learning、人工智能、大模型、智能体、机器学习、深度学习、提示词、生成式 |
| 4 | Web3 | `#fbbf24` | 账号名：bitcoin / btc / crypto / web3 / 0x / degen / gold / eth / coin；bio：bitcoin、btc、eth、ethereum、crypto、blockchain、defi、nft、solana、airdrop、staking、wallet、token、dao、meme、mining、layer2/l2、0x 地址，或 区块链 / 加密 / 数字货币 / 虚拟货币 / 币圈 / 空投 / 质押 / 钱包 / 以太坊 / 比特币 / 挖矿 / 矿工 |
| 5 | 开发（开发者 / 技术） | `#3b82f6` | 账号名含 dev / developer / engineer / programmer / coder / 前端 / 后端 / 全栈 / 开源 / github / 代码；bio：developer、dev、engineer、programmer、coder、devops、frontend、backend、fullstack、open source、github、solidity、rust、python、javascript、typescript、react、vue、golang、ios、android、flutter、kubernetes、docker、aws、sre，或 开发者 / 程序员 / 码农 / 工程师 / 前端 / 后端 / 全栈 / 开源 / 写代码 / 独立开发 / 软件开发 |
| 6 | 金融（金融 / 交易） | `#eab308` | 账号名含 trader / trading / invest / quant / stock / fund / finance / vc / 资本；bio：trader、trading、investor、investing、investment、quant、stocks、equity、fund、finance、financial、forex、futures、vc、venture、hedge fund，或 交易员 / 做交易 / 操盘 / 量化 / 投资 / 股票 / 炒股 / 美股 / A股 / 港股 / 基金 / 金融 / 财经 / 券商 / 投行 / 创投 / 风投 / 外汇 / 期货 |
| 7 | 创作（内容创作者） | `#ec4899` | 账号名含 creator / blogger / writer / author / youtuber / kol / media / news；bio：creator、blogger、youtuber、influencer、kol、writer、author、journalist、reporter、podcaster、podcast、newsletter、media，或 自媒体 / 博主 / 创作者 / 主播 / up主 / 公众号 / 播客 / 作家 / 写作 / 作者 / 写手 / 记者 / 媒体 / 新闻 |
| 8 | 设计（设计 / 艺术） | `#14b8a6` | 账号名含 design / artist / photo / illust / draw；bio：designer、design、ui、ux、artist、illustrator、illustration、photographer、photography、painter、architect，或 设计师 / 设计 / 插画 / 画师 / 画家 / 摄影 / 艺术 / 建筑 |
| 9 | 学术（学术 / 研究） | `#8b5cf6` | 账号名含 prof / doctor / phd / research / science / academic；bio：phd、professor、researcher、research、scientist、academic、lecturer、postdoc、university、college、student、undergrad、graduate、master，或 博士 / 教授 / 研究员 / 科研 / 学者 / 研究 / 大学 / 学院 / 学生 / 研究生 / 硕士 / 学术 |
| 10 | 创业（商业 / 创业） | `#f43f5e` | 账号名含 founder / ceo / cto / coo / startup / 创业 / indie / product / 产品经理 / 运营 / 营销 / growth / marketing；bio：founder、co-founder、ceo、cto、coo、cfo、entrepreneur、startup、indie、indie hacker、maker、product manager、product、marketing、growth、sales、business、consultant、consulting、brand，或 创业 / 创始人 / 合伙人 / 独立开发 / 产品经理 / 运营 / 营销 / 增长 / 销售 / 商务 / 咨询 / 品牌 |
| 11 | 项目（项目 / 协议） | `#34d399` | 账号名含 protocol / labs / dao / chain；bio 出现 protocol / labs / dao / chain / 协议 / 公链 |
| 12 | 成员（社区成员） | `#9aa4b2` | 名单成员且以上均未命中 |
| 13 | 普通用户 | `#8b93a1` | 非名单账号且以上均未命中（时间线 / 列表兜底） |

### 关键词（账号名或 bio 命中即加，去重后最多 5 个，每个关键词独立配色）

- **TapeOut 生态**：TapeOut / TapeUp / TapeLiquid / TapeMine / TapeAI / BEM / Tape / Scan / World / Labs / DAO / 中文
- **加密 / Web3**：Protocol / BTC / Crypto / Web3 / 0x / Degen / Gold / ETH / Solana / 区块链 / DeFi / NFT / 空投 / 质押 / 挖矿 / L2 / Meme / 钱包 / 交易所 / 合约
- **AI / Agent**：AI / Agent / Bot / LLM / AIGC / ML / Prompt / 机器人 / 自驾
- **开发 / 技术**：独立开发 / 开发者 / 工程师 / 前端 / 后端 / 全栈 / 开源 / GitHub / DevOps / Rust / Python / JS / 移动端 / 安全 / 数据 / 云
- **金融 / 交易**：量化 / 交易 / 投资 / VC / 金融 / 股票 / 基金 / 外汇
- **商业 / 创作 / 设计 / 媒体**：创业 / 产品 / 运营 / 品牌 / 商务 / 咨询 / 独立开发 / 创作者 / 写作 / 媒体 / 设计 / 艺术 / 摄影 / 视频 / 音乐 / 游戏 / 动漫 / 电影
- **生活方式 / 学术 / 医疗 / 法律**：旅行 / 美食 / 运动 / 宠物 / 阅读 / 哲学 / 心理 / 历史 / PhD / 教授 / 研究 / 学生 / 教育 / 医疗 / 健康 / 法律
- 与类别同名的关键词（如 AI 类里的 `AI`）显示时自动过滤，避免重复；手动标注（成员管理页「改标注」）仍优先。

## 测试与打包

- `npm run build` / `npm test`：39/39 通过（含新增 1.5.83 bio 分类用例）。
- 专项：`test-hot.js` 267/267、`test-context.js` 361/0、`test-video-download.js` 213/0、`test-bluev.js` 69/0、`test-growth.js` 273/0、`test-follow.js` 418/418、`test-tapeup-removed.js` 55/55、`test-wallet-vote-assets.js` 219/0。
- 文档：`README.md`、`DEVELOPMENT.md`、`store/listing.json`（全字段前置 1.5.83 说明、`version`）、三份隐私政策（新增 1.5.83 条目并升适用版本）、Obsidian 教程新增「十二·五十、1.5.83」、版本 1.5.82 → 1.5.83。
- 商店包：`store/TapePost_1.5.83_store.zip`，68 文件。
