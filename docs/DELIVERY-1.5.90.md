# TapePost 1.5.90 交付说明

版本：1.5.90　｜　Manifest V3　｜　Chrome 116+　｜　商店包 63 文件

## 本次改动：移除自动复制评论

1. **去掉自动复制蓝V回复**
   - 删除了打开回复弹窗（或点 X 的回复按钮 / 按 R 快捷键）时自动挑一句蓝V回复写进剪贴板的行为。
   - `src/content/bluev.js` 移除 `bluevAutoArmAt` / `bluevAutoLast` / `bluevArmAuto()` / `bluevDialogOf()` / `copyBluevAuto()` / `maybeAutoCopyBluev()`，以及 `document` 上的 reply 点击与 R 键监听。
   - `injectBluevBar()` 不再调用自动复制；按钮提示改为「点一下写入一句蓝V回复并复制；双击换一句，Shift 点击只复制，右键移除」。
2. **保留手动功能**
   - 回复框右侧「蓝V」按钮照旧：点击写入并复制一句（统一带「蓝V新人，」前缀）；再点 / 双击第一下换句、第二下忽略；Shift 点击只复制不改回复框；右键移除。
   - 语料 1000 句、同一天内不重复、跨天重新轮换的逻辑不变。

## 边界（未变）

- 仍不主动发请求、不读凭证、不新增权限 / 主机 / 存储键 / 文件、不外发。
- 权限 9 项 / 固定 host_permissions 34 条 / content_scripts 3 段 / 后台 onMessage listener 7 个 / 第三方接收方 0 / 商店包 63 文件。

## 测试

- `npm test`：54/54。
- `test-bluev.js`：68/68（改为断言「打开弹窗 / 点回复按钮 / 按 R 均不自动复制、不弹提示、不注册相关监听」，并保留手动点击写入 / 双击换句 / 内联框用例）。
- 其他专项：hot 277/277、context 359/0、video-download 213/0、growth 265/0、tapeup-removed 61/61、wallet 219/0、bg-reconnect 27/27。

## 商店包

- 路径：`store/TapePost_1.5.90_store.zip`
- 63 文件（与 1.5.89 清单一致），640,906 B
- sha256：24a83ccc74426eeefd72c25a9824a9ffe555fe071c73558f7ef22559e7f77367

## 真机确认

1. `chrome://extensions` 重载 TapePost → x.com 按 ⌘⇧R 强刷（弹窗底部应显示 v1.5.90）。
2. 先复制一段已知文字，再点开任意帖子的回复弹窗 / 点回复按钮 / 按 R：剪贴板内容应保持原样，不再被蓝V回复覆盖。
3. 点回复框右侧「蓝V」按钮：写入回复框并复制一句，再点换句，双击第二下不连换；Shift 点击只复制不改回复框；右键移除。
