// ==UserScript==
// @name         NodeSeek 增强助手
// @namespace    https://github.com/weiruankeji2025/weiruan-nodeseek-Sign.in
// @version      2.7.12
// @description  NodeSeek论坛增强：自动签到 + 交易监控 + 抽奖追踪 + 关键字监控 + 自动翻页；模块化重构，自动适配 nodeseek-theme 主题生态（apple-ui / modern-board / tg）
// @author       weiruankeji2025
// @match        https://www.nodeseek.com/*
// @icon         https://www.nodeseek.com/favicon.ico
// @homepageURL  https://github.com/Squarelan/nodeseek-toolkit
// @updateURL    https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-enhance-helper/nodeseek-enhance-helper.user.js
// @downloadURL  https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-enhance-helper/nodeseek-enhance-helper.user.js
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_notification
// @grant        GM_addStyle
// @run-at       document-end
// @license      MIT
// ==/UserScript==

/**
 * 模块化结构（v2.7.0 重构，功能与 2.6.1 保持一致）
 *
 *   Config      全局常量与默认配置
 *   Store       GM 存储封装（设置 / 关键字）
 *   Theme       主题适配桥：检测 nodeseek-theme 生态主题，
 *               同步深浅色到 html.ns-helper-dark（装了主题跟随主题，没装跟随系统）
 *   Styles      样式注入（含「主题适配层」CSS）
 *   Util        通用工具函数
 *   Visited     已浏览帖子管理 + 全站标红
 *   Checkin     自动签到
 *   DataSource  页面标题抓取（fetch + DOMParser，与页面渲染方式无关）
 *   Trade       交易帖获取
 *   Lottery     抽奖帖获取
 *   WinCheck    中奖检测
 *   Keyword     关键字监控
 *   AutoPage    自动翻页（支持 NodeSeek 路径分页 /page-{n}）
 *   ReplyTemplates  常用回复模板及编辑器入口
 *   UserMarks   按 UID 管理本地备注和好友星标
 *   Sidebar     侧边栏 UI
 *   Main        初始化编排
 *
 * 模块间依赖均发生在函数运行期（IIFE 求值顺序无强约束），
 * 可按需删掉单个模块及其在 Main.init 中的调用即可裁剪功能。
 */
