# TapePost 1.5.66 交付说明（2026-12-21）

## 本次改什么：右侧看板「今日增长计划」发帖 / 评论一直为 0

### 定位（本机存储 + 代码）

- 读本机扩展存储（LevelDB）确认：`tp:yikunchen1983:tapeGrowthStateV1`（1.5.62 起按账号分区后的键）在 2026-12-21 的 `today` 为 `post 0 / comment 0`，当天只有 2 条 `source: "assist"`（TapePost 写入回复框、待发送）记录，**没有任何一条 `GROWTH_SENT` 发送成功记录**。
- 旧的无前缀 `tapeGrowthStateV1` 里还留着 2026-12-20 及更早的计数（12-20：发帖 7 / 评论 21），今天为 0、`events` 为空——说明旧版（账号分区前）还能认出 X 的发送按钮，1.5.62 升级后今天完全没认出来。
- 原因：X 2026 改版后回复框 / 发送按钮不再挂 `tweetButton` / `tweetTextarea` 旧 `data-testid`（改用 `aria-label="Reply"`、`aria-label="Post text"`、`data-engagement-action` 等）；`growth-watch.js` 的 `findSendButton()` / `editorsIn()` 认不出新按钮与新输入框，点了发送不会进入待确认队列，也就不会给后台发 `GROWTH_SENT`。

### 修复：点击 + 网络双通道确认（只在本机，只读）

1. **`growth-watch.js`（放宽 DOM 识别）**
   - `SEND_SEL` 保留旧 `tweetButton*`，兜底按钮改按 `isSendControl()` 判定：排除 `[data-engagement-action]` 互动按钮（回复 / 点赞等），匹配 `aria-label` 或文字 `回复 / 回覆 / 回复帖子 / 发帖 / 发布 / 发送 / Reply / Post / Post all / Tweet`。
   - `EDITOR_SEL` 增加 `[data-testid^="composer"][role="textbox"]`、`[aria-label="Post text"][role="textbox"]`、`div[role="textbox"][contenteditable="true"]`、`textarea[aria-label*="Post" / "回复" / "reply"]`；`isEditorNode()` 过滤 `#wbx-comments` 等插件自己的输入区，其余可编辑框须在弹窗或主列输入区内。
   - `contextOf()` / `composeScope()` 认 `[role="dialog"]` 与 `[aria-modal="true"]`；弹窗里没有 `article[data-testid="tweet"]` 时，只要弹窗里有原帖 `/status/` 链接，或文案含 `Replying to / Post your reply / Reply to / 回复给 / 发布回复 / 撰写回复 / 正在回复 / 回复`，仍判为**评论**（不会把回复误记成发帖）。
   - ⌘/Ctrl+Enter 快捷发送改走 `sendButtonIn()` 同一套识别。

2. **`hot-capture.js`（MAIN world 旁听 X 自己的发送结果）**
   - 新增 `isCreateTweetUrl()` / `createdTweetId()` / `replyIdFromBody()` / `pushSent()`：在原有的只读响应观察点里识别 `CreateTweet` / `CreateNoteTweet`，**只有响应带回新帖 `rest_id` 才算发送成功**；只从请求体取 `in_reply_to_tweet_id`（或 `variables.reply.in_reply_to_tweet_id`）区分「评论哪条帖子」还是「发帖」。
   - fetch 与 XHR 都能拿到请求体；**不读任何请求头 / Cookie / 凭证，不保存正文**。
   - 通过 `window.postMessage({ __tapeHot: true, type: 'TAPEHOT_SENT', items: [{ tweet, reply }] })` 交给 `growth-watch.js`（只含新帖 id 与被回复帖 id）。

3. **`growth-watch.js`（合并两条线索，8 秒去重）**
   - 新增 `message` 监听（只接受 `ev.source === window` 的 `TAPEHOT_SENT`），`onNetSent()` 在待确认队列里按类型（评论按被回复帖 id）对号入座，命中就复用点击时的作者 / 文字 / 位置，上报 `GROWTH_SENT`（`reason: 'network'`）。
   - `finish()` 与 `onNetSent()` 共用 `recentDone` 记录：同一笔发送 8 秒内 DOM 已确认则网络旁听不重复上报；网络已确认则 DOM 的后续判定跳过——**同一笔只 +1**。
   - 没点到按钮（例如用快捷键或输入法提交）但 X 返回成功，也能凭网络旁听单独计数。

