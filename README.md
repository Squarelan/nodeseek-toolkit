# NodeSeek Toolkit

![Userscript](https://img.shields.io/badge/类型-油猴脚本-black) ![License](https://img.shields.io/badge/License-MIT-blue) ![Platform](https://img.shields.io/badge/平台-NodeSeek-6c5ce7)

> **NodeSeek 论坛主题生态 + 增强助手**。主题与助手互相独立、可分开安装；搭配使用时助手自动适配主题（深浅色跟随、标红适配）。主题保留上游设计，仅维护本仓库的局部缺陷修复。

---

## 📦 安装（点击即装）

在 [Tampermonkey](https://www.tampermonkey.net/) / [Violentmonkey](https://violentmonkey.github.io/) / [ScriptCat](https://scriptcat.org/) 中点击「安装」按钮即可。

| 脚本 | 版本 | 说明 | 安装 |
| :--- | :-: | :--- | :-: |
| 🍎 [Apple UI 主题](https://github.com/youbilin/nodeseek-theme/tree/main/themes/apple-ui) | v1.6.1 | Apple 质感：陶瓷白 / 深曜石、毛玻璃顶栏、悬浮阅读抽屉 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/apple-ui/dist/nodeseek-apple-ui.user.js) |
| 📋 [Modern Board 主题](https://github.com/youbilin/nodeseek-theme/tree/main/themes/modern-board) | v2.0.8 | Linear 风格全屏分屏工作台 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/modern-board/dist/nodeseek-modern-board.user.js) |
| 💬 [TG 主题](https://github.com/youbilin/nodeseek-theme/tree/main/themes/tg) | v1.1.4 | Telegram 式三栏客户端、气泡聊天流 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/tg/dist/nodeseek-tg.user.js) |
| 🧩 增强助手 | v2.7.11 | 签到 · 交易 · 抽奖 · 关键字监控 · 自动翻页 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-enhance-helper/nodeseek-enhance-helper.user.js) |

> [!TIP]
> 三个主题三选一即可，也可以只装助手不装主题。所有链接均为 `raw.githubusercontent.com` 直链：
> 本页主题为 Toolkit 修复版，主题与助手的 `@updateURL` 均指向本仓库。已装上游主题的用户需从本页重新安装一次修复版，之后由脚本管理器按其更新设置检查本仓库。

| 组合 | 效果 |
| :--- | :--- |
| 只装主题 | 纯主题体验（零闪现 SPA 壳层，自带签到、收件箱等） |
| 只装助手 | 原版站点 + 助手侧边栏（签到 / 交易 / 抽奖 / 关键字监控 / 自动翻页） |
| 两者同装 | 主题界面 + 助手面板，深浅色自动跟随主题，已浏览标红作用于主题渲染的链接 |

---

## 📁 目录结构

```text
.
├── nodeseek-theme/            # 复刻自 github.com/youbilin/nodeseek-theme（保留上游设计，附局部修复）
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

- **最小侵入适配**：助手读取主题已有的前缀类 `ns-apple-*` / `ns-board-*` / `ns-tg-*`、`data-ns-theme` 属性和 `#ns-*-mount` 挂载容器，主题无需为助手增加专用接口。`nodeseek-theme/` 仅包含已确认缺陷的局部修复，详见[主题更新日志](nodeseek-theme/CHANGELOG.md)。
- **助手模块化**：功能按模块分区，可单独裁剪，详见 [nodeseek-enhance-helper/README.md](nodeseek-enhance-helper/README.md)。

---

## 🔄 上游同步

`nodeseek-theme/` 以普通目录形式并入本仓库（不是子模块）。同步上游时需逐项合并，保留本仓库的修复、回归测试和安装 / 更新地址，**不要直接覆盖整个目录**。

合并后在仓库根目录运行：

```bash
npm ci --prefix nodeseek-theme
npm test --prefix nodeseek-theme
npm run typecheck:all --prefix nodeseek-theme
npm run build:all --prefix nodeseek-theme
```

需要检查真实阅读组件的菜单位置、深浅色、延迟收藏与通知跳楼时，运行 `npm run test:browser --prefix nodeseek-theme`，打开输出的本机地址。页面使用真实组件和原始 CSS，仅替代论坛数据与写接口，不访问 NodeSeek；这不替代登录态端到端验证。

---

## 🙏 来源与致谢

- 主题生态：[youbilin/nodeseek-theme](https://github.com/youbilin/nodeseek-theme)（MIT License）
- 增强助手：基于 [weiruankeji2025/weiruan-nodeseek-Sign.in](https://github.com/weiruankeji2025/weiruan-nodeseek-Sign.in) 的 v2.6.1 脚本模块化重构（MIT License）
