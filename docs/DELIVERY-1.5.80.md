# TapePost 1.5.80 交付说明（2026-12-23）

## 本次改什么

1. **标签不再限制成员名单**：时间线帖子里出现的**所有账号**都打类别 + 关键词（原来只有名单成员、且只在账号列表 `UserCell` 才打）。
2. **普通账号兜底「普通用户」**：名单成员与命中规则（生态 / 建设者 / AI / 项目 / Web3）照旧；未命中规则的普通账号归为灰色「普通用户」，只显示类别。
3. **信息流标签改放作者名字行**：帖子（含回复、引用帖）的标签不再挤在头像下，改为在作者名字行 `@handle` 后面追加小胶囊 `类别｜关键词`，不占额外行高、不压正文；悬停显示完整类别与关键词。
4. **列表仍保持原位**：X 账号列表（`UserCell`）仍在头像下方显示 `类别｜关键词`；悬浮资料卡（`HoverCard`）与个人主页大头像不打标签。

## 改动细节

- `member-tags.js`
  - 新增兜底类别 `user`：「普通用户」（灰色 `#8b93a1`）；原 `member`（社区成员）的 `test` 改为 `false`，不再抢占规则匹配。
  - `autoMeta(handle, isMember)`：任意 handle 都返回标签；命中规则走规则，未命中时 `isMember === false` → `user`，否则（缺省）→ `member`。
  - `meta(handle, override, isMember)`：第三个参数由 X 页面传入（是否名单成员），手动标注 `tpMemberTagsV1` 仍优先。
- `avatar-fire.js` → `content.js`
  - 去掉 `member && inList` 限制：`tagInfo` 对任意头像都调用 `tagApi.meta(handle, tagStore[handle], member)`。
  - 新增 `tweet` 判定：非卡片、非 `UserCell`、`feed` 尺寸且位于 `article[data-testid="tweet"]` 内 → 标签走名字行；`UserCell` → 标签走头像下方。
  - 新增 `nameAnchor(tweet, handle)`：在 `[data-testid="User-Name"] a[href]` 中找到本账号 `/handle` 链接，`afterend` 插入 `.tp-fire-tags[data-place="name"]`（带 `data-handle` / `data-cat` / `--tp-cat` / `title`）。
  - 标签文案：关键词与类别同名（如 AI 类的 `AI`）时不再重复显示，例如 `FirstoAI` 只显示 `AI`、`stave_aibot` 显示 `AI｜Bot`。
  - 标签文案：关键词与类别同名（如 AI 类的 `AI`）时不再重复显示，例如 `FirstoAI` 只显示 `AI`、`stave_aibot` 显示 `AI｜Bot`。
  - `WeakMap nameTags` 记录 name 标签（tag / anchor / text / cat / color）做复用；每次 `paint()` 用 `liveNameTags` 清理不再需要的名字行标签；相邻已有同标签时复用，避免引用帖 / 自我引用重复插入。
  - `MutationObserver` 增加对 `.tp-fire-tags[data-place="name"]` 与 `[data-testid="User-Name"]` 节点变动的监听，X 重绘名字行后能自动补回标签；头像下 `UserCell` 标签逻辑保持原样。
- `src/brand/surfaces.css` → `tapepost.css`
  - 新增 `.tp-fire-tags[data-place="name"]` 行内胶囊（`inline-flex`、16px 高、9px 字、蓝黑底、左侧类别色圆点），`[data-cat="user"]` 用灰色更淡的样式；原有头像下标签样式不变。
