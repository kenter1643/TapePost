# TapeOut 涨粉神器 1.5.39 交付说明与测试报告

> 对应需求：《X 智能互动助手插件升级任务书 V2.0》
> **说明：V2.0 是功能集/任务书代号，插件 manifest 版本按既有规则仍为 1.5.39 补丁号。**
> 交付日期：2026-11-29　｜　基线：1.5.38　｜　产品名保持「TapeOut 涨粉神器」

---

## 一、交付物与指纹

| 项目 | 内容 |
| --- | --- |
| 插件版本 | `1.5.39`（Manifest V3，Chrome 116+） |
| 商店包（仓库内） | `/Users/kentermacbook/WorkBuddy/2026-11-05-17-11-26/weibo-x-crosspost-ext/store/TapePost_1.5.39_store.zip` |
| 商店包（Downloads） | `/Users/kentermacbook/Downloads/TapePost_1.5.39/TapePost_1.5.39_store.zip` |
| 可加载解包目录 | `/Users/kentermacbook/Downloads/TapePost_1.5.39/unpacked/`（根目录即 `manifest.json`，可直接「加载已解压的扩展程序」） |
| 上架资料 | `/Users/kentermacbook/Downloads/TapePost_1.5.39/listing.json` |
| 本报告 | `docs/DELIVERY-1.5.39.md`，同名副本在 Downloads 交付目录 |
| 包内文件数 | **50**（1.5.38 为 44，新增 6 个静态运行时文件） |
| 包大小 | 565,784 字节 |
| SHA-256 | `cdd17298082935a51a34efa257707ae89419d44092f518f6a6fcad948cf06f8c` |
| 权限基线 | `permissions` **9 项**，`host_permissions` **34 条**，`content_scripts` **3 段**，均**未增加** |

校验结论：50 个文件与工作区源码**逐字节一致**；包内 `manifest.json` 为 1.5.39 / 9 项权限 / 34 条主机 / 3 段注入；不含任何 `test-*.js`、`tapeup-price.js`、`.DS_Store`；历史包（含 1.5.38）未被改写。

---

## 二、新增与修改文件清单

### 2.1 新增运行时文件（6 个，全部进商店包）

| 文件 | 职责 | 运行 world / 位置 |
| --- | --- | --- |
| `context-core.js` | V2.0 纯逻辑层（UMD）：9 变量注册表、缺失标识、不可信数据隔离、评论区清洗、五维权重归一、5 风格、Fast/Deep/Auto 判定、关键词提取、上下文预算、变量替换、结果解析、采集摘要 | 后台 / MAIN / ISOLATED / 扩展页共用；不碰 DOM、chrome、网络 |
| `context-capture.js` | X 页面上下文采集：正文、评论区、作者昵称/@handle/简介、作者回复、引用推文、长帖、图片 alt / 视频标题字幕；只读已渲染 DOM，合并 MAIN world 缓存 | ISOLATED，`document_idle` |
| `context-api-capture.js` | 被动旁听 X 自己收到的 GraphQL 响应，用 `clone().text()` 摘公开字段补 DOM 读不到的 bio / quoted / 互动数 | MAIN，`document_start` |
| `search-service.js` | 可插拔联网检索（UMD）：7 种 provider、`AbortController` 超时与取消、Key 脱敏、来源排序、失败降级 | 后台 `importScripts` |
| `context.html` | 「智能互动设置」独立页：模式、采集数量/超时/预算、五维权重、检索服务、9 变量说明与快捷插入、数据边界说明 | 扩展页 |
| `context.js` | 设置页读写：`CTX_CONFIG_GET/SET`、`CTX_SEARCH_TEST`、`CTX_PERMISSION_REQUEST`、Key 清除与版本动态读取 | 扩展页 |

### 2.2 新增测试文件（1 个，不进包）

