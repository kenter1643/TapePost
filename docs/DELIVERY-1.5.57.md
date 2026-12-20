# TapeOut 涨粉神器 1.5.57 · 交付说明与测试报告

**主题**：修复 X 右侧栏运营看板不显示。

## 一、原因定位

- 用户 Chrome 已加载本仓库未打包扩展（service worker 显示 1.5.56），但 X 页面右侧栏没有任何 `#tapepost-creator`。
- 查本机扩展存储：`creatorFolded` 从未写入、`tpAccounts` / `tpActive` 从未生成 → 说明 `TapeCreator` 会话根本没有激活（账号识别返回空），不是开关关闭（`enabledSites.x = true`，`creatorBoard` 最后一次为 `true`）。
- 代码里账号只能从 `[data-testid="AppTabBar_Profile_Link"]` 识别，右栏只能用 `[data-testid="sidebarColumn"]` 定位；X 2026 改版后这两个旧标识都可能不存在（实测页面左侧导航 Profile 链接为 `aria-label="Profile" href="/YikunChen1983"`，左下账号菜单含 `@YikunChen1983`）。

## 二、改动内容

| 位置 | 改动 |
|---|---|
| `src/core/creator.js` | `detect()` 账号识别：旧 `AppTabBar_Profile_Link` → 导航 `a[aria-label="Profile"][href]`；再兜底读账号菜单按钮（`SideNav_AccountSwitcher_Button` / `button[aria-label="Account menu"]`）文案里的 `@handle`；仍要求唯一账号才启用 |
| `src/creator/board.js` | 新增 `findSidebar()`：`[data-testid="sidebarColumn"]` → 从右栏搜索框（`SearchBox_Search_Input` / `input[aria-label="Search query"]` / `placeholder="Search"`）向上回溯到宽 240–520 且位于右半屏的容器 → `[role="complementary"]` / `aside[aria-label]`；narrow 时导航定位同步兼容 `a[aria-label="Profile"]` |
| `test-follow.js` | 新增 4 条 creator 校验（多种账号识别 / 唯一性 / 右栏兜底） |
| 版本与资料 | 1.5.57：manifest / 页面徽标 / version 兜底 / README / DEVELOPMENT / listing.json / 三份隐私政策 / Obsidian 教程（十二·二四 1.5.57） |

## 三、边界不变

- 只在本机读取 X 页面自己渲染的导航链接、账号菜单文字与右栏布局，不读 Cookie / 授权头，不发请求。
- `permissions` 仍 9 项，固定 `host_permissions` 仍 34 条，`content_scripts` 仍 3 段，后台仍 7 个 listener，商店包仍 59 文件。

## 四、测试

`npm test` 13/13；`test-ai-comments` 50/50；`test-bluev` 48/48；`test-comment-style` 59/59；`test-comment-write` 68/68；`test-context` 361/361；`test-hot` 195/195；`test-video-download` 213/213；`test-follow` 415/415；`test-tapeup-removed` 61/61；`test-growth` 256/256；`test-deepseek` 30/30。

## 五、真机核对

1. `chrome://extensions` 点本扩展「重新加载」，确认版本 **1.5.57**，再刷新 X 页面。
2. 打开 x.com/home：右侧栏最上方出现 TapePost 看板（今日增长计划 + 互粉管理 + 今日热点）；窄窗口时在左侧导航出现「展开看板」小按钮。
3. 点看板里的卡片可打开对应功能页。
