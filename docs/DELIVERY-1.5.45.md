# TapeOut 涨粉神器 1.5.45 交付说明与测试报告

- 版本：**1.5.45**（1.5.x 补丁线，未升 1.6 / 2.0）
- 主题：**修复视频悬停下载按钮点击后提示「下载模块不可用」**（真机反馈）
- 日期：2026-11-29
- 结论：**故障已定位、已复现、已修复、已端到端实测并全量回归通过**

---

## 一、故障现象与结论

用户在小红书视频上点「⬇ 下载视频」后提示「下载模块不可用」。

**这与本机 daemon 无关**：排查时 daemon 一直在线，`/health` 返回
`{"ok":true,"needToken":false,"maxHeight":1080}`，免令牌访问正常。报错文案在源码中只出现一次：
`background.js` 的 `if (!C) throw new Error('下载模块不可用')`，属于后台模块未加载。

---

## 二、可复现的实测（修复前）

新增诊断工具 `test-vdl-hover-e2e.js`：用 Node `vm` 加载**真实的 `background.js`**，
并严格模拟 Chrome MV3 service worker 的 `importScripts` 语义（顶层同步调用可用，
事件回调内调用抛运行时异常），再投递真实的 `VDL_HOVER_DOWNLOAD` 消息、
真实请求本机 `127.0.0.1:7799`。

修复前结果：

```
PASS  background.js 顶层加载成功，listener = 7
FAIL  顶层 VdlCore 可用                     | typeof=undefined
FAIL  顶层 VdlCapture 可用                  | typeof=undefined
FAIL  普通站点 /download：无「下载模块不可用」 | {"ok":false,"error":"下载模块不可用"}
FAIL  普通站点 /download：后台返回 ok/queued | {"ok":false,"error":"下载模块不可用"}
FAIL  小红书 /download-direct：无「下载模块不可用」 | {"ok":false,"error":"下载模块不可用"}
FAIL  小红书 /download-direct：后台返回 ok/queued | {"ok":false,"error":"下载模块不可用"}
FAIL  真实文件落盘到 ~/Downloads            | (未找到)
SUMMARY: 1 PASS / 7 FAIL
```

与用户看到的现象完全一致。

---

## 三、根因

`background.js` 把 `video-dl-core.js` / `video-dl-capture.js` 的加载写在
`VDL_HOVER_DOWNLOAD` 消息路由的 **async 回调**里，注释称「按需加载」：

```js
try {
  if (typeof VdlCore === 'undefined' && typeof importScripts === 'function') importScripts('video-dl-core.js');
} catch (e) {}                       // ← 异常被静默吞掉
const C = (typeof VdlCore !== 'undefined' && VdlCore) ? VdlCore : null;
if (!C) throw new Error('下载模块不可用');
```

Chrome 官方规范（Chrome 71 起，见 developer.chrome.com《对 Chrome 71 中的
cache.addAll() 和 importScripts() 进行了调整》）：**`importScripts()` 仅在 service worker
顶层同步执行期间（或 install 处理程序内）有效，在事件处理程序中异步调用会抛出运行时异常**。
MV3 扩展 service worker 同样遵循该规范，且不支持动态 `import()`。

因此回调里的加载必定抛错 → 被空 `catch` 吞掉 → `VdlCore` 永远是 `undefined` →
路由第一条判断必然抛出「下载模块不可用」。两条下载分支（普通站点 `/download`、
小红书 `/download-direct`）都走这段，所以全部失效。

---

## 四、修复内容

1. `background.js` 顶层（与 grok / context-core / search-service 同一处）新增两个静态导入：
   `video-dl-core.js`、`video-dl-capture.js`。两个文件都是 UMD 纯定义，
   顶层执行不触碰 `window` / `document` / `chrome`，无副作用。
2. 删除 `VDL_HOVER_DOWNLOAD` 路由内两处动态 `importScripts`，回调只取全局引用。
3. `test-video-download.js` 新增 4 条静态回归断言：顶层导入存在、
   路由内不再动态导入、监听器仍 7 个，防止同类写法回流。
4. 新增 `test-vdl-hover-e2e.js`（诊断工具，**不进商店包**），可随时复跑。

---

## 五、同类问题全量体检

用同一 MV3 沙箱检查后台全部共享模块，顶层 `typeof` 结果：

| 模块 | 顶层状态 | 加载位置 |
|---|---|---|
| TapeAI / CtxCore / SearchService | `object` | 顶层 try |
| **VdlCore / VdlCapture** | 修复前 `undefined` → 修复后 `object` | 本次改为顶层 |
| TapePrice | `object` | 顶层 IIFE |
| Wallet / TapeOutAPI / Vote / BemQuotes | `object` | 顶层 IIFE |
| GrowthCore / HotCore | `object` | 顶层 IIFE |

**结论**：其余 `importScripts` 全部位于文件顶层 IIFE，属于合法的顶层同步导入，
在真实 Chrome 中可用；只有视频下载两处写在消息回调里，属于唯一违规点。

