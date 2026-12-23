# TapePost 1.5.74 交付说明（2026-12-23）

## 本次改什么

1. **头像下方粉丝数标签统一用 k / 万 作单位**：1 千以下显示原数，1 千~1 万显示 `x.xk`，1 万以上 `x.x万`，1 亿以上 `x.x亿`。

## 改动细节

- `avatar-fire.js` 的 `fmtFans(n)` 新增 1 千~1 万档：`n >= 1000` 且 `< 1e4` 时输出 `Math.round(n / 100) / 10` 保留一位小数（去掉 `.0`）+ `k粉`：
  - `320` → `320粉`，`999` → `999粉`
  - `1000` → `1k粉`，`1200` → `1.2k粉`，`3456` → `3.5k粉`，`9999` → `10k粉`
  - `10000` → `1万粉`，`12345` → `1.2万粉`，`1234567` → `123万粉`
  - `123456789` → `1.2亿粉`
- 覆盖信息流头像、帖子内头像、个人主页大头像与侧栏账号头像下方的金边粉丝标签；只改显示格式，粉丝数来源仍只读当前 X 页面已加载的公开资料（`TAPE_AVATAR_COUNTS` 与本页粉丝链接），不额外发请求、未知不猜。
- `tests/avatar-fire.test.cjs` 新增 1.5.74 用例：从源码提取 `fmtFans` 做边界断言并校验源码含 `k粉` / `万粉` 输出；`test-hot.js` 新增 1.5.74 接线断言，`test-follow.js` 的首条上架资料断言同步新说明。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `avatar-fire.js` | `fmtFans(n)` 增加 `1000 ≤ n < 10000` 的 `x.xk粉` 分支，注释同步 1.5.74 |
| `tests/avatar-fire.test.cjs` | 新增 1.5.74 粉丝数 k / 万 单位测试（含真实函数求值断言） |
| `test-hot.js`、`test-follow.js` | 新增 1.5.74 接线 / 上架说明断言，版本与资料断言同步 1.5.74 |
| `manifest.json`、7 个 HTML 徽标、`hot.js` / `context.js` / `growth.js` / `video-dl.js`、`src/content/connection.js`、`src/popup/prices.js`、`popup.js` | 版本号 1.5.73 → 1.5.74，构建 49 modules / 6 entries / 67 files |
| `README.md`、`DEVELOPMENT.md`、`store/listing.json`、三份隐私政策、Obsidian 教程 | 新增 1.5.74 说明（教程章节：十二·四十一），listing 全字段前缀同步 1.5.74 |

## 边界不变

- 9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、后台 7 个 listener。
- 无新增存储键、请求、外发或第三方接收方；商店包仍 **67 文件**；发布与回复仍由用户手动完成。

## 测试结果

- `npm test`：28/28 通过（含 `npm run check`）
- `test-hot.js`：261/261 通过（新增 1.5.74 断言 1 条）
- `test-context.js`：361 通过 / 0 失败
- `test-video-download.js`：213/213 通过
- `test-bluev.js`：69/69 通过
- `test-growth.js`：273 通过 / 0 失败
- `test-follow.js`：424/424 通过
- `test-tapeup-removed.js`：61/61 通过（含商店包 67 文件断言）
- `tests/avatar-fire.test.cjs`：4/4 通过（新增 1.5.74 用例）

## 商店包

- `store/TapePost_1.5.74_store.zip`：67 文件（与 1.5.73 文件清单一致），696,484 字节，sha256 `4d0453c291fe4ef79bbce506de525fc4e155e3fe206b05daf48109d21f901c75`
- 本地交付：`~/Downloads/TapePost_1.5.74/`（zip / unpacked / listing.json / DELIVERY）与 `~/Downloads/TapePost_1.5.74_store.zip`

## 真机确认

1. `chrome://extensions` 重新加载 TapePost。
2. x.com 按 ⌘⇧R 强刷，弹窗底部显示 `v1.5.74`。
3. 带头像火焰圈 / BEM 帽的头像下方：1 千粉左右账号显示 `x.xk粉`，1 万粉以上显示 `x.x万粉`，1 千以下显示原数 `N粉`。