- 测试：`tests/member-tags.test.cjs` 新增普通用户兜底断言；`tests/avatar-fire.test.cjs` 更新 1.5.76 断言并新增 1.5.80 名字行标签测试；`test-hot.js` 新增 1.5.80 接线断言并同步版本 / listing / Obsidian 断言；其余测试同步版本与首条描述。
- 文档：`README.md`、`DEVELOPMENT.md`、`store/listing.json`（全字段前置 1.5.80 说明、`version`）、三份隐私政策（新增 1.5.80 本机条目并升适用版本）、Obsidian 教程新增「十二·四十七、1.5.80」、版本 1.5.79 → 1.5.80。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `member-tags.js` | 新增 `user` 普通用户类别；`autoMeta` / `meta` 支持 `isMember` 第三参数 |
| `avatar-fire.js` → `content.js` | 去掉成员 / 列表限制；`tweet` 名字行标签插入 / 复用 / 清理；observer 监听名字行 |
| `src/brand/surfaces.css` → `tapepost.css` | 新增 `.tp-fire-tags[data-place="name"]` 名字行胶囊与普通用户灰色样式 |
| `tests/member-tags.test.cjs` / `tests/avatar-fire.test.cjs` / `test-hot.js` / `test-context.js` / `test-video-download.js` / `test-bluev.js` / `test-follow.js` | 断言与版本同步 |
| `manifest.json`、7 个 HTML 徽标、静态兜底 js、`connection.js`、`prices.js`、`popup.js` | 版本 1.5.80 |
| `README.md` / `DEVELOPMENT.md` / `store/listing.json` / 三份隐私政策 / Obsidian 教程 | 1.5.80 说明与版本同步 |

## 边界变化

- 9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、后台 7 个 listener 均不变。
- 商店包仍 **68 文件**（无新增 / 删除运行时文件，只更新既有 `content.js` / `tapepost.css`）。
- 不新增存储键、网络请求、外发或第三方接收方；仍只按账号名规则 + `tpMemberTagsV1` 手动标注在本机计算，不读简介 / 资料接口。发布与回复仍由用户手动完成。

## 测试结果

- `npm test`：35/35 通过（含 `npm run check`）
- `test-hot.js`：265/265 通过
- `test-context.js`：361 通过 / 0 失败
- `test-video-download.js`：213/213 通过
- `test-bluev.js`：69/69 通过
- `test-growth.js`：273 通过 / 0 失败
- `test-follow.js`：424/424 通过
- `test-tapeup-removed.js`：61/61 通过
- `test-wallet-vote-assets.js`：219 通过 / 0 失败
- `tests/avatar-fire.test.cjs`：7/7、`tests/member-tags.test.cjs`：4/4

## 分类示例

| 账号 | 名单成员 | 标签 |
| --- | --- | --- |
| `TapeOutWorld` | 是 | 生态｜TapeOut·World |
| `BruceBlue` | 是 | 建设者 |
| `FirstoAI` | 是 | AI（关键词 AI 与类别同名时不重复显示） |
| `Blonskr`（未命中规则） | 是 | 成员 |
| `cryptoJane`（未命中名单） | 否 | Web3｜Crypto |
| `random_timeline_user`（普通账号） | 否 | 普通用户 |

## 商店包

- `store/TapePost_1.5.80_store.zip`：68 文件（与 1.5.79 文件清单一致），704,604 字节，sha256 `88111cd39ecee9e1752b54a0c5c22da78cbd0ba4f4c83cbb7b5c71d38e8b5788`
- 本地交付：`~/Downloads/TapePost_1.5.80/`（zip / unpacked / listing.json / DELIVERY）与 `~/Downloads/TapePost_1.5.80_store.zip`

## 真机确认

1. `chrome://extensions` 重新加载 TapePost。
2. x.com 按 ⌘⇧R 强刷，弹窗底部显示 `v1.5.80`。
3. 浏览首页 / 列表时间线：任意帖子作者名字行 `@handle` 后出现 `类别｜关键词` 小胶囊（例如 `生态｜TapeOut·World`、普通账号灰色 `普通用户`）；悬停可看完整类别和关键词；头像下方只保留粉丝数胶囊，不压正文。
4. 打开关注 / 粉丝等账号列表：头像下方仍有 `类别｜关键词`（所有账号都有，不再只限名单）。
5. 鼠标悬浮头像弹出的资料卡里不显示标签；权限仍 9 项、固定主机 34 条、content_scripts 3 段、后台 listener 7 个。
