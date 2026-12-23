<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/banner-light.svg" />
  <img alt="NodeSeek Theme — Userscript Theme Ecosystem" src="docs/assets/banner-light.svg" width="100%" />
</picture>

<br />

[简体中文](README.md) · **English**

<br />

[![Release](https://img.shields.io/badge/Release-v1.7.6-0071E3?style=flat-square)](CHANGELOG.md)
[![License](https://img.shields.io/badge/License-MIT-1d8a3a?style=flat-square)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Preact](https://img.shields.io/badge/Preact-10-673AB8?style=flat-square&logo=preact&logoColor=white)](https://preactjs.com/)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vitejs.dev/)
[![Stars](https://img.shields.io/github/stars/youbilin/nodeseek-theme?style=flat-square&color=f59e0b)](https://github.com/youbilin/nodeseek-theme/stargazers)

**A modern Userscript theme ecosystem & engineering foundation for the [NodeSeek](https://www.nodeseek.com/) community**
<br />
Zero-FOUC first paint · SPA-grade client shell · Unified Light/Dark craft · Standardized Multi-Theme Monorepo

<br />

[Preview](#preview) · [Theme Registry](#theme-registry) · [Installation](#installation) · [Architecture](#architecture) · [Developer Guide](docs/THEME_DEVELOPMENT.md) · [Changelog](CHANGELOG.md)

</div>

---

> **NodeSeek Toolkit patched fork**: retains the upstream design and attribution with targeted reader, export, and navigation fixes. Installation and update URLs point to this repository; see the [changelog](CHANGELOG.md).

With the optional **Enhance Helper 2.8.7**, use the preview button on a thread row or switch to the comment tree in a preview or an open reader. Previews and comment trees inherit the active theme's actual surfaces and borders: rounded cards and pill controls for Apple, compact small-radius panels without shadows for Board, and channel cards with bubble trees for TG. Profile badges wrap compactly. Identifiable authors can show their rank, account age, and activity score (the sum of posts and comments, calculated by the helper). Browsing history and configuration backup are in the helper panel, not theme settings; keyword search history belongs to each theme separately. See the [Simplified Chinese guide](../nodeseek-enhance-helper/README.md#新版使用指南).

## Preview

Click any theme below to expand or collapse live NodeSeek screenshots:

<details>
<summary><strong>nodeseek-apple-ui</strong> (v1.7.6 · Minimalist Apple Aesthetic / Ceramic Light & Obsidian Dark / Floating Sheet) — Click to expand</summary>
<br />

<p align="center">
  <img src="themes/apple-ui/assets/screenshots/feed-light.png" alt="nodeseek-apple-ui Light Feed" width="49%" />
  <img src="themes/apple-ui/assets/screenshots/feed-dark.png" alt="nodeseek-apple-ui Dark Feed" width="49%" />
</p>
<p align="center">
  <img src="themes/apple-ui/assets/screenshots/post-sheet-light.png" alt="Floating Post Reading Sheet" width="49%" />
  <img src="themes/apple-ui/assets/screenshots/inbox-dm.png" alt="iMessage-style Two-Column Direct Messages" width="49%" />
</p>

> For full theme documentation, additional views (Hot Trends, Spotlight Search, NQ/TQ Split-Workbench, Unified Inbox, Dark Sheet), shortcuts, and FAQ, see **[`themes/apple-ui/README.md`](themes/apple-ui/README.md)**.

</details>

<details>
<summary><strong>nodeseek-modern-board</strong> (v2.1.6 · Linear-style Edge-to-Edge Split-Pane Workbench / Inline Reader & Today Cockpit) — Click to expand</summary>
<br />

<p align="center">
  <img src="themes/modern-board/assets/screenshots/workbench-split-light.png" alt="nodeseek-modern-board Light Split Workbench" width="49%" />
  <img src="themes/modern-board/assets/screenshots/workbench-split-dark.png" alt="nodeseek-modern-board Dark Split Workbench" width="49%" />
</p>
<p align="center">
  <img src="themes/modern-board/assets/screenshots/workbench-cockpit-light.png" alt="Today Community Cockpit Light" width="49%" />
  <img src="themes/modern-board/assets/screenshots/workbench-cockpit-dark.png" alt="Today Community Cockpit Dark" width="49%" />
</p>
<p align="center">
  <img src="themes/modern-board/assets/screenshots/workbench-hot-light.png" alt="Hot Trends Full Category View" width="49%" />
  <img src="themes/modern-board/assets/screenshots/workbench-focus-light.png" alt="Zen Focus Reading Mode" width="49%" />
</p>

> For full documentation and keyboard shortcuts, see **[`themes/modern-board/README.md`](themes/modern-board/README.md)**.

</details>

<details>
<summary><strong>nodeseek-tg</strong> (v1.2.6 · Telegram Desktop / Web A Three-Column Client / Doodle Wallpaper / Message Bubbles & Native DMs) — Click to expand</summary>
<br />

<p align="center">
  <img src="themes/tg/assets/screenshots/tg-chat-light.png" alt="nodeseek-tg Day Classic Chat Canvas" width="49%" />
  <img src="themes/tg/assets/screenshots/tg-chat-dark.png" alt="nodeseek-tg Night Deep Chat Canvas" width="49%" />
</p>
<p align="center">
  <img src="themes/tg/assets/screenshots/tg-welcome-light.png" alt="nodeseek-tg Welcome Quick Hub" width="49%" />
  <img src="themes/tg/assets/screenshots/tg-inbox-dm-light.png" alt="nodeseek-tg Native Direct Messages" width="49%" />
</p>
<p align="center">
  <img src="themes/tg/assets/screenshots/tg-hot-light.png" alt="nodeseek-tg Hot Trends" width="49%" />
  <img src="themes/tg/assets/screenshots/tg-drawer-dark.png" alt="nodeseek-tg Slide-Over Navigation Drawer" width="49%" />
</p>

> For full documentation and keyboard shortcuts, see **[`themes/tg/README.md`](themes/tg/README.md)**.

</details>

<details>
<summary><strong>nodeseek-claude-code</strong> (v1.1.6 · Warm Parchment & Stone Charcoal / Multi-Session Workspace / ANSI & Report Split Inspector) — Click to expand</summary>
<br />

<p align="center">
  <img src="themes/claude-code/assets/screenshots/feed-light.png" alt="nodeseek-claude-code Light Feed" width="49%" />
  <img src="themes/claude-code/assets/screenshots/feed-dark.png" alt="nodeseek-claude-code Dark Feed" width="49%" />
</p>
<p align="center">
  <img src="themes/claude-code/assets/screenshots/thread-session-light.png" alt="nodeseek-claude-code Thread Sessions" width="49%" />
  <img src="themes/claude-code/assets/screenshots/settings-logo-dark.png" alt="nodeseek-claude-code Brand Studio Settings" width="49%" />
</p>

> For full documentation and keyboard shortcuts, see **[`themes/claude-code/README.md`](themes/claude-code/README.md)**.

</details>

<details>
<summary><strong>seek-li-mail-shell</strong> (v0.6.4 · NodeSeek Mail <code>seek.li</code> Full-Site Theme / Apple UI · Modern Board · TG · Claude Code) — Click to expand</summary>
<br />

<p align="center">
  <img src="themes/seek-mail/assets/screenshots/apple-ui-light.png" alt="seek-li-mail-shell Apple UI Light" width="49%" />
  <img src="themes/seek-mail/assets/screenshots/apple-ui-dark.png" alt="seek-li-mail-shell Apple UI Dark" width="49%" />
</p>
<p align="center">
  <img src="themes/seek-mail/assets/screenshots/modern-board-dark.png" alt="seek-li-mail-shell Modern Board Dark" width="49%" />
  <img src="themes/seek-mail/assets/screenshots/tg-light.png" alt="seek-li-mail-shell TG Light" width="49%" />
</p>

> For full screenshots (Modern Board Light, TG Dark, Manage Settings & Login) and documentation, see **[`themes/seek-mail/README.md`](themes/seek-mail/README.md)**.

</details>

---

## Theme Registry

Each theme lives under `themes/<theme-id>/` and compiles into a self-contained single-file `.user.js` bundle whose script name matches its filename.

| Userscript | Style & Positioning | Version | Direct Install (Auto-Update) | Documentation |
| :--- | :--- | :---: | :---: | :---: |
| **`nodeseek-apple-ui`** | Minimalist Apple aesthetic · Ceramic Light / Obsidian Dark, Liquid Glass TopBar, Floating Reading Sheet, Left Benchmark Split-Workbench, Auto Check-In & Full SPA | `v1.7.6` | [**Install**](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/apple-ui/dist/nodeseek-apple-ui.user.js) | [Read Guide](themes/apple-ui/README.md) |
| **`nodeseek-modern-board`** | Edge-to-edge Linear-style Split Workbench · Studio Paper / Linear Graphite + Electric Cobalt, collapsible rail, resizable stream, inline right-pane thread reader, Auto Check-In & Today Cockpit | `v2.1.6` | [**Install**](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/modern-board/dist/nodeseek-modern-board.user.js) | [Read Guide](themes/modern-board/README.md) |
| **`nodeseek-tg`** | Telegram Desktop / Web A Three-Column Client · Vertical folder rail, avatar chat-row stream, classic doodle wallpaper canvas, channel-post OP cards, tailed message bubbles & native DMs/notifications | `v1.2.6` | [**Install**](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/tg/dist/nodeseek-tg.user.js) | [Read Guide](themes/tg/README.md) |
| **`nodeseek-claude-code`** | Claude Code Desktop inspired warm multi-session workspace · Warm Parchment / Stone Charcoal, pinned parallel sessions, on-demand ANSI/report split inspector & custom brand logo | `v1.1.6` | [**Install**](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/claude-code/dist/nodeseek-claude-code.user.js) | [Read Guide](themes/claude-code/README.md) |
| **`seek-li-mail-shell`** | **NodeSeek Mail (`seek.li`) Full-Site Theme** · Single userscript bundling Apple UI, Modern Board, TG, and Claude Code structural skins with Auto/Light/Dark switching across inbox, manage pages, and login while keeping 100% of native Vue features and zero-touch SafeLine compatibility | `v0.6.4` | [**Install**](https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme/themes/seek-mail/dist/seek-li-mail-shell.user.js) | [Read Guide](themes/seek-mail/README.md) |
| *Community Themes* | Contributions welcome for Linear, Notion, Terminal, Material, or Minimal themes | — | — | [Create a Theme](docs/THEME_DEVELOPMENT.md#7-从零创建一个新主题) |

---

## Installation

> Install [Tampermonkey](https://www.tampermonkey.net/), [Violentmonkey](https://violentmonkey.github.io/), or [ScriptCat](https://docs.scriptcat.org/) first.

1. Click **Install** next to any theme in the registry above.
2. Confirm in your userscript manager. Automatic updates are configured via `@updateURL` and `@downloadURL`.
3. Open [nodeseek.com](https://www.nodeseek.com/).

> [!NOTE]
> Authentication pages (`/signIn.html`, `/register.html`, `/forgetPassword.html`, etc.) and Cloudflare Turnstile challenges are strictly excluded (`@exclude`) and untouched.

---

## Keyword Search History

Only explicit on-site thread search submissions save keywords. Each theme keeps the latest 20 terms, removes duplicates and moves repeated searches to the top, with individual deletion and clear-all controls. With an empty Spotlight input, click a term under **Recent Searches**, or select it with `↑` / `↓` and press `Enter` to fill the search box. TG’s top search box also fills selected history terms and filters the list as you type. You can edit the filled term and press `Enter` to submit the search. Once you type a term, `Enter` submits the site search instead of opening the first instant fuzzy match; click a match or select it with `↑` / `↓` to open that post.

Typing and cancelling, inbox filtering, user or Google searches, and automatic requests do not create records. Each theme stores its keywords in its own GM namespace without cross-script synchronization. Existing reading history remains intact and is separate from the helper's browsing history. Terms that were never saved in the past cannot be recovered. See the [changelog](CHANGELOG.md).

## Architecture

```mermaid
flowchart LR
  A["@run-at document-start<br/>Pre-Paint Shield + 1.8s Failsafe"] --> B{"3-Tier Route Classifier<br/>routes.ts"}

  B -->|"Auth / Turnstile"| C["Excluded Pass-Through<br/>Zero Injection"]
  B -->|"Feed / Post / Space / Inbox / Community"| D["Tier 1–2 SPA Shell<br/>Dedicated Theme UI + Floating Sheets"]
  B -->|"/setting /invite /lucky /Unknown"| E["Tier 3 Native Polish<br/>Unified TopBar + Theme Tokens"]

  D --> F["Shared Contracts & Client Services"]
  F --> G["Concurrency Pool (max=4) · AbortController<br/>In-Flight Dedupe · True LRU TTL Cache"]
  F --> H["Per-UID Badge Subscription Queue"]
  F --> I["Optimistic + Server-Truth Unread Sync"]
```

---

## Local Development

Requires **Node.js >= 18** and **npm >= 9**.

```bash
git clone https://github.com/youbilin/nodeseek-theme.git
cd nodeseek-theme
npm install

npm run dev:apple-ui      # Start apple-ui theme with HMR
npm run dev:modern-board  # Start modern-board theme with HMR
npm run dev:tg            # Start tg (Telegram client) theme with HMR
npm run dev:seek-mail     # Start seek.li mail theme with HMR
npm run typecheck:all     # Strict TypeScript check across all themes
npm run build:all         # Typecheck + production single-file builds for all themes
```

- **[Theme Development Guide & API Contract](docs/THEME_DEVELOPMENT.md)**
- **[Contributing Guidelines](CONTRIBUTING.md)**
- **[Changelog](CHANGELOG.md)**

---

## License

Released under the [MIT License](LICENSE). Independent community project, not affiliated with NodeSeek officially.