---

## 六、端到端实测（修复后，`node test-vdl-hover-e2e.js`）

```
PASS  background.js 顶层加载成功，listener = 7
PASS  顶层 VdlCore / VdlCapture 可用            | typeof=object
PASS  普通站点 /download：无「下载模块不可用」   | {"ok":true,"queued":true,"error":""}
PASS  普通站点 /download：后台返回 ok/queued    | {"ok":true,"queued":true,"error":""}
PASS  小红书 /download-direct：无「下载模块不可用」 | {"ok":true,"queued":true,"error":""}
PASS  小红书 /download-direct：后台返回 ok/queued | {"ok":true,"queued":true,"error":""}
PASS  daemon /download-direct 接受请求并排队     | HTTP 202 queued
PASS  真实文件落盘到 ~/Downloads                | 小红书_TAPEOUT_E2E_TEST_DIRECT_20261129.mp4
PASS  下载文件非空                              | 276 bytes
SUMMARY: 10 PASS / 0 FAIL
```

测试用本地 HTTP 小文件服务器模拟视频真链，daemon 的 `curl` 真实下载并落盘；
测试产物（含 `TAPEOUT_E2E_TEST` 的 `.mp4` 与临时历史条目）会自动清理。

**关于 `isPublicHttpUrl`**：它会拒绝 `127.0.0.1` / `localhost` / 私网地址，这是防 SSRF 的
既有安全设计，不是故障。真实小红书 `masterUrl` 是公网 CDN 域名，可正常通过；
测试因此拆成「扩展链路用公网形式地址」+「daemon 下载能力用本地小文件」两段验证。

---

## 七、回归测试结果（打包后）

| 测试 | 结果 |
|---|---|
| test-vdl-hover-e2e.js（新增） | **10/10** |
| test-video-download.js | **154/154** |
| test-context.js | 361/361 |
| test-hot.js | 195/195 |
| test-follow.js | 411/411 |
| test-tapeup-removed.js | 61/61 |
| test-growth.js | 256/256 |
| test-wallet-vote-assets.js | 219/219 |
| test-ai-comments.js | 46/46 |
| test-comment-write.js | 68/68 |
| test-video-caption.js | 58/58 |
| test-video-watermark.js | 49/49 |
| test-video-entry.js | 18/18 |
| test-deepseek.js | 30/30 |
| test-bg-reconnect.js | 27/27 |
| test-harness.js | 489/532（43 条为 1.4.x 历史基线失败，**新增失败 0**） |

全量 JS `node --check` 通过；`daemon/tapeout-videodl.py` `py_compile`、`install.sh` `bash -n` 通过。
商店包 56 文件逐字节一致，包内 manifest 版本 1.5.45；daemon 目录、测试脚本、新诊断脚本均未进包。

---

## 八、不变量（一条未动）

- 固定 `host_permissions` **34 条**、`permissions` **9 项**、`content_scripts` **3 段**
- 后台 `chrome.runtime.onMessage` 监听器仍 **7 个**（顶层导入不新增 listener）
- daemon 协议、端口 7799、默认免令牌、Origin 闸门、`VIDEO_EDIT` 链路
- 悬停按钮只读 `video` 元素与公开页面地址：不 fetch、不读凭证、不点页面按钮、不滚动、不改 DOM
- 发布到任何网站仍由用户手动完成；无第三方接收方、无遥测
- 商店包仍 **56 文件**（本补丁无新增运行时文件）

---

## 九、交付物

- `store/TapePost_1.5.45_store.zip` — 56 文件 / 596040 字节 /
  sha256 `150b87279e8c85c5f0fd11285c9fe819df548bd3c928c6b71081e372b5d0b329`
- `~/Downloads/TapePost_1.5.45/` — zip + `listing.json` + `unpacked/` +
  `daemon/`（安装脚本三文件）+ `test-vdl-hover-e2e.js`（复测工具）+ 本报告
- 同步：manifest、全部 UI 版本兜底、README、`store/listing.json`、三份隐私政策、
  `docs/index.html`、Obsidian 教程、各测试断言（保留 1.5.44 及更早历史章节）

---

## 十、用户操作

1. `chrome://extensions` 点「重新加载」解包扩展，确认版本显示 **1.5.45**（必须重载，否则浏览器仍是旧后台）。
2. 本机 daemon 已在线且免令牌（`needToken:false`），无需重装；下载页端口保持默认 `7799`，令牌框不用填。
3. 打开小红书单条视频笔记 → 鼠标移到视频上 → 点「⬇ 下载视频（原片）」→ 应显示「已进入下载队列」，文件落到 `~/Downloads`。
4. 如需自行复测整条链路：`node test-vdl-hover-e2e.js`（需 daemon 在线，会自动清理测试产物）。

**未执行**（按既定授权边界）：git commit/push、Chrome Web Store 上传/审核、线上隐私政策网页重部署、线上账本服务重部署。