| 文件 | 说明 |
| --- | --- |
| `test-context.js` | V2.0 专项离线自检，**361 通过 / 0 失败**；覆盖 9 变量、缺失标识、防注入隔离、评论清洗排序、权重归一、Auto 判定、预算裁剪、旧链路逐字节兼容、检索 provider mock / 超时降级、MAIN + ISOLATED 采集模拟、接线与合规断言 |

### 2.3 修改的运行时文件

| 文件 | 1.5.39 改动 |
| --- | --- |
| `manifest.json` | 版本 1.5.39；MAIN 段追加 `context-core.js` → `context-api-capture.js`；ISOLATED 段在 `growth-watch.js` 后追加 `context-core.js` → `context-capture.js`，`follow-overlay.js` 仍收尾 |
| `background.js` | 静态加载 3 个 V2 模块；`getGrokConfig()` 读新配置键 + `ctxConfigOf()`；`prepareV2Context()` 做模式判定/检索/降级；`v2Info()` 回诊断与 `ctxPreviewOf()` 采集预览；`callGrok()` 回 `usage`；主 listener 复用新增 `CTX_CONFIG_GET/SET`、`CTX_SEARCH_TEST`、`CTX_PERMISSION_REQUEST/CHECK` 五条路由（**监听器仍 7 个**） |
| `grok.js` | **旧 `buildCommentMessages()` 一行未改**；新增 `v2CommentPromptFor()`、`V2_DEFAULT_COMMENT_PROMPT`、`buildRichCommentMessages()`、`compactContextText()` |
| `content.js` | 采集请求 `requestPageContext()`（同步入口 + 事件兜底 + 超时降级）、等待浮层阶段提示、候选面板 V2 UI（三模式切换 / 采集摘要 / **可折叠采集结果预览** / 降级原因 / 检索来源 / 耗时与 Token / 重新生成 / 一键复制全部） |
| `popup.html` / `popup.js` | 新增「🧠 智能互动设置」入口、评论提示词 9 变量快捷插入 chips、模式摘要、加载 `context-core.js` |
| `panel.html`、`follow.html`、`hot.html`、`growth.js`、`hot.js`、`popup.js` 注释 | 版本徽标 / catch 兜底统一到 `1.5.39` |

### 2.4 修改的文档、合规与测试断言

| 文件 | 改动 |
| --- | --- |
| `README.md` | 顶部版本 1.5.39 + 新增「1.5.39：X 智能互动助手 V2.0 功能集」章节 |
| `store/listing.json` | 版本、详细描述、单一用途、权限 justification、数据披露、第三方接收方、凭证说明、一致性说明、发布清单（50 文件）全部同步 |
| `docs/privacy.html`、`store/privacy-site/index.html`、`../vote-ledger/privacy.html` | 适用版本 1.5.39；新增本机上下文采集 / 不落盘 / 深度检索端点自填 / 失败降级 / 不可信数据隔离 / 手动发布 / 不新增固定权限说明 |
| `docs/index.html` | 新增 card 08「智能互动 · 读懂上下文再评论」，页脚 1.5.39 |
| Obsidian 教程 | `TapePost信仰者工具小白教程-2026-11-14.md`：`version: 1.5.39` + 新增「十二·六、1.5.39 新玩法」章节 |
| `test-ai-comments.js`、`test-follow.js`、`test-hot.js`、`test-tapeup-removed.js` | 同步 1.5.39 断言、44 → 50 文件清单、V2 注入顺序、监听器数量、上架资料描述 |

---

## 三、配置与使用说明

### 3.1 安装 / 加载

1. 打开 `chrome://extensions`，开启「开发者模式」。
2. 两种方式二选一：
   - 「加载已解压的扩展程序」→ 选 `/Users/kentermacbook/Downloads/TapePost_1.5.39/unpacked/`；
   - 或把 `TapePost_1.5.39_store.zip` 解压到任意目录后再加载。
3. 若是覆盖旧版，加载后刷新已打开的 X 标签页。
4. 原有 API 配置（DeepSeek / xAI / 站内 Grok）、评论条数、钱包、行情、互F、增长计划、今日热点设置**全部保留**，无需重填。

### 3.2 入口

