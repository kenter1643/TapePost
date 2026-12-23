# TapePost 开发说明

1.5.53 基于本地 1.5.52 开发。目录分层参考 [xguru 的 500d1f6 版本](https://github.com/mileson/xguru/tree/500d1f6)，源码沿用 TapePost 实现。没有引入 xguru 依赖、素材或新权限。

## 日常操作

使用 Node.js 18+，无需安装 npm 依赖。修改源文件后执行 `npm run build`，在 Chrome 扩展管理页重新加载项目根目录，再刷新已打开的站点。直接修改根目录的 content.js、background.js 、popup.js、creator.js 或 tapepost.css 会在下一次构建时被覆盖。

| 命令 | 用途 |
| --- | --- |
| npm run build | 按 scripts/entries.json 顺序生成六个经典脚本 |
| npm run check | 检查脚本语法、文件清单、遗漏模块和入口是否过期，不写文件 |
| npm test | 执行检查及核心单元测试 |
| npm run test:legacy | 运行旧版离线套件，包含尚有失败的综合测试。部分测试依赖本机教程和相邻 vote-ledger 目录 |
| npm run pack | 用系统 zip 按 scripts/files.json 生成 dist 下的开发包，版本取自 manifest.json |

## 修改位置

- src/core 负责正文、视频文案、跨站转发策略和 AI 协议。纯函数通过 CommonJS 导出，测试位于 tests/core.test.cjs。
- src/content 负责网页读取、按钮、回复框、候选、剪贴板、图库和视频工作台。main.js 启动页面监听。crosspost.js 负责读取 DOM 和发消息，跨站规则在 core/crosspost.js。
- src/background 负责启动、路由、AI 及各业务处理。local-store.js 统一行情、钱包、增长、热点的本地读写。保留各业务原有存储键与串行队列。
- src/popup 负责设置、AI 工具、面板、行情与资产展示。
- manifest.json 继续直接加载原有独立脚本。站点适配在 sites.js，X 主环境采集和桥接、离屏处理以及 daemon 保留原入口。

每个入口内部仍共享经典脚本作用域。新增顶层名称和初始化逻辑时要核对加载顺序。新增源码文件需登记到 entries.json。新增独立运行文件还需登记 files.json。不要将开发包覆盖到 store。

1.5.54：AI 评论风格预设定义在 grok.js（`TapeAI.COMMENT_STYLES` / `commentStyleBlock` / `commentStyleRule`），后台传参在 `src/background/ai-router.js` 与 `ai-provider.js`，候选面板在 `src/content/comment-picker.js`，弹窗在 `popup.html` 与 `src/popup/settings.js`。新增风格只需同时在 grok.js 预设表和内容脚本的 `COMMENT_STYLE_OPTIONS` 各加一项。

1.5.55：回复区 T 按钮下线——`src/content/promo.js` 已删除并从 `entries.json` 移除，`reply-actions.js` 只注入 AI 评论与蓝V，旧 `.wbx-promo-bar` 会被清理；候选面板定位在 `comment-picker.js` 的 `placeCommentPanel()`（按 `btn.__wbxInput` 的 rect 贴到输入框下方，随缩放 / 滚动重算），单列排布在 `styles.js` 的 `.wbx-c-grid / .wbx-c-item`；注入浮层的 TapePost 品牌前缀已在 `src/brand/surfaces.css` 移除。 蓝V统一前缀在 `bluev.js` 的 `TapeBlueV.PREFIX` / `withPrefix()`，由 `pool()` 统一输出（`LINES` 原始语料保持不带前缀，`contains()` 两种都认），`src/content/bluev.js` 的写入 / 复制与弹窗预览共用同一份 `pool()`。 1.5.56：候选面板元素顺序——`comment-picker.js` 中 `head` 之后先追加 `grid`，再把 `tools / tip / diag / V2 box` 收进 `bottom` 数组在候选后统一追加（`foot`、`manual` 仍在最底）；`.wbx-c-tools` 分隔线随之改为 `border-top`。 1.5.57：X 侧栏看板修复——账号识别在 `src/core/creator.js` 的 `detect()`（旧 testid + `a[aria-label="Profile"][href]` + 账号菜单按钮 @handle 兜底）；右栏定位在 `src/creator/board.js` 的 `findSidebar()`（`sidebarColumn` → 搜索框 `input[aria-label="Search query"]` 向上回溯 → `[role="complementary"]`）；`position()` 的 narrow 导航同步认 `a[aria-label="Profile"]`。 1.5.58：看板对齐与样式——`src/creator/board.js` 新增 `align()`（按右栏搜索框 / 卡片实测 rect 给 `#tapepost-creator` 设左右 `padding`，narrow 清空；`position()` 每次调用），同时重写 `root.innerHTML` 里的 `<style>`（16px 圆角、统一阴影、进度条圆头、底部浅橙标签栏、暗色变量同步）。 1.5.59：爆款雷达与 X 页面增强——`hot-core.js` 新增 `trendKeys()/relatedPosts()/radar()`，`src/background/hot.js` 新增 `HOT_RADAR` 只读路由；`hot-watch.js` 的 `scanTrends()` 放开 `/explore` 限制并解析分类 / 帖子量、跳过推广位，`hot-capture.js` 在 `walk()` 中识别趋势节点并通过 `TAPEHOT_TRENDS` 转交；`src/creator/board.js` 的 footer 新增 `#radarBtn` 与 `#radar` 面板（趋势榜 → 关联帖子 → `HOT_REWRITE` 参考改写 / 复制，样式在 Shadow DOM 内）。X 页面拓宽与访问量徽标在 `src/content/x-enhance.js`（`applyXEnhance()` / `decorateXViews()` / `wbxHeatTier()`，由 `main.js` 初始化、`storage.onChanged` 热切换、`crosspost.js` 每轮扫描调用），样式在 `src/brand/surfaces.css`（`html.wbx-x-wide [data-testid="primaryColumn"]` 与 `.wbx-x-views[data-tier]`），开关 `xWide` / `xViews` 在 `popup.html`、`src/popup/settings.js`、`src/popup/panels.js`、`src/content/settings.js`。 1.5.60：X 时间线不再渲染浏览数后，`hot-watch.js` 的 `attach()` 新增 `window.__tapeViews`（`noteViews()` 汇总 `TAPEHOT_DATA` 里的 views 并从 `tapeHotStateV1` 回填，更新时派发 `tp-views-updated`），`src/content/x-enhance.js` 新增 `wbxStatusId()/wbxLocalViews()/wbxArticleViews()` 按帖子 id 取浏览量，`decorateXViews()` 改用 `wbxArticleViews()`；`hot-capture.js` 放宽 `MAX_ITEMS/MAX_BYTES/MAX_DEPTH` 并兼容 `core.screen_name`、`legacy.ext_views`。
 1.5.61：修 X 改版后访问量仍不显示与列宽拓宽无效——`hot-capture.js` 新增 `collectViews()/pushView()`（任意响应对象带 `rest_id` + `views.count` 即记 id→浏览量，独立于正文解析 `walk()`），新增 `TAPEHOT_VIEWS` 消息，并在 `scanSsrViews()/extractSsrHtml()` 里只读页面已加载内联 script 的 `value:"{...}"`（不发请求）；`hot-watch.js` 把 `TAPEHOT_VIEWS` 交给 `noteViews()` 写入 `window.__tapeViews`；`src/content/x-enhance.js` 新增 `WBX_SEL_REPLY/LIKE/REPOST`（`data-engagement-action` + 旧 `data-testid` + `aria-label` 兜底）、`wbxActionBar()` 改为从回复往上找到含点赞行、`wbxLikeSlot()/wbxTrailingSlot()` 把徽标插在点赞之后；`layoutXWide()` 按原生几何算列宽并给 `[data-tpw-group]` / `header[data-tpw-nav]` 与 root 变量 `--tpw-col-w/--tpw-extra/--tpw-nav-w` 赋值，`surfaces.css` 增加 `html.wbx-x-wide [data-tpw-group]`、`header[data-tpw-nav]`、`.r-1ye8kvj` 与 `sidebarColumn` 规则；临时诊断写 `tapeXDiagV1`。
 1.5.62：清除扩展重载后的未捕获上下文失效错误——`src/creator/session.js` 新增 `safe()/noteStale()` 统一包裹 `TapeCreator` 适配器的 runtime / storage / tabs / listen 与 `remember()`，识别 `Extension context invalidated` 后置 `dead` 跳过后续 chrome.* 调用，`sync()/activate()` 提前返回；`src/creator/board.js` 的 `readSettings()` 与 storage 监听注册改 try/catch；`src/content/clipboard.js` 的 DOWNLOAD sendMessage 补同步 try/catch。
 1.5.63：浏览量徽标改为连续色阶——`src/content/x-enhance.js` 新增 `WBX_RAMP` / `wbxRampPos()/wbxRampColor()/wbxRgbLum()/wbxHeatPaint()`，按 `log10(views)` 在 316→316000 间取位置（互动量取对数较大值），色带亮度严格单调下降（浅蓝→宝蓝→靛蓝→深紫→酒红→暗红），`decorateXViews()` 写入 `--wbx-vbg/--wbx-vfg/--wbx-vbd/--wbx-vsh` 与 `data-depth`，`src/brand/surfaces.css` 末尾加 `.wbx-x-views[data-wbx-ramp="1"]` 变量规则覆盖四档固定色（旧 `data-tier` 保留兜底）。
 1.5.64：浏览量色带改为浅灰→深红——`src/content/x-enhance.js` 的 `WBX_RAMP` 换成 10 个停靠点（浅灰→暖灰→玫瑰灰→浅红→红→深红→暗红），亮度仍严格单调下降，其余计算与变量不变。
 1.5.76：成员类别与关键词标注——新增独立运行时文件 member-tags.js（UMD：KEY='tpMemberTagsV1'、BUILDERS 初始 21 位、CATEGORIES 生态/建设者/AI/项目/Web3/成员、KW_RULES 关键词规则、normalize / parseKeywords / keywordsOf / autoMeta / meta(handle, override) / edit），并在 manifest 第三段 content_scripts 里排在 avatar-fire.js 前；members.js 改成头像卡片（renderCats 类别筛选、m-cat / m-kw 标签、tag-editor 改标注 / 恢复自动、存储监听 tagKey），members.html 加 #cats / member-tags.js，members.css 加卡片与标注样式；avatar-fire.js 读取 globalThis.TapeMemberTags，在 [data-testid="UserCell"] 列表头像下方追加 .tp-fire-tags（有粉丝胶囊时排在下面，资料卡与信息流不加），src/brand/surfaces.css 加标签样式与 [data-testid="UserCell"]:has(.tp-fire-tags){padding-bottom:48px!important} 行距；新增 tests/member-tags.test.cjs（4 项）与 tests/avatar-fire.test.cjs 1.5.76 用例，商店包 68 文件，无新增权限 / 主机 / listener / 请求 / 外发。
 1.5.75：悬浮资料卡（[data-testid="HoverCard"]）里头像不压名字——avatar-fire.js 的 paint() 用 host.closest('[data-testid="HoverCard"],[data-testid="hoverCard"]') 识别卡片内头像：inCard 时 fans 置空不生成 .tp-fire-fans，ring() 跳过原下缘 .tp-fire-stars（drawFire 内 if (inCard) return），新增 cardStars(tier) 在头像右侧画 1~6 颗小星（svg.tp-card-stars，宽 14+(n-1)*13.5、高 16、step 13.5、scale 1.62），ring 增 data-card 标记并在重绘 / 关闭时清理 .tp-card-stars；src/brand/surfaces.css 增 .tp-fire-host > svg.tp-card-stars（left:calc(100% + 9px)、top:50%、translateY(-50%)）与 .tp-card-stars .tp-rank-star 闪烁动画；卡片外显示不变，无新增权限 / 主机 / content_scripts / listener / 文件。
 1.5.74：头像下方粉丝数显示单位改为 k / 万——avatar-fire.js 的 fmtFans(n) 增加 1 千~1 万档：n >= 1000 且 < 1e4 时输出 Math.round(n / 100) / 10 的一位小数 + 'k粉'（如 1.2k粉、3.5k粉，整千 1k粉）；1 万以上仍 'x.x万粉'（≥100 万取整）、1 亿以上 'x.x亿粉'、1 千以下仍原数 'N粉'；paint() 逻辑、数据来源（只读当前页面已加载的公开粉丝数）与样式不变，无新增权限 / 主机 / content_scripts / listener / 文件（商店包仍 67 文件）。
 1.5.73：修好流速显示 + 徽标重做 + 头像下粉丝标签——hot-core.js 新增 flowAvg(views, postedAt, now)（按发帖时长均摊公开浏览量，至少 0.5 小时，>0 取整）；hot-watch.js 载入时把 tapeHotStateV1.items[].viewSamples 的多点历史样本（≥2 点）并入 flowMap 与 tapeViewFlowV1 并触发重绘（单点不合并历史）；src/content/x-enhance.js 新增 wbxPostedAt()/wbxArticleFlowInfo()/wbxFmtAge()，流速改为 live（HotCore.flowRate > 0，↑ 前缀）优先、avg（HotCore.flowAvg，≈ 前缀）兜底，徽标改为 eye SVG + .wbx-vnum + .wbx-vrate 三段（移除「浏览」字样），wbxHeatPaint 输出釉面渐变 --wbx-vbg、--wbx-vts、--wbx-vrate-bg（按 mode 区分浓淡）并设 data-mode；src/brand/surfaces.css 重写徽标样式（eye 图标、分隔线、釉面渐变、速度胶囊、flow/fast/blast 光晕）；avatar-fire.js 新增 fmtFans()（<1万原数、≥1万 x.x万粉、≥1亿亿粉）、ring 增 data-fans、paint 在火焰圈头像下追加 span.tp-fire-fans 并在 toggle(false) 清理；surfaces.css 新增 .tp-fire-host > .tp-fire-fans 标签样式（profile 压在头像下沿 bottom:-9px）；test-hot.js 新增 flowAvg / 历史样本合并 / 新接线断言，tests/avatar-fire.test.cjs 新增粉丝标签测试；无新增权限 / 主机 / content_scripts / listener / 文件（商店包仍 67 文件）。
1.5.72：帖子浏览量徽标加入浏览流速——hot-core.js 新增 FLOW / flowTier()/flowClean()/flowAppend()/flowRate()（同帖 2 分钟内合并末点、最多 12 点；最近 60 分钟窗口算每小时新增，窗口不足 10 分钟向前补参照点，45 分钟过期归 0）；hot-watch.js 新增 window.__tapeFlow、noteFlow()/flowMerge()/flushFlow()（按账号存本机 tapeViewFlowV1，最多 200 帖，2.5 秒防抖写盘并合并多标签样本，刷新后续接并触发 tp-views-updated）；src/content/x-enhance.js 新增 WBX_FLOW_TIER / wbxFlowTier()/wbxFlowDur()/wbxFmtRate()/wbxArticleFlow()，wbxHeatPaint() 增加流速参数输出 --wbx-vshine/--wbx-vrc/--wbx-vrate-bg/--wbx-vdur，徽标改为「浏览数 + 速度小字」两段并设 data-flow 五档，每 30 秒轻量重绘处理过期；src/brand/surfaces.css 新增流光 wbxFlowSweep、炽爆脉冲 wbxFlowPulse、fast/blast 外发光与 prefers-reduced-motion 规则；无新增权限 / 主机 / content_scripts / listener / 文件（商店包仍 67 文件）。
1.5.71：修复个人主页大头像 / 侧栏账号头像不显示火焰圈与 BEM 帽——avatar-fire.js 新增 fallbackAvatars()（找不到 UserAvatar-Container 容器时从头像 img 向上取最外层同尺寸方形包装层；主页大头像按 /<handle>/photo 链接兜底；侧栏 Account menu 按钮从文本 @handle 解析账号；squareAround() 放宽定位 / 裁切要求，paint() 对 position:static 的挂载点补 tp-fire-pos 类，清理时一并移除），src/brand/surfaces.css 新增 .tp-fire-host.tp-fire-pos{position:relative!important}；tests/avatar-fire.test.cjs 增加静态接线校验；无新增权限 / 主机 / content_scripts / listener / 文件（商店包仍 67 文件）。
1.5.70：蓝V自动复制去提示 + 增长统计长文旁听 / 评论去重修复——src/content/bluev.js 的 copyBluevAuto() 成功时不再 showToast（仅复制失败时 showNotice）；hot-capture.js 放宽 isCreateTweetUrl 到 Create(?:Note)?Tweet 带后缀操作名，createdTweetId() 在 data.data 内通用查找 tweet_results.result.rest_id（支持 notetweet_create / create_note_tweet / create_long_tweet），replyIdFromBody() 在 variables 任意层找 in_reply_to_tweet_id；growth-watch.js 的 classify() 弹窗内用页面路径 /<author>/status/<id> 补回被回复帖 id，keydown 手动改字判定覆盖新版编辑器；growth-core.js 的 recordSent() 把「空帖 id + 带帖 id」12 秒内合并为同一条并补全 post/target，新增幂等 repairDuplicateSends()，src/background/growth.js 的 growthState() 读取时自动修复历史成对重复；无新增权限 / 主机 / content_scripts / listener / 文件（商店包仍 67 文件）。
1.5.69：蓝V话术改为鼓励原创作品（1000 条 · 同一天随机不重复）——bluev.js 语料替换为 1000 条围绕原创的短句（单一 original 主题池，PREFIX 仍「蓝V新人，」）；src/content/bluev.js 新增 bluevDayKey() 与 nextBluevLine() 按天去重（bluevRound 增加 day / dayIds，同一天内不抽已用句，跨天重置，当天用尽自动开新轮）；popup.html / src/popup/panels.js 说明与预览文案改为 1000 句原创鼓励；无新增权限 / 主机 / content_scripts / 后台 listener / 文件（商店包仍 67 文件）。
1.5.68：后台任务中心 + 头像火焰圈 / BEM 成员帽 + TapeOut 成员名单扩容 + 移除 X 拓宽——新增 `src/background/tasks.js`（`TapeTasks.add/read/save/execute/store/settings/periodic/schedule/fire`，每项任务最近 50 条 `tpTaskLog:` 记录，复用既有闹钟名）；`tasks.html/css/js` 独立页经 `src/background/router.js` 的 `TP_TASKS`（校验 `sender.url`）管理 `tapePricePoll` / `bemVoteDailyCheck` / `tapeHotScan` / `tapeGrowthDailyCheck` / `tapeGrowthReminderAt`，`src/background/price.js`、`wallet-vote.js`、`hot.js`、`growth.js` 改接任务读写与 `TapeTasks.store`；`src/core/hot-reader.js` + `hot-reader.js`（`TapeHotReader`，只读 DOM 扫描由 `hot.js` 用 `chrome.scripting.executeScript` 在已打开 X 标签恢复，核对登录账号，失败按原因返回）；`avatar-fire.js`（`ring()` 按页面粉丝数分档火焰圈 + 名单命中 `tpTapeOutMembersV1` 戴 BEM 帽，`xAvatarFire` 同步开关与弹窗预览，加入 X 第 3 段 content_scripts 并在 popup.html 引入）；`members.html/css/js`（`members.js` 本机名单 `tpTapeOutMembersV1`，`tpTapeOutMembersSeedV2` 一次性补入 49 位新增账号，`parse()` / `edit()` 合并导入、移除、搜索，后台 `bootstrap.js` `importScripts('members.js')` 无 X 标签也会初始化）；`src/content/x-enhance.js`、`src/content/settings.js`、`src/popup/settings.js`、`popup.html`、`src/popup/panels.js` 移除 `xWide` / `layoutXWide` 与开关，保留 `xViews`；`scripts/files.json` 增至 67 文件；新增 `tests/tasks.test.cjs`、`tests/members.test.cjs`、`tests/avatar-fire.test.cjs`，同步旧测试版本与文件数断言。
 1.5.67：评论弹窗自动复制蓝V回复 + 双击换句——`src/content/bluev.js` 新增 `bluevAutoArmAt` / `bluevAutoLast`、`bluevArmAuto()`（捕获 `[data-testid="reply"]` / `[aria-label^="Reply to"]` / 回复按钮点击与 R 快捷键）、`bluevDialogOf()`（识别 `[role="dialog"]` / `[aria-modal="true"]` / `[data-testid="modalDialog"]` 及 `/compose/post`）、`copyBluevAuto()`（只复制不写入、提示直接粘贴 / 双击换句）、`maybeAutoCopyBluev()`（注入蓝V栏时每个弹窗会话只自动复制一次，含 1 秒冷却与同一弹窗 DOM 去重）；click 处理器对 `Number(e.detail) > 1` 直接忽略，保证双击只换一句；`injectBluevBar()` 末尾调用 `maybeAutoCopyBluev(c, bar)`；`test-bluev.js` 新增 1.5.67 自动复制 / 双击换句 / 回复按钮旁听断言。
 1.5.66：右侧看板增长计划漏计修复——`growth-watch.js` 放宽发送按钮 / 输入框识别（`SEND_SEL` 保留旧 testid、`SEND_TEXT_RE` 加 `aria-label` 匹配、`EDITOR_SEL` 增加 `Post text` / `composer` / `contenteditable` / `textarea[aria-label]`，`isEditorNode()/isSendControl()/sendButtonIn()` 过滤 `#wbx-comments` 与 `[data-engagement-action]`，`contextOf()/composeScope()` 认 `[aria-modal="true"]`，`classify()` 弹窗内按原帖链接或 Replying to / 回复文案判评论）；`hot-capture.js` 在 `handleText(raw, url, body)` 旁听 `CreateTweet` / `CreateNoteTweet` 成功响应（`isCreateTweetUrl()/createdTweetId()/replyIdFromBody()`，只取新帖 `rest_id` 与请求体 `in_reply_to_tweet_id`），经 `TAPEHOT_SENT` 广播；`growth-watch.js` 监听 `message`（`ev.source === window`）由 `onNetSent()` 对号入座 pending，`finish()/onNetSent()` 共用 8 秒 `recentDone` 去重；`test-growth.js` / `test-hot.js` 新增 1.5.66 断言。
 1.5.65：上下文失效兜底加固——`src/creator/session.js` 的 `start()` 捕获失效错误时置 `dead` 并静默（不再 console.warn，后续 chrome.* 全部跳过），`runtime.onMessage` 回调包 try/catch，并在非面板页注册 `window` 的 `error` / `unhandledrejection` 捕获监听，只拦截包含 Extension context invalidated 的错误；tests/creator.test.cjs 新增对应回归；同版把 `WBX_RAMP` 再调为浅灰→光亮鲜红 9 停靠点（终点 rgb(225,29,46)）。

## 账号与看板

src/core/creator.js 校验用户名和路由。src/creator/session.js 给增长、热点、互粉提供绑定账号的接口，切换时清理旧会话监听器。src/creator/board.js 渲染独立的 Shadow DOM。src/background/creator.js 维护后台队列、账号列表与定时器分发。修改后执行 npm run build。

- 存储键、日志数据库和闹钟使用 tp:用户名: 前缀。空前缀仅用于旧版记录。无法从 X 导航识别账号时不挂载看板。用户名改名会新建分区，旧数据不会自动合并。
- 独立面板固定到打开时的账号，可通过 ?account=用户名 指定。?account= 打开历史记录。弹窗及不带参数的入口读取最近使用的账号。AI 供应商、钱包和扩展全局设置不参与分区。
- 默认启用看板。关闭入口在弹窗顶部。优先挂到 X 右侧栏，窄屏在个人主页导航旁显示 T。只在自己的主页、首页、探索、搜索、通知、书签和账号分析页显示。
- 查看三个业务面板时确认顶部显示预期账号。若新账号的互粉人数为横线，先在该账号采集关注与粉丝名单。

## TapePost 橙色主题

标志源文件为 src/brand/mark.svg，形状由对话气泡、斜体 T 和向右箭头组成。src/brand/surfaces.css 控制注入页面与独立面板的共用样式。构建时会把 SVG 内嵌进 tapepost.css，不依赖在线图标资源。侧栏 Shadow DOM 从宿主继承 --tp-mark。以后添加雷达等页面浮层时使用独立选择器，提供带图标的品牌名，紧凑按钮可只用标志并提供含 TapePost 的标题。更新 SVG 时还需重新导出 icons 下的 PNG。

## 本地验收记录

核心测试 13/13。15 组专项测试 2042/2048，6 个失败是仓库外的 vote-ledger 隐私页和 Obsidian 教程仍指向 1.5.52。综合测试改动前后均为 482/532，带失败标记的日志行完全一致。遗留失败包含旧版断言、视频、图片、回复和历史行情。

用临时 Chrome 和模拟 X 页面验证了双账号切换、深浅色、三个面板按钮发出的消息、折叠、窄屏、私信隐藏和退出登录。未使用真实登录账号，未测试下载服务。候选包尚未发布。

## 后台任务中心

打开扩展弹窗顶部的「后台任务中心」。tasks.html、tasks.css、tasks.js 是独立扩展页面，已登记到 scripts/files.json。src/background/router.js 只接受该页面发来的 TP_TASKS 操作。使用 npm test 运行含 tests/tasks.test.cjs 在内的测试。

- 行情监控与 BEM 打卡提醒在所有账号间共享。行情周期沿用 priceSettings.pollMinutes，暂停轮询独立于价格阈值开关。打卡提醒时间沿用原有账本设置。
- 雷达、增长检查和增长定点提醒按 X 账号管理。空账号指旧版本的本机未分配记录。增长检查负责日志维护与进度补查，增长定点提醒控制增长提醒总开关及每天的提醒时间。关闭增长检查仍可接收定点提醒。
- src/background/tasks.js 按现有闹钟名称注册任务。read 只读取调度配置，save 更新原模块的配置，execute 返回结果摘要。同名任务共享正在执行的 Promise，改周期后重新排程，重新唤醒后台时保留未改变的闹钟。提醒使用北京时间，实际唤醒受浏览器运行情况影响。
- tpTaskOption: 与 tpTaskLog: 后接完整闹钟名称。每项任务保留最近 50 条本机记录。上一次未完成的记录在后台重启后标为异常。日志覆盖定时、启动以及任务中心的单次运行，不收录页面滚动、普通消息请求或帖子正文。
- 爆款雷达优先发送 HOT_SCAN。旧标签页失去消息接收器时，后台加载 hot-core.js 与 hot-reader.js，核对当前登录账号后只读扫描已渲染内容。与页面监听共用的读取逻辑位于 src/core/hot-reader.js。未匹配的页面不会更新上次扫描时间。
