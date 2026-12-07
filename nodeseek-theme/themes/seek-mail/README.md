# NodeSeek Mail (`seek.li`) 全站深度主题

面向 `https://seek.li/` 的全站结构级三套主题油猴脚本，完整保留原版 Vue 3 全部邮箱功能、后台管理与登录页，SafeLine 安全校验页零侵入。

## 主题风格

- **Apple UI**：通透微光画布、悬浮 `16px` 圆角毛玻璃三栏、全站胶囊椭圆控件与精简图标分段切换。
- **Modern Board**：Studio Paper / Linear Graphite 高密度 `1px` 硬朗分割线工作台、电钴蓝左侧指示条、`6px` 锐利控件。
- **TG**：深海蓝侧栏、邮件列表彩色圆形 Peer 头像、电报蓝白字选中行、经典鼠尾草绿 / 深夜蓝渐变壁纸与圆角浮卡。

## 安装

- 脚本文件：`dist/seek-li-mail-shell.user.js`
- 在 Tampermonkey / Violentmonkey / ScriptCat 中导入或粘贴保存后刷新 `https://seek.li/`。
- 侧栏底部（及登录页底部、油猴菜单）均可实时切换 `Apple / Board / TG`、`自动（跟随系统）/ 浅色 / 深色` 或一键还原原版。

## 本地构建

在 `nodeseek-theme/` 目录下执行：

```bash
npm run build:seek-mail
```