| 位置 | 操作 |
| --- | --- |
| 插件弹窗顶部 | 「🧠 智能互动设置」→ 打开 `context.html` |
| 弹窗「评论提示词」旁 | 9 个变量 chips，点一下插入到提示词光标处 |
| X 回复框右侧「AI 评论」 | 生成时自动采集上下文；候选面板顶部可切模式、看预览、重新生成、复制全部 |

### 3.3 三种工作模式

| 模式 | 行为 | 适用场景 |
| --- | --- | --- |
| **Fast（默认）** | 不联网检索，低 Token，只用本机采集的上下文 | 日常互动、绝大多数评论 |
| **Deep** | 提取关键词 → 调用户配置的检索服务 → 结果注入 `{SEARCH_CONTEXT}`；**失败一律自动降级 Fast 并给出原因** | 专业主题、含数据/时效事实、需要案例背景 |
| **Auto** | 按专业主题词、数据/时效表达、正文长度、寒暄词、疑问句做启发式评分自动选 fast/deep；候选面板可随时手动覆盖 | 不想手动切模式 |

### 3.4 9 个提示词变量

| 变量 | 含义 | 优先级 | 未采到时 |
| --- | --- | --- | --- |
| `{POST}` | 原推文正文 | P0 | 后台用消息里的正文兜底；正文为空则取消生成 |
| `{COMMENTS}` | 已清洗排序的评论区（含当前正在查看的评论置顶） | P0 | `（未获取到）` |
| `{AUTHOR}` | 作者昵称 + @handle | P0 | `（未获取到）` |
| `{AUTHOR_REPLIES}` | 作者在评论区的可见回复 + 可见文本统计 | P0 | `（未获取到）` |
| `{AUTHOR_BIO}` | 公开简介 | P1 | `（未获取到）` |
| `{QUOTED_POST}` | 引用推文正文 | P1 | `（未获取到）` |
| `{THREAD}` | 长帖 / 串帖上下文 | P1 | `（未获取到）` |
| `{SEARCH_CONTEXT}` | 深度模式检索背景（附来源，标注未核实） | P1 | `（未获取到）` |
| `{MEDIA_DESCRIPTION}` | 图片 alt、视频标题/字幕/描述 | P2 | `（未获取到）` |

规则：**任何 `{XXX}` 都不允许未替换就发给模型**——已注册的按值注入，未注册的一律替换成缺失标识并记入 `unresolved`；用户自定义模板删掉 `{POST}` 时，正文自动补到提示词末尾。所有外部数据用 `<<<XXX_BEGIN>>> … <<<XXX_END>>>` 包裹，系统指令明确忽略其中任何试图改写角色、系统指令或输出格式的内容。

### 3.5 评论区采集

- 默认前 **20 条有效评论**，设置页可配 1~50。
- 去重（id + 文本 + handle）、广告/引流/无意义内容过滤、按「作者回复优先 → 互动量」排序。
- 作者回复单独成段，并给出「可见回复条数 / 平均字数 / 含提问 / 含数字」等**可观察统计**，不编造作者性格或身份。
- 支持「针对当前正在查看的评论生成回复」：该评论置顶注入 `{COMMENTS}`，质量控制要求至少一条候选直接回应它。
- 只在推文详情页采评论区，避免把时间线上无关推文当评论。

### 3.6 五维权重与 5 种风格

| 维度 | 默认 |
| --- | --- |
| 原文理解与观点匹配 | 30% |
| 增量信息与专业洞察 | 25% |
| 情绪价值与同频共鸣 | 20% |
| 评论区差异化分析 | 15% |
| 互动引导与表达技巧 | 10% |

设置页支持数字输入 / 滑块、**任意比例自动归一化到总和 100%**、恢复默认、本地持久化（`storage.sync`），实时注入提示词。5 种风格：同频共鸣型 / 哲学思考型 / 专业洞察型 / 幽默互动型 / 深度提问型。质量控制：不重复原文与评论区观点、5 条不同义、禁止虚构数据案例与个人经历、禁止 AI 模板腔、允许理性补充与不同意见、每条默认 ≤180 字符、中文推文中文回复 / 英文推文英文回复、**保留既有 JSON 数组输出协议**。

