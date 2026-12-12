# TapeOut 涨粉神器 1.5.51 · 交付说明与测试报告

**主题**：X 编辑器常拒绝外部写入 → T 与蓝V话术按钮默认改为「只复制、不碰编辑器」。

## 一、真机问题与根因

- 反馈：`X编辑器都拒绝写入，那基本上都以复制的方式吧`。
- 现状：T / 蓝V按钮原本默认先尝试写 X 编辑器（`promoCopyOnly:false`），失败才恢复原文 + 复制兜底；真机上写入常被 X 受控编辑器拒绝，表现为点了没反应 / 写不进去。
- 修正：把已存在的安全模式开关默认翻成 `true`，跳过写入尝试，直接复制到剪贴板、光标回到回复框，用户按 Cmd/Ctrl+V 手动粘贴。

## 二、改动内容

| 位置 | 改动 |
|---|---|
| `content.js` | `SETTINGS_DEFAULT.promoCopyOnly` 由 false → **true**；新增 `migrateCopyOnly151()` 一次性迁移（`copyOnlyMigrated151` 标记，老配置显式 false 翻成 true，只迁一次、不覆盖用户之后的主动关闭），init 中调用；两处复制提示文案由「安全模式」改为「复制模式」 |
| `popup.js` / `popup.html` | DEFAULTS `promoCopyOnly: true`；load 兼容未迁移的旧配置；勾选框文案改为「复制模式（默认开启）：T 和蓝V只复制话术，我自己粘贴；X 编辑器常拒绝外部写入」，补充「关掉可恢复自动写入」说明 |
| 版本与文档 | manifest / 各页面版本徽标 / README / `store/listing.json` / 三份隐私政策 / `docs/index.html` / Obsidian 教程（新增「十二·十八」章节）/ 各测试版本断言同步到 1.5.51；新增 1.5.51 changelog 与发布清单条目，历史条目保留 |
| 边界不变 | `sites.js` X 改版按钮判定、`bluev.js` 100 句语料、AI 评论候选「写入失败自动转复制」兜底均不动；权限 9 项 / 34 条 / content_scripts 3 段 / 后台 7 listener / 57 文件商店包全部不变 |

## 三、合规边界

- 复制模式下话术只写入本机剪贴板，不碰页面 DOM、不发请求、不读 Cookie / 授权头 / 登录凭证。
- 发布与回复仍由用户手动点；不代发、不自动写。
- 固定权限一条未加；无新增第三方接收方。

## 四、验证结果

- `test-bluev.js` **36/36**：新增三条 1.5.51 断言（默认复制开启、一次性迁移不覆盖用户选择、复制模式提示 + Cmd/Ctrl+V）；100 句语料仍全带「蓝V新人」且围绕原创 / 好文章。
- `test-comment-write.js` 68/68、`test-ai-comments.js` 46/46、`test-context.js` 361/361、`test-video-download.js` 213/213、`test-growth.js` 256、`test-wallet-vote-assets.js` 219、`test-tapeup-removed.js` 61/61（含 zip 校验）等专项全绿。
- `test-hot.js` 180/185：5 条为 `background.js` 今日热点模块的既有基线失败（HOT_INGEST / HOT_LIST / HOT_REWRITE 等；本版未动该模块，重跑一致）。
- `test-vdl-hover-e2e.js` 跳过：本机 daemon（127.0.0.1:7799）未运行。
- 商店包 **57 文件** / 612,577 字节 / sha256 `03981111394c683aa9aa1e9b84eb6b588bccce78430c2bcb842a10846f12b828`，manifest 版本 1.5.51，包内 `promoCopyOnly: true` + `migrateCopyOnly151` 已确认，daemon / 测试脚本 / docs 未进包。

## 五、交付物

- `store/TapePost_1.5.51_store.zip` — 57 文件 / 612,577 字节
- `~/Downloads/TapePost_1.5.51/` — zip、`listing.json`、`unpacked/`（57 文件）、`daemon/`、`test-bluev.js`、本报告
- 历史交付包 1.5.1~1.5.50 全部保留未覆盖

## 六、真机生效步骤

1. `chrome://extensions` → 重新加载扩展，确认显示 1.5.51。
2. 刷新 X 页面 → 点开任一回复框 → 点蓝色「蓝V」或橙色「T」→ 提示「复制模式：…已复制」→ 在回复框按 Cmd/Ctrl+V 粘贴 → 手动点「回复」发送。
3. 老用户首次刷新会自动切到复制模式（只迁移一次）；之后你自己改的选择不会被覆盖。
4. 若你的 X 环境允许外部写入、想恢复自动带入：弹窗 → 推广设置 → 关掉「复制模式」开关 → 保存 → 刷新 X 页面。

未执行 `git commit/push`、未上传 Chrome Web Store、未重部署线上隐私政策与账本。
