# TapeOut 涨粉神器 1.5.43 交付说明与测试报告

## 一、本版定位

补丁版，只修一个真机问题：**小红书等已授权站点的视频悬停下载按钮，点了没反应**。不改功能范围、不改权限、不改数据流向。

### 根因

1.5.42 的 `video-dl-hover.js` 把「当前悬停的 `<video>`」同时用于两件事：控制浮层显隐、以及作为点击时的下载目标。

鼠标从视频移到浮层按钮时，浏览器必然先触发视频的 `mouseout`，捕获阶段的 `onOut()` 把 `hovered` 清成 `null`；随后按钮的 `mouseenter` 只是取消了隐藏定时器，并不会恢复 `hovered`。于是点击按钮时 `onClick()` 里的 `var v = hovered; if (!v) return;` 静默退出——按钮能看见、能 hover 变色，但点击什么都不做。

### 修复

- `video-dl-hover.js` 把两个状态拆开：`hovered` 只管浮层显隐，新增 `activeVideo` 保存点击目标；`onOut()` 只清 `hovered`，不动 `activeVideo`。
- 点击目标统一走新增的纯逻辑 `Core.pickTarget(activeVideo, hovered)`；两者皆空时给可见提示「请把鼠标移到视频上再点」，不再静默 return。
- `onScroll()` 也改用 `pickTarget()`，鼠标已在浮层上时滚动仍能跟随视频。
- 纯逻辑层可离线自检，`test-video-download.js` 新增 5 条断言覆盖该回归。

## 二、不变量（逐条核对）

| 项 | 状态 |
|---|---|
| manifest 版本 | 1.5.43（仅 1.5.x 补丁顺延，未升 1.6/2.0） |
| 固定 `host_permissions` | 34 条，一条未加 |
| `permissions` | 9 项，一条未加 |
| localhost | 只在 `optional_host_permissions`（`http://127.0.0.1:7799/*`） |
| `content_scripts` | 仍 3 段，注入清单未变（沿用 1.5.42 已注入的两个悬停文件） |
| 后台 `onMessage` listener | 仍 7 个，复用既有 `VDL_HOVER_DOWNLOAD` 分支 |
| daemon 协议 | 沿用 `/download`、`/download-direct` 与令牌，未改 |
| `VIDEO_EDIT` / `resolveVideoUrl` | 一行未动 |
| 第三方接收方 / 遥测 | 无新增；发布仍由用户手动完成 |

覆盖范围不变：微博 / 知乎 / 公众号 / B站 / 豆瓣 / 小红书 / X。YouTube / 抖音不在固定授权站点内，仍走下载页手动贴链接。

## 三、测试报告

- 全量 JS `node --check`：全部通过。
- 专项（打包后）：
  - `test-video-download.js` **147 / 147**（含新增 5 条点击目标回归断言、zip 断言）
  - `test-context.js` **361 / 361**
  - `test-hot.js` **195 / 195**
  - `test-follow.js` **411 / 411**、`test-tapeup-removed.js` **61 / 61**
  - `test-growth.js` **256 / 256**、`test-wallet.js` **219 / 219**
  - `test-ai-comments.js` 46、`test-comment-write.js` 68、`test-video-caption.js` 58、`test-video-watermark.js` 49、vote-ledger `test-ledger.js` 51 —— 全部通过
- `test-harness.js`：**489 / 532**，43 条为历史基线失败；1.5.43 / 悬停相关新增失败 **0**。
- zip 校验：**56 文件**，逐字节与源码一致；daemon 目录与测试脚本未进包；manifest 版本为 1.5.43。

## 四、交付物

- 商店包：`store/TapePost_1.5.43_store.zip`（56 文件 / 595,499 字节 / sha256 `cef9a2ddf078aec28b8c89d80f14602ec23941640c9325c27be5221ed2e71ca5`）
- Downloads 交付目录：`~/Downloads/TapePost_1.5.43/`（zip + listing.json + unpacked/ + 本报告）

## 五、用户操作

1. 到 `chrome://extensions` 点一次「重新加载」解包扩展，确认版本显示 1.5.43。
2. 本机下载服务（端口 7799）沿用 1.5.41 已配置的那套，无需重装；下载页里仍填原端口与令牌。
3. 在小红书打开单条视频笔记，等视频播放加载出来，鼠标移到视频上点「⬇ 下载视频（原片）」即可。

## 六、未执行的外部动作

按既有规则，本次**未**执行：git commit / push、Chrome Web Store 上传与审核、线上隐私政策网页重部署、线上账本服务重部署。
