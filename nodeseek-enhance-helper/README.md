# NodeSeek 增强助手（主题适配版）

NodeSeek 论坛增强脚本：**自动签到 + 交易监控 + 抽奖追踪 + 关键字监控 + 自动翻页**。

v2.7.0 在 [原版 2.6.1](https://github.com/weiruankeji2025/weiruan-nodeseek-Sign.in) 的基础上做了**模块化重构**，并新增「主题适配桥」，可与 [`nodeseek-theme`](../nodeseek-theme/) 主题生态的任意主题搭配使用。

- 与主题脚本**互相独立、可分开安装**，也可单独使用；
- 主题脚本**零改动**——所有适配逻辑都在助手侧完成。

## 安装

| 脚本 | 安装来源 | 说明 |
| --- | --- | --- |
| 主题（三选一，可选） | `nodeseek-theme/themes/<主题>/dist/*.user.js`，或仓库 README 里的 GitHub Raw 链接 | apple-ui / modern-board / tg |
| 增强助手 | 本目录 [`nodeseek-enhance-helper.user.js`](./nodeseek-enhance-helper.user.js) | 在 Tampermonkey / Violentmonkey / ScriptCat 中「新建脚本」粘贴导入，或拖入浏览器安装 |

两者安装顺序不限，互不依赖。

## 模块结构

```
Config      全局常量与默认配置
Store       GM 存储封装（设置 / 关键字）
Theme       主题适配桥（新增）——检测与深浅色跟随
Styles      样式注入（含主题适配层 CSS）
Util        通用工具函数
Visited     已浏览帖子管理 + 全站标红
Checkin     自动签到
DataSource  页面标题抓取（fetch 原始 HTML，与渲染方式无关）
Trade       交易帖获取
Lottery     抽奖帖获取
WinCheck    中奖检测
Keyword     关键字监控
AutoPage    自动翻页（支持 NodeSeek 路径分页）
Sidebar     侧边栏 UI
Main        初始化编排
```

每个模块是独立的 IIFE，模块间调用都在运行期发生——想裁剪某个功能，删掉对应模块和 `Main.init` 里的调用即可。

## 主题适配机制（Theme 模块）

[`nodeseek-theme`](../nodeseek-theme/) 的每个主题在运行时会在 `<html>` 上留下官方预留的检测标记（见其 `shared/bootstrap/prepaint.ts`）：

- 前缀类：`ns-apple-active` / `ns-board-active` / `ns-tg-active`（Tier 3 页面为 `*-tier3`）
- 挂载容器：`#ns-apple-mount` / `#ns-board-mount` / `#ns-tg-mount`
- 深浅色：`<html data-ns-theme="light|dark">`，主题内切换配色时实时更新

助手据此自动适配，无需任何配置：

| 能力 | 未装主题 | 装了主题 |
| --- | --- | --- |
| 深色模式 | 跟随系统（与原版一致） | 跟随主题深浅色，主题内实时切换即时生效 |
| 已浏览标红 | 原站列表链接 | 主题 SPA 壳层渲染的帖子链接同样标红（通用选择器） |
| 自动翻页 | 原站分页 | 通过 NodeSeek 路径分页 `/page-{n}` 跳转，主题下同样有效 |
| 侧边栏面板 | 原样 | 叠加在主题界面之上（z-index 9998，低于主题的 99990 级全屏抽屉，不遮挡主题弹窗） |

### 功能重叠说明

主题自带「自动签到」功能（可在主题设置中关闭）。助手的签到模块与它**不冲突**：NodeSeek 签到接口服务端每日幂等，后到的请求只会返回「已完成」并被助手按已签到处理，不会重复领奖。如果你希望只保留一处签到，二选一关闭即可。

## 与原版 2.6.1 的差异（更新日志）

1. **模块化重构**：单文件内按模块分区，功能与 2.6.1 一致，便于裁剪与维护。
2. **新增 Theme 模块**：检测 nodeseek-theme 主题、深浅色跟随（深色样式从 `@media (prefers-color-scheme: dark)` 改为 `html.ns-helper-dark` 作用域，用 `:where()` 保持原特异性，不影响 hover 行为）。
3. **已浏览标红**：新增 `a.ns-visited-post` 通用着色规则，使主题渲染的链接也能标红（`[已浏览]` 文字后缀仍仅用于原版选择器命中的链接，避免破坏主题布局）。
4. **自动翻页修复/增强**：原来只认 `?page=` 查询参数（NodeSeek 实际使用 `/page-{n}` 路径分页），现按「显式下一页链接 → 路径分页 → 列表页追加 `/page-2` → `?page=` 兜底」顺序解析。
5. **小修复**：抽奖卡片的标签此前渲染成 `ns-tag 抽奖`（无背景色的死类名），现在正确映射为 `ns-tag.lottery` 绿色标签。

以上第 2–5 项均只改助手脚本，`nodeseek-theme` 仓库保持上游原样。
