# TapeOut 涨粉神器 1.5.50 · 交付说明与测试报告

**主题**：修正蓝V新人合规回复语料 —— 从 1.5.49 的 20 句泛化话术，重写为 **100 句条条带「蓝V新人」、条条鼓励原创内容与好文章** 的语料池。

## 一、用户反馈与修正点

- 反馈：1.5.49 的蓝V按钮回复"内容有问题"——期望类似「蓝V新人，期待看到你更多的原创好文」这种话术，必须带「蓝V新人」关键词，用于激励别人发原创内容和好文章，且要随机准备 100 条不重样的。
- 根因：1.5.49 语料按「感谢 / 欢迎 / 风险提示 / 新号说明」四类各 5 句组织，没有把「蓝V新人」作为每条必备关键词，主题也偏离了「激励原创好文」。
- 修正：`bluev.js` 语料池整体重写，四类改为「感谢原创好文 25 / 鼓励继续创作 25 / 蓝V新人自述 25 / 交流写作心得 25」，共 **100 句**，每条都含「蓝V新人」且围绕原创 / 好文。

## 二、改动内容

| 位置 | 改动 |
|---|---|
| `bluev.js` | 重写 100 句语料（`CATEGORIES` 四键改为 thanks / encourage / newcomer / exchange，每类 25 句）；每条必含「蓝V新人」+ 原创 / 好文主题；`MAX_CUSTOM_LINES` 40→100（与内置池对齐）；`pool` / `pick`（排除上一句、可注入 rng）/ `contains` / 长度上限不变 |
| `test-bluev.js` | 语料数量断言 20→100（四类各 25）；新增「每条都带蓝V新人」「每条都围绕原创 / 好文章」硬断言；自定义截断 100 行 |
| 版本与文档 | manifest / 各页面版本徽标 / README / `store/listing.json` / 三份隐私政策 / `docs/index.html` / Obsidian 教程 / 各测试版本断言全部同步到 1.5.50；新增 1.5.50 changelog 与发布清单条目，历史版本条目保留 |
| 边界不变 | `sites.js` / `content.js` 的 X 改版按钮判定与蓝V按钮写回逻辑不动；permissions 9 项 / host_permissions 34 条 / content_scripts 3 段 / 后台 7 个 listener 全部不变；商店包仍 57 文件 |

## 三、合规边界

- 100 句均为本地静态字符串，不含链接 / 域名、收益承诺、导流或诱导互动。
- 随机抽取、写回、自定义保存都在本机 `chrome.storage.sync`，不联网、不发请求。
- 不读 Cookie / 授权头 / 登录凭证；写入异常恢复原文并复制兜底。
- 发布与回复仍由用户手动点；只改语料内容，不改数据流向与权限范围。

## 四、验证结果

- `test-bluev.js` **33/33**：100 句四类各 25、无重复、单句 ≤110 字、**每条含「蓝V新人」**、**每条围绕原创 / 好文**、无链接 / 收益 / 导流 / 诱导、自定义覆盖与截断、rng 可注入；X 旧版 / 新版 / 内联 / 中文发送 / 主框排除五种 DOM 桩判定。
- `test-ai-comments.js` 46/46、`test-comment-write.js` 68/68、`test-deepseek.js` 30/30、`test-bg-reconnect.js` 27/27、`test-context.js` 361/361、`test-video-download.js` 213/213、`test-follow.js` 411/411、`test-tapeup-removed.js` 61/61、`test-growth.js` 256/256、`test-wallet-vote-assets.js` 219/219、`test-video-entry.js` 18/18、`test-video-watermark.js` 49/49、`test-video-caption.js` 58/58。
- `test-hot.js` 180/185：5 条为 `background.js` 今日热点模块的既有基线失败（本版未改动该模块）。
- `test-vdl-hover-e2e.js` 跳过：本机 daemon（127.0.0.1:7799）未运行。
- 商店包 **57 文件** / 612,034 字节 / sha256 `017655421b8725f13eb6082252547d3107ab351dc33fd4abe75aa7a013a29f12`，manifest 版本 1.5.50，`bluev.js` 在 `content.js` 之前加载，daemon / 测试脚本 / docs 未进包。

## 五、交付物

- `store/TapePost_1.5.50_store.zip` — 57 文件 / 612,034 字节
- `~/Downloads/TapePost_1.5.50/` — zip、`listing.json`、`unpacked/`（57 文件）、`daemon/`、`test-bluev.js`、本报告
- 历史交付包 1.5.1~1.5.49 全部保留未覆盖

## 六、真机生效步骤

1. `chrome://extensions` → 找到扩展 → 点「重新加载」，确认显示 1.5.50。
2. 刷新 X 页面 → 点开任一推文的「回复」→ 编辑区外侧应出现紫色「AI 评论」、橙色「T」、蓝色「蓝V」三个按钮。
3. 点「蓝V」→ 随机带入一句带「蓝V新人」的原创鼓励语；再点换一句；右键去掉。你写的正文不会被改动。
4. 想换话术：弹窗 →「🅥 蓝V新人合规回复术语」→ 开关 / 自定义（每行一句，最多 100 行）/ 随机预览 → 保存 → 刷新 X 页面。

未执行 `git commit/push`、未上传 Chrome Web Store、未重部署线上隐私政策与账本。
