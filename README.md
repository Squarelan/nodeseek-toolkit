# NodeSeek Toolkit

![Userscript](https://img.shields.io/badge/类型-油猴脚本-black) ![License](https://img.shields.io/badge/License-MIT-blue) ![Platform](https://img.shields.io/badge/平台-NodeSeek-6c5ce7)

> **NodeSeek 论坛主题生态 + 增强助手**。两个脚本互相独立、可分开安装；搭配使用时助手自动适配主题（深浅色跟随、标红适配），主题脚本零改动。

---

## 📦 安装（点击即装）

在 [Tampermonkey](https://www.tampermonkey.net/) / [Violentmonkey](https://violentmonkey.github.io/) / [ScriptCat](https://scriptcat.org/) 中点击「安装」按钮即可。

| 脚本 | 版本 | 说明 | 安装 |
| :--- | :-: | :--- | :-: |
| 🍎 [Apple UI 主题](https://github.com/youbilin/nodeseek-theme/tree/main/themes/apple-ui) | v1.6.0 | Apple 质感：陶瓷白 / 深曜石、毛玻璃顶栏、悬浮阅读抽屉 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/youbilin/nodeseek-theme/main/themes/apple-ui/dist/nodeseek-apple-ui.user.js) |
| 📋 [Modern Board 主题](https://github.com/youbilin/nodeseek-theme/tree/main/themes/modern-board) | v2.0.7 | Linear 风格全屏分屏工作台 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/youbilin/nodeseek-theme/main/themes/modern-board/dist/nodeseek-modern-board.user.js) |
| 💬 [TG 主题](https://github.com/youbilin/nodeseek-theme/tree/main/themes/tg) | v1.1.3 | Telegram 式三栏客户端、气泡聊天流 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/youbilin/nodeseek-theme/main/themes/tg/dist/nodeseek-tg.user.js) |
| 🧩 增强助手 | v2.7.7 | 签到 · 交易 · 抽奖 · 关键字监控 · 自动翻页 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-enhance-helper/nodeseek-enhance-helper.user.js) |

> [!TIP]
> 三个主题三选一即可，也可以只装助手不装主题。所有链接均为 `raw.githubusercontent.com` 直链：
> 主题内置的 `@updateURL` 指向上游官方仓库、助手内置的 `@updateURL` 指向本仓库，安装后都会**自动更新**。

| 组合 | 效果 |
| :--- | :--- |
| 只装主题 | 纯主题体验（零闪现 SPA 壳层，自带签到、收件箱等） |
| 只装助手 | 原版站点 + 助手侧边栏（签到 / 交易 / 抽奖 / 关键字监控 / 自动翻页） |
| 两者同装 | 主题界面 + 助手面板，深浅色自动跟随主题，已浏览标红作用于主题渲染的链接 |

---

## 📁 目录结构

```text
.
├── nodeseek-theme/            # 复刻自 github.com/youbilin/nodeseek-theme（上游原样，零改动）
│   ├── themes/apple-ui/       #   Apple 质感主题 → dist/nodeseek-apple-ui.user.js
│   ├── themes/modern-board/   #   Linear 风格工作台 → dist/nodeseek-modern-board.user.js
│   ├── themes/tg/             #   Telegram 风格客户端 → dist/nodeseek-tg.user.js
│   ├── shared/                #   多主题共享内核（零 FOUC 护盾 / API 契约 / 存储）
│   └── docs/THEME_DEVELOPMENT.md  #   官方主题开发文档
└── nodeseek-enhance-helper/   # 增强助手（模块化重构）
    ├── nodeseek-enhance-helper.user.js
    └── README.md              #   模块说明 / 适配机制 / 更新日志
```

---

## 🔧 适配原则

- **主题脚本零改动**：主题在 `<html>` 上预留了检测接口（前缀类 `ns-apple-*` / `ns-board-*` / `ns-tg-*`、`data-ns-theme` 属性、`#ns-*-mount` 挂载容器），助手通过该接口检测与跟随。`nodeseek-theme/` 保持上游原样。
- **助手模块化**：功能按模块分区，可单独裁剪，详见 [nodeseek-enhance-helper/README.md](nodeseek-enhance-helper/README.md)。

---

## 🔄 上游同步

`nodeseek-theme/` 以普通目录形式并入本仓库（已移除其内部的 `.git`），同步上游更新：

```bash
git subtree pull --prefix nodeseek-theme https://github.com/youbilin/nodeseek-theme.git main --squash
```

> [!NOTE]
> 本仓库未对上游做任何修改，同步一般不会产生冲突；如遇个别文件冲突，直接重新克隆上游仓库覆盖该目录即可。

---

## 🙏 来源与致谢

- 主题生态：[youbilin/nodeseek-theme](https://github.com/youbilin/nodeseek-theme)（MIT License）
- 增强助手：基于 [weiruankeji2025/weiruan-nodeseek-Sign.in](https://github.com/weiruankeji2025/weiruan-nodeseek-Sign.in) 的 v2.6.1 脚本模块化重构（MIT License）
