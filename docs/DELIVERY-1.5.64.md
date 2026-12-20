# TapePost 1.5.64 交付说明（2026-12-20）

## 本次改什么

用户反馈：1.5.63 的蓝紫色带要改成**浅灰色 → 深红色**的渐变。

- 修改 `src/content/x-enhance.js` 的 `WBX_RAMP`（10 个停靠点）：
  - 0.00 浅灰 `[231,235,238]`
  - 0.14 暖灰 `[214,218,223]`
  - 0.28 玫瑰灰 `[207,192,193]`
  - 0.42 浅玫瑰红 `[207,152,156]`
  - 0.54 粉红 `[204,106,114]`
  - 0.65 红 `[189,58,70]`
  - 0.75 深红 `[165,32,45]`
  - 0.85 暗红 `[133,20,31]`
  - 0.93 深暗红 `[99,13,22]`
  - 1.00 极暗红 `[66,8,16]`
- 位置计算、互动量参与、对比度选字（浅底深墨 / 深底白字）、CSS 变量、`data-depth`、悬停「深度 xx%」全部不变；200 步采样亮度严格单调递减（0 反弹）。

### 各浏览量对应颜色

| 浏览量 | 深度 | 底色 | 文字 |
| --- | --- | --- | --- |
| 1,000 | 17% | rgb(213,213,217) 浅灰 | 深墨色 |
| 3,000 | 33% | rgb(207,179,181) 玫瑰灰 | 深墨色 |
| 10,000 | 50% | rgb(205,121,128) 粉红 | 深墨色 |
| 30,000 | 66% | rgb(187,56,68) 红 | 白色 |
| 100,000 | 83% | rgb(138,22,33) 深红 | 白色 |
| 300,000 | 99% | rgb(70,9,17) 暗红 | 白色 |

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `src/content/x-enhance.js`（构建为 `content.js`） | `WBX_RAMP` 换成浅灰→深红 10 停靠点，注释同步 |
| `src/brand/surfaces.css`（构建为 `tapepost.css`） | 注释同步（规则不变） |
| `manifest.json` 等 7 个 HTML、静态页脚本、`src/content/connection.js`、`src/popup/prices.js` | 版本号 1.5.63 → 1.5.64 |
| `README.md`、`DEVELOPMENT.md`、`store/listing.json`、三份隐私政策、Obsidian 教程 | 新增 1.5.64 说明（教程章节：十二·三十一） |
| `test-hot.js`、`test-follow.js`、`test-video-download.js`、`test-bluev.js`、`test-context.js` | 版本断言升 1.5.64；test-follow 新增浅灰→深红停靠点断言 |

边界不变：9 项 permissions、34 条固定 host_permissions、3 段 content_scripts、后台 7 个 listener、商店包 59 文件；不新增请求或外发数据。

## 测试结果

- `npm test`：15/15
- `node test-follow.js`（含 zip 校验）：424/424
- `node test-hot.js`：213/213；`test-video-download.js`：213/0；`test-context.js`：361/0；`test-bluev.js`：48/0；`test-ai-comments.js`：50/50；`test-comment-style.js`：59/0；`test-comment-write.js`：68/68；`test-tapeup-removed.js`：55/55；`test-growth.js`：256/0；`test-bg-reconnect.js`：27/27；`test-deepseek.js`：30/30

## 真机核对（重新加载 1.5.64 后）

1. `chrome://extensions` 重新加载 TapePost，刷新 x.com/home。
2. 「浏览」徽标应呈现浅灰（约 1k）→ 粉红（约 1 万）→ 红底白字（3 万以上）→ 暗红（10 万级）的连续变化。
3. 悬停提示含「访问量 … · 热度：… · 深度 xx%」。

## 交付物

- 商店包：`store/TapePost_1.5.64_store.zip`（59 文件，648,013 字节，sha256 `f4fdae355d6098bbd366b3bcee88b6b4e66418368a4f9772966753457553c1e1`）
- 本机交付目录：`/Users/kentermacbook/Downloads/TapePost_1.5.64/`：zip、`unpacked/`（59 个运行时文件）、`listing.json`、`DELIVERY-1.5.64.md`