> 注意：X 站内 Grok / 页面 Grok 历史上会拒答复杂角色与格式指令（1.4.18 结论），所以这两条链路只注入 `compactContextText()` 精简上下文；完整五维权重 + 5 风格只在 **DeepSeek / xAI API 模式**生效。

### 3.7 联网检索服务配置

| provider | 端点 | 是否需要 Key | 是否需要额外主机授权 |
| --- | --- | --- | --- |
| `none` | — | 否 | 否（深度模式自动降级 Fast） |
| `aiBrowse` | **复用已配置的 AI 端点**（DeepSeek / xAI） | 否（用现有 AI Key） | **否，不新增域名** |
| `tavily` | `https://api.tavily.com/search` | 是 | 是 |
| `serper` | `https://google.serper.dev/search` | 是 | 是 |
| `brave` | `https://api.search.brave.com/res/v1/web/search` | 是 | 是 |
| `bing` | `https://api.bing.microsoft.com/v7.0/search` | 是 | 是 |
| `custom` | 用户自填 HTTPS 端点 | 可选 | 按 origin 申请 |

配置步骤：设置页选服务 → 填端点（预设可留空）→ 填 Key（**只存 `chrome.storage.local`，不进 sync、不进日志、不回传页面**；输入框留空＝不修改，`清除已保存的 Key` 单独清）→ 点「测试检索」→ 需要新域名时点「请求该域名的可选授权」。所有检索结果一律 `verified:false`，只作为待核实线索，权威来源优先排序。

### 3.8 候选面板与发布流程

1. 点「AI 评论」→ 等待浮层依次显示「采集推文与评论区 / 分析评论区与作者 / 检索资料与生成」。
2. 面板顶部显示工作模式切换（切换后自动重新生成）、采集摘要、**可折叠的逐项采集预览**（正文、作者、简介、目标评论、评论区逐条、作者回复、长帖、媒体、引用）。
3. 显示降级原因（如有）、耗时、上下文准备耗时、Token 消耗（API 返回 `usage` 时）、深度模式来源清单（标题 + URL + 摘要）。
4. 「复制全部」一键复制候选；点某条候选仍按原有链路写回回复框。
5. **发布仍由用户手动确认**，插件不自动发帖、不自动点发送；生成后仍由用户选择、确认、发布。

### 3.9 降级矩阵

| 情况 | 结果 |
| --- | --- |
| 设置页关闭「启用智能互动增强」 | 后台完全走 1.5.38 旧 `buildCommentMessages()`，输出逐字节一致 |
| `context-core.js` 未加载 / 采集超时 / 页面结构改版 | 安静降级为纯 `{POST}` 旧链路，不弹错、不阻塞 |
| 深度模式未配置检索服务 / 检索失败 / 超时 / 无结果 / 可选权限被拒 | 自动降级 Fast，面板显示具体原因 |
| 站内 Grok / 页面 Grok | 只注入精简上下文，不叠加权重/风格/JSON 约束 |
| 原推文正文为空 | 取消生成并提示，不把界面文字发给模型 |

### 3.10 隐私与权限边界

- 上下文采集**只读 X 已渲染的公开 DOM** 与 X 自己已收到的 GraphQL 响应体；不注入 DOM、不改官方布局、不模拟点击、不滚动、不发请求、不重放、不改参数。
- 不读 `Authorization` / `ct0` / Cookie / 任何请求头或登录凭证；采集数据只在扩展内部消息传递，不落盘、不上报。
- 检索端点与 Key 由用户自填；新增域名走**已有 `optional_host_permissions: https://*/*` 的可选授权**，不改 34 条固定主机权限基线。
- 检索 Key 脱敏后才可能出现在错误信息里；诊断对象只含模式、计数、来源标题/URL、耗时、Token，不含 Key 与请求头。

---

