# TapePost 1.5.69 交付说明（2026-12-22）

## 本次改什么

把蓝V回复话术整体换成「**鼓励作者发布原创作品**」方向，内置语料从 120 条扩到 **1000 条不同短句**，并实现**同一天内随机不重复**（跨天重新轮换）。所有回复仍统一以「蓝V新人，」开头。

### 1. 1000 条鼓励原创话术

- `bluev.js`：
  - `CATEGORIES.original` 放入 1000 条不重复短句（原 6 类 × 20 句已替换），全部围绕原创、亲手创作、继续更新、下一件作品等方向；单句 21~57 字，均不超过 110 字上限，不含链接、价格、收益承诺或诱导互动。
  - `PREFIX` 仍为 `蓝V新人，`，`pool()` 输出统一加前缀；自定义话术（最多 100 行）仍可整体覆盖内置池。
  - 全部 1000 条另存为 `docs/bluev-1000.txt`（带序号与「蓝V新人，」前缀），可直接查看。
- `popup.html` / `src/popup/panels.js`：弹窗说明改为「内置 1000 句，鼓励作者发布原创作品；同一天内随机不重复，跨天重新轮换」，预览标题改为「蓝V · 鼓励原创作品的回复」。

### 2. 同一天内随机不重复

- `src/content/bluev.js`：
  - 新增 `bluevDayKey()`（本机自然日 `YYYY-MM-DD`）。
  - `bluevRound` 增加 `day` 与 `dayIds`（当天已用句序号），`nextBluevLine()` 只从当天未用过的序号里随机抽；同一天内不重复，跨天自动重置 `dayIds` 重新开一轮；当天 1000 条用尽时清空当天记录继续（不把按钮卡死）。
  - 旧版 `bluevRound`（无 `day/dayIds`）自动兼容，按新的一天重新开始。
  - 仅使用已有本机存储键 `bluevRound`，不新增存储种类、请求、权限或外发；自动复制 / 双击换句的既有行为不变。
- `test-bluev.js`：新增 1.5.69 专项 —— 同一天 1000 次抽取全部不重复、当天记录（`day` + `dayIds`）写入本机、当天用尽后仍可继续抽、跨天后重新一轮仍不重复、`day` 更新为次日。

## 边界不变

- 9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、后台 7 个 listener。
- 不新增外部请求、主机权限或第三方接收方；只在本机读取静态语料与 `bluevRound.day / dayIds`。
- 商店包仍 **67 文件**（与 1.5.68 文件清单一致）。
- 发布与回复仍由用户手动完成。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `bluev.js` | 语料替换为 1000 条鼓励原创短句（单一 `original` 主题池） |
| `src/content/bluev.js`、`content.js` | 新增 `bluevDayKey()` 与按天去重抽取（`day/dayIds`），构建同步 |
| `popup.html`、`src/popup/panels.js`、`popup.js` | 1000 句说明与预览文案 |
| `docs/bluev-1000.txt` | 1000 条完整话术清单 |
| `manifest.json`、7 个 HTML 徽标、`context.js`、`growth.js`、`hot.js`、`video-dl.js`、`src/content/connection.js`、`src/popup/prices.js` | 版本号 1.5.68 → 1.5.69，构建 49 modules / 6 entries / 67 files |
| `README.md`、`DEVELOPMENT.md`、`store/listing.json`、三份隐私政策、Obsidian 教程 | 新增 1.5.69 说明（教程章节：十二·三十六），listing 全字段同步 |
| `test-bluev.js`、`test-context.js`、`test-video-download.js`、`test-hot.js`、`test-follow.js`、`test-tapeup-removed.js` | 版本号、语料数量（120 → 1000）与上架资料断言同步 1.5.69 |

## 测试结果

- `npm test`：25/25
- `node test-bluev.js`：68/68
- `node test-hot.js`：221/221
- `node test-growth.js`：263/0
- `node test-follow.js`：418/418
- `node test-context.js`：361/361
- `node test-video-download.js`：213/213
- `node test-tapeup-removed.js`：55/55
- `node test-wallet-vote-assets.js`：219/0

## 真机核对（重新加载 1.5.69 后）

1. `chrome://extensions` → TapePost 重新加载；已打开的 x.com 页面按 **⌘⇧R** 强制刷新（弹窗底部应显示 v1.5.69）。
2. 打开任意帖子的回复弹窗：应自动复制一句「蓝V新人，…」，内容为鼓励作者发原创作品方向（如「这篇原创很有灵气…」「继续创作下去…」）。
3. 连续点「蓝V」或双击换句多次：每次内容不同，同一天内不重复；回复框与剪贴板均为最新一句。
4. 弹窗里蓝V预览应显示 3 条原创鼓励方向的候选；自定义话术仍可覆盖内置语料（最多 100 行）。

## 交付物

- 商店包：`store/TapePost_1.5.69_store.zip`（67 文件，685,992 字节，sha256 `159fadd3587feafb0c357a89238a9ea3e13dad42cb4ee7f9a47d252470ac4f86`）
- 开发包：`dist/TapePost-1.5.69-dev.zip`
- 话术清单：`docs/bluev-1000.txt`
- 本机交付目录：`/Users/kentermacbook/Downloads/TapePost_1.5.69/`（含 `TapePost_1.5.69_store.zip`、`unpacked/`、`listing.json`、`DELIVERY-1.5.69.md`、`bluev-1000.txt`）
- 另拷贝：`/Users/kentermacbook/Downloads/TapePost_1.5.69_store.zip`、`/Users/kentermacbook/Downloads/bluev-1000.txt`
- GitHub Release：`v1.5.69`（tag `v1.5.69`，附件同商店包 + 本说明 + `listing.json` + `bluev-1000.txt`）
