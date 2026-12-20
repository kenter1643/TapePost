# TapeOut 涨粉神器 1.5.58 · 交付说明与测试报告

**主题**：X 右侧栏运营看板宽度与下方卡片对齐，并精修样式。

## 一、问题定位

- 真机截图（x.com/home，1710 宽窗口）：看板横向占满 `sidebarColumn`（约 422px，左 1068→右 1490），而下方 X 自己的搜索框、Live on X / Today's News 卡片左右有内缩（约 375px，左 1098→右 1474），导致看板左侧多出约 28px、右侧多出约 16px。
- 原因：`src/creator/board.js` 的 `position()` 在找不到 `aside` 锚点时把 `#tapepost-creator` 直接插入 `sidebarColumn`，`host` 宽度 100% 即整栏宽度；X 右栏实际内容在更窄的内层列里。

## 二、改动内容

| 位置 | 改动 |
|---|---|
| `src/creator/board.js` `align()` | 在右栏内测量搜索框 / 卡片候选（`[role="search"]`、`aside`、`section`、`[data-testid="trend"]`，以及从搜索输入框向上回溯的祖先）的相对左右边界，取仍窄于看板容器的最大宽度者为基准，给 `#tapepost-creator` 写入左右 `padding-left / padding-right`，让看板内容区与下方卡片逐像素对齐；`narrow` 或找不到基准时清空 padding；`position()` 每轮 900ms 及 resize / 滚动时自动重算 |
| `src/creator/board.js` `<style>` | 视觉精修：卡片圆角由不对称 `20px 20px 20px 5px` 改为与 X 原生卡片一致的 `16px`；新增 `--shadow` 柔和双层阴影与暖米色描边（浅 / 深两套）；header 内边距与 logo 尺寸收紧；进度条改 `999px` 圆头；双列数字 19px、hover 高亮；底部状态条改 `--soft` 浅橙底 + 白底描边胶囊标签（第二枚保持橙色高亮）；`#mini` 窄屏按钮改 14px 圆角并带阴影；按钮加 0.16s 过渡 |
| `test-follow.js` | 新增 2 条 1.5.58 校验：`align()` 存在且按搜索框 / 卡片写左右 padding；卡片为 `16px` 圆角 + `--shadow` 且不再出现旧直角写法 |
| 版本与资料 | 1.5.58：manifest / 7 个页面徽标 / `connection.js` 版本 / 4 个静态兜底 JS / README / DEVELOPMENT / listing.json 各字段 / 三份隐私政策 / Obsidian 教程（十二·二五 1.5.58） |

## 三、边界不变

- 只在本机读取 X 页面自己渲染的搜索框与卡片位置（`getBoundingClientRect`），不发新请求、不读 Cookie / 授权头、不新增任何外发数据。
- `permissions` 仍 9 项，固定 `host_permissions` 仍 34 条，`content_scripts` 仍 3 段，后台仍 7 个 listener，商店包仍 59 文件（较 1.5.57 无新增文件）。

## 四、测试

`npm test` 13/13；`test-ai-comments` 50/50；`test-bluev` 48/48；`test-comment-style` 59/59；`test-comment-write` 68/68；`test-context` 361/361；`test-hot` 195/195；`test-video-download` 213/213；`test-follow` 411/411；`test-tapeup-removed` 55/55；`test-growth` 256/256；`test-deepseek` 30/30。

## 五、真机核对（已实测）

1. 本机 Chrome `chrome://extensions` 重新加载 TapePost（1.5.58）后刷新 x.com/home。
2. 右侧栏 TapePost 看板左右边界与下方 Search 框 / Live on X 卡片对齐，16px 圆角、浅橙底状态条正常；数字与点击跳转不受影响。
3. 窄窗口时左侧导航内的「展开看板」小按钮保持原样（padding 自动清空）。

## 六、交付物

- `store/TapePost_1.5.58_store.zip`：59 文件，630,023 字节，sha256 `80a3a6fcd643901c758e06a290a8e41ae9a5efbf81fe274233711854782c02e7`。
- 本机副本：`~/Downloads/TapePost_1.5.58/`（zip、unpacked、listing.json、本说明）。