(function() {
    'use strict';

    // ==================== 模块：Config ====================
    const Config = {
        API_URL: 'https://www.nodeseek.com/api/attendance',
        TRADE_URL: 'https://www.nodeseek.com/categories/trade',
        HOME_URL: 'https://www.nodeseek.com/',
        STORAGE_KEY: 'ns_last_checkin',
        VISITED_KEY: 'ns_visited_posts',
        WIN_CHECK_KEY: 'ns_win_check',
        KEYWORD_KEY: 'ns_keywords',
        SETTINGS_KEY: 'ns_settings',
        REPLY_TEMPLATES_KEY: 'ns_reply_templates',
        USER_MARKS_KEY: 'ns_user_marks',
        KEYWORD_NOTIFIED_KEY: 'ns_keyword_notified',
        RANDOM_MODE: true,
        TRADE_COUNT: 5,
        LOTTERY_COUNT: 5,
        WIN_CHECK_INTERVAL: 10 * 60 * 1000,
        KEYWORDS_EXACT: ['VPS', 'CN2', 'GIA'],
        KEYWORDS_FUZZY: ['优惠', '特价', '免费', '白嫖', '羊毛'],
        KEYWORD_MONITOR_INTERVAL: 30 * 1000,
        KEYWORD_MONITOR_ENABLED: true,
        AUTO_PAGE_ENABLED: false,
        AUTO_PAGE_INTERVAL: 60
    };

    // ==================== 模块：Store ====================
    const Store = (() => {
        const getSettings = () => {
            try {
                return GM_getValue(Config.SETTINGS_KEY) || {};
            } catch { return {}; }
        };

        const saveSetting = (key, value) => {
            const settings = getSettings();
            settings[key] = value;
            GM_setValue(Config.SETTINGS_KEY, settings);
        };

        const getSetting = (key, defaultValue) => {
            const settings = getSettings();
            return settings[key] !== undefined ? settings[key] : defaultValue;
        };

        const getScale = () => getSetting('sidebarScale', 100);

        const getSidebarVisible = () => getSetting('sidebarVisible', true);
        const setSidebarVisible = (visible) => saveSetting('sidebarVisible', visible);

        const getKeywords = () => {
            try {
                const saved = GM_getValue(Config.KEYWORD_KEY);
                if (saved) return saved;
            } catch {}
            return { exact: [...Config.KEYWORDS_EXACT], fuzzy: [...Config.KEYWORDS_FUZZY] };
        };

        const saveKeywords = (exact, fuzzy) => {
            GM_setValue(Config.KEYWORD_KEY, { exact, fuzzy });
        };

        const getReplyTemplates = () => {
            try {
                const saved = GM_getValue(Config.REPLY_TEMPLATES_KEY);
                return Array.isArray(saved) ? saved.filter(item =>
                    typeof item?.id === 'string' && typeof item.name === 'string' && typeof item.text === 'string') : [];
            } catch { return []; }
        };
        const saveReplyTemplates = (templates) => GM_setValue(Config.REPLY_TEMPLATES_KEY, templates);

        const getUserMarks = () => {
            try {
                const saved = GM_getValue(Config.USER_MARKS_KEY);
                return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
            } catch { return {}; }
        };
        const saveUserMark = (uid, mark) => {
            const marks = { ...getUserMarks() };
            if (mark) marks[uid] = mark;
            else delete marks[uid];
            GM_setValue(Config.USER_MARKS_KEY, marks);
        };

        return {
            getSettings, saveSetting, getSetting, getScale, getSidebarVisible, setSidebarVisible, getKeywords, saveKeywords,
            getReplyTemplates, saveReplyTemplates, getUserMarks, saveUserMark
        };
    })();

    // ==================== 模块：Theme（主题适配桥） ====================
    // 注册表与上游仓库 nodeseek-theme 的 shared/bootstrap/prepaint.ts 对齐：
    // 每个主题会在 <html> 上打前缀类（xxx-active / xxx-tier3）并在切换深浅色时
    // 更新 <html data-ns-theme="light|dark">，这是官方预留的检测接口。
    // 回复模板复用主题编辑器，楼层标记通过用户名上的 data-author-uid 定位。
    const Theme = (() => {
        const REGISTRY = [
            { id: 'apple-ui',     prefix: 'ns-apple', mount: 'ns-apple-mount', name: 'Apple UI',     stateKey: 'nsApple' },
            { id: 'modern-board', prefix: 'ns-board', mount: 'ns-board-mount', name: 'Modern Board', stateKey: 'nsBoard' },
            { id: 'tg',           prefix: 'ns-tg',    mount: 'ns-tg-mount',    name: 'Telegram',     stateKey: 'nsTg' }
        ];

        let active = null;
        let darkQuery = null;

        const detect = () => {
            const html = document.documentElement;
            active = null;
            if (!html) return null;
            for (const t of REGISTRY) {
                if (
                    html.classList.contains(`${t.prefix}-active`) ||
                    html.classList.contains(`${t.prefix}-tier3`) ||
                    document.getElementById(t.mount)
                ) {
                    active = t;
                    break;
                }
            }
            return active;
        };

        const isActive = () => !!active;

        const isThemeDark = () => document.documentElement.getAttribute('data-ns-theme') === 'dark';

        // 装了主题 → 跟随主题深浅色；未装主题 → 跟随系统（与原版 @media 行为一致）
        const isDark = () => (active ? isThemeDark() : !!(darkQuery && darkQuery.matches));

        const syncDarkClass = () => {
            const html = document.documentElement;
            if (html) html.classList.toggle('ns-helper-dark', isDark());
        };

        // 原地打开链接（不刷新页面）：pushState + 合成 popstate。
        // 三个主题的 popstate 处理器都调用 parseCurrentRoute(location) 重新渲染
        // （apple-ui App.tsx onPop，board/tg 同模式），帖子路由会在应用内阅读层打开。
        // URL 统一规范化为主题自身的 pushState 形状（/post-{id}-{page}.html + stateKey），
        // 因此浏览器后退能回到原列表。失败返回 false，调用方回退为普通跳转。
        const navigateInPlace = (url) => {
            const t = active;
            if (!t) return false;
            try {
                const u = new URL(url, location.origin);
                if (u.origin !== location.origin) return false;
                const postMatch = /^\/post-(\d+)(?:-(\d+))?/.exec(u.pathname);
                if (!postMatch) return false;
                const postId = +postMatch[1];
                const page = postMatch[2] ? +postMatch[2] : 1;
                const state = { [t.stateKey]: true, type: 'post', postId };
                const floorParam = u.hash ? parseInt(u.hash.slice(1), 10) : NaN;
                if (!isNaN(floorParam) && floorParam > 0) state.floor = floorParam;
                history.pushState(state, '', `/post-${postId}-${page}.html${u.hash}`);
                window.dispatchEvent(new PopStateEvent('popstate'));
                return true;
            } catch {
                return false;
            }
        };

        // 模块求值时先做一次检测与同步，保证深浅色尽早生效
        detect();
        try { darkQuery = window.matchMedia('(prefers-color-scheme: dark)'); } catch {}
        syncDarkClass();

        // 挂载监听（Main.init 时调用）：主题运行时切换深浅色会改 <html> 属性
        const watch = () => {
            detect();
            syncDarkClass();
            try {
                new MutationObserver(() => { detect(); syncDarkClass(); })
                    .observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-ns-theme'] });
            } catch {}
            try {
                darkQuery && darkQuery.addEventListener('change', syncDarkClass);
            } catch {}
        };

        return { REGISTRY, detect, isActive, isThemeDark, isDark, syncDarkClass, navigateInPlace, watch, get active() { return active; } };
    })();

    // ==================== 模块：Styles（样式注入） ====================
    // 设计系统与 nodeseek-theme 主题对齐（参考 apple-ui 的 tokens.css）：
    //   - 变量驱动：浅色 = 陶瓷白（Ceramic Paper），html.ns-helper-dark = 深曜石（Obsidian）
    //   - 深浅色由 Theme 模块同步（装了主题跟随 data-ns-theme，未装跟随系统）
    //   - 统一卡片头（色点 + 标题）、软色标签芯片、玻璃拟态切换按钮
    //   - z-index 100000/100001：主题壳层 #ns-*-root 为 fixed+inset:0+99990 全屏覆盖层，
    //     助手必须高于它才能在主题下显示
    GM_addStyle(`
        /* ===== 设计变量（浅色 Ceramic / 深色 Obsidian） ===== */
        .ns-sidebar, .ns-toggle-btn, .ns-helper-reply-menu {
            --ns-font: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif;
            --ns-surface: #ffffff;
            --ns-elevated: #f6f6f9;
            --ns-hover: rgba(0,0,0,0.032);
            --ns-active-bg: rgba(0,0,0,0.058);
            --ns-glass: rgba(255,255,255,0.9);
            --ns-hairline: rgba(0,0,0,0.07);
            --ns-border: rgba(0,0,0,0.11);
            --ns-text: #1d1d1f;
            --ns-text-2: #5c5c61;
            --ns-text-3: #86868b;
            --ns-accent: #0071e3;
            --ns-accent-hover: #0062c4;
            --ns-accent-soft: rgba(0,113,227,0.1);
            --ns-green: #1d8a3a;
            --ns-green-soft: rgba(48,209,88,0.13);
            --ns-danger: #d92d20;
            --ns-danger-soft: rgba(255,69,58,0.11);
            --ns-amber: #c96a00;
            --ns-amber-soft: rgba(255,159,10,0.14);
            --ns-purple: #8e44cf;
            --ns-purple-soft: rgba(175,82,222,0.12);
            --ns-teal: #0e7f8c;
            --ns-teal-soft: rgba(19,189,206,0.13);
            --ns-card-outline: rgba(0,0,0,0.16);
            --ns-shadow: 0 1px 4px rgba(0,0,0,0.08);
            --ns-shadow-pill: 0 1px 3px rgba(0,0,0,0.1), 0 0.5px 1px rgba(0,0,0,0.06);
        }
        :where(html.ns-helper-dark) .ns-sidebar,
        :where(html.ns-helper-dark) .ns-toggle-btn,
        :where(html.ns-helper-dark) .ns-helper-reply-menu {
            --ns-surface: #1c1c1e;
            --ns-elevated: #252528;
            --ns-hover: rgba(255,255,255,0.05);
            --ns-active-bg: rgba(255,255,255,0.09);
            --ns-glass: rgba(28,28,30,0.92);
            --ns-hairline: rgba(255,255,255,0.08);
            --ns-border: rgba(255,255,255,0.13);
            --ns-text: #f5f5f7;
            --ns-text-2: #a1a1a6;
            --ns-text-3: #6e6e73;
            --ns-accent: #0a84ff;
            --ns-accent-hover: #3a9bff;
            --ns-accent-soft: rgba(10,132,255,0.18);
            --ns-green: #30d158;
            --ns-green-soft: rgba(48,209,88,0.16);
            --ns-danger: #ff453a;
            --ns-danger-soft: rgba(255,69,58,0.16);
            --ns-amber: #ff9f0a;
            --ns-amber-soft: rgba(255,159,10,0.16);
            --ns-purple: #bf5af2;
            --ns-purple-soft: rgba(191,90,242,0.16);
            --ns-teal: #3ecfdd;
            --ns-teal-soft: rgba(62,207,221,0.15);
            --ns-card-outline: rgba(255,255,255,0.22);
            --ns-shadow: 0 1px 4px rgba(0,0,0,0.45);
        }

        /* ===== 已浏览帖子标红（原版选择器 + 通用选择器，主题渲染的链接同样生效） ===== */
        .post-list a.ns-visited-post,
        .post-item a.ns-visited-post,
        [class*="post"] a.ns-visited-post,
        a.post-title.ns-visited-post,
        a.ns-visited-post {
            color: #e74c3c !important;
        }
        .post-list a.ns-visited-post::after,
        .post-item a.ns-visited-post::after,
        [class*="post"] a.ns-visited-post::after,
        a.post-title.ns-visited-post::after {
            content: ' [已浏览]';
            font-size: 10px;
            color: #e74c3c;
        }

        /* ===== 侧边栏容器 ===== */
        .ns-sidebar {
            position: fixed;
            right: 8px;
            top: 94px;
            width: 340px;
            max-height: calc(100vh - 104px);
            overflow-y: auto;
            z-index: 100000;
            display: flex;
            flex-direction: column;
            gap: 8px;
            font-family: var(--ns-font);
            font-size: 11px;
            color: var(--ns-text);
            scrollbar-width: thin;
            scrollbar-color: var(--ns-border) transparent;
            /* 收起/展开动画（缓动曲线与主题一致） */
            opacity: 1;
            visibility: visible;
            transform: scale(var(--ns-scale, 1)) translateX(0);
            transform-origin: top right;
            transition: opacity 200ms ease, transform 240ms cubic-bezier(0.32, 0.72, 0, 1), visibility 0s linear 0s;
        }
        .ns-sidebar.ns-hidden {
            opacity: 0;
            visibility: hidden;
            pointer-events: none;
            transform: scale(calc(var(--ns-scale, 1) * 0.96)) translateX(var(--ns-slide-x, 16px));
            transition: opacity 180ms ease, transform 220ms cubic-bezier(0.32, 0.72, 0, 1), visibility 0s linear 220ms;
        }
        .ns-sidebar::-webkit-scrollbar { width: 4px; }
        .ns-sidebar::-webkit-scrollbar-thumb { background: var(--ns-border); border-radius: 999px; }

        /* ===== 卡片 ===== */
        .ns-sidebar > .ns-card { flex-shrink: 0; }
        .ns-card {
            box-sizing: border-box;
            background: var(--ns-surface);
            border: 1px solid var(--ns-card-outline);
            border-radius: 12px;
            box-shadow: var(--ns-shadow);
            overflow: hidden;
        }
        .ns-card-header {
            padding: 9px 12px;
            font-weight: 600;
            font-size: 12px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            cursor: pointer;
            user-select: none;
            border-bottom: 1px solid var(--ns-hairline);
        }
        .ns-card-header:focus-visible { outline: 2px solid var(--ns-accent); outline-offset: -3px; }
        .ns-card-title { display: flex; align-items: center; gap: 7px; min-width: 0; }
        .ns-dot { flex-shrink: 0; width: 7px; height: 7px; border-radius: 999px; background: var(--dot, var(--ns-accent)); }
        .ns-card.autopage { --dot: var(--ns-accent); }
        .ns-card.settings { --dot: var(--ns-text-3); }
        .ns-card.keyword { --dot: var(--ns-green); }
        .ns-card.trade { --dot: var(--ns-amber); }
        .ns-card.lottery { --dot: var(--ns-purple); }
        .ns-card-toggle {
            flex-shrink: 0;
            width: 18px; height: 18px;
            display: flex; align-items: center; justify-content: center;
            font-size: 13px; line-height: 1;
            color: var(--ns-text-3);
            border-radius: 6px;
        }
        .ns-card-header:hover .ns-card-toggle { background: var(--ns-hover); color: var(--ns-text); }
        .ns-card.collapsed .ns-card-body { display: none; }
        .ns-card.collapsed .ns-card-header { border-bottom: none; }
        .ns-card-body { min-width: 0; }

        .ns-sidebar .ns-form-actions { display: flex; flex-wrap: wrap; gap: 6px; }
        .ns-sidebar .ns-form-actions button:disabled { opacity: 0.5; cursor: default; }
        .ns-sidebar .ns-form-status { display: block; color: var(--ns-text-2); }
        .ns-sidebar .ns-form-status:not(:empty) { margin-top: 6px; }
        .ns-sidebar textarea.ns-input { display: block; resize: vertical; }

        /* ===== 回复模板菜单 ===== */
        .ns-helper-reply-menu {
            position: fixed;
            z-index: 100000;
            color: var(--ns-text);
            font: 500 12px/1.4 var(--ns-font);
        }
        .ns-helper-reply-menu summary, .ns-helper-reply-options {
            background: var(--ns-surface);
            border: 1px solid var(--ns-card-outline);
            border-radius: 8px;
            box-shadow: var(--ns-shadow);
        }
        .ns-helper-reply-menu summary { cursor: pointer; padding: 5px 9px; }
        .ns-helper-reply-options {
            position: absolute;
            right: 0;
            bottom: calc(100% + 4px);
            box-sizing: border-box;
            width: min(210px, calc(100vw - 16px));
            max-height: var(--ns-reply-menu-height, 200px);
            overflow-y: auto;
            padding: 4px;
        }
        .ns-helper-reply-menu.ns-open-down .ns-helper-reply-options { top: calc(100% + 4px); bottom: auto; }
        .ns-helper-reply-options button {
            display: block;
            width: 100%;
            padding: 6px 8px;
            border: 0;
            border-radius: 4px;
            background: transparent;
            color: inherit;
            font: inherit;
            text-align: start;
            overflow-wrap: anywhere;
            cursor: pointer;
        }
        .ns-helper-reply-options button:hover { background: var(--ns-hover); }

        /* ===== 本地用户标记 ===== */
        [data-ns-helper-user-label]::after {
            content: attr(data-ns-helper-user-label);
            display: inline-block;
            flex-shrink: 1;
            max-width: min(11em, 36vw);
            margin-inline-start: 5px;
            padding: 0 5px;
            overflow: hidden;
            white-space: nowrap;
            text-overflow: ellipsis;
            vertical-align: middle;
            border-radius: 5px;
            background: #e5f0fc;
            color: #0054a5;
            font: 500 11px/1.6 system-ui, sans-serif;
        }
        :where(html.ns-helper-dark) [data-ns-helper-user-label]::after { background: #1c3551; color: #afd6ff; }

        /* ===== 列表条目 ===== */
        .ns-item {
            padding: 7px 12px;
            border-bottom: 1px solid var(--ns-hairline);
            transition: background 150ms;
        }
        .ns-item:last-child { border-bottom: none; }
        .ns-item:hover { background: var(--ns-hover); }
        .ns-item a {
            color: var(--ns-text);
            text-decoration: none;
            display: flex;
            flex-direction: column;
            gap: 2px;
            line-height: 1.35;
            font-size: 11px;
        }
        .ns-item a:hover .ns-title { color: var(--ns-accent); }
        .ns-item.visited { background: var(--ns-danger-soft); }
        .ns-item.visited .ns-title { color: var(--ns-danger); }
        .ns-visited-mark { font-size: 9px; color: var(--ns-danger); margin-left: 2px; }
        .ns-item-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
        .ns-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

        /* ===== 标签芯片（软色底 + 同色文字） ===== */
        .ns-tag {
            flex-shrink: 0;
            padding: 1.5px 7px;
            font-size: 9px;
            font-weight: 600;
            border-radius: 999px;
            background: var(--tag-bg, var(--ns-hover));
            color: var(--tag-fg, var(--ns-text-2));
        }
        .ns-tag.sell { --tag-bg: var(--ns-danger-soft); --tag-fg: var(--ns-danger); }
        .ns-tag.buy { --tag-bg: var(--ns-accent-soft); --tag-fg: var(--ns-accent); }
        .ns-tag.lottery { --tag-bg: var(--ns-purple-soft); --tag-fg: var(--ns-purple); }
        .ns-tag.exact { --tag-bg: var(--ns-green-soft); --tag-fg: var(--ns-green); }
        .ns-tag.fuzzy { --tag-bg: var(--ns-teal-soft); --tag-fg: var(--ns-teal); }

        .ns-lottery-time { font-size: 10px; color: var(--ns-amber); padding-left: 22px; }
        .ns-empty { text-align: center; padding: 14px 10px; color: var(--ns-text-3); font-size: 10px; }
        .ns-loading { color: var(--ns-accent); }

        /* ===== 面板控件 ===== */
        .ns-panel { padding: 10px 12px; }
        .ns-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
        .ns-panel .ns-row:last-child { margin-bottom: 0; }
        .ns-timer { font-size: 12px; font-weight: 600; color: var(--ns-accent); font-variant-numeric: tabular-nums; }
        .ns-btn {
            appearance: none;
            border: none;
            cursor: pointer;
            padding: 5px 10px;
            font-size: 11px;
            font-weight: 500;
            font-family: inherit;
            border-radius: 8px;
            color: var(--ns-text);
            background: var(--ns-elevated);
            box-shadow: 0 0 0 0.5px var(--ns-border);
            transition: background 150ms, opacity 150ms;
        }
        .ns-btn:hover { background: var(--ns-active-bg); }
        .ns-btn.green { background: var(--ns-accent); color: #fff; box-shadow: none; }
        .ns-btn.red { background: var(--ns-danger); color: #fff; box-shadow: none; }
        .ns-btn.green:hover, .ns-btn.red:hover { opacity: 0.85; background: var(--ns-accent); }
        .ns-btn.red:hover { background: var(--ns-danger); }
        .ns-info { font-size: 10px; color: var(--ns-text-2); }
        .ns-input {
            width: 100%;
            padding: 6px 9px;
            font-size: 11px;
            font-family: inherit;
            background: var(--ns-elevated);
            border: 1px solid var(--ns-border);
            border-radius: 8px;
            box-sizing: border-box;
            margin-top: 4px;
            color: var(--ns-text);
            transition: border-color 150ms, box-shadow 150ms;
        }
        .ns-input:focus {
            outline: none;
            border-color: var(--ns-accent);
            box-shadow: 0 0 0 3px var(--ns-accent-soft);
        }
        .ns-input.small { width: 56px; text-align: center; }
        .ns-input[type="number"] { appearance: textfield; -moz-appearance: textfield; }
        .ns-input[type="number"]::-webkit-outer-spin-button,
        .ns-input[type="number"]::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
        .ns-label { font-size: 10px; color: var(--ns-text-2); margin-bottom: 3px; display: flex; align-items: center; gap: 5px; }
        .ns-group { margin-bottom: 10px; }
        .ns-group:last-child { margin-bottom: 0; }
        .ns-keyword-match { background: var(--ns-accent-soft); box-shadow: inset 2px 0 0 var(--ns-accent); }
        @media (max-width: 800px) { .ns-sidebar:not(.ns-force-show) { display: none; } }

        /* ===== 缩放控件 ===== */
        .ns-zoom-controls { display: flex; align-items: center; gap: 6px; }
        .ns-zoom-btn {
            width: 24px; height: 24px;
            font-size: 13px; padding: 0; line-height: 24px;
            font-family: inherit;
            background: var(--ns-elevated);
            color: var(--ns-text);
            border: 1px solid var(--ns-border);
            border-radius: 8px;
            cursor: pointer;
            transition: background 150ms;
        }
        .ns-zoom-btn:hover { background: var(--ns-active-bg); }
        .ns-zoom-value { font-size: 10px; min-width: 36px; text-align: center; color: var(--ns-text-2); font-variant-numeric: tabular-nums; }

        /* ===== 切换按钮（玻璃拟态） ===== */
        .ns-toggle-btn {
            position: fixed;
            right: 8px;
            top: 60px;
            z-index: 100001;
            padding: 6px 12px;
            font-size: 11px;
            font-weight: 600;
            font-family: var(--ns-font);
            background: var(--ns-glass);
            -webkit-backdrop-filter: blur(16px);
            backdrop-filter: blur(16px);
            color: var(--ns-text);
            border: 1px solid var(--ns-border);
            border-radius: 999px;
            cursor: pointer;
            box-shadow: var(--ns-shadow-pill);
            transition: background 150ms, transform 150ms;
        }
        .ns-toggle-btn { touch-action: none; user-select: none; -webkit-user-select: none; }
        .ns-toggle-btn:hover { transform: translateY(-1px); }
        .ns-toggle-btn.ns-dragging { cursor: grabbing; transform: none; transition: none; }
        .ns-toggle-btn.active { background: var(--ns-accent); border-color: transparent; color: #fff; }

        /* ===== 深色下的页面级标红 ===== */
        :where(html.ns-helper-dark) .post-list a.ns-visited-post,
        :where(html.ns-helper-dark) a.post-title.ns-visited-post,
        :where(html.ns-helper-dark) a.ns-visited-post { color: #ff6b6b !important; }
    `);

    // ==================== 模块：Util ====================
    const Util = (() => {
        const getToday = () => new Date().toISOString().slice(0, 10);

        const notify = (title, text, onclick) => {
            GM_notification({ title, text, timeout: 5000, onclick });
        };

        const extractPostId = (url) => {
            if (!url || typeof url !== 'string') return null;
            // 匹配帖子链接：/post-数字 后可接 -页码、.html、#锚点 或 ?查询
            const match = url.match(/\/post-(\d+)(?=[-.#?]|$)/);
            return match ? match[1] : null;
        };

        const truncate = (str, len) => str && str.length > len ? str.trim().slice(0, len) + '…' : (str || '').trim();
        const escapeHtml = (str) => str ? str.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])) : '';

        return { getToday, notify, extractPostId, truncate, escapeHtml };
    })();

    // ==================== 模块：Visited（已浏览帖子） ====================
    const Visited = (() => {
        let visitedCache = null;

        const getVisitedPosts = () => {
            if (visitedCache) return visitedCache;
            try {
                const stored = GM_getValue(Config.VISITED_KEY);
                // 验证数据格式，必须是对象且值为数字
                if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
                    visitedCache = {};
                    Object.keys(stored).forEach(id => {
                        // 只保留有效的数字ID和时间戳
                        if (/^\d+$/.test(id) && typeof stored[id] === 'number') {
                            visitedCache[id] = stored[id];
                        }
                    });
                } else {
                    visitedCache = {};
                }
            } catch {
                visitedCache = {};
            }
            return visitedCache;
        };

        const markAsVisited = (postId) => {
            // 严格验证 postId 必须是纯数字
            if (!postId || !/^\d+$/.test(String(postId))) return;
            postId = String(postId);
            const visited = getVisitedPosts();
            // 防止重复标记同一秒内的操作
            if (visited[postId] && Date.now() - visited[postId] < 1000) return;
            visited[postId] = Date.now();
            // 只保留最近14天的记录（优化内存）
            const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
            Object.keys(visited).forEach(id => {
                if (visited[id] < cutoff) delete visited[id];
            });
            visitedCache = visited;
            GM_setValue(Config.VISITED_KEY, visited);
        };

        const isVisited = (postId) => {
            if (!postId || !/^\d+$/.test(String(postId))) return false;
            return !!getVisitedPosts()[String(postId)];
        };

        // 清除无效的已浏览记录（用户可调用）
        const clearVisitedCache = () => {
            visitedCache = null;
            GM_setValue(Config.VISITED_KEY, {});
            console.log('[NS助手] 已清除浏览记录缓存');
        };

        // ==================== 全站已浏览帖子标红（优化性能） ====================
        // MutationObserver 对主题 SPA 壳层同样生效：主题渲染的 <a href="/post-x.html">
        // 会被加上 ns-visited-post 类，由样式层的通用规则着色。
        let markTimeout = null;
        const markVisitedPostsOnPage = () => {
            if (markTimeout) return;
            markTimeout = setTimeout(() => {
                const visited = getVisitedPosts();
                document.querySelectorAll('a[href*="/post-"]:not(.ns-visited-post)').forEach(link => {
                    const postId = Util.extractPostId(link.getAttribute('href'));
                    if (postId && visited[postId]) link.classList.add('ns-visited-post');
                });
                markTimeout = null;
            }, 100);
        };

        const trackCurrentPost = () => {
            const postId = Util.extractPostId(location.href);
            if (postId) markAsVisited(postId);
        };

        return { getVisitedPosts, markAsVisited, isVisited, clearVisitedCache, markVisitedPostsOnPage, trackCurrentPost };
    })();

    // ==================== 模块：Checkin（自动签到） ====================
    // 注：nodeseek-theme 各主题自带签到（可在主题设置关闭）。本模块与其互不冲突：
    // 签到接口服务端每日幂等，重复请求只会返回「已完成」并按已签到处理。
    const Checkin = (() => {
        const hasCheckedIn = () => GM_getValue(Config.STORAGE_KEY) === Util.getToday();

        const getCSRFToken = () => {
            // 方法1: 从 cookie 获取
            const match = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]+)/);
            if (match) return match[1];
            // 方法2: 从 meta 标签获取
            const meta = document.querySelector('meta[name="csrf-token"]');
            if (meta) return meta.getAttribute('content');
            // 方法3: 从页面脚本中获取
            const scripts = document.querySelectorAll('script');
            for (const script of scripts) {
                const text = script.textContent || '';
                const tokenMatch = text.match(/csrfToken['":\s]+['"]([^'"]+)['"]/);
                if (tokenMatch) return tokenMatch[1];
            }
            return null;
        };

        const doCheckin = async () => {
            if (hasCheckedIn()) return;
            try {
                // 获取 CSRF token
                const csrfToken = getCSRFToken();
                const headers = {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'X-Requested-With': 'XMLHttpRequest'
                };
                if (csrfToken) {
                    headers['X-CSRF-Token'] = csrfToken;
                }

                const res = await fetch(Config.API_URL, {
                    method: 'POST',
                    headers,
                    credentials: 'include',
                    body: `random=${Config.RANDOM_MODE}`
                });
                const data = await res.json();
                if (data.success) {
                    GM_setValue(Config.STORAGE_KEY, Util.getToday());
                    Util.notify('签到成功', data.message || '获得鸡腿奖励！');
                    console.log('[NS助手] 签到成功:', data);
                } else if (data.message?.includes('已完成') || data.message?.includes('已签到') || data.message?.includes('already')) {
                    GM_setValue(Config.STORAGE_KEY, Util.getToday());
                    console.log('[NS助手] 今日已签到');
                } else {
                    console.warn('[NS助手] 签到返回:', data);
                }
            } catch (e) {
                console.error('[NS助手] 签到异常:', e);
            }
        };

        return { hasCheckedIn, doCheckin };
    })();

    // ==================== 模块：DataSource（页面抓取） ====================
    // 数据获取基于 fetch 原始 HTML，与页面当前由原站还是主题渲染无关，
    // 因此交易/抽奖/关键字监控在任何主题下均可正常工作。
    const DataSource = (() => {
        const fetchPageTitles = async (url) => {
            try {
                const res = await fetch(url, { credentials: 'include' });
                if (!res.ok) return [];
                const html = await res.text();
                const doc = new DOMParser().parseFromString(html, 'text/html');
                const posts = [], seen = new Set();
                doc.querySelectorAll('a[href*="/post-"]').forEach(link => {
                    const href = link.getAttribute('href');
                    const postId = Util.extractPostId(href);
                    const title = link.textContent?.trim();
                    if (!postId || !title || title.length < 3 || seen.has(postId)) return;
                    if (link.closest('.pagination')) return;
                    seen.add(postId);
                    posts.push({ id: postId, title, url: href.startsWith('http') ? href : `https://www.nodeseek.com${href}` });
                });
                return posts;
            } catch { return []; }
        };

        return { fetchPageTitles };
    })();

    // ==================== 模块：Trade（交易监控） ====================
    const Trade = (() => {
        const fetchActiveTrades = async () => {
            const posts = await DataSource.fetchPageTitles(Config.TRADE_URL);
            const results = [];
            for (const post of posts) {
                if (results.length >= Config.TRADE_COUNT) break;
                if (/版块规定|中介索引|防骗提示|骗子索引/i.test(post.title)) continue;
                if (/已出|已收|已售|sold|closed/i.test(post.title)) continue;
                const isBuy = /收|求|buy|购/i.test(post.title);
                results.push({ ...post, type: isBuy ? 'buy' : 'sell', tag: isBuy ? '求购' : '出售', visited: Visited.isVisited(post.id) });
            }
            return results;
        };

        return { fetchActiveTrades };
    })();

    // ==================== 模块：Lottery（抽奖追踪） ====================
    const Lottery = (() => {
        const extractLotteryTime = (title) => {
            const now = new Date();
            const isValid = (m, d) => m >= 1 && m <= 12 && d >= 1 && d <= 31;
            let m, match = title.match(/(\d{1,2})月(\d{1,2})[日号]\s*(\d{1,2})[时点:：](\d{2})?/);
            if (match && isValid(+match[1], +match[2])) return `${match[1]}月${match[2]}日${match[3]}:${match[4]||'00'}开奖`;
            match = title.match(/(\d{1,2})月(\d{1,2})[日号]/);
            if (match && isValid(+match[1], +match[2])) return `${match[1]}月${match[2]}日开奖`;
            match = title.match(/今[天晚日].*?(\d{1,2})[时点:：]/);
            if (match) return `${now.getMonth()+1}月${now.getDate()}日${match[1]}:00开奖`;
            match = title.match(/(\d+)\s*[楼层]/);
            if (match && +match[1] >= 20) return `${match[1]}楼开奖`;
            return null;
        };

        const fetchActiveLotteries = async () => {
            const posts = await DataSource.fetchPageTitles(Config.HOME_URL);
            const results = [], seen = new Set();
            for (const post of posts) {
                if (results.length >= Config.LOTTERY_COUNT || seen.has(post.id)) continue;
                if (!/抽奖|开奖|送.{0,5}名|随机抽/.test(post.title)) continue;
                if (/已开奖|已结束|开奖结果|中奖名单/i.test(post.title)) continue;
                seen.add(post.id);
                const cleanTitle = post.title.replace(/[\[【(（]?\s*(抽奖|开奖)\s*[\]】)）]?/gi, '').trim();
                results.push({ ...post, title: cleanTitle || post.title, tag: '抽奖', lotteryTime: extractLotteryTime(post.title), visited: Visited.isVisited(post.id) });
            }
            return results;
        };

        return { extractLotteryTime, fetchActiveLotteries };
    })();

    // ==================== 模块：WinCheck（中奖检测） ====================
    const WinCheck = (() => {
        const checkWinStatus = async () => {
            const participated = GM_getValue(Config.WIN_CHECK_KEY) || {};
            const postIds = Object.keys(participated).filter(id => !participated[id].won).slice(0, 2);
            for (const postId of postIds) {
                try {
                    const res = await fetch(`https://www.nodeseek.com/post-${postId}.html`, { credentials: 'include' });
                    if (!res.ok) continue;
                    const html = await res.text();
                    const userMatch = html.match(/data-username="([^"]+)"/);
                    if (!userMatch) continue;
                    if (/已开奖|开奖结果|中奖名单/i.test(html)) {
                        participated[postId].ended = true;
                        if (new RegExp(`@${userMatch[1]}|恭喜\\s*${userMatch[1]}`, 'i').test(html)) {
                            participated[postId].won = true;
                            Util.notify('🎉 恭喜中奖！', `您在「${Util.truncate(participated[postId].title, 20)}」中奖了！`);
                        }
                        GM_setValue(Config.WIN_CHECK_KEY, participated);
                    }
                } catch {}
            }
        };

        const monitorLotteryParticipation = () => {
            const postId = Util.extractPostId(location.href);
            if (!postId || !/抽奖|开奖/i.test(document.title)) return;
            setTimeout(() => {
                const user = document.querySelector('[data-username]')?.getAttribute('data-username');
                if (user && document.querySelector(`[href*="${user}"]`)) {
                    const participated = GM_getValue(Config.WIN_CHECK_KEY) || {};
                    if (!participated[postId]) {
                        participated[postId] = { title: document.title.replace(/ - NodeSeek$/, ''), addedAt: Date.now() };
                        GM_setValue(Config.WIN_CHECK_KEY, participated);
                    }
                }
            }, 2000);
        };

        return { checkWinStatus, monitorLotteryParticipation };
    })();

    // ==================== 模块：Keyword（关键字监控） ====================
    const Keyword = (() => {
        let notifiedToday = null;

        const getNotifiedPosts = () => {
            if (notifiedToday?.date === Util.getToday()) return notifiedToday.posts;
            try {
                const data = GM_getValue(Config.KEYWORD_NOTIFIED_KEY);
                if (data?.date === Util.getToday()) { notifiedToday = data; return data.posts; }
            } catch {}
            notifiedToday = { date: Util.getToday(), posts: {} };
            return notifiedToday.posts;
        };

        const markPostNotified = (postId) => {
            const posts = getNotifiedPosts();
            posts[postId] = 1;
            notifiedToday = { date: Util.getToday(), posts };
            GM_setValue(Config.KEYWORD_NOTIFIED_KEY, notifiedToday);
        };

        const matchKeyword = (title, exactList, fuzzyList) => {
            const lower = title.toLowerCase();
            for (const kw of exactList) if (lower.includes(kw.toLowerCase())) return { type: 'exact', kw };
            for (const kw of fuzzyList) if (lower.includes(kw.toLowerCase())) return { type: 'fuzzy', kw };
            return null;
        };

        const fetchKeywordMatches = async () => {
            if (!Config.KEYWORD_MONITOR_ENABLED) return [];
            const kw = Store.getKeywords();
            if (!kw.exact.length && !kw.fuzzy.length) return [];
            const posts = await DataSource.fetchPageTitles(Config.HOME_URL);
            const results = [];
            for (const post of posts) {
                const match = matchKeyword(post.title, kw.exact, kw.fuzzy);
                if (match) {
                    results.push({ ...post, matchType: match.type, keyword: match.kw, tag: `${match.type === 'exact' ? '精准' : '模糊'}:${match.kw}`, visited: Visited.isVisited(post.id), notified: !!getNotifiedPosts()[post.id] });
                }
            }
            return results;
        };

        let keywordTimer = null;
        const startKeywordMonitor = () => {
            if (!Config.KEYWORD_MONITOR_ENABLED || keywordTimer) return;
            const check = async () => {
                const matches = await fetchKeywordMatches();
                const newMatches = matches.filter(m => !m.notified).slice(0, 3);
                for (const m of newMatches) {
                    Util.notify(`🔍 ${m.keyword}`, Util.truncate(m.title, 30), () => window.open(m.url, '_blank'));
                    markPostNotified(m.id);
                }
                if (newMatches.length && Sidebar.getInstance()) {
                    const card = Sidebar.getInstance().querySelector('.ns-card.keyword');
                    if (card) Sidebar.renderKeywordCard(card, await fetchKeywordMatches());
                }
            };
            setTimeout(check, 3000);
            keywordTimer = setInterval(check, Config.KEYWORD_MONITOR_INTERVAL);
        };

        return { fetchKeywordMatches, matchKeyword, startKeywordMonitor };
    })();

    // ==================== 模块：AutoPage（自动翻页） ====================
    const AutoPage = (() => {
        let autoPageTimer = null, autoPageCountdown = 0, autoPageRunning = false;

        const getAutoPageInterval = () => Store.getSetting('autoPageInterval', Config.AUTO_PAGE_INTERVAL);

        const goToNextPage = () => {
            // 1) 显式的「下一页」链接（原站/主题均可能渲染）
            const next = document.querySelector('a.next, a[rel="next"], .pagination a.next, .nsk-pager .next');
            if (next?.href) { location.href = next.href; return; }
            // 2) NodeSeek 路径分页 /page-{n}（原站与主题通用，主题 SPA 下经整页跳转同样有效）
            const path = location.pathname;
            const pm = path.match(/\/page-(\d+)\/?$/);
            if (pm) {
                location.href = location.origin + path.replace(/\/page-(\d+)\/?$/, `/page-${+pm[1] + 1}`) + location.search;
                return;
            }
            // 3) 列表页（首页 / 版块 / 精品）追加 /page-2
            if (path === '/' || path.startsWith('/categories/') || path === '/award' || path.startsWith('/award/')) {
                const base = path === '/' ? '' : (path.endsWith('/') ? path.slice(0, -1) : path);
                location.href = location.origin + base + '/page-2' + location.search;
                return;
            }
            // 4) ?page= 查询参数分页（兜底，保留原版逻辑）
            const url = location.href, match = url.match(/[?&]page=(\d+)/);
            location.href = match ? url.replace(/([?&]page=)\d+/, `$1${+match[1]+1}`) : (url.includes('?') ? url+'&page=2' : url+'?page=2');
        };

        const updateAutoPageUI = () => {
            const timer = document.querySelector('.ns-timer');
            const startBtn = document.querySelector('.ns-btn.start');
            const stopBtn = document.querySelector('.ns-btn.stop');
            if (timer) { timer.textContent = autoPageRunning ? `${autoPageCountdown}s` : '停止'; timer.style.color = autoPageRunning ? 'var(--ns-accent)' : 'var(--ns-text-3)'; }
            if (startBtn) startBtn.style.display = autoPageRunning ? 'none' : 'inline-block';
            if (stopBtn) stopBtn.style.display = autoPageRunning ? 'inline-block' : 'none';
        };

        const startAutoPage = (interval) => {
            if (autoPageRunning) return;
            autoPageRunning = true;
            autoPageCountdown = interval || getAutoPageInterval();
            autoPageTimer = setInterval(() => {
                autoPageCountdown--;
                updateAutoPageUI();
                if (autoPageCountdown <= 0) goToNextPage();
            }, 1000);
            updateAutoPageUI();
        };

        const stopAutoPage = () => {
            autoPageRunning = false;
            if (autoPageTimer) { clearInterval(autoPageTimer); autoPageTimer = null; }
            updateAutoPageUI();
        };

        return { getAutoPageInterval, goToNextPage, startAutoPage, stopAutoPage };
    })();

    // ==================== 模块：ReplyTemplates（常用回复） ====================
    const ReplyTemplates = (() => {
        const installCard = (card) => {
            const select = card.querySelector('#ns-reply-template-select');
            const name = card.querySelector('#ns-reply-template-name');
            const text = card.querySelector('#ns-reply-template-text');
            const remove = card.querySelector('#ns-reply-template-delete');
            const status = card.querySelector('[role="status"]');
            const load = () => {
                const template = Store.getReplyTemplates().find(item => item.id === select.value);
                name.value = template?.name ?? '';
                text.value = template?.text ?? '';
                remove.disabled = !template;
                status.textContent = '';
            };
            const render = (selected = '') => {
                select.replaceChildren(new Option('新建模板', ''), ...Store.getReplyTemplates().map(item => new Option(item.name, item.id)));
                select.value = selected;
                load();
            };
            select.addEventListener('change', load);
            card.querySelector('#ns-reply-template-save').onclick = () => {
                const title = name.value.trim();
                if (!title || !text.value.trim()) {
                    status.textContent = '请填写模板名称和内容。';
                    return;
                }
                const templates = Store.getReplyTemplates();
                const index = templates.findIndex(item => item.id === select.value);
                const template = { id: index < 0 ? crypto.randomUUID() : templates[index].id, name: title, text: text.value };
                if (index < 0) templates.push(template);
                else templates[index] = template;
                Store.saveReplyTemplates(templates);
                render(template.id);
                status.textContent = '已保存。';
            };
            remove.onclick = () => {
                if (!select.value) return;
                Store.saveReplyTemplates(Store.getReplyTemplates().filter(item => item.id !== select.value));
                render();
                status.textContent = '已删除。';
            };
            render();
        };

        const isReplyEditor = (field) => {
            if (!(field instanceof HTMLTextAreaElement) || !field.isConnected || field.matches(':disabled, [readonly]') ||
                field.closest('.ns-sidebar, [aria-hidden="true"], [inert]')) return false;
            const themeRoot = field.closest('#ns-apple-root, #ns-board-root, #ns-tg-root');
            if (themeRoot) {
                return field.matches('.ns-composer-textarea') &&
                    !!field.closest('.ns-sheet-panel, .tg-composer-wrap') &&
                    !field.closest('[aria-label="收件箱与私信"]');
            }
            // 原站用用户主动聚焦的帖子文本域，跳过已由主题接管的页面。
            return !Theme.active && /^\/post-\d+(?:-\d+)?(?:\.html)?\/?$/.test(location.pathname);
        };

        const installMenu = () => {
            const menu = document.createElement('details');
            menu.className = 'ns-helper-reply-menu';
            menu.hidden = true;
            menu.innerHTML = '<summary>常用回复</summary><div class="ns-helper-reply-options"></div>';
            const trigger = menu.querySelector('summary');
            const options = menu.querySelector('.ns-helper-reply-options');
            document.body.appendChild(menu);
            let target = null;
            let frame = null;
            const clear = () => {
                target = null;
                menu.hidden = true;
                menu.open = false;
                observer.disconnect();
                resizeObserver?.disconnect();
            };
            const isCurrent = () => target && target.path === location.pathname && isReplyEditor(target.editor);
            const positionMenu = () => {
                if (!isCurrent()) { clear(); return; }
                const rect = target.editor.getBoundingClientRect();
                const viewport = window.visualViewport;
                const left = viewport?.offsetLeft ?? 0;
                const top = viewport?.offsetTop ?? 0;
                const width = viewport?.width ?? document.documentElement.clientWidth;
                const height = viewport?.height ?? window.innerHeight;
                if (!rect.width || !rect.height || rect.bottom <= top || rect.top >= top + height ||
                    rect.right <= left || rect.left >= left + width || getComputedStyle(target.editor).visibility !== 'visible') {
                    menu.hidden = true;
                    menu.open = false;
                    return;
                }
                menu.hidden = false;
                const menuWidth = Math.min(210, width - 16);
                const anchorRight = Math.max(left + menuWidth + 8, Math.min(left + width - 8, rect.right));
                const triggerHeight = trigger.offsetHeight;
                const y = Math.max(top + 8, Math.min(top + height - triggerHeight - 8, rect.top - triggerHeight - 4));
                const spaceAbove = y - top - 12;
                const spaceBelow = top + height - y - triggerHeight - 12;
                menu.style.right = `${document.documentElement.clientWidth - anchorRight}px`;
                menu.style.top = `${y}px`;
                menu.classList.toggle('ns-open-down', spaceBelow > spaceAbove);
                options.style.width = `${menuWidth}px`;
                menu.style.setProperty('--ns-reply-menu-height', `${Math.min(220, Math.max(spaceAbove, spaceBelow))}px`);
            };
            const schedulePosition = () => {
                if (!target || frame !== null) return;
                frame = window.requestAnimationFrame(() => { frame = null; if (target) positionMenu(); });
            };
            const observer = new MutationObserver(() => {
                if (!isCurrent()) clear();
                else schedulePosition();
            });
            const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedulePosition);

            const activate = (editor) => {
                if (target?.editor === editor && target.path === location.pathname) return;
                clear();
                const templates = Store.getReplyTemplates();
                if (!templates.length) return;
                const context = { editor, path: location.pathname };
                target = context;
                options.replaceChildren(...templates.map(item => {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.textContent = item.name;
                    button.onclick = () => {
                        if (target !== context) return;
                        // 点击时复核视口和可见性，关闭中的编辑器可能仍在 DOM 里。
                        positionMenu();
                        if (menu.hidden) { clear(); return; }
                        const template = Store.getReplyTemplates().find(saved => saved.id === item.id);
                        if (!template) { clear(); return; }
                        const { selectionStart, selectionEnd } = editor;
                        menu.open = false;
                        editor.focus({ preventScroll: true });
                        editor.setRangeText(template.text, selectionStart, selectionEnd, 'end');
                        editor.dispatchEvent(new Event('input', { bubbles: true }));
                    };
                    return button;
                }));
                observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-hidden', 'disabled', 'readonly', 'inert'] });
                resizeObserver?.observe(editor);
                positionMenu();
            };
            document.addEventListener('focusin', (event) => {
                if (isReplyEditor(event.target)) activate(event.target);
                else if (!menu.contains(event.target)) clear();
            });
            document.addEventListener('keydown', (event) => {
                if (event.key !== 'ArrowDown' || !event.altKey || event.target !== target?.editor || menu.hidden) return;
                event.preventDefault();
                menu.open = true;
                options.querySelector('button')?.focus();
            });
            trigger.title = '常用回复（Alt + ↓）';
            document.addEventListener('pointerdown', (event) => {
                if (target && event.target !== target.editor && !menu.contains(event.target)) clear();
            }, true);
            menu.addEventListener('keydown', (event) => {
                if (event.key !== 'Escape' || !menu.open) return;
                event.preventDefault();
                event.stopPropagation();
                menu.open = false;
                if (isCurrent()) target.editor.focus({ preventScroll: true });
            });
            window.addEventListener('popstate', clear);
            window.addEventListener('scroll', schedulePosition, true);
            window.addEventListener('resize', schedulePosition);
            window.visualViewport?.addEventListener('resize', schedulePosition);
            window.visualViewport?.addEventListener('scroll', schedulePosition);
            if (isReplyEditor(document.activeElement)) activate(document.activeElement);
        };

        return { installCard, installMenu };
    })();

    // ==================== 模块：UserMarks（本地用户备注与好友标记） ====================
    const UserMarks = (() => {
        const authorSelector = ':is(a, button, span)[data-author-uid]:not(article *, .post-content *, .ns-prose *)';
        const nativeAuthorSelector = '.info-author a[href*="/space/"], .user-card .Username[href*="/space/"], ' +
            '.user-card .Username a[href*="/space/"], .hover-user-card a[href*="/space/"], ' +
            '.content-item a[href*="/space/"]:not(article *, .post-content *)';
        const profileHeaderSelector = '.ns-sheet-layer.is-open [role="dialog"][aria-label="用户主页"] .ns-sheet-header';
        const labelAttribute = 'data-ns-helper-user-label';

        const normalizeUid = (value) => {
            if (!/^\d+$/.test(value)) return '';
            const number = Number(value);
            return Number.isSafeInteger(number) && number > 0 ? String(number) : '';
        };
        const uidFromPath = (path) => normalizeUid(/^\/space\/(\d+)(?:\.html)?\/?$/.exec(path)?.[1] ?? '');
        const uidFromLink = (link) => {
            if (!link?.getAttribute('href')) return '';
            try {
                const url = new URL(link.href, location.origin);
                return url.origin === location.origin ? uidFromPath(url.pathname) : '';
            } catch { return ''; }
        };
        const profileUid = (header) => uidFromLink(header?.querySelector(':scope > a[href]'));
        const label = (mark) => [mark?.friend === true ? '★ 好友' : '', typeof mark?.note === 'string' ? mark.note : ''].filter(Boolean).join(' · ');

        const refresh = () => {
            const marks = Store.getUserMarks();
            const labels = new Map();
            if (Object.keys(marks).length) {
                for (const author of document.querySelectorAll(`${authorSelector}, ${nativeAuthorSelector}`)) {
                    const uid = author.matches(authorSelector) ? normalizeUid(author.dataset.authorUid) : uidFromLink(author);
                    const text = label(marks[uid]);
                    if (text) labels.set(author, text);
                }
                for (const header of document.querySelectorAll(profileHeaderSelector)) {
                    const title = header.querySelector('.ns-sheet-header-left strong');
                    const text = label(marks[profileUid(header)]);
                    if (title && text) labels.set(title, text);
                }
            }
            for (const node of document.querySelectorAll(`[${labelAttribute}]`)) {
                if (!labels.has(node)) node.removeAttribute(labelAttribute);
            }
            for (const [node, text] of labels) {
                if (node.getAttribute(labelAttribute) !== text) node.setAttribute(labelAttribute, text);
            }
        };

        const installCard = (card) => {
            const select = card.querySelector('#ns-user-mark-select');
            const uidInput = card.querySelector('#ns-user-mark-uid');
            const note = card.querySelector('#ns-user-mark-note');
            const friend = card.querySelector('#ns-user-mark-friend');
            const status = card.querySelector('[role="status"]');
            const load = (uid) => {
                const mark = Store.getUserMarks()[uid];
                uidInput.value = uid;
                note.value = typeof mark?.note === 'string' ? mark.note : '';
                friend.checked = mark?.friend === true;
                note.defaultValue = note.value;
                friend.defaultChecked = friend.checked;
                select.value = mark ? uid : '';
                status.textContent = '';
            };
            const render = (uid = '') => {
                const options = Object.entries(Store.getUserMarks()).filter(([id]) => normalizeUid(id) === id)
                    .map(([id, mark]) => new Option(`UID ${id} · ${label(mark)}`, id));
                select.replaceChildren(new Option('选择已保存用户', ''), ...options);
                load(uid);
            };
            select.addEventListener('change', () => load(select.value));
            uidInput.addEventListener('change', () => {
                const uid = normalizeUid(uidInput.value.trim());
                const hasEdits = note.value !== note.defaultValue || friend.checked !== friend.defaultChecked;
                if (uid && !hasEdits) load(uid);
                else select.value = '';
            });
            card.querySelector('#ns-user-mark-current').onclick = () => {
                const header = document.querySelector(profileHeaderSelector);
                const uid = profileUid(header) || uidFromPath(location.pathname);
                if (uid) load(uid);
                else status.textContent = '打开用户资料，或输入 UID。';
            };
            card.querySelector('#ns-user-mark-save').onclick = () => {
                const uid = normalizeUid(uidInput.value.trim());
                if (!uid) { status.textContent = '请输入有效的数字 UID。'; return; }
                const mark = { note: note.value.trim(), friend: friend.checked };
                if (!mark.note && !mark.friend) { status.textContent = '填写备注或勾选好友。'; return; }
                Store.saveUserMark(uid, mark);
                render(uid);
                refresh();
                status.textContent = '已保存。';
            };
            card.querySelector('#ns-user-mark-delete').onclick = () => {
                const uid = normalizeUid(uidInput.value.trim());
                if (!uid || !Store.getUserMarks()[uid]) { status.textContent = '该 UID 没有已保存的标记。'; return; }
                Store.saveUserMark(uid, null);
                render();
                refresh();
                status.textContent = '已删除。';
            };
            render();
            refresh();
            const observer = new MutationObserver(refresh);
            observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-author-uid', 'href', 'aria-hidden'] });
        };

        return { installCard };
    })();

    // ==================== 模块：Sidebar（侧边栏 UI） ====================
    const Sidebar = (() => {
        let sidebarInstance = null;
        let toggleBtnRef = null;
        let hoverTimer = null;
        let hoverOpenTimer = null;
        let peekOpen = false;
        let pointerInside = false;
        let dragState = null;
        let suppressDragClick = false;
        let dragClickTimer = null;
        let position = Store.getSetting('sidebarPosition', null);
        if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) position = null;
        const getInstance = () => sidebarInstance;

        // 入口保存视口坐标；面板根据实际缩放尺寸选择展开方向，始终留在可视区域。
        const layoutPosition = () => {
            const btn = toggleBtnRef, sidebar = getInstance();
            if (!btn || !sidebar) return;
            const width = document.documentElement.clientWidth, height = window.innerHeight;
            const clamp = (value, min, max) => Math.max(min, Math.min(Math.max(min, max), value));
            const x = clamp(position ? position.x : width - 8 - btn.offsetWidth, 8, width - 8 - btn.offsetWidth);
            const y = clamp(position ? position.y : 60, 8, height - 8 - btn.offsetHeight);
            if (position) position = { x, y };
            // 尺寸事件有时延迟到下一次绘制。视口约束交给 CSS，回调只需重新选择展开方向。
            const buttonWidth = btn.offsetWidth, buttonHeight = btn.offsetHeight;
            const anchorX = `clamp(8px, ${x}px, 100% - ${buttonWidth + 8}px)`;
            const anchorY = `clamp(8px, ${y}px, 100% - ${buttonHeight + 8}px)`;
            btn.style.left = position ? anchorX : 'auto';
            btn.style.right = position ? 'auto' : '8px';
            btn.style.top = anchorY;
            const scale = Store.getScale() / 100;
            sidebar.style.maxWidth = `calc((100% - 16px) / ${scale})`;
            const below = height - y - buttonHeight - 16;
            const above = y - 16;
            const upwards = below < Math.min(240, sidebar.scrollHeight * scale) && above > below;
            const availableHeight = upwards ? `${anchorY} - 16px` : `100% - ${anchorY} - ${buttonHeight + 16}px`;
            sidebar.style.maxHeight = `max(1px, (${availableHeight}) / ${scale})`;
            const panelWidth = sidebar.offsetWidth * scale;
            const alignRight = !position || x + panelWidth > width - 8;
            const endInset = position ? `100% - ${anchorX} - ${buttonWidth}px` : '8px';
            sidebar.style.left = alignRight ? 'auto' : `clamp(8px, ${anchorX}, 100% - ${panelWidth + 8}px)`;
            sidebar.style.right = alignRight ? `clamp(8px, ${endInset}, 100% - ${panelWidth + 8}px)` : 'auto';
            sidebar.style.top = upwards ? 'auto' : `calc(${anchorY} + ${buttonHeight + 8}px)`;
            sidebar.style.bottom = upwards ? `calc(100% - ${anchorY} + 8px)` : 'auto';
            sidebar.style.transformOrigin = `${upwards ? 'bottom' : 'top'} ${alignRight ? 'right' : 'left'}`;
            sidebar.style.setProperty('--ns-slide-x', alignRight ? '16px' : '-16px');
        };

        const resetPosition = () => {
            position = null;
            Store.saveSetting('sidebarPosition', null);
            layoutPosition();
        };

        const installPositioning = () => {
            const btn = toggleBtnRef, sidebar = getInstance();
            if (!btn || !sidebar) return;
            const finishDrag = (event) => {
                if (!dragState || (event && event.pointerId !== dragState.id)) return;
                const current = dragState;
                dragState = null;
                btn.classList.remove('ns-dragging');
                if (current.moved) {
                    Store.saveSetting('sidebarPosition', position);
                    clearTimeout(dragClickTimer);
                    dragClickTimer = setTimeout(() => { suppressDragClick = false; }, 0);
                }
                if (btn.hasPointerCapture?.(current.id)) btn.releasePointerCapture(current.id);
                const point = event || current.last;
                const containsPoint = (element) => {
                    const rect = element.getBoundingClientRect();
                    return point.clientX >= rect.left && point.clientX <= rect.right && point.clientY >= rect.top && point.clientY <= rect.bottom;
                };
                pointerInside = containsPoint(btn) || (!sidebar.classList.contains('ns-hidden') && containsPoint(sidebar));
                if (peekOpen && !pointerInside) scheduleHoverCollapse();
            };
            btn.addEventListener('pointerdown', (event) => {
                if (event.button !== 0 || event.isPrimary === false || dragState) return;
                clearHoverTimers();
                clearTimeout(dragClickTimer);
                suppressDragClick = false;
                layoutPosition();
                dragState = { id: event.pointerId, startX: event.clientX, startY: event.clientY, x: btn.offsetLeft, y: btn.offsetTop, moved: false, last: event };
                try { btn.setPointerCapture(event.pointerId); } catch { /* 指针可能已被浏览器取消。 */ }
            });
            window.addEventListener('pointermove', (event) => {
                if (!dragState || event.pointerId !== dragState.id) return;
                const dx = event.clientX - dragState.startX, dy = event.clientY - dragState.startY;
                if (!dragState.moved && Math.hypot(dx, dy) < 6) return;
                dragState.moved = true;
                dragState.last = event;
                suppressDragClick = true;
                clearHoverTimers();
                btn.classList.add('ns-dragging');
                position = { x: dragState.x + dx, y: dragState.y + dy };
                layoutPosition();
                event.preventDefault();
            }, { passive: false });
            window.addEventListener('pointerup', finishDrag);
            window.addEventListener('pointercancel', finishDrag);
            btn.addEventListener('lostpointercapture', finishDrag);
            window.addEventListener('blur', () => finishDrag());
            window.addEventListener('resize', layoutPosition);
            if (typeof ResizeObserver !== 'undefined') {
                const observer = new ResizeObserver(layoutPosition);
                observer.observe(btn);
                observer.observe(sidebar);
            }
            layoutPosition();
        };

        const clearHoverTimers = () => {
            if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null; }
            if (hoverOpenTimer) { clearTimeout(hoverOpenTimer); hoverOpenTimer = null; }
        };

        // 统一收起入口（含按钮状态与持久化），主动关闭不受焦点保护影响。
        const collapse = () => {
            clearHoverTimers();
            peekOpen = false;
            const sidebar = getInstance();
            if (!sidebar || sidebar.classList.contains('ns-hidden')) return;
            sidebar.classList.add('ns-hidden');
            sidebar.classList.remove('ns-force-show');
            if (toggleBtnRef) toggleBtnRef.classList.add('active');
            Store.setSidebarVisible(false);
        };

        // 悬浮停留 150ms 后预览；鼠标和键盘焦点均离开后延迟收起。
        // 悬浮预览中点击按钮 = 固定打开。已固定的面板不受悬浮离开影响。
        const showForHover = () => {
            hoverOpenTimer = null;
            const sidebar = getInstance();
            if (dragState || !pointerInside || !sidebar || !sidebar.classList.contains('ns-hidden')) return;
            sidebar.classList.remove('ns-hidden');
            sidebar.classList.add('ns-force-show');
            layoutPosition();
            if (toggleBtnRef) toggleBtnRef.classList.remove('active');
            peekOpen = true;
        };

        const scheduleHoverCollapse = () => {
            clearHoverTimers();
            if (dragState) return;
            hoverTimer = setTimeout(() => {
                hoverTimer = null;
                const sidebar = getInstance();
                if (dragState || !peekOpen || pointerInside || sidebar?.contains(document.activeElement)) return;
                collapse();
            }, 400);
        };

        const installHoverPeek = () => {
            const btn = toggleBtnRef;
            const sidebar = getInstance();
            if (!btn || !sidebar) return;
            btn.addEventListener('mouseenter', () => {
                pointerInside = true;
                clearHoverTimers();
                if (sidebar.classList.contains('ns-hidden')) hoverOpenTimer = setTimeout(showForHover, 150);
            });
            const onLeave = () => { pointerInside = false; scheduleHoverCollapse(); };
            btn.addEventListener('mouseleave', onLeave);
            sidebar.addEventListener('mouseenter', () => {
                pointerInside = true;
                clearHoverTimers();
            });
            sidebar.addEventListener('mouseleave', onLeave);
            sidebar.addEventListener('focusin', clearHoverTimers);
            sidebar.addEventListener('focusout', (e) => {
                if (!sidebar.contains(e.relatedTarget) && !pointerInside) scheduleHoverCollapse();
            });
        };

        const applySidebarScale = (scale) => {
            const sidebar = document.querySelector('.ns-sidebar');
            // 缩放改走 CSS 变量，与收起/展开动画共用 transform（base 规则统一 transform-origin）
            if (sidebar) sidebar.style.setProperty('--ns-scale', String(scale / 100));
            layoutPosition();
        };

        const setScale = (scale) => {
            scale = Math.max(50, Math.min(150, scale));
            Store.saveSetting('sidebarScale', scale);
            applySidebarScale(scale);
            return scale;
        };

        const createToggleButton = () => {
            document.querySelector('.ns-toggle-btn')?.remove();
            const btn = document.createElement('button');
            btn.className = 'ns-toggle-btn';
            btn.textContent = '📌 助手';
            btn.title = `拖动移动 / 悬浮预览 / 点击固定${Theme.active ? `（已适配 ${Theme.active.name} 主题）` : ''}`;
            btn.onclick = () => {
                if (suppressDragClick) { suppressDragClick = false; return; }
                clearHoverTimers();
                const sidebar = document.querySelector('.ns-sidebar');
                if (sidebar) {
                    const isVisible = !sidebar.classList.contains('ns-hidden');
                    if (isVisible && peekOpen) {
                        // 悬浮预览中点击 → 固定打开
                        peekOpen = false;
                        Store.setSidebarVisible(true);
                        return;
                    }
                    const toShow = !isVisible;
                    sidebar.classList.toggle('ns-hidden', isVisible);
                    sidebar.classList.toggle('ns-force-show', toShow);
                    if (toShow) layoutPosition();
                    btn.classList.toggle('active', isVisible);
                    Store.setSidebarVisible(toShow);
                    if (!toShow) peekOpen = false;
                }
            };
            document.body.appendChild(btn);
            toggleBtnRef = btn;
            return btn;
        };

        const createSidebar = () => {
            document.querySelector('.ns-sidebar')?.remove();
            const sidebar = document.createElement('div');
            sidebar.className = 'ns-sidebar';
            const kw = Store.getKeywords();
            const interval = AutoPage.getAutoPageInterval();
            const scale = Store.getScale();

            sidebar.innerHTML = `
                <div class="ns-card autopage" data-card="autopage">
                    <div class="ns-card-header"><span class="ns-card-title"><i class="ns-dot"></i>📄 自动翻页</span><span class="ns-card-toggle">−</span></div>
                    <div class="ns-card-body">
                        <div class="ns-panel">
                            <div class="ns-row">
                                <span class="ns-timer">停止</span>
                                <div>
                                    <button class="ns-btn green start">启动</button>
                                    <button class="ns-btn red stop" style="display:none">停止</button>
                                    <button class="ns-btn blue next">下页</button>
                                </div>
                            </div>
                            <div class="ns-row">
                                <span class="ns-info">间隔(秒):</span>
                                <input type="number" class="ns-input small" id="ns-interval" value="${interval}" min="10" max="300">
                            </div>
                        </div>
                    </div>
                </div>
                <div class="ns-card settings" data-card="settings">
                    <div class="ns-card-header"><span class="ns-card-title"><i class="ns-dot"></i>⚙️ 面板设置</span><span class="ns-card-toggle">−</span></div>
                    <div class="ns-card-body">
                        <div class="ns-panel">
                            <div class="ns-group">
                                <div class="ns-label">界面缩放</div>
                                <div class="ns-row" style="margin-bottom:0">
                                    <div class="ns-zoom-controls">
                                        <button class="ns-zoom-btn" id="ns-zoom-down">−</button>
                                        <span class="ns-zoom-value" id="ns-zoom-value">${scale}%</span>
                                        <button class="ns-zoom-btn" id="ns-zoom-up">+</button>
                                    </div>
                                    <button class="ns-btn blue" id="ns-zoom-reset" style="font-size:8px;padding:2px 4px">重置</button>
                                </div>
                            </div>
                            <div class="ns-group">
                                <div class="ns-label">面板位置</div>
                                <div class="ns-row" style="margin-bottom:0">
                                    <span class="ns-info">拖动「📌 助手」可移动</span>
                                    <button class="ns-btn blue" id="ns-position-reset">重置位置</button>
                                </div>
                            </div>
                            <div class="ns-group">
                                <div class="ns-label"><span class="ns-tag exact">精准</span>关键字</div>
                                <input type="text" class="ns-input" id="ns-kw-exact" value="${Util.escapeHtml(kw.exact.join(', '))}" placeholder="VPS, CN2">
                            </div>
                            <div class="ns-group">
                                <div class="ns-label"><span class="ns-tag fuzzy">模糊</span>关键字</div>
                                <input type="text" class="ns-input" id="ns-kw-fuzzy" value="${Util.escapeHtml(kw.fuzzy.join(', '))}" placeholder="优惠, 免费">
                            </div>
                            <button class="ns-btn green" id="ns-save-kw" style="width:100%;margin-top:4px">保存关键字</button>
                        </div>
                    </div>
                </div>
                <div class="ns-card" data-card="reply-templates">
                    <div class="ns-card-header"><span class="ns-card-title"><i class="ns-dot"></i>💬 常用回复</span><span class="ns-card-toggle">−</span></div>
                    <div class="ns-card-body">
                        <div class="ns-panel">
                            <div class="ns-group">
                                <label class="ns-label" for="ns-reply-template-select">回复模板</label>
                                <select class="ns-input" id="ns-reply-template-select"></select>
                            </div>
                            <div class="ns-group">
                                <label class="ns-label" for="ns-reply-template-name">模板名称</label>
                                <input class="ns-input" type="text" id="ns-reply-template-name">
                            </div>
                            <div class="ns-group">
                                <label class="ns-label" for="ns-reply-template-text">模板内容</label>
                                <textarea class="ns-input" id="ns-reply-template-text" rows="3"></textarea>
                            </div>
                            <div class="ns-form-actions">
                                <button class="ns-btn green" type="button" id="ns-reply-template-save">保存模板</button>
                                <button class="ns-btn" type="button" id="ns-reply-template-delete">删除模板</button>
                            </div>
                            <span class="ns-form-status" role="status"></span>
                        </div>
                    </div>
                </div>
                <div class="ns-card" data-card="user-marks">
                    <div class="ns-card-header"><span class="ns-card-title"><i class="ns-dot"></i>☆ 用户标记</span><span class="ns-card-toggle">−</span></div>
                    <div class="ns-card-body">
                        <div class="ns-panel">
                            <div class="ns-group">
                                <label class="ns-label" for="ns-user-mark-select">已标记的用户</label>
                                <select class="ns-input" id="ns-user-mark-select"></select>
                            </div>
                            <div class="ns-group">
                                <label class="ns-label" for="ns-user-mark-uid">用户 UID</label>
                                <input class="ns-input" id="ns-user-mark-uid" type="text" inputmode="numeric">
                            </div>
                            <div class="ns-group">
                                <label class="ns-label" for="ns-user-mark-note">本地备注</label>
                                <textarea class="ns-input" id="ns-user-mark-note" rows="2"></textarea>
                            </div>
                            <div class="ns-group"><label><input id="ns-user-mark-friend" type="checkbox"> 标为好友</label></div>
                            <div class="ns-form-actions">
                                <button class="ns-btn green" type="button" id="ns-user-mark-save">保存标记</button>
                                <button class="ns-btn" type="button" id="ns-user-mark-current">使用当前资料的 UID</button>
                                <button class="ns-btn" type="button" id="ns-user-mark-delete">删除标记</button>
                            </div>
                            <span class="ns-form-status" role="status"></span>
                        </div>
                    </div>
                </div>
                <div class="ns-card keyword" data-card="keyword">
                    <div class="ns-card-header"><span class="ns-card-title"><i class="ns-dot"></i>🔍 关键字监控</span><span class="ns-card-toggle">−</span></div>
                    <div class="ns-card-body"><div class="ns-empty ns-loading">监控中...</div></div>
                </div>
                <div class="ns-card trade" data-card="trade">
                    <div class="ns-card-header"><span class="ns-card-title"><i class="ns-dot"></i>💰 最新交易</span><span class="ns-card-toggle">−</span></div>
                    <div class="ns-card-body"><div class="ns-empty ns-loading">加载中...</div></div>
                </div>
                <div class="ns-card lottery" data-card="lottery">
                    <div class="ns-card-header"><span class="ns-card-title"><i class="ns-dot"></i>🎁 最新抽奖</span><span class="ns-card-toggle">−</span></div>
                    <div class="ns-card-body"><div class="ns-empty ns-loading">加载中...</div></div>
                </div>
            `;

            document.body.appendChild(sidebar);

            // 主题模式下：面板条目原地打开（pushState + 合成 popstate，不刷新页面）
            sidebar.addEventListener('click', (e) => {
                if (!Theme.active) return;
                if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
                const target = e.target;
                const a = target && target.closest ? target.closest('a[href]') : null;
                if (!a) return;
                const url = a.getAttribute('href');
                if (!url) return;
                if (!Theme.navigateInPlace(url.startsWith('http') ? url : location.origin + url)) return;
                e.preventDefault();
                Visited.markAsVisited(Util.extractPostId(url) || '');
                collapse();
            });

            // 新增的设置入口默认收起，各卡片沿用独立的折叠记忆。
            const collapsedByDefault = ['settings', 'reply-templates', 'user-marks'];
            sidebar.querySelectorAll('.ns-card-header').forEach(h => {
                const card = h.closest('.ns-card'), toggle = h.querySelector('.ns-card-toggle');
                const saved = Store.getSetting('collapsedCards', {});
                const updateCollapsed = (collapsed) => {
                    card.classList.toggle('collapsed', collapsed);
                    toggle.textContent = collapsed ? '+' : '−';
                    h.setAttribute('aria-expanded', String(!collapsed));
                };
                h.setAttribute('role', 'button');
                h.tabIndex = 0;
                updateCollapsed(saved?.[card.dataset.card] ?? collapsedByDefault.includes(card.dataset.card));
                h.onclick = () => {
                    const collapsed = !card.classList.contains('collapsed');
                    updateCollapsed(collapsed);
                    Store.saveSetting('collapsedCards', { ...Store.getSetting('collapsedCards', {}), [card.dataset.card]: collapsed });
                };
                h.onkeydown = (e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    e.preventDefault();
                    h.click();
                };
            });

            // 自动翻页
            sidebar.querySelector('.ns-btn.start').onclick = e => { e.stopPropagation(); const v = +document.getElementById('ns-interval').value || 60; Store.saveSetting('autoPageInterval', v); AutoPage.startAutoPage(v); };
            sidebar.querySelector('.ns-btn.stop').onclick = e => { e.stopPropagation(); AutoPage.stopAutoPage(); };
            sidebar.querySelector('.ns-btn.next').onclick = e => { e.stopPropagation(); AutoPage.goToNextPage(); };
            document.getElementById('ns-interval').onchange = e => Store.saveSetting('autoPageInterval', +e.target.value || 60);

            // 缩放控制
            const updateZoomDisplay = (val) => { document.getElementById('ns-zoom-value').textContent = val + '%'; };
            document.getElementById('ns-zoom-down').onclick = e => { e.stopPropagation(); updateZoomDisplay(setScale(Store.getScale() - 10)); };
            document.getElementById('ns-zoom-up').onclick = e => { e.stopPropagation(); updateZoomDisplay(setScale(Store.getScale() + 10)); };
            document.getElementById('ns-zoom-reset').onclick = e => { e.stopPropagation(); updateZoomDisplay(setScale(100)); };
            document.getElementById('ns-position-reset').onclick = e => { e.stopPropagation(); resetPosition(); };
            applySidebarScale(scale);

            // 关键字保存
            document.getElementById('ns-save-kw').onclick = async e => {
                e.stopPropagation();
                const parse = s => s.split(/[,，]/).map(x => x.trim()).filter(x => x);
                Store.saveKeywords(parse(document.getElementById('ns-kw-exact').value), parse(document.getElementById('ns-kw-fuzzy').value));
                e.target.textContent = '已保存 ✓';
                const card = sidebar.querySelector('.ns-card.keyword');
                if (card) renderKeywordCard(card, await Keyword.fetchKeywordMatches());
                setTimeout(() => e.target.textContent = '保存关键字', 1500);
            };

            ReplyTemplates.installCard(sidebar.querySelector('[data-card="reply-templates"]'));
            UserMarks.installCard(sidebar.querySelector('[data-card="user-marks"]'));
            sidebarInstance = sidebar;
            return sidebar;
        };

        // 点击面板外部或按 Esc 自动收起：查看主题弹层（如他人资料页）时不再被面板遮挡
        const installOutsideClose = (btn) => {
            document.addEventListener('mousedown', (e) => {
                const sidebar = getInstance();
                if (!sidebar || sidebar.classList.contains('ns-hidden')) return;
                if (sidebar.contains(e.target) || btn.contains(e.target)) return;
                collapse();
            }, true);
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') collapse();
            });
        };

        const renderKeywordCard = (card, items) => {
            const body = card.querySelector('.ns-card-body');
            if (!items?.length) {
                const kw = Store.getKeywords(), all = [...kw.exact, ...kw.fuzzy].join(', ');
                body.innerHTML = `<div class="ns-empty">暂无匹配<br><span style="font-size:8px;color:#bbb">${Util.truncate(all, 25)}</span></div>`;
                return;
            }
            body.innerHTML = items.slice(0, 6).map(i => `
                <div class="ns-item ns-keyword-match ${i.visited?'visited':''}" data-id="${i.id}">
                    <a href="${Util.escapeHtml(i.url)}" title="${Util.escapeHtml(i.title)}">
                        <div class="ns-item-row">
                            <span class="ns-tag ${i.matchType}">${i.tag}</span>
                            <span class="ns-title">${Util.escapeHtml(i.title)}</span>
                            ${i.visited?'<span class="ns-visited-mark">[已浏览]</span>':''}
                        </div>
                    </a>
                </div>
            `).join('');
            body.querySelectorAll('.ns-item').forEach(el => el.onclick = () => { Visited.markAsVisited(el.dataset.id); el.classList.add('visited'); });
        };

        const renderItemCard = (card, items, emptyText) => {
            const body = card.querySelector('.ns-card-body');
            if (!items?.length) { body.innerHTML = `<div class="ns-empty">${emptyText}</div>`; return; }
            body.innerHTML = items.map(i => `
                <div class="ns-item ${i.visited?'visited':''}" data-id="${i.id}">
                    <a href="${Util.escapeHtml(i.url)}" title="${Util.escapeHtml(i.title)}">
                        <div class="ns-item-row">
                            <span class="ns-tag ${i.type || (i.tag === '抽奖' ? 'lottery' : i.tag?.toLowerCase() || '')}">${i.tag}</span>
                            <span class="ns-title">${Util.escapeHtml(i.title)}</span>
                            ${i.visited?'<span class="ns-visited-mark">[已浏览]</span>':''}
                        </div>
                        ${i.lotteryTime?`<div class="ns-lottery-time">⏰ ${Util.escapeHtml(i.lotteryTime)}</div>`:''}
                    </a>
                </div>
            `).join('');
            body.querySelectorAll('.ns-item').forEach(el => el.onclick = () => { Visited.markAsVisited(el.dataset.id); el.classList.add('visited'); });
        };

        const loadSidebarData = async (sidebar) => {
            const [trades, lotteries, keywords] = await Promise.all([Trade.fetchActiveTrades(), Lottery.fetchActiveLotteries(), Keyword.fetchKeywordMatches()]);
            renderKeywordCard(sidebar.querySelector('.ns-card.keyword'), keywords);
            renderItemCard(sidebar.querySelector('.ns-card.trade'), trades, '暂无交易');
            renderItemCard(sidebar.querySelector('.ns-card.lottery'), lotteries, '暂无抽奖');
        };

        return { getInstance, applySidebarScale, setScale, createToggleButton, createSidebar, installPositioning, installOutsideClose, installHoverPeek, renderKeywordCard, renderItemCard, loadSidebarData };
    })();

    // ==================== 模块：Main（初始化编排） ====================
    const init = async () => {
        console.log('[NS助手] v2.7.12' + (Theme.active ? `（已适配 ${Theme.active.name} 主题）` : ''));
        // 主题适配：检测 + 深浅色跟随监听
        Theme.watch();
        Visited.trackCurrentPost();
        Visited.markVisitedPostsOnPage();
        const observer = new MutationObserver(Visited.markVisitedPostsOnPage);
        observer.observe(document.body, { childList: true, subtree: true });
        await Checkin.doCheckin();
        WinCheck.monitorLotteryParticipation();
        setTimeout(WinCheck.checkWinStatus, 5000);
        setInterval(WinCheck.checkWinStatus, Config.WIN_CHECK_INTERVAL);
        Keyword.startKeywordMonitor();
        setTimeout(async () => {
            const toggleBtn = Sidebar.createToggleButton();
            const sidebar = Sidebar.createSidebar();
            // 恢复显示状态
            const visible = Store.getSidebarVisible();
            if (!visible) {
                sidebar.classList.add('ns-hidden');
                toggleBtn.classList.add('active');
            }
            Sidebar.installPositioning();
            Sidebar.installOutsideClose(toggleBtn);
            Sidebar.installHoverPeek();
            ReplyTemplates.installMenu();
            await Sidebar.loadSidebarData(sidebar);
            if (Config.AUTO_PAGE_ENABLED) AutoPage.startAutoPage();
        }, 500);
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
