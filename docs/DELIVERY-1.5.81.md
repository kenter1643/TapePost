# TapePost 1.5.81 交付说明（2026-12-24）

## 本次改什么

1. **万粉以上标签底色渐变红**：公开粉丝数 **≥1 万粉**（标签显示 `1万粉 / 1.2万粉 / … / 120万粉 / 1.2亿粉`）的账号，头像下的粉丝数标签底色从金边深紫改为**红色渐变**（亮红 `#ff5f45` → 正红 `#e9142c` → 暗红 `#9c0b22`），白色文字 + 红色外发光，大 V 一眼可辨。
2. **1 万粉以下不变**：仍为原来的金边深色胶囊（`x.xk粉` / `9999粉`）。
3. **生效位置**：信息流帖子头像下的小胶囊、个人主页大头像下的标签都会变红；悬浮资料卡（HoverCard）内本来就不显示粉丝数与标签，不受影响。

## 改动细节

- `avatar-fire.js` → `content.js`
  - `paint()` 内新增 `const fansHot = !inCard && total != null && total >= 10000 ? '1' : '0';`
  - 生成 `.tp-fire-fans` 时写入 `label.dataset.hot = fansHot`（`data-size` 仍为 `feed` / `profile`）
  - 复用比对条件补上 `oldFans.dataset.hot === fansHot`，粉丝数跨过 1 万线时也会重绘
- `src/brand/surfaces.css` → `tapepost.css`
  - 新增 `.tp-fire-host > .tp-fire-fans[data-hot="1"]`：`background:linear-gradient(180deg,#ff5f45 0%,#e9142c 52%,#9c0b22 100%)`、白字、红边、红晕
  - 新增 `.tp-fire-host > .tp-fire-fans[data-hot="1"][data-size="profile"]`：个人主页尺寸光晕加强
  - 原有 1 万粉以下样式不动
- 测试：`tests/avatar-fire.test.cjs` 新增 1.5.81 用例（断言 `fansHot` / `label.dataset.hot` / 复用校验 / CSS 红底渐变与 profile 组合）；`test-hot.js` 新增 1.5.81 接线断言并同步版本 / listing / Obsidian 断言；其余测试同步版本与首条描述。
- 文档：`README.md`、`DEVELOPMENT.md`、`store/listing.json`（全字段前置 1.5.81 说明、`version`）、三份隐私政策（新增 1.5.81 本机条目并升适用版本）、Obsidian 教程新增「十二·四十八、1.5.81」、版本 1.5.80 → 1.5.81。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `avatar-fire.js` → `content.js` | 新增 `fansHot` 与 `.tp-fire-fans` 的 `data-hot` 标记及复用校验 |
| `src/brand/surfaces.css` → `tapepost.css` | 新增 `[data-hot="1"]` 红色渐变底 + 白字 + 红晕（含 profile 尺寸） |
| `tests/avatar-fire.test.cjs` / `test-hot.js` / `test-context.js` / `test-video-download.js` / `test-bluev.js` / `test-follow.js` | 新增 1.5.81 断言与版本同步 |
| `manifest.json`、7 个 HTML 徽标、静态兜底 js、`connection.js`、`prices.js`、`popup.js` | 版本 1.5.81 |
| `README.md` / `DEVELOPMENT.md` / `store/listing.json` / 三份隐私政策 / Obsidian 教程 | 1.5.81 说明与版本同步 |

## 边界变化

- 9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、后台 7 个 listener 均不变。
- 商店包仍 **68 文件**（无新增 / 删除运行时文件，只更新既有 `content.js` / `tapepost.css`）。
- 不新增存储键、网络请求、外发或第三方接收方；仍只按本机已捕获的公开粉丝数展示。发布与回复仍由用户手动完成。

## 测试结果

- `npm test`：36/36 通过（含 `npm run check`）
- `test-hot.js`：266/266 通过
- `test-context.js`：361 通过 / 0 失败
- `test-video-download.js`：213/213 通过
- `test-bluev.js`：69/69 通过
- `test-growth.js`：273 通过 / 0 失败
- `test-follow.js`：424/424 通过
- `test-tapeup-removed.js`：61/61 通过
- `test-wallet-vote-assets.js`：219 通过 / 0 失败
- `tests/avatar-fire.test.cjs`：8/8、`tests/member-tags.test.cjs`：4/4

## 视觉示例（数值）

| 粉丝数 | 标签文字 | `data-hot` | 底色 |
| --- | --- | --- | --- |
| 9,999 | `9999粉` | 0 | 原金边深色胶囊 |
| 12,000 | `1.2万粉` | 1 | 红色渐变（亮红 → 正红 → 暗红）+ 红晕 |
| 120,000 | `12万粉` | 1 | 同上 |
| 1,200,000 | `120万粉` | 1 | 同上 |
| 12,000,000 | `1200万粉` | 1 | 同上 |
| 120,000,000 | `1.2亿粉` | 1 | 同上 |

## 商店包

- `store/TapePost_1.5.81_store.zip`：68 文件（与 1.5.80 文件清单一致），704,860 字节，sha256 `39e47b55186d9c7165b3d55a035bdcefc3442e24bde6953f066e155bd1dbe048`
- 本地交付：`~/Downloads/TapePost_1.5.81/`（zip / unpacked / listing.json / DELIVERY）与 `~/Downloads/TapePost_1.5.81_store.zip`

## 真机确认

1. `chrome://extensions` 重新加载 TapePost。
2. x.com 按 ⌘⇧R 强刷，弹窗底部显示 `v1.5.81`。
3. 浏览首页 / 列表时间线：万粉以上账号（如 `1.2万粉`、`12万粉`）头像下的粉丝数胶囊变成红底白字并发红光；千粉 / 百粉账号（`x.xk粉`、`9999粉`）保持原金边深色样式。
4. 打开任意万粉以上账号的个人主页：头像下标签同样是红底渐变。
5. 鼠标悬浮头像弹出的资料卡里仍不显示粉丝数与标签；权限仍 9 项、固定主机 34 条、content_scripts 3 段、后台 listener 7 个。
