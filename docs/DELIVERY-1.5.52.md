# TapeOut 涨粉神器 1.5.52 · 交付说明与测试报告

**主题**：X 时间线推文卡片右上角的橙色「一键转发」按钮压住正文、遮挡内容 → 彻底去掉这枚卡片按钮，回复区按钮与转发主链路全部保留。

## 一、真机问题与根因

- 反馈：`把在 X 内容区右上角的一键转发去掉，阻挡了 X 的内容`。
- 现状：X 站点每条推文由 `injectIntoCard()` 在正文右上角注入 `position:absolute; top:2px; right:2px` 的橙色按钮，直接盖在推文正文上。
- 修正：X 站点（`SITE.id === 'x'`，覆盖 x.com / twitter.com）在 `injectIntoCard()` 入口直接早退，不再注入按钮组；同时清掉升级前残留的旧按钮与 `wbx-repost-mark` 标记，X 内容区完全无遮挡。
- 用户确认的处理方式：**彻底去掉**（非缩小/悬停显示）。

## 二、改动内容

| 位置 | 改动 |
|---|---|
| `content.js` | `injectIntoCard()` 开头新增 X 站点早退分支：清理残留的 `.wbx-btn-group` / `.wbx-repost-btn` / `.wbx-repost-mark` 后 return；回复区注入 `injectIntoReplyComposers()`、`onRepost()` 主链路、其它站点卡片按钮全部不动 |
| `test-harness.js` | X 站点断言由「卡片上保留一键转发按钮」改为「不注入按钮、不遮挡正文」；新增 1.5.52 两条守卫断言 |
| 版本与文档 | manifest / 各页面版本徽标 / README（新增 1.5.52 changelog）/ `store/listing.json`（新增 1.5.52 详细描述与各合规字段）/ 三份隐私政策 / `docs/index.html` / Obsidian 教程（新增「十二·十九」章节）/ 各测试版本断言同步到 1.5.52 |
| 商店素材 | `tools/gen_store_shots_v2.py` 版本徽标改 v1.5.52，重新生成 5 张 1280×800 截图（store / docs 两处同步） |
| 边界不变 | 9 项 permissions / 34 条固定主机 / 3 段 content_scripts / 后台 7 个 listener / 57 文件商店包全部不变；`promoCopyOnly` 默认复制模式、`bluev.js` 100 句语料、AI 评论兜底、视频入口、多图托盘均不动 |

## 三、合规边界

- 纯本机 DOM 判断：不发请求、不读 Cookie / 授权头 / 登录凭证、不改 X 页面 DOM。
- 发布与回复仍由用户手动点；不代发、不自动写。
- 固定权限一条未加；无新增第三方接收方；不新增外发种类。

## 四、验证结果

- `test-harness.js` 端到端：新增两条 1.5.52 断言均 PASS（X 卡片不挂评论按钮、不注入一键转发按钮）；微博等非 X 站点的卡片按钮保留、按钮稳定性、滚动复用等断言仍 PASS。总计 532 场景 / 482 通过，50 条为既有基线失败（视频下载 / 去水印 / 旧版本断言等，改动前后数量一致）。
- `test-bluev.js` **36/36**、`test-context.js` **361/361**、`test-video-download.js` **213/213**、`test-follow.js` **411/411**、`test-tapeup-removed.js` **61/61**（含 zip 校验）、`test-growth.js` **256/256**、`test-wallet-vote-assets.js` **219/219** 全绿。
- `test-hot.js` 180/185：5 条为今日热点模块既有基线失败（HOT_INGEST / HOT_LIST / HOT_REWRITE 等，本版未动该模块，重跑一致）。
- `test-vdl-hover-e2e.js` 跳过：本机 daemon（127.0.0.1:7799）未运行。
- 商店包 **57 文件** / 612,888 字节 / sha256 `401fe98f912a8933f7d5c62545c1d06cc9639870fa3103140dfbb7a3b075b3e7`，manifest 版本 1.5.52，文件清单与 1.5.51 完全一致（只改内容不增文件）。

## 五、交付物

- `store/TapePost_1.5.52_store.zip` — 57 文件 / 612,888 字节
- `~/Downloads/TapePost_1.5.52/` — zip、`listing.json`、`unpacked/`（57 文件）、`daemon/`、`screenshots/`（5 张）、`test-bluev.js`、本报告
- 历史交付包 1.5.1~1.5.51 全部保留未覆盖

## 六、真机生效步骤

1. `chrome://extensions` → 重新加载扩展，确认显示 1.5.52。
2. 刷新 X 时间线 → 每条推文右上角不再有橙色「一键转发」按钮，正文完整可见、不再被遮挡；升级前残留的旧按钮也会被自动清掉。
3. 点开任一回复框 → 蓝色「蓝V」、紫色「AI 评论」、橙色「T」三个按钮照常出现，复制模式不变（只复制到剪贴板，自己按 Cmd/Ctrl+V 粘贴）。
4. 微博等其它 6 个站点的卡片「一键转发」按钮、视频入口、多图托盘均照常可用。

未执行 `git commit/push`、未上传 Chrome Web Store、未重部署线上隐私政策与账本。