### 数据说明（旧记录不迁移）

- 1.5.62 起增长状态按账号分区存到 `tp:用户名:tapeGrowthStateV1`。升级前无前缀 `tapeGrowthStateV1` 里的历史（截至 12-20）仍留在原键，未并入账号分区；看板只显示 `tp:yikunchen1983:` 的**当天**发帖 / 评论数。
- 若要看升级前的旧记录：面板页地址带空账号参数（`growth.html?account=`）可打开未分配账号的旧数据；本次未改动数据迁移逻辑，避免影响现有测试与多账号隔离。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `growth-watch.js`（根目录内容脚本，非打包产物） | 放宽发送按钮 / 输入框识别、弹窗判定；新增 `TAPEHOT_SENT` 监听与 `onNetSent()`、8 秒 `recentDone` 去重、`sendButtonIn()`、`targetOfPost()` |
| `hot-capture.js`（根目录 MAIN world 脚本） | 新增 `TAPEHOT_SENT` 广播：`CreateTweet` / `CreateNoteTweet` 成功响应取新帖 `rest_id` + 请求体 `in_reply_to_tweet_id` |
| `test-growth.js` | 新增 7 条 1.5.66 断言（新版按钮 / 输入框识别、网络旁听评论 / 发帖计数、8 秒去重、只认本窗口消息、双通道接线） |
| `test-hot.js` | 新增 1.5.66 第 9 节（模拟 MAIN world fetch 广播 `TAPEHOT_SENT`，不读请求头 / 凭证、广播不含正文） |
| `manifest.json`、7 个 HTML（popup / context / growth / hot / follow / panel / video-dl）、`context.js`、`growth.js`、`hot.js`、`video-dl.js`、`src/content/connection.js`、`src/popup/prices.js`（构建为 `popup.js` 等） | 版本号 1.5.65 → 1.5.66 |
| `README.md`、`DEVELOPMENT.md`、`store/listing.json`、三份隐私政策（`docs/privacy.html`、`store/privacy-site/index.html`、`../vote-ledger/privacy.html`）、Obsidian 教程 | 新增 1.5.66 说明（教程章节：十二·三十三） |
| `test-hot.js`、`test-follow.js`、`test-video-download.js`、`test-bluev.js`、`test-context.js` | 版本断言升 1.5.66；上架资料断言改按本版说明 |

边界不变：9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、后台 7 个 listener、商店包 59 文件；不新增请求、权限或第三方接收方，不读凭证，发布与回复仍由用户手动完成。

## 测试结果

- `npm test`：16/16
- `node test-growth.js`：263 通过 / 0 失败
- `node test-hot.js`：221/221
- `node test-follow.js`：418/418
- `node test-context.js`：361/0；`test-video-download.js`：213/0；`test-bluev.js`：48/0；`test-ai-comments.js`：50/50；`test-comment-style.js`：59/0；`test-comment-write.js`：68/68；`test-tapeup-removed.js`：55/55；`test-bg-reconnect.js`：27/27；`test-deepseek.js`：30/30
- 已知：`test-harness.js` 452/532（与干净 HEAD 副本基线完全一致，属既有的视频下载接口 / 旧 1.4.9 按钮历史断言，不是本版回归）

## 真机核对（重新加载 1.5.66 后）

1. `chrome://extensions` → TapePost 重新加载；回到已打开的 x.com 页面按 **⌘⇧R** 强制刷新（只重载扩展不刷新页面，旧页面仍跑旧脚本）。
2. 弹窗底部显示 v1.5.66。
3. 自己发一条帖、回复一条评论（或点 TapePost 写入回复框后再点 X 的发送按钮），右侧看板「今日增长计划」的发帖 / 评论应立即 +1，同一笔只 +1。
4. 控制台无需额外操作；`chrome://extensions` 错误面板不应新增错误。

## 交付物

- 商店包：`store/TapePost_1.5.66_store.zip`（59 文件，651,430 字节，sha256 `c326ea5a6a477a79983105e58568872d7cb1f93d492b7abeebbd2f83842a89fe`）
- 本机交付目录：`/Users/kentermacbook/Downloads/TapePost_1.5.66/`：zip、`unpacked/`（59 个运行时文件）、`listing.json`、`DELIVERY-1.5.66.md`