## 四、功能测试与回归测试报告

### 4.1 最终全量结果（打包后）

| 测试 | 结果 |
| --- | --- |
| `test-context.js`（本次新增 V2 专项） | **361 通过 / 0 失败** |
| `test-hot.js` | PASS 167 / 167，FAIL 0 |
| `test-follow.js`（含商店包断言） | 411/411 全部通过 |
| `test-tapeup-removed.js`（含商店包断言） | 61/61 全部通过 |
| `test-growth.js` | 256 通过 / 0 失败 |
| `test-wallet-vote-assets.js` | 219 通过 / 0 失败 |
| `test-ai-comments.js` | 46/46 全部通过 |
| `test-comment-write.js` | 68/68 全部通过 |
| `test-video-caption.js` | 58/58 全部通过 |
| `test-video-watermark.js` | 49/49 全部通过 |
| `test-video-entry.js` | 18/18 通过 |
| `test-deepseek.js` | 30/30 通过 |
| `test-bg-reconnect.js` | 27/27 通过，0 条失败 |
| `test-harness.js` | 532 场景 / 通过 489（见下方基线说明） |
| `vote-ledger/test-ledger.js` | 51 通过 / 0 失败 |
| 全部 `.js` `node --check` | 全部通过 |
| 商店包 | 50 文件、逐字节一致、zip 完整性 OK、SHA-256 一致 |

**`test-harness.js` 基线说明**：43 条失败全部是 1.4.x 历史版本断言与已下线 TapeUP 资产断言（例如「1.4.19 版本与三处静态兜底一致」「1.4.23 行情区三块布局」「1.4.21 UP 阈值标签」），在 1.5.38 之前就长期存在，**与 1.5.39 / V2.0 无关，本次新增失败数为 0**。`489/532` 与既有基线数值一致。

### 4.2 自检发现并修复的真实缺陷

| # | 问题 | 影响 | 修复 |
| --- | --- | --- | --- |
| 1 | `styleBlock()` / `qualityBlock()` 把「5 条候选」「共 5 个字符串元素」写死 | 用户把候选条数设成 3 / 10 时，提示词与 `commentJsonExample(k)` 互相矛盾，模型可能多给或少给 | 两个块接收 `count`，`buildRichCommentMessages()` 传入归一化后的 `k`；默认 5 条输出不变 |
| 2 | `aiBrowse` provider 被 `.toLowerCase()` 后与大小写混合的注册键失配 | 用户选「复用已配置的 AI 端点」时，`normalizeConfig()` 回落成 `none`，`search()` 报「未配置检索服务」，该链路**从未生效** | 两侧统一用 `providerKey()` 小写匹配后回填规范键；补充端到端 mock 断言 |
| 3 | `fitBudget()` 补 `<<<XXX_END>>>` 闭合标签时没预留标签长度 | 裁剪后上下文总长度仍会超出预算十几个字符 | 预留 `tail.length` 再拼闭合标签，保证总长 ≤ `contextBudget`，且所有隔离标签保持闭合 |
| 4 | 任务书要求的「上下文采集结果预览」原先只有计数摘要 | 看不到实际采到的原文，不便确认上下文是否被误采 | 后台新增 `ctxPreviewOf()` 随本次诊断回传逐字段截断预览；候选面板新增可折叠预览（纯 `textContent` 渲染，防注入） |

### 4.3 回归覆盖重点

- 旧 `buildCommentMessages()` 逐字节兼容：6 组输入 × V2 关闭 / 缺 ctx / 缺 cfg / 缺 `context-core.js` 四种降级路径，全部与旧输出一致。
- 9 变量：替换、缺失标识、未知变量兜底、自定义模板删 `{POST}` 补回、不可信标签闭合、预算裁剪。
- 评论区：中文长评论不被 `\W` 误杀、广告/表情/短回复过滤、id 与文本去重、作者回复优先、高互动排序、条数上限。
- 检索：7 provider 请求构造、4 种响应结构归一、权威来源排序、Key 脱敏、HTTP 500 / 异常 / 空结果 / 外部取消 / 超时全部降级。
- 采集：MAIN world GraphQL 旁听（不重放、不读凭证、非 GraphQL 不 clone）、ISOLATED world DOM 采集 + MAIN 缓存合并、事件 requestId 匹配、异常返回空上下文。
- 接线：manifest 注入顺序、7 个监听器不新增、Key 只存 local、可选授权按 origin、三份隐私政策与上架资料同步、版本兜底 8 处。

