# TapePost 1.5.87 · Chrome 应用商店 Keyword Spam 拒审整改与重提指南

> 拒审邮件要点：条目「TapeOut 涨粉神器」（Item ID `opngknbahbomidbjkgdknnfblkinoihl`），违规类型 **Keyword Spam**：描述（description）里有过量 / 不相关的关键词；引用的是那段「我刚在 X 上破了万粉，最高的一条帖子有 240 万浏览…TapePost 就是我为了解决这件事做的工具」。

## 一、为什么会判 Keyword Spam

- 线上商店「说明」是带战绩宣传 + 口号 + 卖点串联的营销文案（「破万粉、240 万浏览、进对圈子、保持节奏、写原创长文…」），Chrome 的自动审核把这种「用故事与热门词堆出来的描述」判成关键词堆砌。
- 仓库 `store/listing.json` 里 `detailed_description` 其实是 143 行版本更新日志（版本号 + 功能词堆成一条一条），也不是合规的商店描述格式。
- 原短描述（Summary）是 105 字的关键词串：「7 站内容转 X 草稿（去水印 4K、视频剪接）；免 Key 站内 Grok / 可切 xAI、DeepSeek；X F注互F分析 + 限速批量取F；BEM 行情 + 双链资产 + 打卡账本；生态导航核验。」——既堆砌关键词，还写了 1.5.85 已下线的「F注互F分析 / 限速批量取F」。

## 二、这次改了什么（只改对外文案，代码零改动）

1. **详细描述**（中 / 英）重写为：一段用途说明 + 六个小节，每个功能用一句完整的话讲清楚做什么；删掉战绩宣传、口号堆叠、关键词串和全部版本日志；加上权限与数据说明、隐私政策链接、非官方关联声明。
2. **短描述（Summary ≤132 字）与 manifest description** 统一成一句 80 字自然描述，并删掉过期功能字样。
3. **更新日志搬家**：旧 143 条版本说明完整迁到 `store/CHANGELOG.json`，并追加 1.5.87 说明；`store/listing.json` 的 `detailed_description` 从此只放对外描述。
4. 新增 `tests/listing-copy.test.cjs`：锁住「描述里不得出现版本印记 / 战绩数字 / 已下线功能字样、摘要 ≤132 字、段落必须是完整句子」，防止以后再被贴回关键词串。
5. 版本号顺延补丁号 **1.5.86 → 1.5.87**（manifest / 6 个 HTML 徽标 / JS 兜底 / README / DEVELOPMENT / 三份隐私政策 / Obsidian 教程 / listing.json / 旧测试断言全链同步）；权限 9 项、固定主机 34 条、content_scripts 3 段、后台 listener 7 个、第三方接收方 0、商店包 63 文件均不变。

## 三、怎么重新提交（只改文案即可，不需要换 zip）

1. 登录 Chrome Web Store Developer Dashboard → 选中 **TapeOut 涨粉神器** → 左侧 **Build → Store listing**（旧版叫 Store presence → Store listing）。
2. **说明 / Description** 一栏：全选删除原有内容，粘贴下面「中文详细描述」全文（与 `store/listing-text/description-zh.txt` 完全一致）。
3. **摘要 / Summary** 一栏：替换为下面「中文短描述」（与 `store/listing-text/summary-zh.txt` 一致）。
4. 若还有英文（en）本地化条目：把 Description / Summary 分别换成 `store/listing-text/description-en.txt` 与 `summary-en.txt` 的内容。
5. 其他字段（标题、类别、图标、截图、隐私政策链接、权限理由）不用动 → 点右上角 **Save draft** → 回到 **Build → Status** 点 **Submit for review**。
6. 本次不需要更换压缩包；如果你习惯一起换新包，可上传 `store/TapePost_1.5.87_store.zip`（63 文件，仅 manifest description 与版本号变化）。

> 不建议走 Appeal：这次确实是表述方式触发了自动审核，按指南改掉文案后重新提交比申诉更快。

## 四、复制粘贴区

### 中文短描述（Summary，80 字）

