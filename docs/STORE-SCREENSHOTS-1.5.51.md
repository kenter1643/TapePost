# TapeOut 涨粉神器 · Chrome 商店截图（1.5.51 昆哥破万粉实战版）

5 张 1280×800 PNG，叙事主线来自「昆哥破万粉实战版」简介：真实战绩背书（破万粉 / 单帖 240 万浏览）+ 涨粉三件事（进对圈子 · 保持节奏 · 写原创长文）+ 6 条实战卖点。设计沿用真实弹窗的深色科技风 + 橙红渐变，避免花哨堆砌。

## 上传顺序（Chrome Web Store 商店截图）

| 序 | 文件 | 主标题 | 对应卖点 |
|---|---|---|---|
| 1 | `01_overview.png` | 破万粉、单帖 240 万浏览，我把涨粉方法做成了工具 | 战绩背书 + 涨粉三件事 + 准备→提醒→追踪流水线 |
| 2 | `02_daily.png` | 日更不再靠灵感 | ① 素材一键整理成 X 草稿，图片 4K、视频剪接 |
| 3 | `03_focus.png` | 每天的推和评论，有人替你盯着 | ② 每日目标/进度/提醒 + ③ 大V高互动帖逐条记进度 |
| 4 | `04_follow_ai.png` | 互关一目了然，评论不像机器人 | ④ 未回关标红/限速清理 + ⑤ 免Key Grok/DeepSeek/xAI 多条候选 |
| 5 | `05_safe.png` | 涨粉，但不踩红线 | ⑥ 本机处理、不读凭证、不代发代点 + 蓝V100句合规回复 |

## 规格与合规说明

- 尺寸：全部 1280×800（Chrome Web Store 推荐比例 16:10），PNG，单张 355–370 KB。
- 真实性：每张的功能点都对应 1.5.51 实际能力；图为功能示意图（非真机截图），与项目一贯口径一致。
- 品牌标识：每页含 TapeOut 图标 + 「涨粉神器」+ 「昆哥破万粉实战版 · v1.5.51」徽标，底部有隐私/手动发送声明。
- 数据来源：240 万浏览、破万粉来自昆哥本人实战复盘；蓝V语料示例取自 `bluev.js` 真实内置语料。
- 不含：价格、收益承诺、导流链接、诱导互动、第三方收款信息；符合商店素材政策。

## 文件位置

- 源码仓库：`store/assets/screenshots/{01_overview,02_daily,03_focus,04_follow_ai,05_safe}.png`
- 文档站副本：`docs/assets/screenshots/`（同名 5 张）
- 交付副本：`~/Downloads/TapePost_1.5.51/screenshots/`（同名 5 张）
- 生成脚本：`tools/gen_store_shots_v2.py`（Python 生成 HTML → `store/assets/screenshots/_html/` → Chrome headless 渲染 PNG）
- 上架清单已更新：`store/listing.json` → `assets.screenshots` 指向以上 5 张

## 如需调整

改 `tools/gen_store_shots_v2.py` 里的文案/配色 → `python3 tools/gen_store_shots_v2.py` → Chrome headless 重渲染（1280×800）→ 三处同步（store / docs / Downloads）。
