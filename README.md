# NodeSeek Toolkit

![Userscript](https://img.shields.io/badge/类型-油猴脚本-black) ![License](https://img.shields.io/badge/License-MIT-blue) ![Platform](https://img.shields.io/badge/平台-NodeSeek-6c5ce7)

> **NodeSeek 论坛主题生态 + 增强助手**。主题与助手互相独立、可分开安装；搭配使用时助手自动适配主题（深浅色跟随、标红适配）。主题选择性同步上游功能，并保留本仓库的兼容性修复。

---

## 📦 安装（点击即装）

在 [Tampermonkey](https://www.tampermonkey.net/) / [Violentmonkey](https://violentmonkey.github.io/) / [ScriptCat](https://scriptcat.org/) 中点击「安装」按钮即可。

> 下表列出当前分支包含的版本。安装链接指向 GitHub `main`，安装版本以该分支的脚本为准。

| 脚本 | 版本 | 说明 | 安装 |
| :--- | :-: | :--- | :-: |
| 🍎&nbsp;[Apple&nbsp;UI](https://github.com/youbilin/nodeseek-theme/tree/main/themes/apple-ui) | `v1.7.6` | 陶瓷白 / 深曜石 · 毛玻璃顶栏 · 悬浮阅读抽屉 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/apple-ui/dist/nodeseek-apple-ui.user.js) |
| 📋&nbsp;[Modern&nbsp;Board](https://github.com/youbilin/nodeseek-theme/tree/main/themes/modern-board) | `v2.1.6` | Linear 风格全屏分屏工作台 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/modern-board/dist/nodeseek-modern-board.user.js) |
| 💬&nbsp;[TG](https://github.com/youbilin/nodeseek-theme/tree/main/themes/tg) | `v1.2.6` | Telegram 式三栏客户端 · 气泡聊天流 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/tg/dist/nodeseek-tg.user.js) |
| ✳️&nbsp;[Claude&nbsp;Code](nodeseek-theme/themes/claude-code/README.md) | `v1.1.6` | Claude Code 暖调多会话工作台 · 测评副屏与自定义品牌 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/claude-code/dist/nodeseek-claude-code.user.js) |
| ✉️&nbsp;[Seek&nbsp;Mail](nodeseek-theme/themes/seek-mail/README.md) | `v0.6.4` | `seek.li` 邮箱全站主题 · 内置 Apple / Board / TG / Claude Code | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/seek-mail/dist/seek-li-mail-shell.user.js) |
| 🧩&nbsp;增强助手 | `v2.11.0` | 常用回复 · 用户标记 · 签到与鸡腿统计 · 交易与抽奖监控 | [![安装](https://img.shields.io/badge/%E5%AE%89%E8%A3%85-0071e3?style=flat-square)](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-enhance-helper/nodeseek-enhance-helper.user.js) |

> [!TIP]
> 四个论坛主题四选一即可，也可以只装助手不装主题；**NodeSeek Mail 主题**仅作用于 `seek.li` 邮箱，可与论坛主题独立同装。所有链接均为 `raw.githubusercontent.com` 直链：
> 本页主题为 Toolkit 修复版，主题与助手的 `@updateURL` 均指向本仓库。已装上游主题的用户需从本页重新安装一次修复版，之后由脚本管理器按其更新设置检查本仓库。

| 组合 | 效果 |
| :--- | :--- |
| 只装主题 | 纯主题体验（零闪现 SPA 壳层，自带签到、收件箱等） |
| 只装助手 | 原版站点 + 助手面板，可设置常用回复、用户备注与好友星标 |
| 两者同装 | 深浅色随主题切换，常用回复接入主题编辑器，用户标记显示在主题资料卡和楼层旁 |

---

## 助手功能从哪里用

帖子行多了「预览」，不必离开列表就能读正文、翻回复；预览和帖子阅读页都可以切到「树状视图」，按同帖引用找回原楼层。预览与评论树继承当前主题的表面色和边框，并优化内容滚动、深层缩进、键盘焦点与状态反馈。可识别作者的名字旁会显示等级、注册天数和活跃分（由助手将发帖数与评论数相加），资料徽章紧凑换行。

找旧帖请打开助手的「浏览历史」，按标题或 ID 搜索；迁移设置请用「配置备份」，先查看恢复范围，再确认刷新。常用回复仍在回复框旁，好友星标和个人备注仍在「用户标记」。详见[新版使用指南](nodeseek-enhance-helper/README.md#新版使用指南)。

找搜过的关键词则用主题 Spotlight 的「最近搜索」（TG 顶部搜索框也可用）。点击词条会填入搜索栏，按 Enter 提交。输入关键词时 Enter 直接搜索，不打开即时匹配的首篇帖子。主题仅保存显式提交站内帖子搜索的最近 20 个词，可单删或清空；各主题独立存储，不跨脚本同步，也不能恢复过去从未保存的词。详见[主题搜索说明](nodeseek-theme/README.md#关键词搜索历史)。

## ✉️ Seek Mail 邮箱主题

`Seek Mail` 专用于 `https://seek.li/` 网页邮箱，视觉体系参考 [youbilin/nodeseek-theme](https://github.com/youbilin/nodeseek-theme) 的 **Apple UI**、**Modern Board** 与 **TG** 三套主题。在完整保留原版全部 Vue 功能（验证码提取、富文本写信、附件、定时发送、全部后台管理与知识林）的前提下，单脚本内置三套全站结构级皮肤，覆盖收发信三栏、后台设置页与登录页；侧栏底部支持实时切换主题风格、**跟随系统 / 浅色 / 深色** 及一键还原原版，且对 SafeLine 安全校验页零侵入。详见 [Seek Mail 说明](nodeseek-theme/themes/seek-mail/README.md)。

## 📁 目录结构

```text
.
├── nodeseek-theme/            # 复刻自 github.com/youbilin/nodeseek-theme（保留上游设计，附局部修复）
│   ├── themes/apple-ui/       #   Apple 质感主题 → dist/nodeseek-apple-ui.user.js
│   ├── themes/modern-board/   #   Linear 风格工作台 → dist/nodeseek-modern-board.user.js
│   ├── themes/tg/             #   Telegram 风格客户端 → dist/nodeseek-tg.user.js
│   ├── themes/seek-mail/      #   seek.li 邮箱三套全站深度主题 → dist/seek-li-mail-shell.user.js
│   ├── shared/                #   多主题共享内核（零 FOUC 护盾 / API 契约 / 存储）
│   └── docs/THEME_DEVELOPMENT.md  #   官方主题开发文档
└── nodeseek-enhance-helper/   # 增强助手（模块化重构）
    ├── nodeseek-enhance-helper.user.js
    └── README.md              #   模块说明 / 适配机制 / 更新日志
```

---

## 🔧 适配原则

- **最小侵入适配**。助手读取主题的前缀类、`data-ns-theme` 和挂载容器，复用回复框原有输入事件。主题在楼层用户名上提供 `data-author-uid`，供助手匹配本地备注与好友星标。 [主题更新日志](nodeseek-theme/CHANGELOG.md)
- **助手模块化**：功能按模块分区，可单独裁剪，详见 [nodeseek-enhance-helper/README.md](nodeseek-enhance-helper/README.md)。

---

## 本次更新

三款论坛主题已支持 Markdown 工具栏、官方与自定义表情、用户管理记录查询及移动端私信适配。编辑评论时引用其他楼层会保留编辑目标，普通回复继续保留原草稿。列表不再批量获取作者资料，打开帖子或资料页时按需加载。

增强助手增加个人签到收益分布和固定领取标记。众包默认关闭，启用后仍需手动操作。新增跨域权限仅用于 [鸡腿统计中的可选众包功能](nodeseek-enhance-helper/README.md#鸡腿统计与众包)。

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
- 增强助手：基于 [weiruankeji2025/weiruan-nodeseek-EnhancedAssistant](https://github.com/weiruankeji2025/weiruan-nodeseek-EnhancedAssistant) 的 v2.6.1 脚本模块化重构，选择性同步 v2.7.0（MIT License）
- 签到鸡腿统计：整合 [ftmihu / NodeSeek 签到鸡腿统计助手](https://greasyfork.org/zh-CN/scripts/610711) v1.4.1（MIT License），在「📌 助手 → 签到鸡腿统计」首次同步。
