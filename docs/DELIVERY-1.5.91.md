# TapePost 1.5.91 交付说明

版本：1.5.91　｜　Manifest V3　｜　Chrome 116+　｜　商店包 63 文件

## 本次改动：去掉 BEM 帽子 + 精简设置弹窗

1. **去掉头像上的 BEM 帽子，统一外观**
   - `avatar-fire.js` 删除 `addCap()` 整段帽子 SVG、成员帽标题和 `member` 参数；`ring(tier, size, fans, inCard, tags)` 只按粉丝数档位画火焰圈，`paint()` 只按 `tier` 决定是否给头像挂效果。
   - 成员账号与普通账号现在完全一致：火焰圈 + 星级 + 粉丝数标签；成员名单不再影响头像外观，但仍参与类别 / 关键词标签计算（标签不受影响）。
   - `src/brand/surfaces.css` 删除 `.tp-bem-*` 样式与关键帧、`.tp-fire-settings` 与 `#tp-fire-preview` 旧预览样式；`members.html` 去掉 `#tp-cap-preview` 预览与「BEM 帽子」文案，改为「成员名单只在本机用于账号分类与关键词标注」；`members.css` 同步删预览样式。
2. **弹窗配置面板精简（popup）**
   - 主界面只留：顶部导航（生态面板 / 成员管理 ↗ / 任务中心 ↗ / 最近使用账号）、3 个即时生效的快捷开关（X 侧栏看板 / 帖子访问量 / 头像火焰圈）、「⚙️ 更多设置」按钮、4 张功能卡片（X 增长计划 / 今日热点 / 智能互动设置 / 多站视频下载）、行情、$BEM 打卡、钱包。
   - 其余配置全部收进点击「⚙️ 更多设置」弹出的覆盖式设置层（✕ / 点遮罩 / Esc 关闭），分段：转发 · 站点与去水印、临时文件、AI 评论（含推广与蓝V话术）、🤖 AI 设置（运行模式 / DeepSeek / 提示词 / xAI 设置 / 连接测试）、价格提醒、维护（运行环境自检 / 使用说明 / 隐私说明）；「保存设置」固定在弹出层底部。
   - 移除不用的旧配置（界面不再出现，已保存的旧值保持不动）：X 域名、X 回复框选择器、链接核验提示词、页面模式附加要求、X 站内 Grok 页面设置（地址 / 4 个选择器 / 2 个毫秒 / 自动发送 / 新建对话）、自动下载图片备份、自动模式优先站内直连开关。
   - `src/popup/settings.js` 的读取 / 保存改为「控件不存在就跳过」，不会因控件缺失报错，也不会把旧值写成默认值；新增 `settingsSheet()` 负责弹出层开关。

## 边界（未变）

- 仍不主动发请求、不读凭证、不新增权限 / 主机 / 存储键 / 文件、不外发。
- 权限 9 项 / 固定 host_permissions 34 条 / content_scripts 3 段 / 后台 onMessage listener 7 个 / 第三方接收方 0 / 商店包 63 文件。

## 测试

- `npm test`：57/57（新增 `tests/popup-simplify.test.cjs` 2 项 + `tests/avatar-fire.test.cjs` 1.5.91 帽子移除断言）。
- 专项：test-bluev 68/68、test-hot 277/277、test-context 359/0、test-video-download 213/0、test-growth 265/0、test-tapeup-removed 55/55、test-wallet-vote-assets 219/0、test-bg-reconnect 27/27、test-comment-style 59/0、test-ai-comments 50/50、test-deepseek 30/30。
- 无头浏览器模拟：点「⚙️ 更多设置」打开、✕ 关闭、Esc 关闭、点遮罩关闭均通过；点「保存设置」写入 24 个键，已移除的旧配置键（xDomain / replyInputSelector / verifyPrompt / pagePromptExtra / grokPreferNative / autoDownloadBackup / grokPageUrl）都不再写入。

## 商店包

- 路径：`store/TapePost_1.5.91_store.zip`
- 63 文件（与 1.5.90 清单一致），638,717 B
- sha256：32a2d6f7b5b0377c69ffab97d10d8c8186367de4279777f32a1957d3db02008d

## 真机确认

1. `chrome://extensions` 重载 TapePost → x.com 按 ⌘⇧R 强刷（弹窗底部应显示 v1.5.91）。
2. 成员账号头像不再戴 BEM 帽子，与普通账号一样只显示火焰圈 / 星级 / 粉丝数；类别与关键词标签照旧。
3. 点弹窗「⚙️ 更多设置」才展开配置层；改完点底部「保存设置」提示「已保存 ✓」；主界面只剩 3 个快捷开关与功能入口。