---

## 五、已知问题与后续优化建议

1. **站内 Grok / 页面 Grok 不加载完整策略**：因 X 自带 Grok 会拒答复杂角色与格式指令，这两条链路只注入精简上下文；需要完整五维权重与 5 风格时请使用 DeepSeek / xAI API 模式。
2. **媒体描述不做视觉推理**：当前只采图片 `alt`、视频标题/字幕/描述；无 alt 的纯图推文会得到缺失标识，不会凭画面编造内容。后续可接入用户自配的视觉模型，但会新增数据外发，需重新走隐私披露与授权。
3. **评论区只读当前已渲染内容**：折叠、懒加载、需要滚动才出现的评论不会主动展开（不滚动、不点击是合规硬边界）；因此「前 20 条」是**当前视口内已渲染的有效评论**，不等于该推文全部评论。
4. **Auto 是启发式判定**：基于主题词、数字/时效表达、长度、寒暄词、疑问句评分，不是模型判断；边界主题可能判快或判深，候选面板可一键手动覆盖。
5. **Token 消耗依赖 API 返回 `usage`**：站内 / 页面 Grok 拿不到用量时显示「接口未提供」，不是统计缺失。
6. **检索结果一律未核实**：`verified:false`，只作待核实线索；`aiBrowse` 复用大模型端点时，模型可能给出不存在的 URL，提示词已要求「无法确认出处宁可返回空数组」，但仍建议用户点开来源自行确认。
7. **可选主机权限需用户手动同意**：拒绝授权后深度模式自动降级 Fast，不会反复弹窗索权。
8. **采集超时默认 900ms**：X 页面较慢或评论很多时可能采不全；设置页可调到 5000ms，代价是生成前多等一会儿。
9. **X 前端改版风险**：采集依赖 `data-testid="tweetText" / "User-Name" / "tweetDetail"` 等选择器；改版时相关字段会退化成缺失标识并自动降级到纯正文，不会报错或影响发帖，但上下文丰富度会下降。
10. **`test-harness.js` 的 43 条历史 FAIL**：均为 1.4.x 旧版本与已下线 TapeUP 资产断言，建议后续单独做一次基线清理（把废弃断言改成「历史章节保留」类断言），让总览恢复全绿。
11. **未做真机联调**：本次为离线自检 + 打包交付；请在浏览器装包后重点验证三项：三种模式切换后的重新生成、深度模式检索来源与降级提示、可选授权弹窗与 `aiBrowse` 复用 DeepSeek 端点。
12. **采集预览只展示前 8 条评论**：为避免消息体过大，预览截断到 8 条，完整上下文仍按 `commentLimit` 注入模型。

---

## 六、未执行的外部动作

按既有约定，本次**没有**执行以下动作，均需单独授权：

- `git commit` / `git push` / GitHub 合并（工作区 1.5.29~1.5.39 的改动仍全部未提交）；
- Chrome Web Store 上传或提交审核；
- 线上隐私政策网页重部署、线上账本服务重部署。

---

## 七、自检复现命令

```bash
cd /Users/kentermacbook/WorkBuddy/2026-11-05-17-11-26/weibo-x-crosspost-ext
for f in *.js; do node --check "$f" || echo "SYNTAX FAIL: $f"; done
node test-context.js
node test-hot.js && node test-follow.js && node test-growth.js && node test-tapeup-removed.js
node test-ai-comments.js && node test-harness.js
node ../vote-ledger/test-ledger.js
shasum -a 256 store/TapePost_1.5.39_store.zip
```
