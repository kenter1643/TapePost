# TapePost 1.5.88 重新提交指南（商店文案二次整改）

拒审原因（上一轮）：Keyword Spam —— 描述里关键词过多 / 不相关。
本轮整改：按「不能出现其他平台的关键词描述」的要求，把公开文案里的**全部其他平台名称**（微博、知乎、公众号、B站、豆瓣、小红书 / Weibo、Zhihu、WeChat、Bilibili、Douban、Xiaohongshu 等）删除，改用「支持的内容页」「网页上的好内容」等通用表述。运行时代码零改动，权限、主机、脚本、接收方、文件数全部不变。

## 新的短描述（摘要 / Summary，73 字，≤132）

```
把你在网页上看到的好内容整理成 X 草稿，图片本机去水印并放大，视频可剪接；在 X 上用 AI 写回复候选、记录每天的发帖计划。发送由你手动完成。
```

英文短描述（未点名平台，保持不变）：

```
Turn posts into X drafts: local watermark removal, 4K images, video clipping. AI reply ideas and a posting plan. You press send.
```

## 详细描述改了什么

| 位置 | 1.5.87（含平台名） | 1.5.88（已删除平台名） |
| --- | --- | --- |
| 中文开篇 | 把其他平台上的好内容整理成 X 草稿 | 把你在网页上看到的好内容整理成 X 草稿 |
| 中文「内容整理成草稿」 | 在微博、知乎、微信公众号、B站、豆瓣、小红书和 X 的内容页上 | 在支持的内容页上 |
| 中文结尾关联声明 | TapePost 与 X、微博等站点没有官方关联… | TapePost 与 X 没有官方关联，文中提及的其他名称与商标归各自权利人所有。 |
| 英文开篇 | It turns content you find on other sites into drafts for X | It turns content you find while browsing into drafts for X |
| 英文 Turn content into drafts | On a post or article from Weibo, Zhihu, WeChat Official Accounts, Bilibili, Douban, Xiaohongshu, or X… | On a supported content page… |
| 英文结尾 | TapePost is not affiliated with X, Weibo, or any other site mentioned here. | TapePost is not affiliated with X. |

其余小节（图片与视频处理、X 回复与发布计划、X 页面信息增强、生态与其他工具、权限与数据说明）未改动，原本只提 X、Grok、xAI、DeepSeek、TapeOut、BEM、BSC、X Layer、yt-dlp 等必要名称。

## 重新提交步骤

1. Chrome Web Store Developer Dashboard → 选中 **TapeOut 涨粉神器** → **Build → Store listing**。
2. 「说明 / Description」整段替换为 `description-zh.txt` 的内容（英文页用 `description-en.txt`）。
3. 「摘要 / Summary」替换为 `summary-zh.txt`（英文页用 `summary-en.txt`）。
4. 通读一遍确认没有任何其他平台名称（微博 / 知乎 / 公众号 / B站 / 豆瓣 / 小红书 / Weibo / Zhihu / WeChat / Bilibili / Douban / Xiaohongshu）。
5. 保存 → **Build → Status → Submit for review**。如需换包，上传 `TapePost_1.5.88_store.zip`（manifest description 已同步为新短描述）。

> 不建议 Appeal 上一版 1.5.87；直接改文案重提更快。

## 仍建议留意

- 第 1 张商店截图标题含「破万粉、单帖 240 万浏览」战绩表述，本轮未改图；若复审再因文案被拒，建议先换掉这张图的标题。
- 宣传图 / 截图说明中如出现其他平台图标或名称，也建议一并替换为通用示意。

## 校验

- 商店包：`store/TapePost_1.5.88_store.zip`，63 文件，638,841 B，sha256 `82aa5ac3aa32c776c4f6e77ffa316ec5e453cd3f2b4b01c49f0a56484e1e8143`
- 自动化：`tests/listing-copy.test.cjs`（5 项，含新增「公开文案不得出现其他平台名称」断言）全过；`npm test` 50/50。
