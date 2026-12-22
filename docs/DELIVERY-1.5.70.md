# TapePost 1.5.70 交付说明（2026-12-22）

## 本次改什么

1. **蓝V自动复制不再弹提示**：打开回复弹窗自动复制蓝V回复后，不再显示「已自动复制蓝V回复，直接按 ⌘V / Ctrl+V 粘贴…」的 toast；直接粘贴即可。只有自动复制失败时才显示手动复制提示。
2. **修准增长统计（今天漏发的 2 条长文 + 评论重复计数）**：
   - **长文发帖漏计**：本机日志显示 21:39:47、21:40:04 两次发帖（长文，正文超过 280 字）都被记为 `unknown / timeout`，没有计数。X 对长文走 `CreateNoteTweet`，返回结构是 `data.notetweet_create.tweet_results.result.rest_id`，旧解析只认 `data.create_tweet`，所以网络旁听没认出来；现改为在 `data.data` 内通用查找新帖 rest_id，并兼容 `CreateTweetV2` 等带后缀操作名、任意层级的 `in_reply_to_tweet_id`。
   - **评论重复计数**：21:32 起每条评论被算两次 —— DOM 提示先确认一次（拿不到被回复帖 id，`post=''`），网络旁听带真实帖子 id 再确认一次；旧去重只比较帖子 id，空 id 对不上，于是多算了 11 条（本机 21:54 状态 42 条 → 去重后 31 条）。修复：弹窗内用页面路径 `/<作者>/status/<id>` 补回被回复帖 id；`recordSent()` 把「空帖 id + 带帖 id」在 12 秒内视为同一条合并并补全 id / 作者；后台读取状态时幂等修复历史成对重复（今日计数同步扣回）。
   - **手动改字判定**：新版 `contenteditable` / `aria-label="Post text"` 输入框里按删除键也按「手动改字」处理，不把人工删字误判成发送成功。

## 边界不变

- 9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、后台 7 个 listener。
- 不新增请求、主机、存储种类或第三方接收方；长文响应只在本机内容脚本解析 rest_id / 被回复帖 id。
- 商店包仍 **67 文件**（与 1.5.69 文件清单一致）。
- 发布与回复仍由用户手动完成。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `src/content/bluev.js`、`content.js` | `copyBluevAuto()` 成功时不弹 toast，仅失败时提示手动复制 |
| `hot-capture.js` | `isCreateTweetUrl()` 支持带后缀操作名；`createdTweetId()` 支持 `notetweet_create` 等结构；`replyIdFromBody()` 递归取 `in_reply_to_tweet_id` |
| `growth-watch.js` | 弹窗内 `classify()` 用页面路径补回被回复帖 id；手动改字判定覆盖新版编辑器 |
| `growth-core.js` | `recordSent()` 合并「空帖 id + 带帖 id」并补全；新增幂等 `repairDuplicateSends()` |
| `src/background/growth.js`、`background.js` | `growthState()` 读取时调用 `repairDuplicateSends()` 并回写 |
| `manifest.json`、7 个 HTML 徽标、`context.js`、`growth.js`、`hot.js`、`video-dl.js`、`src/content/connection.js`、`src/popup/prices.js` | 版本号 1.5.69 → 1.5.70，构建 49 modules / 6 entries / 67 files |
| `README.md`、`DEVELOPMENT.md`、`store/listing.json`、三份隐私政策、Obsidian 教程 | 新增 1.5.70 说明（教程章节：十二·三十七），listing 全字段同步 |
| `test-bluev.js`、`test-hot.js`、`test-growth.js`、`test-context.js`、`test-follow.js`、`test-video-download.js`、`test-tapeup-removed.js` | 版本号与 1.5.70 专项断言同步 |

## 测试结果

- `npm test`：25/25
- `node test-bluev.js`：69/69
- `node test-hot.js`：224/224
- `node test-growth.js`：273/0
- `node test-context.js`：361/361
- `node test-follow.js`：418/418
- `node test-video-download.js`：213/213
- `node test-tapeup-removed.js`：55/55
- `node test-wallet-vote-assets.js`：219/0

## 真机核对（重新加载 1.5.70 后）

1. `chrome://extensions` → TapePost 重新加载；已打开的 x.com 页面按 **⌘⇧R** 强制刷新（弹窗底部应显示 v1.5.70）。
2. 打开回复弹窗：自动复制蓝V回复时**不再出现**「已自动复制蓝V回复…」提示，直接 ⌘V / Ctrl+V 能粘贴出来。
3. 增长面板今日评论数应自动从重复值扣回（本机 42 → 31）；之后同一条评论的 DOM 确认 + 网络旁听只计 1 次。
4. 发一条超过 280 字的长文帖：增长面板发帖数应 +1（本次修复后开始生效；今天 21:39 / 21:40 已发生的两条长文当时已被记为未确认，不会自动回补）。
5. 确认固定 34 条主机 / 9 项 permissions / 3 段 content_scripts / 后台 7 个 listener 未加，商店包仍 67 文件。

## 交付物

- 商店包：`store/TapePost_1.5.70_store.zip`（67 文件，687,614 字节，sha256 `9d15e3b376fb66c95c926bd9c4ca8e1ebd6c8a55cfea9d12fb3f86fd05533df0`）
- 开发包：`dist/TapePost-1.5.70-dev.zip`
- 本机交付目录：`/Users/kentermacbook/Downloads/TapePost_1.5.70/`（含 `TapePost_1.5.70_store.zip`、`unpacked/`、`listing.json`、`DELIVERY-1.5.70.md`）
- 另拷贝：`/Users/kentermacbook/Downloads/TapePost_1.5.70_store.zip`
- GitHub Release：`v1.5.70`（tag `v1.5.70`，附件同商店包 + 本说明 + `listing.json`）
