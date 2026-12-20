# TapeOut 涨粉神器 1.5.60 · 交付说明与测试报告

**主题**：修复 X 时间线帖子访问量不显示——X 2026 页面不再渲染浏览数，改从 X 自身响应里的 `views.count` 读取。

## 一、原因定位

- 真机 DOM 实测（x.com/home 与个人主页）：操作栏只剩 `Replies / Reposts / Likes / Explain this post / Bookmark / Share`，**没有** analytics 图标、没有 `Views` 文案或 aria-label，整条时间线 DOM 里不存在浏览数。
- 1.5.59 的 `wbxReadViews()` 只读页面 DOM，`views` 恒为 0 → `decorateXViews()` 认为「拿不到数字」直接跳过，所以徽标完全不出现（并非开关或样式问题）。
- X 自己发出的 GraphQL 响应里仍然带有 `views.count`（`hot-capture.js` 原本就会被动旁听并写入本机热榜快照 `tapeHotStateV1`，实测快照 154 条帖子中 50 条带 views，最高 29.7 万）；缺口只是「DOM 帖子 id → 快照浏览量」没有接上。

## 二、改动内容

| 位置 | 改动 |
|---|---|
| `hot-watch.js` | `attach()` 新增本页只读映射 `window.__tapeViews`（帖子 id → 浏览量）与 `noteViews()`：① `TAPEHOT_DATA` 里带 `views` 的旁听结果即时写入；② 启动时用当前账号的 `tapeHotStateV1` 快照回填；③ 更新时派发 `tp-views-updated`；④ 账号切换 / 会话销毁时清空；另把 `hot-capture` 的临时结构诊断写入本机 `tapeHotDebugV1`（仅路径、长度、计数，无正文 / 作者 / 凭证） |
| `src/content/x-enhance.js` | 新增 `wbxStatusId()`（只取属于本条帖子的 `/status/<id>` 链接，优先带 `time` 的，避开引用帖）、`wbxLocalViews()`（按 id 查 `window.__tapeViews`）、`wbxArticleViews()`（DOM 数字与映射取较大值）；`decorateXViews()` 改用 `wbxArticleViews()`；监听 `tp-views-updated` 立即重绘；`wbxReadViews()` 文本兜底改为只扫操作栏 / 详情页元信息的短文本节点并排除 `[data-testid="tweetText"]`，避免帖子正文里的「100 浏览」被误当浏览量；`wbxActionBar()` 加无 `role=group` 时的按钮行兜底 |
| `hot-capture.js` | 放宽被动旁听上限：单响应 `MAX_ITEMS` 60→160、响应体积 8MB→32MB、遍历深度 14→24、队列 300→600；兼容作者 `core.user_results.result.core.screen_name` / `core.name` 与浏览量 `legacy.ext_views.count`；临时结构诊断 `probe()` 记录 GraphQL 响应的声明长度 / 提取条数 / `legacy.full_text` 节点数 / `views.count` 节点数 |
| 版本与资料 | 1.5.60：manifest / 7 个页面徽标 / `connection.js` / 4 个静态兜底 JS / README（新增 1.5.60 小节）/ DEVELOPMENT / listing.json 各字段 / 三份隐私政策 / Obsidian 教程（新增 十二·二七）/ 测试断言 |
| 测试 | `test-hot` 新增 1.5.60 断言（映射 / 回填 / 事件、采集上限与字段兼容、正文不参与匹配）；`test-follow` 新增同组静态断言；版本断言统一到 1.5.60 |

## 三、边界不变

- 只读 X 页面已渲染内容与 X 自己发出的 GraphQL 响应副本（`clone().text()`），不重放、不改参数、不读 Cookie / 授权头 / 登录凭证、不发新请求、不估算、不外发。
- `permissions` 仍 9 项，固定 `host_permissions` 仍 34 条，`content_scripts` 仍 3 段，后台仍 7 个 listener，商店包仍 59 文件。

## 四、测试

`npm test` 13/13；`test-ai-comments` 50/50；`test-bluev` 48/48；`test-comment-style` 59/59；`test-comment-write` 68/68；`test-context` 361/361；`test-hot` 209/209；`test-video-download` 213/213；`test-follow` 420/420（含 zip 逐字节一致）；`test-tapeup-removed` 61/61；`test-growth` 256/256；`test-bg-reconnect` 27/27；`test-deepseek` 30/30。

## 五、真机核对清单

1. `chrome://extensions` 重新加载 TapePost 1.5.60（本机加载目录为仓库根），刷新 x.com/home。
2. 每条帖子操作栏末尾出现「浏览 N」胶囊徽标，颜色按浏览量 / 可见互动分四档（普通灰 / 活跃蓝 / 升温橙底 / 爆款红橙渐变）；即使 X 页面操作栏本身没有浏览数也应显示（数字来自被动旁听与本机快照）。
3. 刷新后 1～2 秒内出现；新滚动出来的帖子在接口响应到达后补齐。
4. 弹窗取消「帖子访问量」→ 徽标全部消失；重新勾选 → 恢复；帖子正文写着「100 浏览」的不会被误标。
5. 若个别帖子仍无徽标：该帖可能既无页面数字、也未被任何被动旁听响应覆盖（不猜、不伪造）。

## 六、交付物

- `store/TapePost_1.5.60_store.zip`：59 文件，641,670 字节，sha256 `c0552966ec215ade9c7df2d27efe02f4a602aa7cf7de750d00fbb18cec8bdf05`。
- 本机副本：`~/Downloads/TapePost_1.5.60/`（zip、unpacked、listing.json、本说明）。