```text
把微博、知乎、公众号、B站等平台的内容整理成 X 草稿，图片本机去水印并放大，视频可剪接；在 X 上用 AI 写回复候选、记录每天的发帖计划。发送由你手动完成。
```

### 中文详细描述（Description）

```text
TapeOut 涨粉神器（TapePost）是一款帮助你在 X 上稳定更新的浏览器扩展：把其他平台上的好内容整理成 X 草稿，用 AI 辅助写回复，并把每天的发布与互动计划记在本机。所有发帖和回复都由你本人确认并点击发送，扩展不会代为发布，也不会自动关注、点赞或私信。

【内容整理成草稿】
在微博、知乎、微信公众号、B站、豆瓣、小红书和 X 的内容页上，每条内容旁会出现「一键转发」入口。点击后，扩展提取这条内容的正文和图片，清理多余的空格与符号，按你的设置处理配图或视频，然后把文字预填进 X 的发帖框，最后一步由你确认发布。

【图片与视频处理】
图片处理全程在本机浏览器中完成：检测图片右下角等位置的水印并重建像素，可选放大到 4K，以 PNG 无损输出；未检出时原图像素不变。
视频支持把 1~4 段素材按顺序剪接、逐帧去水印、选择 540p / 720p / 1080p 画质并导出 MP4。
已授权站点的视频上会浮出「下载视频」按钮。如需下载更多站点，可以在自己的电脑上运行配套的 yt-dlp 本地服务，扩展只通过 127.0.0.1 与本机通信。

【X 回复与发布计划】
在 X 的回复框旁点击「AI 评论」，扩展会结合当前帖子的上下文生成评论候选（默认 5 条，可调 1~10 条），支持七种回复风格，你可以直接写入回复框、复制或换一批。运行方式可选 X 站内 Grok，或填写自己的 xAI API、DeepSeek API 密钥；密钥只保存在本机浏览器中，仅用于你主动发起的请求。
「X 增长计划」用来设定每日的发帖与评论目标，记录完成进度并提醒你执行。评论对象清单由你自己添加和管理，统计数据只保存在本机。

【X 页面信息增强】
帖子上的浏览量徽标会显示公开浏览量，并按热度分色；浏览量增长较快时，会用流动光效表现增长速度。
头像外圈会显示火焰光环，头像下方显示公开粉丝数（1 万粉以上为红色标签），鼠标悬停可查看账号资料卡。
根据账号名称和页面上已显示的个人简介，为时间线与列表中的账号标注类别和关键词，仅在本机计算与显示。
成员管理页可以维护一份成员名单，名单内的成员会显示成员帽标识。

【生态与其他工具】
今日热点：汇总 X 趋势词与热门帖子，可按题材生成改写参考。
钱包与行情：以只读方式查询公开链上数据，展示 BEM 行情以及 BSC、X Layer 上的资产；打卡记录保存在本机账本，并可选择分享到 X。
生态导航：内置 TapeOut 生态站点清单，可对收录链接做核验。

【权限与数据说明】
扩展只读取当前页面已显示的内容，以及 X 页面自身已加载的公开响应。
除你主动配置的 AI 接口外，浏览内容不会被发送到其他服务器；设置、名单与统计保存在本机浏览器存储中，可随时在扩展设置中清空。
扩展不收集账号密码，也不把登录凭据发送给开发者或第三方。
隐私政策：https://kenter1643.github.io/TapePost/privacy.html

TapePost 与 X、微博等站点没有官方关联，相关名称与商标归各自权利人所有。
```

### 英文短描述（Summary · en，128 字符）

```text
Turn posts into X drafts: local watermark removal, 4K images, video clipping. AI reply ideas and a posting plan. You press send.
```

### 英文详细描述（Description · en）

