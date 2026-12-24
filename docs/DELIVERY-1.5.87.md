# TapePost 1.5.87 交付说明

**主题**：Chrome 应用商店 Keyword Spam 拒审整改（商店文案合规重写），版本号 1.5.86 → 1.5.87。

## 拒审原文要点
- Item: TapeOut 涨粉神器｜Item ID: `opngknbahbomidbjkgdknnfblkinoihl`｜Violation: Keyword Spam——描述中关键词过量 / 不相关。
- 被引用内容：中文商店描述里那段「我刚在 X 上破了万粉，最高的一条帖子有 240 万浏览…TapePost 就是我为了解决这件事做的工具。」

## 本次改动
- `store/listing-text/`：新增可直接粘贴的纯文本（中文 / 英文详细描述与短描述）。
- `store/listing.json`：`detailed_description` / `detailed_description_en` 改为纯功能说明；`summary_132` / `manifest_description_132` / `summary_en_132` 改为自然短句；版本 1.5.87；各内部理由字段补 1.5.87 补充；发布清单首条写入重提步骤。
- `store/CHANGELOG.json`：旧 143 条版本日志完整迁入并追加 1.5.87 首条（更新日志不再写进商店描述）。
- `manifest.json`：version 1.5.87，description 改为 80 字自然描述。
- 版本号全链同步：6 个 HTML 徽标、content.js / connection.js / context.js / growth.js / hot.js / video-dl.js 兜底、popup.js / prices.js 注释、README、DEVELOPMENT、三份隐私政策（docs/privacy.html、store/privacy-site/index.html、../vote-ledger/privacy.html）、Obsidian 教程（新增 十二·五十四）、旧测试断言。
- 新增 `tests/listing-copy.test.cjs`（5 项合规回归）。
- 运行时代码零改动：权限 9 项 / 固定主机 34 条 / content_scripts 3 段 / 后台 7 个 listener / 第三方接收方 0；商店包 63 文件。

## 测试结果
- `npm test`：50 / 50 通过（含新增 5 项 listing-copy）。
- 专项：test-hot 268/268、test-context 361/0、test-video-download 214/0、test-bluev 69/0、test-growth 265/0、test-tapeup-removed 55/55、test-wallet-vote-assets 219/0、test-bg-reconnect 27/27。

## 商店包
- 文件：`store/TapePost_1.5.87_store.zip`（63 文件，638,864 B）
- sha256：`ba38925e916efdda375e58478f4b89f3fdd8c2724a49aecf739b3a1b49e59095`

## 重新提交（只改文案即可）
1. Dashboard → TapeOut 涨粉神器 → Build → Store listing。
2. Description 整段替换为 `store/listing-text/description-zh.txt`；Summary 替换为 `store/listing-text/summary-zh.txt`（英文条目用 `-en.txt`）。
3. 保存 → Build → Status → Submit for review。详见 `docs/STORE-RESUBMIT-1.5.87.md`。

## 低风险残留提示
第 1 张商店截图标题含「破万粉、单帖 240 万浏览」战绩表述；本次拒审只点了描述文字，未改图。若复审再因文案被拒，建议换掉该截图标题后重出 5 张图。
