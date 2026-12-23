<div align="center">

# seek-li-mail-shell

**面向 [NodeSeek Mail (`seek.li`)](https://seek.li/) 的全站结构级四套油猴主题（Apple UI / Modern Board / TG / Claude Code）**

[![Version](https://img.shields.io/badge/Version-v0.6.4-0071E3?style=flat-square)](../../CHANGELOG.md)
[![Themes](https://img.shields.io/badge/Skins-Apple_%7C_Board_%7C_TG_%7C_Claude-D97757?style=flat-square)](#效果预览)
[![Dual Mode](https://img.shields.io/badge/Mode-Auto_%7C_Light_%7C_Dark-17212B?style=flat-square)](#核心特性)
[![License](https://img.shields.io/badge/License-MIT-6C7883?style=flat-square)](../../LICENSE)

[**一键安装 `seek-li-mail-shell.user.js`**](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/seek-mail/dist/seek-li-mail-shell.user.js) · [返回仓库主页](../../README.md) · [主题开发文档](../../docs/THEME_DEVELOPMENT.md) · [问题反馈](https://github.com/Squarelan/nodeseek-toolkit/issues)

</div>

---

> **全站原生零割裂**：完整保留 `seek.li` 原生 Vue 3 全部邮箱功能（验证码自动提取、批量操作、高级筛选、Tiptap 富文本写信与附件上传、定时/撤回发送、稍后提醒、知识林与全部 `/manage/*` 管理页），仅在结构与视觉层进行四套深度换肤（Apple UI / Modern Board / TG / Claude Code）；对 SafeLine 安全校验页 100% 零侵入。

## 效果预览

### Apple UI（浅色陶瓷 / 深曜石 · 悬浮圆角毛玻璃三栏与胶囊控件）
三栏以 `16px` 圆角悬浮在通透微光画布上，全站按钮、输入框、分段控件与侧栏切换条统一胶囊圆角，主题市场大卡片保持自然卡片比例。

<p align="center">
  <img src="assets/screenshots/apple-ui-light.png" alt="Seek Mail Apple UI 浅色三栏" width="49%" />
  <img src="assets/screenshots/apple-ui-dark.png" alt="Seek Mail Apple UI 深色三栏" width="49%" />
</p>

### Modern Board（Studio Paper / Linear Graphite · 1px 极简硬朗工作台）
零玻璃模糊、满屏 `1px` 架构分割线，侧栏激活项与选中邮件行采用 `3px` 电钴蓝竖条指示，控件统一 `6px` 锐利圆角与等宽时间数字。

<p align="center">
  <img src="assets/screenshots/modern-board-light.png" alt="Seek Mail Modern Board 浅色工作台" width="49%" />
  <img src="assets/screenshots/modern-board-dark.png" alt="Seek Mail Modern Board 深色工作台" width="49%" />
</p>

### TG（Telegram Desktop 风格 · 深海蓝侧栏 + 彩色圆形头像 + 壁纸浮卡）
深海蓝左侧栏搭配邮件列表自动生成的 7 色圆形 Peer 头像与电报蓝白字选中行，右侧阅读区铺设经典鼠尾草绿 / 深夜蓝渐变壁纸与 `16px` 圆角卡片。

<p align="center">
  <img src="assets/screenshots/tg-light.png" alt="Seek Mail TG 浅色邮箱" width="49%" />
  <img src="assets/screenshots/tg-dark.png" alt="Seek Mail TG 深色邮箱" width="49%" />
</p>

### 后台设置页通透分层 & 登录页适配
覆盖 `/manage/*`（账号设置、邮箱管理、邮件管理、数据统计、操作日志、帮助与支持）、`/grove` 知识林与 `/login` 登录页；自动同步系统深浅媒体规则，确保浅/深色徽章与隐私提示条对比度准确。

<p align="center">
  <img src="assets/screenshots/settings-apple-light.png" alt="Seek Mail 账号设置通透分层" width="49%" />
  <img src="assets/screenshots/login-apple-dark.png" alt="Seek Mail 登录页深色主题" width="49%" />
</p>

---

## 快速安装

1. 浏览器需已安装 **Tampermonkey**、**Violentmonkey** 或 **ScriptCat**。
2. 点击 [**安装 `seek-li-mail-shell.user.js`**](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/seek-mail/dist/seek-li-mail-shell.user.js)，确认安装即可支持自动更新。
3. 访问 [seek.li](https://seek.li/) 立即生效；侧栏底部（折叠态显示双图标按钮）、登录页底部与油猴脚本菜单均可实时切换 **Apple / Board / TG / Claude Code**、**自动（跟随系统）/ 浅色 / 深色** 或一键切回原版。

> [!NOTE]
> - 本脚本仅作用于 `https://seek.li/*`，与 `nodeseek.com` 论坛主题完全独立，可同时安装。
> - 启用主题时会自动隐藏原站左上角和折叠侧栏底部的双态黑夜按钮，统一收口到侧栏底部的三档「自动 / 浅色 / 深色」分段切换；切回原版时自动恢复原样。
> - SafeLine 安全校验页（HTTP 468 / 无 `#app` 根节点或存在 `#slg-box`）会自动 100% 静默退出，不影响安全验证。

---

## 核心特性

- **单脚本四套结构级皮肤实时切换**：无需安装多个脚本，侧栏底部图标分段栏一键切换 **Apple UI**、**Modern Board**、**TG**、**Claude Code**，配置持久化到 `GM_setValue`。
- **原生 Vue 3 功能 100% 完整保留**：验证码一键复制、批量勾选、高级多条件搜索、Tiptap 富文本与附件/图片上传、定时发送与撤回、稍后提醒、自定义文件夹/标签、拖拽分栏与全部管理后台均原生可用。
- **系统级深浅色同步**：支持「自动（跟随系统）/ 浅色 / 深色」三档，并动态同步站内 `@media (prefers-color-scheme: dark)` 样式表规则，杜绝系统深色下切浅色时隐私条与状态徽章错色。
- **全站细节统一打磨**：
  - 统一分栏拖拽手柄视觉，消除悬浮卡片间多余竖线；
  - 统一 `全部 / 未读`、`− 100% +` 缩放条、单选分段栏、链接按钮及颜色选择器（纯色实心圆点）的形状语言；
  - 后台 `邮箱占用` 列表行自动对齐当前主题的邮件列表风格；
  - 补齐读信工具栏最左侧「稍后提醒」时钟 SVG 线条粗细，使工具栏图标保持一致。

---

## 本地开发

在 `nodeseek-theme/` 目录下执行：

```bash
# 热重载开发
npm run dev:seek-mail

# TypeScript 类型检查
npm run typecheck:seek-mail

# 构建单文件生产脚本（输出 dist/seek-li-mail-shell.user.js）
npm run build:seek-mail
```

---

## 参考与致谢

- **视觉与设计语言参考**：[youbilin/nodeseek-theme](https://github.com/youbilin/nodeseek-theme)（MIT License）旗下的三套论坛主题：
  - [`nodeseek-apple-ui`](https://github.com/youbilin/nodeseek-theme/tree/main/themes/apple-ui)（Ceramic Light / Obsidian Dark 与液态毛玻璃卡片语言）
  - [`nodeseek-modern-board`](https://github.com/youbilin/nodeseek-theme/tree/main/themes/modern-board)（Studio Paper / Linear Graphite 与 `1px` 分屏工作台语言）
  - [`nodeseek-tg`](https://github.com/youbilin/nodeseek-theme/tree/main/themes/tg)（Telegram Desktop 深海蓝侧栏、圆形 Peer 头像与壁纸浮卡语言）
- **构建基础设施**：复用本仓库 [Squarelan/nodeseek-toolkit](https://github.com/Squarelan/nodeseek-toolkit) 中的 `nodeseek-theme`（Preact + TypeScript + Vite + `vite-plugin-monkey`）Monorepo 工具链。
