# NodeSeek Toolkit

个人 NodeSeek 工具集 = **主题生态** + **增强助手**，两个脚本互相独立、可分开安装，搭配使用时自动适配。

## 目录结构

```
.
├── nodeseek-theme/            # 复刻自 github.com/youbilin/nodeseek-theme（上游原样，零改动）
│   ├── themes/apple-ui/       #   Apple 质感主题 → dist/nodeseek-apple-ui.user.js
│   ├── themes/modern-board/   #   Linear 风格工作台 → dist/nodeseek-modern-board.user.js
│   ├── themes/tg/             #   Telegram 风格客户端 → dist/nodeseek-tg.user.js
│   ├── shared/                #   多主题共享内核（零 FOUC 护盾 / API 契约 / 存储）
│   └── docs/THEME_DEVELOPMENT.md  #   官方主题开发文档
├── nodeseek-enhance-helper/   # 增强助手（模块化重构，见其 README）
│   ├── nodeseek-enhance-helper.user.js
│   └── README.md
└── README.md
```

## 安装

在 Tampermonkey / Violentmonkey / ScriptCat 中打开以下 raw.githubusercontent.com 直链安装，两个脚本**可分开安装、顺序不限**：

**主题（可选，三选一）**——内置 `@updateURL` 指向上游官方仓库，自动跟随上游更新：

```text
https://raw.githubusercontent.com/youbilin/nodeseek-theme/main/themes/apple-ui/dist/nodeseek-apple-ui.user.js
https://raw.githubusercontent.com/youbilin/nodeseek-theme/main/themes/modern-board/dist/nodeseek-modern-board.user.js
https://raw.githubusercontent.com/youbilin/nodeseek-theme/main/themes/tg/dist/nodeseek-tg.user.js
```

**增强助手**——内置 `@updateURL` / `@downloadURL` 指向本仓库，可自动更新：

```text
https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-enhance-helper/nodeseek-enhance-helper.user.js
```

| 组合 | 效果 |
| --- | --- |
| 只装主题 | 纯主题体验（零闪现 SPA 壳层，自带签到、收件箱等） |
| 只装助手 | 原版站点 + 签到/交易/抽奖/关键字监控/自动翻页侧边栏 |
| 两者同装 | 主题界面 + 助手面板，深浅色自动跟随主题，已浏览标红作用于主题渲染的链接 |

## 适配原则

- **主题脚本零改动**：主题在 `<html>` 上预留了检测接口（前缀类 `ns-apple-*` / `ns-board-*` / `ns-tg-*`、`data-ns-theme` 属性、`#ns-*-mount` 挂载容器），助手脚本通过该接口检测与跟随，`nodeseek-theme/` 目录保持上游原样，便于 `git pull` 同步上游更新。
- **助手模块化**：功能按模块分区（Config / Store / Theme / Styles / Util / Visited / Checkin / DataSource / Trade / Lottery / WinCheck / Keyword / AutoPage / Sidebar / Main），可单独裁剪。详见 [nodeseek-enhance-helper/README.md](nodeseek-enhance-helper/README.md)。

## 上游同步

`nodeseek-theme/` 以普通目录形式并入本仓库（已移除其内部的 `.git`），需要同步上游更新时：

```bash
git subtree pull --prefix nodeseek-theme https://github.com/youbilin/nodeseek-theme.git main --squash
```

由于本仓库未对上游做任何修改，同步一般不会产生冲突；如遇个别文件冲突，也可以直接重新克隆上游仓库覆盖该目录。

## 来源与致谢

- 主题生态：[youbilin/nodeseek-theme](https://github.com/youbilin/nodeseek-theme)（MIT）
- 增强助手：基于 [weiruankeji2025/weiruan-nodeseek-Sign.in](https://github.com/weiruankeji2025/weiruan-nodeseek-Sign.in) 的 v2.6.1 脚本模块化重构（MIT）
