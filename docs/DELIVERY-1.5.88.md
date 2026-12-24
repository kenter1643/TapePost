# TapePost 1.5.88 交付说明

版本：1.5.88　｜　Manifest V3　｜　Chrome 116+　｜　商店包 63 文件

## 本次改动

仅整改商店公开文案（上架资料与 manifest description），运行时代码零改动：

- **短描述 / manifest description**：改为「把你在网页上看到的好内容整理成 X 草稿，图片本机去水印并放大，视频可剪接；在 X 上用 AI 写回复候选、记录每天的发帖计划。发送由你手动完成。」（73 字）
- **详细描述（中 / 英）**：删除全部其他平台名称——「在微博、知乎、微信公众号、B站、豆瓣、小红书和 X 的内容页上」→「在支持的内容页上」；英文对应改为「On a supported content page」；开篇改为「把你在网页上看到的好内容整理成 X 草稿 / content you find while browsing」；结尾关联声明只提 X。
- **测试**：`tests/listing-copy.test.cjs` 新增断言，公开文案（中英详细描述 / 短描述 / manifest description）不得出现任何其他平台名称或英文名。
- **同步**：版本号 1.5.87 → 1.5.88 全链同步（manifest、6 个 HTML 徽标、JS 兜底、README、DEVELOPMENT、三份隐私政策、Obsidian 教程 十二·五十五、旧测试断言、listing.json 内部理由字段、CHANGELOG 首条）。

## 边界（未变）

- permissions 9 项；固定 host_permissions 34 条；content_scripts 3 段；后台 onMessage listener 7 个；第三方接收方 0。
- 不新增请求、存储键、文件；商店包仍 **63 文件**。

## 测试结果

- `npm test`：50/50
- 专项：`test-hot.js` 268/268、`test-context.js` 361/0、`test-video-download.js` 214/0、`test-bluev.js` 69/0、`test-growth.js` 265/0、`test-tapeup-removed.js` 61/61、`test-wallet-vote-assets.js` 219/0、`test-bg-reconnect.js` 27/27

## 商店包

- 路径：`store/TapePost_1.5.88_store.zip`
- 大小：638,841 B　｜　63 文件
- sha256：`82aa5ac3aa32c776c4f6e77ffa316ec5e453cd3f2b4b01c49f0a56484e1e8143`

## 交付文件（~/Downloads/TapePost_1.5.88/）

- `TapePost_1.5.88_store.zip`
- `description-zh.txt` / `description-en.txt` / `summary-zh.txt` / `summary-en.txt`
- `listing.json`、`CHANGELOG.json`
- `STORE-RESUBMIT-1.5.88.md`、`DELIVERY-1.5.88.md`
- `unpacked/`（解包后的 63 个运行时文件，可直接作为“加载已解压的扩展程序”目录）
