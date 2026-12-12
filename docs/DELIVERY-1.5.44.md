# TapeOut 涨粉神器 1.5.44 交付说明与测试报告

## 一、本版定位

补丁版：**本机视频下载默认免令牌，装好直接可用**。本机服务只绑 `127.0.0.1` 回环地址并拒绝网页 Origin，令牌原本是可选增强；按用户反馈去掉默认令牌这一步，降低填写负担。

### 改动内容

- **daemon / 安装脚本**：`daemon/install.sh` 默认不再生成随机令牌、不再往 launchd plist 写 `TAPEOUT_VDL_TOKEN`；只有显式设置该环境变量时才写入并要求令牌（兼容旧部署）。`daemon/tapeout-videodl.py` 文档注释同步，`/health` 默认返回 `needToken:false`。
- **扩展下载页**：令牌输入框收进「可选令牌」折叠区，默认留空即可；空令牌不发 `X-TVD-Token` 请求头；检测提示改为「免令牌直连」，需要令牌时提示点开折叠区填写。悬停下载按钮链路同样免令牌。
- **本机服务**：已按无令牌模式重启（PID 47156，端口 7799），`/health` 显示 `needToken:false`，免令牌访问 `/history` 正常。launchd plist 已移除令牌，下次登录自动以无令牌模式启动。

### 不变量（逐条核对）

| 项 | 状态 |
|---|---|
| manifest 版本 | 1.5.44（仅 1.5.x 补丁顺延） |
| 固定 `host_permissions` / `permissions` | 34 条 / 9 项，一条未加 |
| localhost | 只在 `optional_host_permissions` |
| `content_scripts` / 后台 listener | 仍 3 段 / 7 个 |
| Origin 闸门 | 保留，仍拒绝网页 Origin 调用本机服务 |
| 令牌 | 降级为**可选增强**，显式设置时照常生效（旧部署兼容） |
| 数据流向 | 不变：只读公开地址 → 后台代发本机 → yt-dlp 拉取；无第三方接收方、无遥测 |
| 发布 | 永远由用户手动完成 |

## 二、测试报告

- 全量 JS `node --check` 全部通过；`daemon/tapeout-videodl.py` py_compile 通过；`daemon/install.sh` bash -n 通过。
- 专项（打包后）：`test-video-download.js` **150 / 150**（含新增 4 条免令牌断言）、`test-context.js` **361 / 361**、`test-hot.js` **195 / 195**、`test-follow.js` **411 / 411**、`test-tapeup-removed.js` **61 / 61**、`test-growth.js` **256 / 256**、`test-wallet.js` **219 / 219**，AI 评论 / 评论回写 / 视频文案 / 视频水印等专项全部通过。
- `test-harness.js`：**489 / 532**，43 条为历史基线失败；1.5.44 / 免令牌相关新增失败 **0**。
- zip 校验：**56 文件**，逐字节与源码一致，manifest 版本 1.5.44，daemon 与测试脚本未进包。

## 三、交付物

- 商店包：`store/TapePost_1.5.44_store.zip`（56 文件 / 595,764 字节 / sha256 `c9748e83f0fab4edc8648c83fed7d3a11231f80a253cccfeaf8f9de50a78a6df`）
- Downloads 交付目录：`~/Downloads/TapePost_1.5.44/`（zip + listing.json + unpacked/ + 本报告）

## 四、用户操作

1. 到 `chrome://extensions` 点一次「重新加载」解包扩展，确认版本 1.5.44。
2. 打开「🎬 多站视频下载」→ 端口保持默认 `7799` → 点「授权本机地址」→「检测服务」应显示「服务在线…（免令牌直连）」，令牌框不用填。
3. 直接点悬停按钮「⬇ 下载视频（原片）」即可下载。旧服务若仍要求令牌，才需点开「可选令牌」填写。

## 五、未执行的外部动作

本次**未**执行：git commit / push、Chrome Web Store 上传与审核、线上隐私政策网页重部署、线上账本服务重部署。