```text
TapeOut Growth Toolkit (TapePost) is a browser extension that helps you keep a steady posting habit on X. It turns content you find on other sites into drafts for X, helps you write replies with AI, and keeps your daily posting and engagement plan on your own computer. You always review and click send yourself. The extension never publishes posts for you, and never follows, likes, or sends direct messages automatically.

Turn content into drafts
On a post or article from Weibo, Zhihu, WeChat Official Accounts, Bilibili, Douban, Xiaohongshu, or X, a "One-click repost" button appears next to the content. When you click it, the extension extracts the text and images, cleans up extra spaces and symbols, processes the media according to your settings, and fills the text into the X composer. You confirm and publish it yourself.

Local image and video tools
Image processing happens entirely in your browser: the extension detects watermarks on the image and rebuilds those pixels, with an optional 4K upscale saved as lossless PNG. If no watermark is found, the original pixels are left untouched.
For video, you can join one to four clips in order, remove watermarks frame by frame, choose 540p, 720p, or 1080p, and export an MP4.
On supported sites, a "Download video" button appears when you hover over a video. For more sites, you can run the optional helper service on your own computer that uses yt-dlp. The extension only talks to it over 127.0.0.1.

Replies and posting plan on X
Click "AI reply" next to the reply box, and the extension generates reply candidates based on the post you are viewing (five by default, adjustable from one to ten) in seven writing styles. You can write a candidate into the reply box, copy it, or ask for another batch. It can use Grok on X, or your own xAI API or DeepSeek API key. Keys are stored only in your browser and are used only for requests you start.
The X Growth Plan lets you set daily goals for posts and replies, tracks your progress, and reminds you when it is time to post. You add and manage the list of accounts you want to reply to, and the statistics stay on your computer.

More information on X pages
View count badges show the public view count of a post, colored by how popular it is, with a moving light effect when views are rising quickly.
Avatars get a flame ring, and the public follower count appears below the avatar (highlighted in red at 10,000 followers or more). Hover over an avatar to see the account's profile card.
Accounts in your timeline and lists get category and keyword tags based on their display name and the public bio already shown on the page. The tags are computed and displayed locally.
A member page lets you keep your own member list, and listed accounts show a member hat badge.

Ecosystem tools
Today's Hot Topics collects trending terms and popular posts on X, and can draft rewrite suggestions by topic.
Wallet and market: read-only queries of public on-chain data show the BEM market and your BSC and X Layer assets. Check-in records stay in a local ledger and can optionally be shared to X.
Ecosystem directory: a built-in list of TapeOut ecosystem sites that you can use to verify collected links.

Permissions and data
The extension reads only content already displayed on the current page and public responses that the X page has loaded itself.
Except for AI endpoints that you configure yourself, the content you view is not sent to any other server. Settings, lists, and statistics are stored in your browser's local storage and can be cleared at any time in the extension settings.
The extension does not collect your account password and does not send login credentials to the developer or any third party.
Privacy policy: https://kenter1643.github.io/TapePost/privacy.html

TapePost is not affiliated with X, Weibo, or any other site mentioned here. All product names and trademarks belong to their respective owners.
```

## 五、还有一处低风险点（本次未改，改了更稳）

第 1 张商店截图（`store/assets/screenshots/01_overview.png`）画面文案是「破万粉、单帖 240 万浏览，我把涨粉方法做成了工具」，属于同类战绩 / 营销表述。Chrome 的拒审政策段落里也涵盖截图与宣传图；本次邮件只点了描述里的那段文字，所以先不动图。如果复审再次因为文案被拒，建议把该截图的标题换成纯功能表述（例如「把多平台内容整理成 X 草稿」），再整组重新生成 5 张图。

## 六、文件清单

- 对外文案纯文本：`store/listing-text/`（description-zh.txt / description-en.txt / summary-zh.txt / summary-en.txt）
- 上架资料：`store/listing.json`（version 1.5.87；detailed_description / detailed_description_en 为对外描述）
- 历史更新日志：`store/CHANGELOG.json`（143 条旧条目 + 1.5.87 首条）
- 回归测试：`tests/listing-copy.test.cjs`（5 项）
- 商店包：`store/TapePost_1.5.87_store.zip`（63 文件，638,864 B，sha256 `ba38925e916efdda375e58478f4b89f3fdd8c2724a49aecf739b3a1b49e59095`）
