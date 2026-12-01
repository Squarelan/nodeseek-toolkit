# NodeSeek 增强助手

![Version](https://img.shields.io/badge/version-2.7.12-brightgreen) ![License](https://img.shields.io/badge/License-MIT-blue) ![Platform](https://img.shields.io/badge/平台-NodeSeek-6c5ce7)

> **NodeSeek 论坛增强脚本**：自动签到 · 交易监控 · 抽奖追踪 · 关键字监控 · 自动翻页。
> 模块化结构，自动适配 [nodeseek-theme](https://github.com/youbilin/nodeseek-theme) 主题生态；与主题脚本**互相独立、可分开安装**。适配读取主题已有标记，主题另行维护本仓库的局部缺陷修复。

---

## ✨ 功能特性

| 功能 | 说明 |
| :--- | :--- |
| 💬 常用回复 | 在助手内管理模板，从回复框旁插入到光标或选区，保留草稿与引用 |
| ☆ 用户标记 | 按 UID 保存本地备注和好友星标，在资料卡及楼层作者旁显示 |
| 📌 自动签到 | 每日自动签到，随机模式领鸡腿，成功后桌面通知 |
| 💰 交易监控 | 侧边栏实时展示最新出售 / 求购帖，过滤已成交 |
| 🎁 抽奖追踪 | 抓取进行中的抽奖帖并解析开奖时间，自动跟踪是否中奖 |
| 🔍 关键字监控 | 精准 / 模糊关键字两级匹配，命中即时桌面通知 |
| 📄 自动翻页 | 定时自动跳转下一页列表，支持手动「下页」 |
| ✅ 已浏览标红 | 全站已浏览帖子标红并加「[已浏览]」后缀，自动清理 14 天前记录 |
| ↔️ 自由拖动 | 拖动「📌 助手」带着面板移动，位置跨页面与主题保留；自动适应屏幕边界，设置内可一键重置位置 |
| 🫥 悬浮预览 / 自动收起 | 鼠标悬浮 📌 按钮即弹出面板，移开自动收起；点击固定打开（再点取消）；点面板外部或按 `Esc` 也可收起 |
| 🎨 主题适配 | 装了 [nodeseek-theme](https://github.com/youbilin/nodeseek-theme) 主题时：深浅色跟随主题、标红作用于主题渲染的链接、面板悬浮于主题界面之上 |

---

## 📦 安装（点击即装）

在 [Tampermonkey](https://www.tampermonkey.net/) / [Violentmonkey](https://violentmonkey.github.io/) / [ScriptCat](https://scriptcat.org/) 中点击「安装」按钮即可。

| 脚本 | 版本 | 说明 | 安装 |
| :--- | :-: | :--- | :-: |
| 🍎 [Apple UI 主题](https://github.com/youbilin/nodeseek-theme/tree/main/themes/apple-ui) | v1.6.2 | Apple 质感：陶瓷白 / 深曜石、毛玻璃顶栏、悬浮阅读抽屉 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/apple-ui/dist/nodeseek-apple-ui.user.js) |
| 📋 [Modern Board 主题](https://github.com/youbilin/nodeseek-theme/tree/main/themes/modern-board) | v2.0.9 | Linear 风格全屏分屏工作台 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/modern-board/dist/nodeseek-modern-board.user.js) |
| 💬 [TG 主题](https://github.com/youbilin/nodeseek-theme/tree/main/themes/tg) | v1.1.5 | Telegram 式三栏客户端、气泡聊天流 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/tg/dist/nodeseek-tg.user.js) |
| 🧩 增强助手（本脚本） | v2.7.12 | 常用回复 · 用户标记 · 签到 · 交易与抽奖监控 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-enhance-helper/nodeseek-enhance-helper.user.js) |

> [!TIP]
> 三个主题三选一即可，也可以只装助手不装主题。所有链接均为 `raw.githubusercontent.com` 直链：
> 本页主题为 Toolkit 修复版，主题与助手的 `@updateURL` 均指向本仓库。已装上游主题的用户需从本页重新安装一次修复版，之后由脚本管理器按其更新设置检查本仓库。

---

## 🧱 模块结构

v2.7.0 起单文件内按模块分区，模块间调用都在运行期发生——想裁剪某个功能，删掉对应模块和 `Main.init` 里的调用即可。

| 模块 | 职责 |
| :--- | :--- |
| `Config` | 全局常量与默认配置 |
| `Store` | GM 存储封装（设置 / 关键字） |
| `Theme` | **主题适配桥**：检测主题、深浅色跟随（v2.7.0 新增） |
| `Styles` | 样式注入（含主题适配层 CSS） |
| `Util` | 通用工具函数 |
| `Visited` | 已浏览帖子管理 + 全站标红 |
| `Checkin` | 自动签到 |
| `DataSource` | 页面标题抓取（fetch 原始 HTML，与渲染方式无关） |
| `Trade` | 交易帖获取 |
| `Lottery` | 抽奖帖获取 |
| `WinCheck` | 中奖检测 |
| `Keyword` | 关键字监控 |
| `AutoPage` | 自动翻页（支持 NodeSeek 路径分页 `/page-{n}`） |
| `ReplyTemplates` | 管理模板并插入当前回复草稿 |
| `UserMarks` | 按 UID 管理和显示本地备注与好友星标 |
| `Sidebar` | 侧边栏 UI |
| `Main` | 初始化编排 |

---

## 🎨 主题适配机制（Theme 模块）

[nodeseek-theme](https://github.com/youbilin/nodeseek-theme) 的每个主题会在 `<html>` 上设置自身使用的标记（见其 `shared/bootstrap/prepaint.ts`），助手读取这些已有标记自动适配，**无需任何配置**：

| 检测标记 | 说明 |
| :--- | :--- |
| 前缀类 | `ns-apple-active` / `ns-board-active` / `ns-tg-active`（Tier 3 页面为 `*-tier3`） |
| 挂载容器 | `#ns-apple-mount` / `#ns-board-mount` / `#ns-tg-mount` |
| 深浅色 | `<html data-ns-theme="light|dark">`，主题内切换配色时实时更新 |

| 能力 | 未装主题 | 装了主题 |
| :--- | :--- | :--- |
| 深色模式 | 跟随系统（与原版一致） | 跟随主题深浅色，主题内实时切换即时生效 |
| 已浏览标红 | 原站列表链接 | 主题 SPA 壳层渲染的帖子链接同样标红（通用选择器） |
| 自动翻页 | 原站分页 | 通过 NodeSeek 路径分页 `/page-{n}` 跳转，主题下同样有效 |
| 侧边栏面板 | 原样 | 悬浮于主题界面之上（z-index 100000，高于主题壳层 `#ns-*-root` 的 99990 全屏覆盖层） |

> [!NOTE]
> **功能重叠说明**：主题自带「自动签到」（可在主题设置中关闭）。与助手签到**不冲突**——NodeSeek 签到接口服务端每日幂等，后到的请求只会返回「已完成」并被助手按已签到处理。希望只保留一处签到时，二选一关闭即可。

---

## 📝 更新日志

### v2.7.12

- **常用回复**。展开助手的「常用回复」卡片，保存模板名称和正文。打开帖子并聚焦回复框后，点击回复框旁的「常用回复」或按 `Alt + ↓` 选择模板。文字会插入光标处或替换选区，仍由原回复框发送。
- **用户备注与好友星标**。展开「用户标记」，输入 UID 或打开用户资料后点「使用当前资料的 UID」。备注与星标保存在助手本地，切换主题后继续使用。主题楼层旁的标记需要 Apple UI v1.6.2、Modern Board v2.0.9 或 TG v1.1.5。

### v2.7.11

- **页面内自由拖动**：按住「📌 助手」移动入口与面板，支持鼠标和触屏；小幅移动仍按点击处理，拖动释放不会误开 / 误关面板。
- **位置记忆**：沿用原有 GM 设置，刷新、切换页面和主题后恢复位置，不覆盖缩放、显示状态和卡片偏好。
- **可视边界适配**：根据缩放后的真实尺寸选择向左 / 向右、向下 / 向上展开；窗口缩小时入口自动回到可视区，面板限宽限高并保留内部滚动。
- **一键复位**：「面板设置 → 重置位置」恢复默认右上角，不重置其他设置。
- 拖动期间暂停悬浮自动收起，保留原有预览、点击固定、外部点击与 `Esc` 关闭。仅修改助手，不修改主题脚本。

### v2.7.10

- **更清晰的卡片边界**：浅色中性灰 / 深色浅灰 1px 实线边框，配合轻投影；保持 340px 面板宽度、原有圆角和收展动画，不修改主题脚本。
- **长标题按宽度省略**：关键字、交易、抽奖保留完整标题，仅由 CSS 根据可用空间显示省略号；悬浮仍可查看全文。
- **折叠状态记忆**：「面板设置」首次默认折叠，各功能卡片的展开 / 折叠状态都会保存；标题支持 `Enter` / 空格切换。
- **悬浮防误触**：入口停留约 150ms 才展开；鼠标与面板内键盘焦点均离开约 400ms 后收起，编辑关键字时移开鼠标不会打断。点击固定、外部点击、`Esc` 和帖子原地导航行为保留。
- 新增离线浏览器回归页面，覆盖三主题标记 × 深浅色、长标题、折叠持久化、悬浮 / 焦点及导航交互。

### v2.7.9

- **悬浮预览**：鼠标悬浮 📌 按钮即弹出面板（带展开动画），移开按钮/面板约 0.4s 后自动收起；悬浮预览中点击按钮 = 固定打开（持久化），已固定的面板不受悬浮离开影响。点击外部收起、`Esc` 收起行为不变。

### v2.7.8

- **主题下点击面板条目不再刷新页面**。面板在主题壳层之外，普通跳转触发不了主题路由；现在点击条目时由助手执行 `history.pushState` + 合成 `popstate`，驱动主题路由原地打开帖子（apple-ui / modern-board / tg 三个主题的 popstate 处理器均从 `location` 重渲染，已逐一核对源码并冒烟验证）。
  - URL 规范化为主题自身的 `/post-{id}-{page}.html` 格式与 state 形状（`nsApple` / `nsBoard` / `nsTg`），浏览器后退可正常回到列表；
  - 打开后面板自动收起，不遮挡阅读层；
  - `Ctrl/⌘/Shift/Alt + 点击` 保留浏览器默认新标签行为；未装主题时仍为普通跳转（原站本就整页刷新）。

### v2.7.7

- **面板内帖子改为当前页打开**：去掉条目链接的 `target="_blank"`，点击关键字 / 交易 / 抽奖条目直接在本页跳转——装了主题时进入主题的应用内阅读层（不整页刷新），原站为正常跳转；`Ctrl+点击` / 鼠标中键仍可新标签打开。桌面通知里的链接保持新开窗口不变。

### v2.7.6

- **收起 / 展开平滑动画**：面板收起时向右上滑出并淡出、唤回时滑入，缓动曲线与主题一致（`cubic-bezier(0.32,0.72,0,1)`）；「界面缩放」调整也变为动画过渡。

### v2.7.5

- **修复：查看他人资料等主题弹层被面板遮挡**。面板悬浮在主题之上（否则会被主题全屏壳层盖住），代价是主题弹窗打开时面板仍挡在前面。现在**点击面板外部任意位置**或按 `Esc` 即自动收起，需要时点 📌 按钮唤回（收起状态会记住）——资料页、阅读抽屉、Spotlight 等任何主题弹层都不再需要手动关面板。

### v2.7.4

- 面板宽度 260px → **340px**（接近主题侧栏/抽屉的常规宽度），条目标题截断同步加长（关键字卡 22 → 30 字、列表卡 26 → 34 字）。
- 面板设置里的「界面缩放」（50%–150%）仍可整体缩放面板，两者叠加使用。

### v2.7.3

- 面板宽度 216px → **260px**，条目标题截断同步加长（关键字卡 12 → 22 字、列表卡 14 → 26 字），宽面板不再浪费空间。
- 三主题适配回归验证：apple-ui / modern-board / tg 的激活检测 + 深色同步冒烟测试全部通过（三者顶栏高度 46–56px 均在面板之上，壳层 z-index 同为 99990，定位与层级规则通用）。

### v2.7.2

- **UI 全面重设计**，视觉对齐 nodeseek-theme 设计语言（参考 apple-ui 的 `tokens.css`）：
  - 去掉五颜六色的渐变卡片头，统一为「色点 + 标题」的安静卡片头（12px 圆角、发丝线描边、卡片阴影）
  - 标签改为软色底芯片：出售红 / 求购蓝 / 抽奖紫 / 精准绿 / 模糊青
  - 修复暗色下关键字匹配行仍是浅色渐变底、文字难读的问题
  - 「📌 助手」切换按钮改为玻璃拟态胶囊，并移出面板区域（不再压住卡片），面板下移到按钮下方
  - 隐藏 number 输入框的原生旋钮；按钮、输入框统一圆角与配色，数字等宽对齐
  - 全部颜色由设计变量驱动：浅色 = 陶瓷白（Ceramic Paper），深色 = 深曜石（Obsidian），与主题深浅色实时同步

### v2.7.1

- **修复：主题下助手面板不显示**。主题壳层 `#ns-apple-root` / `#ns-board-root` / `#ns-tg-root` 是 `position: fixed; inset: 0; z-index: 99990` 的全屏覆盖层，助手原 z-index（9998 / 9999）被完全遮住。现已提升为 **100000**（侧边栏）/ **100001**（切换按钮）。
  副作用：主题的全屏弹窗（如阅读抽屉、Spotlight）打开时助手仍悬浮其上，不需要时用「📌 助手」按钮隐藏即可。
- 新增 `@homepageURL` / `@updateURL` / `@downloadURL`，支持自动更新。

### v2.7.0（基于原版 2.6.1 模块化重构）

1. **模块化重构**：单文件内按模块分区，功能与 2.6.1 一致，便于裁剪与维护。
2. **新增 Theme 模块**：检测 nodeseek-theme 主题、深浅色跟随（深色样式从 `@media (prefers-color-scheme: dark)` 改为 `html.ns-helper-dark` 作用域，用 `:where()` 保持原特异性，不影响 hover 行为）。
3. **已浏览标红**：新增 `a.ns-visited-post` 通用着色规则，使主题渲染的链接也能标红（`[已浏览]` 文字后缀仍仅用于原版选择器命中的链接，避免破坏主题布局）。
4. **自动翻页修复 / 增强**：原来只认 `?page=` 查询参数（NodeSeek 实际使用 `/page-{n}` 路径分页），现按「显式下一页链接 → 路径分页 → 列表页追加 `/page-2` → `?page=` 兜底」顺序解析。
5. **小修复**：抽奖卡片的标签此前渲染成 `ns-tag 抽奖`（无背景色的死类名），现在正确映射为 `ns-tag.lottery` 绿色标签。

以上改动均只涉及助手脚本，[nodeseek-theme](https://github.com/youbilin/nodeseek-theme) 仓库保持上游原样。

---

## 🧪 本地回归验证

需要 Node.js 18+。在仓库根目录运行：

```bash
node nodeseek-enhance-helper/tests/serve.mjs
```

打开终端输出的本机地址，点击「运行回归测试」，使页面获得真实焦点后验证输入交互；也可点击预览链接检查深浅色外观。测试使用真实助手脚本和浏览器 DOM，仅以离线示例替代 GM 存储、通知及论坛请求，不访问 NodeSeek。三主题验证基于激活标记与深浅色切换，不替代登录态主题的端到端验证。

回归覆盖位置记忆、边界限位、缩放、重置、多指针与取消拖动、限高后的末条内容可达，以及无 `ResizeObserver` 时的窄屏点击 / 悬浮展开。自动几何测试关闭 CSS 过渡以验证最终布局；拖动使用合成指针事件，不替代原生指针捕获与点击时序验证。预览链接保留真实动画，可用鼠标手动检查拖动、收展和靠边效果。

---

## 🙏 来源与致谢

- 原版脚本：[weiruankeji2025/weiruan-nodeseek-Sign.in](https://github.com/weiruankeji2025/weiruan-nodeseek-Sign.in)（MIT License）
- 主题生态：[youbilin/nodeseek-theme](https://github.com/youbilin/nodeseek-theme)（MIT License）
