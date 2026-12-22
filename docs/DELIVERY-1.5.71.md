# TapePost 1.5.71 交付说明（2026-12-22）

## 本次改什么

修复 **个人主页大头像 / 侧栏左下角账号头像** 的火焰圈与 BEM 成员帽不显示（信息流与帖子里的头像效果本来正常）。

### 原因

- 头像效果脚本只认两类挂载点：
  1. 带 `data-testid="UserAvatar-Container-<handle>"` 的头像容器；
  2. 头像 `img` 外层「`position` 非 static 且 `overflow` 为 visible」的方形包装。
- X 的个人主页大头像、侧栏账号切换按钮里的头像不带上述容器，外层又多为 static / 裁切圆形容器 → 找不到挂载点，所以完全不画；信息流帖子里的头像带容器，所以一直正常。

### 修复（`avatar-fire.js`、`src/brand/surfaces.css`）

- 新增 `fallbackAvatars()` 兜底：
  - 从头像 `img` 向上取**最外层的同尺寸方形包装层**（`squareAround()`，比原来放宽：不要求已定位、不要求 overflow visible），作为挂载点；
  - 主页大头像若没有可用 `img` 节点，再按 `a[href="/<handle>/photo"]` / `aria-label="Opens profile photo"` 链接兜底；
  - 侧栏账号切换按钮里的头像从按钮文本里的 `@handle` 解析账号。
- 绘制时若挂载点为 `position:static`，补 `tp-fire-pos` 类（`position:relative!important`）作为 SVG 的定位基准；继续用 `tp-fire-host` 的 `overflow:visible!important` 让火焰伸出圆外；关闭效果 / 移除时一并清理该类。
- 原有容器识别路径、信息流与帖子内头像行为完全保留（已用本地 mock 页实测：大头像 / 侧栏头像 / 信息流三个场景都正常，无关头像不会被误加）。

## 边界不变

- 9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、后台 7 个 listener。
- 只在本机内容脚本读当前 X 页面 DOM 与已有扩展存储（成员名单 `tpTapeOutMembersV1` / 头像开关 `xAvatarFire`），不新增请求、主机、存储种类或第三方接收方。
- 商店包仍 **67 文件**（与 1.5.70 文件清单一致）。
- 发布与回复仍由用户手动完成。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `avatar-fire.js` | 新增 `handleFromHref` / `squareAround` / `coveredByHost` / `fallbackAvatars`，挂载点补 `tp-fire-pos`，清理时移除 |
| `src/brand/surfaces.css`、`tapepost.css` | 新增 `.tp-fire-host.tp-fire-pos {position:relative!important}` |
| `tests/avatar-fire.test.cjs` | 新增 1.5.71 静态接线校验（兜底函数 / 头像链接 / 账号按钮 / 定位类） |
| `manifest.json`、7 个 HTML 徽标、`context.js`、`growth.js`、`hot.js`、`video-dl.js`、`src/content/connection.js`、`src/popup/prices.js` | 版本号 1.5.70 → 1.5.71，构建 49 modules / 6 entries / 67 files |
| `README.md`、`DEVELOPMENT.md`、`store/listing.json`、三份隐私政策、Obsidian 教程 | 新增 1.5.71 说明（教程章节：十二·三十八），listing 全字段同步 |
| `test-bluev.js`、`test-context.js`、`test-hot.js`、`test-video-download.js`、`test-follow.js`、`test-tapeup-removed.js` | 版本号与 / 上架资料 / 教程断言同步 1.5.71 |

## 测试结果

- `npm test`：26/26
- `node test-bluev.js`：69/69
- `node test-hot.js`：224/224
- `node test-growth.js`：273/0
- `node test-context.js`：361/0
- `node test-follow.js`：418/418
- `node test-video-download.js`：213/213
- `node test-tapeup-removed.js`：55/55
- `node test-wallet-vote-assets.js`：219/0
- 本地 mock 页实测（Chrome 真实渲染）：个人主页大头像 → 等级 3 蓝焰 + 3 星 + BEM 帽；侧栏账号头像 → BEM 帽；信息流容器头像 → 正常；无 handle 的无关头像 → 不加效果。

## 真机核对（重新加载 1.5.71 后）

1. `chrome://extensions` → TapePost 重新加载；已打开的 x.com 页面按 **⌘⇧R** 强制刷新（弹窗底部应显示 v1.5.71）。
2. 打开自己的个人主页：大头像周围应出现**火焰圈 + BEM 帽**（昆哥 10.8K 粉丝 → 蓝焰 3 星）。
3. 侧栏左下角自己的头像也应带上 BEM 帽。
4. 首页信息流与帖子内头像效果应保持不变；无关头像不会出现效果。
5. 确认固定 34 条主机 / 9 项 permissions / 3 段 content_scripts / 后台 7 个 listener 未加，商店包仍 67 文件。

## 交付物

- 商店包：`store/TapePost_1.5.71_store.zip`（67 文件，689,057 字节，sha256 `68898a832dbc4c66c16b2e0cf39a9bfefe9ec3f5281dd095c2cd4f8ad836867e`）
- 开发包：`dist/TapePost-1.5.71-dev.zip`
- 本机交付目录：`/Users/kentermacbook/Downloads/TapePost_1.5.71/`（含 `TapePost_1.5.71_store.zip`、`unpacked/`、`listing.json`、`DELIVERY-1.5.71.md`）
- 另拷贝：`/Users/kentermacbook/Downloads/TapePost_1.5.71_store.zip`
- GitHub Release：`v1.5.71`（tag `v1.5.71`，附件同商店包 + 本说明 + `listing.json`）
