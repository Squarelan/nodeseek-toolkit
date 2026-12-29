// ==UserScript==
// @name         NodeSeek 增强助手
// @namespace    https://github.com/weiruankeji2025/weiruan-nodeseek-Sign.in
// @version      2.11.0
// @description  NodeSeek论坛增强：自动签到 + 鸡腿统计 + 交易监控 + 抽奖追踪 + 关键字监控 + 自动翻页；模块化重构，自动适配 nodeseek-theme 主题生态（apple-ui / modern-board / tg / claude-code）
// @author       weiruankeji2025
// @match        https://www.nodeseek.com/*
// @match        https://nodeseek.com/*
// @icon         https://www.nodeseek.com/favicon.ico
// @homepageURL  https://github.com/Squarelan/nodeseek-toolkit
// @updateURL    https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-enhance-helper/nodeseek-enhance-helper.user.js
// @downloadURL  https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-enhance-helper/nodeseek-enhance-helper.user.js
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_notification
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @connect      nodeseek-signin-stats.ftmihu.workers.dev
// @grant        unsafeWindow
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
 *   SigninStats 签到鸡腿统计（按账号存储）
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

    // 原站投票子页面只负责渲染投票，避免重复签到、监控和记录历史。
    if (window.top !== window.self && (
        /^ns-toolkit-poll-\d+$/.test(window.name) ||
        window.frameElement?.classList.contains('ns-native-vote') ||
        new URLSearchParams(location.search).has('ns_poll')
    )) return;

    // ==================== 模块：Config ====================
    const Config = {
        API_URL: location.origin + "/api/attendance",
        TRADE_URL: location.origin + "/categories/trade",
        HOME_URL: location.origin + "/",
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
        KEYWORD_MONITOR_INTERVAL: 180 * 1000,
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
            { id: 'tg',           prefix: 'ns-tg',    mount: 'ns-tg-mount',    name: 'Telegram',     stateKey: 'nsTg' },
            { id: 'claude-code',  prefix: 'ns-claude-code', mount: 'ns-claude-code-mount', name: 'Claude Code', stateKey: 'nsClaudeCode' }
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

        // 主题显式设置优先，其次为原站模式，最后跟随系统。
        const isDark = () => {
            const html = document.documentElement;
            if (active && /^(light|dark)$/.test(html.getAttribute('data-ns-theme'))) return isThemeDark();
            for (const el of [document.body, html]) {
                if (!el) continue;
                if (el.classList.contains('dark-layout')) return true;
                if (el.classList.contains('light-layout')) return false;
                const mode = el.getAttribute('data-theme');
                if (mode === 'light' || mode === 'dark') return mode === 'dark';
            }
            if (html.classList.contains('dark')) return true;
            if (html.classList.contains('light')) return false;
            return !!darkQuery?.matches;
        };

        const syncDarkClass = () => {
            const html = document.documentElement;
            if (!html) return;
            html.classList.toggle('ns-helper-dark', isDark());
            if (active) html.setAttribute('data-ns-helper-theme', active.id);
            else html.removeAttribute('data-ns-helper-theme');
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
                const observer = new MutationObserver(() => { detect(); syncDarkClass(); });
                const options = { attributes: true, attributeFilter: ['class', 'data-ns-theme', 'data-theme'] };
                observer.observe(document.documentElement, options);
                observer.observe(document.body, options);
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
        .ns-sidebar, .ns-toggle-btn, :is(.ns-helper-reply-menu, .ns-ss-dialog, .ns-ss-toast) {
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
            --ns-accent-text: #ffffff;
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
            --ns-shadow-pill: 0 1px 3px rgba(0,0,0,0.1), 0 1px 2px rgba(0,0,0,0.06);
            --ns-card-radius: 12px;
            --ns-btn-radius: 8px;
            --ns-input-radius: 8px;
            --ns-pill-radius: 999px;
            --ns-btn-bg: var(--ns-elevated);
            --ns-btn-hover: var(--ns-active-bg);
            --ns-btn-border: var(--ns-border);
            --ns-btn-border-hover: var(--ns-border);
        }
        :where(html.ns-helper-dark) .ns-sidebar,
        :where(html.ns-helper-dark) .ns-toggle-btn,
        :where(html.ns-helper-dark) :is(.ns-helper-reply-menu, .ns-ss-dialog, .ns-ss-toast) {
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
            --ns-accent-text: #ffffff;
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
            --ns-shadow-pill: 0 1px 3px rgba(0,0,0,0.38);
        }
        /* ===== 主题专属风格对齐（Apple UI / Modern Board / TG） ===== */
        :where(html[data-ns-helper-theme="apple-ui"]) .ns-sidebar,
        :where(html[data-ns-helper-theme="apple-ui"]) .ns-toggle-btn,
        :where(html[data-ns-helper-theme="apple-ui"]) :is(.ns-helper-reply-menu, .ns-ss-dialog, .ns-ss-toast) {
            --ns-accent: #0071e3;
            --ns-accent-hover: #0062c4;
            --ns-accent-text: #ffffff;
            --ns-card-radius: 12px;
            --ns-btn-radius: 9999px;
            --ns-pill-radius: 9999px;
            --ns-btn-bg: rgba(118,118,128,0.11);
            --ns-btn-hover: rgba(0,0,0,0.058);
            --ns-btn-border: transparent;
            --ns-btn-border-hover: transparent;
        }
        :where(html.ns-helper-dark[data-ns-helper-theme="apple-ui"]) .ns-sidebar,
        :where(html.ns-helper-dark[data-ns-helper-theme="apple-ui"]) .ns-toggle-btn,
        :where(html.ns-helper-dark[data-ns-helper-theme="apple-ui"]) :is(.ns-helper-reply-menu, .ns-ss-dialog, .ns-ss-toast) {
            --ns-accent: #0a84ff;
            --ns-accent-hover: #3197ff;
            --ns-accent-text: #ffffff;
            --ns-btn-bg: rgba(255,255,255,0.08);
            --ns-btn-hover: rgba(255,255,255,0.14);
            --ns-btn-border: transparent;
            --ns-btn-border-hover: transparent;
        }
        :where(html[data-ns-helper-theme="modern-board"]) .ns-sidebar,
        :where(html[data-ns-helper-theme="modern-board"]) .ns-toggle-btn,
        :where(html[data-ns-helper-theme="modern-board"]) :is(.ns-helper-reply-menu, .ns-ss-dialog, .ns-ss-toast) {
            --ns-surface: #ffffff;
            --ns-elevated: #f4f5f8;
            --ns-hover: #eceef3;
            --ns-active-bg: #edf2ff;
            --ns-glass: #ffffff;
            --ns-hairline: #e3e5ec;
            --ns-border: #e3e5ec;
            --ns-card-outline: #cfd4e0;
            --ns-text: #111318;
            --ns-text-2: #4a5162;
            --ns-text-3: #80879a;
            --ns-accent: #2f5bea;
            --ns-accent-hover: #2149cf;
            --ns-accent-soft: rgba(47,91,234,0.1);
            --ns-accent-text: #ffffff;
            --ns-danger: #e5484d;
            --ns-danger-soft: rgba(229,72,77,0.11);
            --ns-card-radius: 8px;
            --ns-btn-radius: 6px;
            --ns-input-radius: 6px;
            --ns-pill-radius: 6px;
            --ns-btn-bg: #ffffff;
            --ns-btn-hover: #eceef3;
            --ns-btn-border: #e3e5ec;
            --ns-btn-border-hover: #cfd4e0;
            --ns-shadow: none;
            --ns-shadow-pill: 0 1px 2px rgba(15,18,28,0.08);
        }
        :where(html.ns-helper-dark[data-ns-helper-theme="modern-board"]) .ns-sidebar,
        :where(html.ns-helper-dark[data-ns-helper-theme="modern-board"]) .ns-toggle-btn,
        :where(html.ns-helper-dark[data-ns-helper-theme="modern-board"]) :is(.ns-helper-reply-menu, .ns-ss-dialog, .ns-ss-toast) {
            --ns-surface: #16181e;
            --ns-elevated: #1c1f26;
            --ns-hover: #21242d;
            --ns-active-bg: rgba(110,142,251,0.14);
            --ns-glass: #16181e;
            --ns-hairline: #252832;
            --ns-border: #252832;
            --ns-card-outline: #343947;
            --ns-text: #eef0f5;
            --ns-text-2: #9ba1b2;
            --ns-text-3: #646b7d;
            --ns-accent: #6e8efb;
            --ns-accent-hover: #8aa5ff;
            --ns-accent-soft: rgba(110,142,251,0.16);
            --ns-accent-text: #0b1020;
            --ns-danger: #f26468;
            --ns-danger-soft: rgba(242,100,104,0.16);
            --ns-btn-bg: #1c1f26;
            --ns-btn-hover: #21242d;
            --ns-btn-border: #252832;
            --ns-btn-border-hover: #343947;
            --ns-shadow: none;
            --ns-shadow-pill: 0 1px 2px rgba(0,0,0,0.4);
        }
        :where(html[data-ns-helper-theme="tg"]) .ns-sidebar,
        :where(html[data-ns-helper-theme="tg"]) .ns-toggle-btn,
        :where(html[data-ns-helper-theme="tg"]) :is(.ns-helper-reply-menu, .ns-ss-dialog, .ns-ss-toast) {
            --ns-surface: #ffffff;
            --ns-elevated: #f4f4f5;
            --ns-hover: #eceef1;
            --ns-active-bg: rgba(51,144,236,0.12);
            --ns-glass: rgba(255,255,255,0.96);
            --ns-hairline: #e4e6eb;
            --ns-border: #dfe1e5;
            --ns-card-outline: #d2d6dc;
            --ns-text: #000000;
            --ns-text-2: #525d69;
            --ns-text-3: #707579;
            --ns-accent: #3390ec;
            --ns-accent-hover: #257ed6;
            --ns-accent-soft: rgba(51,144,236,0.12);
            --ns-accent-text: #ffffff;
            --ns-danger: #e53935;
            --ns-danger-soft: rgba(229,57,53,0.12);
            --ns-card-radius: 10px;
            --ns-btn-radius: 8px;
            --ns-input-radius: 8px;
            --ns-pill-radius: 999px;
            --ns-btn-bg: #f4f4f5;
            --ns-btn-hover: #eceef1;
            --ns-btn-border: transparent;
            --ns-btn-border-hover: transparent;
            --ns-shadow: 0 1px 2px rgba(16,35,47,0.08);
            --ns-shadow-pill: 0 1px 2px rgba(14,22,33,0.1);
        }
        :where(html.ns-helper-dark[data-ns-helper-theme="tg"]) .ns-sidebar,
        :where(html.ns-helper-dark[data-ns-helper-theme="tg"]) .ns-toggle-btn,
        :where(html.ns-helper-dark[data-ns-helper-theme="tg"]) :is(.ns-helper-reply-menu, .ns-ss-dialog, .ns-ss-toast) {
            --ns-surface: #17212b;
            --ns-elevated: #202b36;
            --ns-hover: #24313f;
            --ns-active-bg: rgba(94,181,247,0.16);
            --ns-glass: rgba(23,33,43,0.96);
            --ns-hairline: #101921;
            --ns-border: #283645;
            --ns-card-outline: #283645;
            --ns-text: #f5f5f5;
            --ns-text-2: #a8b7c7;
            --ns-text-3: #6c7883;
            --ns-accent: #5eb5f7;
            --ns-accent-hover: #7bc3fa;
            --ns-accent-soft: rgba(94,181,247,0.15);
            --ns-accent-text: #0b1622;
            --ns-danger: #ff6b6b;
            --ns-danger-soft: rgba(255,107,107,0.16);
            --ns-btn-bg: #242f3d;
            --ns-btn-hover: #2b394a;
            --ns-btn-border: transparent;
            --ns-btn-border-hover: transparent;
            --ns-shadow: 0 2px 6px rgba(0,0,0,0.34);
            --ns-shadow-pill: 0 1px 2px rgba(0,0,0,0.45);
        }
        :where(html[data-ns-helper-theme="claude-code"]) .ns-sidebar,
        :where(html[data-ns-helper-theme="claude-code"]) .ns-toggle-btn,
        :where(html[data-ns-helper-theme="claude-code"]) :is(.ns-helper-reply-menu, .ns-ss-dialog, .ns-ss-toast) {
            --ns-surface: #ffffff;
            --ns-elevated: #f5f4ee;
            --ns-hover: rgba(20,20,19,0.045);
            --ns-active-bg: rgba(217,119,87,0.12);
            --ns-glass: rgba(250,249,245,0.95);
            --ns-hairline: rgba(31,30,29,0.085);
            --ns-border: rgba(31,30,29,0.15);
            --ns-card-outline: rgba(31,30,29,0.15);
            --ns-text: #141413;
            --ns-text-2: #525049;
            --ns-text-3: #837f76;
            --ns-accent: #d97757;
            --ns-accent-hover: #c6613f;
            --ns-accent-soft: rgba(217,119,87,0.12);
            --ns-accent-text: #ffffff;
            --ns-card-radius: 12px;
            --ns-btn-radius: 8px;
            --ns-input-radius: 8px;
            --ns-pill-radius: 999px;
            --ns-btn-bg: #f0eee6;
            --ns-btn-hover: #e7e4d8;
            --ns-btn-border: rgba(31,30,29,0.12);
            --ns-btn-border-hover: rgba(31,30,29,0.22);
        }
        :where(html.ns-helper-dark[data-ns-helper-theme="claude-code"]) .ns-sidebar,
        :where(html.ns-helper-dark[data-ns-helper-theme="claude-code"]) .ns-toggle-btn,
        :where(html.ns-helper-dark[data-ns-helper-theme="claude-code"]) :is(.ns-helper-reply-menu, .ns-ss-dialog, .ns-ss-toast) {
            --ns-surface: #2d2d2a;
            --ns-elevated: #262624;
            --ns-hover: rgba(255,255,255,0.06);
            --ns-active-bg: rgba(224,132,100,0.16);
            --ns-glass: rgba(38,38,36,0.95);
            --ns-hairline: rgba(255,255,255,0.09);
            --ns-border: rgba(255,255,255,0.14);
            --ns-card-outline: rgba(255,255,255,0.16);
            --ns-text: #f3f1ea;
            --ns-text-2: #b9b5aa;
            --ns-text-3: #8a867c;
            --ns-accent: #e08464;
            --ns-accent-hover: #ec9779;
            --ns-accent-soft: rgba(224,132,100,0.16);
            --ns-accent-text: #1b1715;
            --ns-btn-bg: #353531;
            --ns-btn-hover: #40403b;
            --ns-btn-border: rgba(255,255,255,0.12);
            --ns-btn-border-hover: rgba(255,255,255,0.2);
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
            border-radius: var(--ns-card-radius);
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
        .ns-card.signin-stats { --dot: var(--ns-amber); }
        .ns-card.signin-stats [data-summary] { font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
        .ns-card.signin-stats label:not([hidden]) { display: flex; align-items: center; gap: 4px; cursor: pointer; }
        .ns-card.signin-stats [data-open] { margin-left: auto; }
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

        .ns-history-list { max-height: 16rem; overflow: auto; margin: 8px 0; }
        .ns-history-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 2px 6px; padding: 5px 0; }
        .ns-history-row a { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ns-accent); }
        .ns-history-row small { color: var(--ns-text-2); }
        .ns-sidebar .ns-form-actions { display: flex; flex-wrap: wrap; gap: 6px; }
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
        :where(html[data-ns-helper-theme="modern-board"]) [data-ns-helper-user-label]::after { background: #edf2ff; color: #2149cf; }
        :where(html.ns-helper-dark[data-ns-helper-theme="modern-board"]) [data-ns-helper-user-label]::after { background: #1f2948; color: #b5c6ff; }
        :where(html[data-ns-helper-theme="tg"]) [data-ns-helper-user-label]::after { background: #e5f3fe; color: #1f6ec2; }
        :where(html.ns-helper-dark[data-ns-helper-theme="tg"]) [data-ns-helper-user-label]::after { background: #1c3348; color: #9ed3fb; }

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
        .ns-sidebar .ns-empty { text-align: center; padding: 14px 10px; color: var(--ns-text-3); font-size: 10px; }
        .ns-loading { color: var(--ns-accent); }

        /* ===== 面板控件 ===== */
        .ns-panel { padding: 10px 12px; }
        .ns-sidebar .ns-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; justify-content: space-between; margin-bottom: 8px; }
        .ns-sidebar .ns-auto-page-actions { display: flex; flex-wrap: wrap; gap: 6px; }
        .ns-sidebar .ns-panel .ns-row:last-child { margin-bottom: 0; }
        .ns-timer { font-size: 12px; font-weight: 600; color: var(--ns-accent); font-variant-numeric: tabular-nums; }
        .ns-sidebar .ns-btn {
            appearance: none;
            box-sizing: border-box;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            height: 28px;
            flex-shrink: 0;
            border: 1px solid var(--ns-btn-border);
            cursor: pointer;
            padding: 0 10px;
            font-size: 11px;
            line-height: 16px;
            white-space: nowrap;
            font-weight: 500;
            font-family: inherit;
            border-radius: var(--ns-btn-radius);
            color: var(--ns-text);
            background: var(--ns-btn-bg);
            box-shadow: none;
            transition: background 150ms, border-color 150ms, opacity 150ms;
        }
        .ns-sidebar .ns-btn:hover:not(:disabled) { background: var(--ns-btn-hover); border-color: var(--ns-btn-border-hover); }
        .ns-sidebar .ns-btn.green { background: var(--ns-accent); color: var(--ns-accent-text); border-color: transparent; }
        .ns-sidebar .ns-btn.red { background: var(--ns-danger); color: #fff; border-color: transparent; }
        .ns-sidebar .ns-btn.green:hover:not(:disabled) { background: var(--ns-accent-hover); border-color: transparent; }
        .ns-sidebar .ns-btn.red:hover:not(:disabled) { opacity: 0.85; background: var(--ns-danger); border-color: transparent; }
        .ns-sidebar .ns-btn:active:not(:disabled) { transform: scale(.97); }
        .ns-sidebar .ns-btn:disabled { opacity: .48; cursor: not-allowed; transform: none; }
        .ns-sidebar button:focus-visible, .ns-toggle-btn:focus-visible,
        .ns-helper-reply-menu :is(summary, button):focus-visible { outline: 2px solid var(--ns-accent); outline-offset: 2px; }
        .ns-info { font-size: 10px; color: var(--ns-text-2); }
        .ns-sidebar .ns-input {
            width: 100%;
            padding: 6px 9px;
            font-size: 11px;
            font-family: inherit;
            background: var(--ns-elevated);
            border: 1px solid var(--ns-border);
            border-radius: var(--ns-input-radius);
            box-sizing: border-box;
            margin-top: 4px;
            color: var(--ns-text);
            transition: border-color 150ms, box-shadow 150ms;
        }
        .ns-sidebar input[type="checkbox"] { accent-color: var(--ns-accent); }
        .ns-sidebar .ns-input:focus {
            outline: none;
            border-color: var(--ns-accent);
            box-shadow: 0 0 0 3px var(--ns-accent-soft);
        }
        .ns-sidebar .ns-input.small { width: 56px; text-align: center; }
        .ns-sidebar .ns-input[type="number"] { appearance: textfield; -moz-appearance: textfield; }
        .ns-sidebar .ns-input[type="number"]::-webkit-outer-spin-button,
        .ns-sidebar .ns-input[type="number"]::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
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
            background: var(--ns-btn-bg);
            color: var(--ns-text);
            border: 1px solid var(--ns-btn-border);
            border-radius: var(--ns-btn-radius);
            cursor: pointer;
            transition: background 150ms, border-color 150ms;
        }
        .ns-zoom-btn:hover { background: var(--ns-btn-hover); border-color: var(--ns-btn-border-hover); }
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
            border-radius: var(--ns-pill-radius);
            cursor: pointer;
            box-shadow: var(--ns-shadow-pill);
            transition: background 150ms, transform 150ms;
        }
        .ns-toggle-btn { touch-action: none; user-select: none; -webkit-user-select: none; }
        .ns-toggle-btn:hover { transform: translateY(-1px); }
        .ns-toggle-btn.ns-dragging { cursor: grabbing; transform: none; transition: none; }
        .ns-toggle-btn.active { background: var(--ns-accent); border-color: transparent; color: var(--ns-accent-text); }

        /* ===== 深色下的页面级标红 ===== */
        :where(html.ns-helper-dark) .post-list a.ns-visited-post,
        :where(html.ns-helper-dark) a.post-title.ns-visited-post,
        :where(html.ns-helper-dark) a.ns-visited-post { color: #ff6b6b !important; }
    `);

    // ==================== 模块：Util ====================
    const Util = (() => {
        const getToday = (now = Date.now()) => {
            const ms = now instanceof Date ? now.getTime() : Number(now);
            return new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
        };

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

        const pageConfig = root => {
            const encoded = root.querySelector('#temp-script')?.textContent.trim();
            if (!encoded) return null;
            try { return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)))); }
            catch { return null; }
        };
        return { getToday, notify, extractPostId, truncate, escapeHtml, pageConfig };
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
            // 其他标签页可能已写入新帖子，写回前读取最新记录。
            visitedCache = null;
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
        // 由通用规则着色。主题列表标题保留主题自身的已读灰色和选中态。
        let markTimeout = null;
        const markVisitedPostsOnPage = () => {
            if (markTimeout) return;
            markTimeout = setTimeout(() => {
                const visited = getVisitedPosts();
                document.querySelectorAll('a[href*="/post-"]:not(.ns-visited-post, .wb-row-title, .tg-chat-title, .ns-vote-card a)').forEach(link => {
                    const postId = Util.extractPostId(link.getAttribute('href'));
                    if (postId && visited[postId]) link.classList.add('ns-visited-post');
                });
                markTimeout = null;
            }, 100);
        };

        return { getVisitedPosts, markAsVisited, isVisited, clearVisitedCache, markVisitedPostsOnPage };
    })();

    // ==================== 模块：ReadingHistory（浏览历史） ====================
    const ReadingHistory = (() => {
        const key = 'ns_reading_history';
        const postPath = /^\/post-([1-9]\d*)(?:-([1-9]\d*))?(?:\.html)?\/?$/;
        const recent = items => items.filter(item => item && typeof item.id === 'string' && /^[1-9]\d*$/.test(item.id) &&
            Number.isFinite(item.time) && item.time >= Date.now() - 14 * 86400000)
            .sort((a, b) => b.time - a.time).slice(0, 500);
        const read = () => {
            const saved = GM_getValue(key, null);
            if (Array.isArray(saved)) return recent(saved);
            const migrated = recent(Object.entries(Visited.getVisitedPosts()).map(([id, time]) => ({ id, time, page: 1, title: '', hash: '' })));
            GM_setValue(key, migrated);
            return migrated;
        };
        const titleFor = id => {
            if (!Theme.active) {
                const title = document.querySelector('#nsk-frame h1, main h1, .post-title h1')?.textContent || document.title;
                return title.replace(/\s*[-|·]\s*NodeSeek\s*$/i, '').trim();
            }
            // 原帖链接与标题都切换完毕后，才把主题异步渲染的标题记到当前帖子。
            for (const heading of document.querySelectorAll('h1.ns-article-title, h1.tg-op-title')) {
                const link = heading.closest('.ns-sheet-panel, section')?.querySelector('a[aria-label="在新标签打开"][href]');
                if (link?.origin === location.origin && postPath.exec(link.pathname)?.[1] === id) return heading.textContent.trim();
            }
            return '';
        };
        let notify = () => {};
        const watch = () => {
            let lastRoute = '', lastTitle = '', timer = 0;
            const track = () => {
                timer = 0;
                const match = postPath.exec(location.pathname);
                if (!match) { lastRoute = ''; lastTitle = ''; return; }
                const id = match[1], page = Number(match[2] || 1);
                const hash = /^#\d+$/.test(location.hash) ? location.hash : '';
                const route = `${id}/${page}${hash}`;
                const title = titleFor(id).slice(0, 500);
                if (lastRoute === route && (!title || title === lastTitle)) return;
                const changed = lastRoute !== route;
                lastRoute = route;
                lastTitle = title;
                const entries = read();
                const old = entries.find(item => item.id === id);
                if (!changed && !old) return;
                const item = { id, page, hash, title: title || old?.title || '', time: changed ? Date.now() : old.time };
                GM_setValue(key, recent([item, ...entries.filter(entry => entry.id !== id)]));
                if (changed) Visited.markAsVisited(id);
                notify();
            };
            const schedule = () => { if (!timer) timer = window.setTimeout(track, 60); };
            new MutationObserver(records => {
                if (records.some(record => !record.target.closest?.('.ns-sidebar'))) schedule();
            }).observe(document.body, { childList: true, subtree: true, characterData: true });
            window.addEventListener('popstate', schedule);
            window.addEventListener('hashchange', schedule);
            window.navigation?.addEventListener('currententrychange', schedule);
            window.addEventListener('pageshow', schedule);
            track();
        };
        const installCard = body => {
            body.innerHTML = `<div class="ns-panel">
                <input type="search" class="ns-input" aria-label="搜索浏览历史" placeholder="搜索标题或帖子 ID">
                <div class="ns-history-list" aria-label="最近浏览"></div>
                <button type="button" class="ns-btn" data-clear-history>清空历史</button>
                <span hidden data-clear-prompt>清空全部浏览历史？ <button type="button" class="ns-btn red" data-confirm-clear>确认清空</button> <button type="button" class="ns-btn" data-cancel-clear>取消</button></span>
            </div>`;
            const search = body.querySelector('input'), list = body.querySelector('.ns-history-list');
            const clear = body.querySelector('[data-clear-history]'), prompt = body.querySelector('[data-clear-prompt]');
            const render = () => {
                const query = search.value.trim().toLowerCase();
                const all = read(), fragment = document.createDocumentFragment();
                for (const entry of all) {
                    const title = entry.title || `帖子 #${entry.id}`;
                    if (!title.toLowerCase().includes(query) && !entry.id.includes(query)) continue;
                    const row = document.createElement('div');
                    row.className = 'ns-history-row';
                    const link = document.createElement('a');
                    link.href = `/post-${entry.id}-${entry.page || 1}.html${entry.hash || ''}`;
                    link.textContent = title;
                    link.title = title;
                    const time = document.createElement('small');
                    time.textContent = `${new Date(entry.time).toLocaleDateString()} · 第 ${entry.page || 1} 页`;
                    const remove = document.createElement('button');
                    remove.type = 'button';
                    remove.className = 'ns-btn';
                    remove.dataset.removePost = entry.id;
                    remove.textContent = '删除';
                    remove.setAttribute('aria-label', `删除历史：${title}`);
                    row.append(link, remove, time);
                    fragment.append(row);
                }
                if (!fragment.childElementCount) fragment.append(query ? '没有匹配的帖子' : '暂无浏览历史');
                list.replaceChildren(fragment);
                clear.disabled = !all.length;
            };
            search.addEventListener('input', render);
            list.addEventListener('click', event => {
                const id = event.target.closest('button[data-remove-post]')?.dataset.removePost;
                if (!id) return;
                GM_setValue(key, read().filter(item => item.id !== id));
                render();
            });
            clear.onclick = () => { prompt.hidden = false; clear.hidden = true; };
            body.querySelector('[data-cancel-clear]').onclick = () => { prompt.hidden = true; clear.hidden = false; };
            body.querySelector('[data-confirm-clear]').onclick = () => {
                GM_setValue(key, []);
                prompt.hidden = true;
                clear.hidden = false;
                render();
            };
            const card = body.closest('.ns-card');
            notify = () => { if (!card.classList.contains('collapsed')) render(); };
            card.querySelector('.ns-card-header').addEventListener('click', notify);
            notify();
        };
        return { watch, installCard };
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

        const runCheckin = async () => {
            if (hasCheckedIn()) return;
            const requestDay = Util.getToday();
            const stateKey = Config.STORAGE_KEY + '_retry';
            const previous = GM_getValue(stateKey);
            const now = Date.now();
            if (previous?.day === requestDay && previous.next > now) return;
            // GM 存储供两个域名共享，页面中途关闭时占位自动过期。
            const failures = previous?.day === requestDay ? previous.failures || 0 : 0;
            GM_setValue(stateKey, { day: requestDay, failures, next: now + 60000 });
            const recordFailure = () => {
                if (Util.getToday() !== requestDay || hasCheckedIn()) return;
                const delay = Math.min(60, 2 ** failures);
                GM_setValue(stateKey, { day: requestDay, failures: failures + 1, next: Date.now() + delay * 60000 });
            };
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
                    signal: AbortSignal.timeout(20000),
                    body: `random=${Config.RANDOM_MODE}`
                });
                const data = await res.json();
                if (data.success) {
                    if (Util.getToday() === requestDay) GM_setValue(Config.STORAGE_KEY, requestDay);
                    Util.notify('签到成功', data.message || '获得鸡腿奖励！');
                    console.log('[NS助手] 签到成功:', data);
                } else if (data.message?.includes('已完成') || data.message?.includes('已签到') || data.message?.includes('already')) {
                    if (Util.getToday() === requestDay) GM_setValue(Config.STORAGE_KEY, requestDay);
                    console.log('[NS助手] 今日已签到');
                } else {
                    recordFailure();
                    console.warn('[NS助手] 签到返回:', data);
                }
            } catch (e) {
                recordFailure();
                console.error('[NS助手] 签到异常:', e);
            }
        };

        const doCheckin = () => globalThis.navigator?.locks
            ? navigator.locks.request('ns-helper-checkin', runCheckin)
            : runCheckin();

        return { hasCheckedIn, doCheckin };
    })();

    // ==================== 模块：DataSource（页面抓取） ====================
    // 数据获取基于 fetch 原始 HTML，与页面当前由原站还是主题渲染无关，
    // 因此交易/抽奖/关键字监控在任何主题下均可正常工作。
    const DataSource = (() => {
        const pages = new Map();
        const load = async (url, entry) => {
            let limited = false;
            try {
                const res = await fetch(url, { credentials: 'include', signal: AbortSignal.timeout(20000) });
                limited = res.status === 403 || res.status === 429;
                if (!res.ok) throw new Error('HTTP ' + res.status);
                const html = await res.text();
                const doc = new DOMParser().parseFromString(html, 'text/html');
                const posts = [], seen = new Set();
                doc.querySelectorAll('a[href*="/post-"]').forEach(link => {
                    const href = link.getAttribute('href');
                    const postId = Util.extractPostId(href);
                    const title = link.textContent?.trim();
                    if (!postId || !title || title.length < 3 || seen.has(postId)) return;
                    if (link.closest('.pagination')) return;
                    let target;
                    try { target = new URL(href, url); } catch { return; }
                    if (target.origin !== location.origin || !target.pathname.startsWith('/post-')) return;
                    seen.add(postId);
                    posts.push({ id: postId, title, url: target.href });
                });
                if (!posts.length) throw new Error('未找到帖子列表');
                entry.posts = posts;
                entry.at = Date.now();
                entry.failures = entry.next = 0;
            } catch {
                const minutes = limited ? 10 : 2;
                entry.next = Date.now() + Math.min(60, minutes * 2 ** entry.failures++) * 60000;
            }
            return entry.posts;
        };

        const fetchPageTitles = async (url, maxAge = 120000) => {
            if (!pages.has(url)) pages.set(url, { posts: [], at: 0, failures: 0, next: 0 });
            const entry = pages.get(url);
            if (entry.pending) return entry.pending;
            if (Date.now() < entry.next || (entry.at && Date.now() - entry.at < maxAge)) return entry.posts;
            entry.pending = load(url, entry).finally(() => { entry.pending = null; });
            return entry.pending;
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

    // 两个入口共用可视区域；比例对应扣除边距和控件实际尺寸后的可移动范围。
    const Floating = (() => {
        const gap = 8;
        const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
        const relative = p => !!p && [p.rx, p.ry].every(n => Number.isFinite(n) && n >= 0 && n <= 1);
        function viewport() {
            const v = window.visualViewport;
            const left = v?.offsetLeft || 0, top = v?.offsetTop || 0;
            const width = Math.min(document.documentElement.clientWidth, v?.width || innerWidth);
            const height = Math.min(innerHeight, v?.height || innerHeight);
            return { left, top, width, height, right: left + width, bottom: top + height };
        }
        function bounds(el, view, badge) {
            const w = el.offsetWidth, h = el.offsetHeight;
            const side = Math.max(0, ((badge?.offsetWidth || 0) - w) / 2);
            const extra = badge ? Math.max(0, badge.offsetTop + badge.offsetHeight - el.clientHeight) : 0;
            const left = view.left + gap + side, top = view.top + gap;
            const right = Math.max(left, view.right - gap - w - side);
            const bottom = Math.max(top, view.bottom - gap - h - extra);
            return { left, top, right, bottom, w, h, side, extra };
        }
        function save(b, px, py) {
            const x = clamp(px, b.left, b.right), y = clamp(py, b.top, b.bottom);
            return { x, y, rx: (x - b.left) / (b.right - b.left || 1), ry: (y - b.top) / (b.bottom - b.top || 1) };
        }
        function restore(b, pos) {
            return {
                x: Math.round(b.left + pos.rx * (b.right - b.left)),
                y: Math.round(b.top + pos.ry * (b.bottom - b.top)),
            };
        }
        function avoidButton(b, point, btn) {
            if (!btn?.offsetWidth) return point;
            const { x, y } = point;
            const left = btn.offsetLeft - gap - b.w - b.side;
            const right = btn.offsetLeft + btn.offsetWidth + gap + b.side;
            const above = btn.offsetTop - gap - b.h - b.extra;
            const below = btn.offsetTop + btn.offsetHeight + gap;
            if (x <= left || x >= right || y <= above || y >= below) return point;
            const candidates = [{ x, y: above }, { x, y: below }, { x: left, y }, { x: right, y }]
                .filter(p => p.x >= b.left && p.x <= b.right && p.y >= b.top && p.y <= b.bottom);
            const distance = p => Math.abs(p.x - x) + Math.abs(p.y - y);
            return candidates.sort((a, b) => distance(a) - distance(b))[0] || point;
        }
        return { viewport, bounds, save, restore, relative, avoidButton };
    })();

    /*
     * NodeSeek 签到鸡腿统计助手 1.4.1 · Copyright (c) ftmihu · MIT
     * https://greasyfork.org/zh-CN/scripts/610711
     * Toolkit adaptation: sidebar entry, per-account opt-in, theme and sync integration.
     * Permission is hereby granted, free of charge, to any person obtaining a copy
     * of this software and associated documentation files (the "Software"), to deal
     * in the Software without restriction, including without limitation the rights
     * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
     * copies of the Software, and to permit persons to whom the Software is
     * furnished to do so, subject to the following conditions:
     *
     * The above copyright notice and this permission notice shall be included in all
     * copies or substantial portions of the Software.
     *
     * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
     * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
     * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
     * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
     * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
     * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
     * SOFTWARE.
     */
    const SigninStats = (() => {
        const site = { code: 'ns', name: 'NodeSeek' };
        const CROWD_HOST = 'nodeseek-signin-stats.ftmihu.workers.dev';
        const MAX_LEDGER_PAGES = 100;
        const PAGE_SIZE = 20;
        const PAGE_DELAY_MS = 250;
        const INCREMENTAL_COOLDOWN_MS = 30 * 60 * 1000;
        const DEFAULT_FLOAT_POS = { right: 18, bottom: 180 };

        // ===== Pure helpers (syntax- & unit-testable) =====
        const COPY_STYLES = [
            { key: 'A', name: '方案 A · 直白账单式', desc: '数字与结论分行对照，不套括号' },
            { key: 'B', name: '方案 B · 大白话极简式', desc: '去掉重复算式，只留顺口结论' },
            { key: 'C', name: '方案 C · 欧非调侃式（默认）', desc: '带欧非手气反馈，轻松直观' },
            { key: 'D', name: '方案 D · 紧凑盈亏条式', desc: '短标签面板风格，字数最少' },
            { key: 'CUSTOM', name: '✍️ 自定义语句（支持 18 种变量）', desc: '自由编写摘要与盈亏提示词，点击变量即插' }
        ];

        const TEMPLATE_VARS = [
            { token: '{today}', label: '今日鸡腿', desc: '今日签到获得的鸡腿数（未签为 0）' },
            { token: '{todayDiff}', label: '今日盈亏', desc: '今日相比 5 鸡腿的带符号差值（如 +2 / -1 / 0）' },
            { token: '{days}', label: '累计天数', desc: '已记录的累计签到总天数' },
            { token: '{actual}', label: '随机实得', desc: '随机签到累计实得总鸡腿' },
            { token: '{fixed}', label: '固定保底', desc: '全程选固定 5 鸡腿应得总数（天数×5）' },
            { token: '{absDiff}', label: '差值绝对值', desc: '实得与固定保底相差的鸡腿数（正数，适合填在“多拿/少拿 X 个”中）' },
            { token: '{signedDiff}', label: '带符号总差值', desc: '实得减固定保底，带正负号（如 +26 / -15 / 0）' },
            { token: '{diff}', label: '原始差值', desc: '实得减固定保底的数值（如 26 / -15 / 0）' },
            { token: '{avg}', label: '日均鸡腿', desc: '平均每天签到获得的鸡腿数（两位小数）' },
            { token: '{lucky}', label: '欧皇天数', desc: '单日获得 > 5 鸡腿的天数' },
            { token: '{equal}', label: '持平天数', desc: '单日获得 = 5 鸡腿的天数' },
            { token: '{unlucky}', label: '非酋天数', desc: '单日获得 < 5 鸡腿的天数' },
            { token: '{winRate}', label: '不亏率', desc: '获得 >= 5 鸡腿天数占比（如 62.5%）' },
            { token: '{max}', label: '历史最高', desc: '单日最高签到鸡腿数' },
            { token: '{min}', label: '历史最低', desc: '单日最低签到鸡腿数' },
            { token: '{earliest}', label: '起始日期', desc: '本地记录最早一天的日期' },
            { token: '{latest}', label: '最近日期', desc: '本地记录最近一天的日期' },
            { token: '{site}', label: '站点名称', desc: '当前站点名（NodeSeek 或 DeepFlood）' }
        ];

        const DEFAULT_CUSTOM_TPL = {
            summarySigned: '今日手气 +{today} 🍗（今日 {todayDiff}）｜{days} 天实得 {actual} 🍗（日均 {avg}，不亏率 {winRate}）',
            summaryUnsigned: '累计 {days} 天实得 {actual} 🍗（日均 {avg}，不亏率 {winRate}，今日暂未入账）',
            conclusionWin: '幸亏没选固定 5 鸡腿（{fixed} 🍗），不然要少拿 {absDiff} 个鸡腿！（净赚 {signedDiff} 🍗，单日最高 {max} 🍗）',
            conclusionLose: '大意了！要是当初一直选固定 5 鸡腿（{fixed} 🍗），本来能多拿 {absDiff} 个鸡腿…（目前 {signedDiff} 🍗）',
            conclusionTie: '不欧不非刚刚好：累计 {actual} 🍗，和一直选固定 5 鸡腿（{fixed} 🍗）分毫不差！'
        };

        const CUSTOM_TPL_FIELDS = [
            { key: 'summarySigned', label: '顶部摘要（今日已签）' },
            { key: 'summaryUnsigned', label: '顶部摘要（今日未签）' },
            { key: 'conclusionWin', label: '对比结论（随机赚了：实得 > 固定5）' },
            { key: 'conclusionLose', label: '对比结论（随机亏了：实得 < 固定5）' },
            { key: 'conclusionTie', label: '对比结论（刚好持平：实得 = 固定5）' }
        ];

        function escapeHtml(str) {
            return String(str ?? '').replace(/[&<>"']/g, c => ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;'
            }[c]));
        }

        function toBeijingParts(input) {
            if (input == null || input === '') return null;
            const d = input instanceof Date ? input : new Date(input);
            if (!Number.isFinite(d.getTime())) return null;
            const bj = new Date(d.getTime() + 8 * 3600 * 1000);
            const y = bj.getUTCFullYear();
            const m = String(bj.getUTCMonth() + 1).padStart(2, '0');
            const day = String(bj.getUTCDate()).padStart(2, '0');
            const hh = String(bj.getUTCHours()).padStart(2, '0');
            const mm = String(bj.getUTCMinutes()).padStart(2, '0');
            const ss = String(bj.getUTCSeconds()).padStart(2, '0');
            return {
                day: `${y}-${m}-${day}`,
                time: `${y}-${m}-${day} ${hh}:${mm}:${ss}`,
                ts: d.getTime()
            };
        }

        function getBeijingToday() {
            return toBeijingParts(Date.now()).day;
        }

        function parseCreditRow(row) {
            let delta, balance, reason, rawTime;
            if (Array.isArray(row)) {
                if (row.length < 4) return null;
                delta = Number(row[0]);
                balance = Number(row[1]);
                reason = row[2];
                rawTime = row[row.length - 1];
            } else if (row && typeof row === 'object') {
                delta = Number(row.amount ?? row.change ?? row.delta ?? row.coin ?? row.gain);
                balance = Number(row.balance ?? row.total ?? row.current ?? NaN);
                reason = row.reason ?? row.description ?? row.desc ?? row.type ?? '';
                rawTime = row.created_at ?? row.createdAt ?? row.time ?? row.date;
            } else {
                return null;
            }

            if (!Number.isFinite(delta) || delta <= 0) return null;
            if (typeof reason !== 'string') return null;
            const cleanReason = reason.trim();
            if (!/签到/.test(cleanReason) || /扣|罚|退回|取消/.test(cleanReason)) return null;

            const bj = toBeijingParts(rawTime);
            if (!bj) return null;

            return {
                day: bj.day,
                gain: delta,
                balance: Number.isFinite(balance) ? balance : null,
                reason: cleanReason,
                time: bj.time,
                ts: bj.ts
            };
        }

        // 连续 8 次都是 5 才推断为固定领取；用户可在历史明细里覆盖推断。
        function detectFixedFiveDays(records) {
            const list = Object.values(records).sort((a, b) => a.day.localeCompare(b.day));
            const fixed = new Set();
            for (let i = 0; i < list.length;) {
                if (list[i].gain !== 5) { i++; continue; }
                let end = i + 1;
                while (end < list.length && list[end].gain === 5) end++;
                for (let k = i; k < end; k++) {
                    const row = list[k];
                    if (row.manualFixed ?? (end - i >= 8)) fixed.add(row.day);
                }
                i = end;
            }
            return fixed;
        }

        function computeFunStats(records, fixed = detectFixedFiveDays(records)) {
            const list = Object.values(records).sort((a, b) => a.day.localeCompare(b.day));
            const random = list.filter(r => !fixed.has(r.day));
            const mean = rows => rows.length ? rows.reduce((sum, r) => sum + r.gain, 0) / rows.length : null;
            const histogram = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [i === 10 ? '11+' : i + 1, 0]));
            const weekdays = Array.from({ length: 7 }, () => []);
            const hours = Array(24).fill(0);
            let streak = 0, longest = 0, lastDay = 0, wins = 0, longestWins = 0;
            for (const row of list) {
                const day = Date.parse(row.day);
                streak = day - lastDay === 86400000 ? streak + 1 : 1;
                lastDay = day;
                longest = Math.max(longest, streak);
                const hour = /\s([01]\d|2[0-3]):/.exec(row.time);
                if (hour) hours[Number(hour[1])]++;
                if (fixed.has(row.day)) continue;
                histogram[row.gain > 10 ? '11+' : row.gain]++;
                weekdays[new Date(day).getUTCDay()].push(row);
                wins = row.gain > 5 ? wins + 1 : 0;
                longestWins = Math.max(longestWins, wins);
            }
            const gap = Date.parse(getBeijingToday()) - lastDay;
            const best = weekdays.map((rows, index) => ({ index, average: mean(rows), count: rows.length }))
                .filter(w => w.count >= 2).sort((a, b) => b.average - a.average)[0];
            return {
                randomDays: random.length, fixedDays: fixed.size, randomMean: mean(random),
                last7: mean(random.slice(-7)), recent: list.slice(-14), histogram,
                longest, streak: gap === 0 || gap === 86400000 ? streak : 0, longestWins,
                best, peakHour: hours.some(Boolean) ? hours.indexOf(Math.max(...hours)) : null
            };
        }

        function computeStats(records) {
            const list = Object.values(records || {}).sort((a, b) => (b.ts - a.ts) || b.day.localeCompare(a.day));
            const days = list.length;
            let actualTotal = 0;
            let luckyDays = 0;
            let equalDays = 0;
            let unluckyDays = 0;
            let best = null;
            let worst = null;

            for (const r of list) {
                actualTotal += r.gain;
                if (r.gain > 5) luckyDays++;
                else if (r.gain === 5) equalDays++;
                else unluckyDays++;
                if (!best || r.gain > best.gain) best = r;
                if (!worst || r.gain < worst.gain) worst = r;
            }

            const fixedTotal = days * 5;
            const diff = actualTotal - fixedTotal;
            const avg = days ? (actualTotal / days).toFixed(2) : '0.00';
            const winRate = days ? `${(((luckyDays + equalDays) / days) * 100).toFixed(1)}%` : '0.0%';
            const maxGain = best ? best.gain : 0;
            const minGain = worst ? worst.gain : 0;
            const earliestDay = days ? list[list.length - 1].day : '';
            const latestDay = days ? list[0].day : '';

            return {
                list,
                days,
                actualTotal,
                fixedTotal,
                diff,
                avg,
                luckyDays,
                equalDays,
                unluckyDays,
                winRate,
                maxGain,
                minGain,
                best,
                worst,
                earliestDay,
                latestDay
            };
        }

        function buildVarMap(stats, todayRec, siteName = 'NodeSeek') {
            const todayGain = todayRec ? Number(todayRec.gain) || 0 : 0;
            const todayRawDiff = todayRec ? todayGain - 5 : 0;
            const todayDiff = todayRec
                ? (todayRawDiff > 0 ? `+${todayRawDiff}` : String(todayRawDiff))
                : '0';
            const diff = Number(stats?.diff) || 0;
            const signedDiff = diff > 0 ? `+${diff}` : String(diff);

            return {
                today: String(todayGain),
                todayDiff,
                days: String(stats?.days || 0),
                actual: String(stats?.actualTotal || 0),
                fixed: String(stats?.fixedTotal || 0),
                absDiff: String(Math.abs(diff)),
                signedDiff,
                diff: String(diff),
                avg: String(stats?.avg || '0.00'),
                lucky: String(stats?.luckyDays || 0),
                equal: String(stats?.equalDays || 0),
                unlucky: String(stats?.unluckyDays || 0),
                winRate: String(stats?.winRate || '0.0%'),
                max: String(stats?.maxGain || 0),
                min: String(stats?.minGain || 0),
                earliest: String(stats?.earliestDay || '-'),
                latest: String(stats?.latestDay || '-'),
                site: String(siteName || 'NodeSeek')
            };
        }

        function renderTemplate(tplStr, varMap) {
            return String(tplStr ?? '').replace(/\{([a-zA-Z]+)\}/g, (match, name) => (
                Object.prototype.hasOwnProperty.call(varMap, name) ? varMap[name] : match
            ));
        }

        function formatCopy(styleKey, stats, todayRec, customTemplates = DEFAULT_CUSTOM_TPL, siteName = (typeof site !== 'undefined' ? site.name : 'NodeSeek')) {
            const key = ['A', 'B', 'C', 'D', 'CUSTOM'].includes(styleKey) ? styleKey : 'C';
            if (!stats || !stats.days) {
                return {
                    summaryHtml: '暂未检测到签到流水记录',
                    conclusionText: '请点击「重新全量同步账簿」拉取历史签到数据。'
                };
            }

            const { days, actualTotal, fixedTotal, diff, avg } = stats;
            const absDiff = Math.abs(diff);

            if (key === 'CUSTOM') {
                const tpl = { ...DEFAULT_CUSTOM_TPL, ...(customTemplates || {}) };
                const varMap = buildVarMap(stats, todayRec, siteName);
                const sumTpl = todayRec
                    ? (tpl.summarySigned || DEFAULT_CUSTOM_TPL.summarySigned)
                    : (tpl.summaryUnsigned || DEFAULT_CUSTOM_TPL.summaryUnsigned);
                const conTpl = diff > 0
                    ? (tpl.conclusionWin || DEFAULT_CUSTOM_TPL.conclusionWin)
                    : diff < 0
                        ? (tpl.conclusionLose || DEFAULT_CUSTOM_TPL.conclusionLose)
                        : (tpl.conclusionTie || DEFAULT_CUSTOM_TPL.conclusionTie);
                return {
                    summaryHtml: escapeHtml(renderTemplate(sumTpl, varMap)),
                    conclusionText: renderTemplate(conTpl, varMap)
                };
            }

            if (key === 'A') {
                const summaryHtml = todayRec
                    ? `今日签到：<b>+${todayRec.gain} 🍗</b>（累计 ${days} 天）<div class="ns-ss-subline">随机实得 <b>${actualTotal} 🍗</b> ｜ 固定保底 <b>${fixedTotal} 🍗</b></div>`
                    : `累计统计 <b>${days} 天</b>（今日暂未入账）<div class="ns-ss-subline">随机实得 <b>${actualTotal} 🍗</b> ｜ 固定保底 <b>${fixedTotal} 🍗</b></div>`;
                const conclusionText = diff > 0
                    ? `换成一直选固定 5 鸡腿，会少拿 ${diff} 个鸡腿`
                    : diff < 0
                        ? `换成一直选固定 5 鸡腿，能多拿 ${absDiff} 个鸡腿`
                        : '换成一直选固定 5 鸡腿，和现在一模一样（不赚不亏）';
                return { summaryHtml, conclusionText };
            }

            if (key === 'B') {
                const summaryHtml = todayRec
                    ? `今日签到 <b>+${todayRec.gain} 🍗</b> · ${days} 天共拿 <b>${actualTotal} 🍗</b>`
                    : `${days} 天共拿 <b>${actualTotal} 🍗</b>（今日暂未入账）`;
                const conclusionText = diff > 0
                    ? `要是当初一直选固定 5 鸡腿，到现在会少拿 ${diff} 个鸡腿。`
                    : diff < 0
                        ? `要是当初一直选固定 5 鸡腿，到现在能多拿 ${absDiff} 个鸡腿。`
                        : '要是当初一直选固定 5 鸡腿，到现在拿的鸡腿数刚好一样。';
                return { summaryHtml, conclusionText };
            }

            if (key === 'D') {
                const summaryHtml = todayRec
                    ? `今日 <b>+${todayRec.gain} 🍗</b> ｜ ${days} 天实得 <b>${actualTotal} 🍗</b>（日均 ${avg}）`
                    : `${days} 天实得 <b>${actualTotal} 🍗</b>（日均 ${avg} · 今日未入账）`;
                const conclusionText = diff > 0
                    ? `对比固定 5 鸡腿（${fixedTotal} 🍗）：选固定会少 ${diff} 🍗`
                    : diff < 0
                        ? `对比固定 5 鸡腿（${fixedTotal} 🍗）：选固定能多 ${absDiff} 🍗`
                        : `对比固定 5 鸡腿（${fixedTotal} 🍗）：刚好持平 0 🍗`;
                return { summaryHtml, conclusionText };
            }

            // Default: Style C (欧非调侃式)
            const summaryHtml = todayRec
                ? `今日手气 <b>+${todayRec.gain} 🍗</b>（${days} 天共 <b>${actualTotal} 🍗</b>，日均 ${avg}）`
                : `${days} 天共 <b>${actualTotal} 🍗</b>（日均 ${avg}，今日暂未入账）`;
            const conclusionText = diff > 0
                ? `幸亏没选固定 5 鸡腿，不然到现在要少拿 ${diff} 个鸡腿！`
                : diff < 0
                    ? `非酋落泪：要是老老实实选固定 5 鸡腿，本来能多拿 ${absDiff} 个鸡腿…`
                    : '不欧不非刚刚好：和一直选固定 5 鸡腿一毛一样！';
            return { summaryHtml, conclusionText };
        }
        // ===== End pure helpers =====


        function accountId(config) {
            const id = config?.user?.member_id;
            return /^[1-9]\d*$/.test(String(id)) && Number.isSafeInteger(Number(id)) ? String(id) : '';
        }

        function nativeAccount(doc) {
            const link = doc.querySelector('#nsk-left-panel-container a[href*="/space/"]');
            return link?.getAttribute('href')?.match(/\/space\/([1-9]\d*)(?=[/?#]|$)/)?.[1] || '';
        }

        // 油猴的 window 与页面隔离。只读取账号 ID，不向页面暴露 GM 存储。
        function resolveUserId() {
            try {
                const id = typeof unsafeWindow !== 'undefined' && accountId(unsafeWindow.__config__);
                if (id) return id;
            } catch { /* 部分脚本管理器禁止访问页面对象 */ }
            const id = accountId(window.__config__) || accountId(Util.pageConfig(document));
            if (id) return id;
            // 只看个人菜单，帖子、评论和资料卡中的头像属于其他用户。
            const avatar = document.querySelector([
                '#ns-apple-root .ns-avatar-btn > img.ns-avatar',
                '#ns-board-root .wb-user-trigger > img.wb-user-avatar',
                '#ns-board-root .wb-tier3-user > img',
                '#ns-tg-root .tg-drawer-avatar-btn > img.tg-drawer-avatar',
                '#ns-tg-root .tg-tier3-user > img',
                '#ns-claude-code-root .ns-claude-code-user-chip > img.ns-claude-code-avatar',
            ].join(','));
            return avatar?.getAttribute('src')?.match(/\/avatar\/([1-9]\d*)\.png(?:[?#]|$)/)?.[1] || nativeAccount(document);
        }

        async function fetchAccountId() {
            const response = await fetch('/', { credentials: 'same-origin', cache: 'no-store' });
            if (!response.ok) throw new Error(`读取账号失败（HTTP ${response.status}），请重试`);
            const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
            const cfg = Util.pageConfig(doc);
            const id = accountId(cfg) || nativeAccount(doc);
            if (!id) throw new Error(cfg?.user === null ? '请登录 NodeSeek 后重试' : '未找到账号信息，请打开论坛首页后重试');
            return id;
        }

        const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
        let uid, STORAGE_KEY, card, state, syncPromise, stylesReady;
        // 首页回退只在本轮操作内有效，下一次同步重新确认账号。
        let remoteOnly = false;
        function verifyAccount() {
            const current = resolveUserId();
            if (current ? current !== uid : !remoteOnly) throw new Error('账号已变化，请刷新页面');
        }

        function updateCard() {
            const stats = computeStats(state.records);
            const today = state.records[getBeijingToday()];
            const diff = stats.diff > 0 ? `+${stats.diff}` : String(stats.diff);
            card.querySelector('[data-summary]').textContent = stats.days
                ? `今日${today ? ' +' + today.gain : '未入账'} · ${stats.days} 天共 ${stats.actualTotal} 🍗 · 比固定 ${diff}`
                : '暂无签到记录';
            card.querySelector('[data-open]').textContent = '统计与设置';
        }

        function sanitizeCustomTemplates(rawTpl) {
            const out = { ...DEFAULT_CUSTOM_TPL };
            if (rawTpl && typeof rawTpl === 'object') {
                for (const f of CUSTOM_TPL_FIELDS) {
                    if (typeof rawTpl[f.key] === 'string') out[f.key] = rawTpl[f.key];
                }
            }
            return out;
        }

        function loadState() {
            const raw = GM_getValue(STORAGE_KEY, null);
            const fp = raw?.floatPos;
            return {
                initialSyncDone: Boolean(raw?.initialSyncDone),
                lastSyncAt: Number(raw?.lastSyncAt) || 0,
                lastToastDay: typeof raw?.lastToastDay === 'string' ? raw.lastToastDay : '',
                dailyToastEnabled: raw?.dailyToastEnabled !== false,
                copyStyle: ['A', 'B', 'C', 'D', 'CUSTOM'].includes(raw?.copyStyle) ? raw.copyStyle : 'C',
                customTemplates: sanitizeCustomTemplates(raw?.customTemplates),
                floatBallEnabled: raw?.floatBallEnabled === true,
                headerBtnEnabled: raw?.headerBtnEnabled === true,
                floatPos: Floating.relative(fp) ? fp :
                    fp && Number.isFinite(fp.right) && Number.isFinite(fp.bottom) ? { right: fp.right, bottom: fp.bottom } : null,
                records: (raw?.records && typeof raw.records === 'object') ? raw.records : {}
            };
        }

        function saveState(nextState) {
            GM_setValue(STORAGE_KEY, nextState);
        }



        function mergeRecord(records, item) {
            const existing = records[item.day];
            if (!existing || item.ts >= existing.ts) {
                if (item.gain === 5 && item.manualFixed == null && typeof existing?.manualFixed === 'boolean') {
                    item.manualFixed = existing.manualFixed;
                }
                const changed = !existing || existing.gain !== item.gain || existing.ts !== item.ts ||
                    existing.manualFixed !== item.manualFixed;
                records[item.day] = item;
                return { added: !existing, changed };
            }
            return { added: false, changed: false };
        }

        async function fetchCreditPage(page) {
            verifyAccount();
            const res = await fetch(`/api/account/credit/page-${page}`, {
                method: 'GET',
                credentials: 'include'
            });
            if (!res.ok) throw new Error(`账簿接口返回 HTTP ${res.status}`);
            const json = await res.json();
            if (!json || json.success === false || !Array.isArray(json.data)) {
                throw new Error(json?.message || '获取鸡腿账簿失败');
            }
            return {
                total: Number(json.total) || 0,
                rows: Array.isArray(json.data) ? json.data : []
            };
        }

        function injectStyles() {
            if (stylesReady) return;
            stylesReady = true;
            const css = `
    #ns-signin-stats-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:30px;padding:0 9px;margin:0 6px;border-radius:999px;border:1px solid rgba(15,23,42,.12);background:rgba(255,255,255,.78);color:#1e293b;font-size:12px;font-weight:600;cursor:pointer;vertical-align:middle;transition:transform .15s,background .15s,border-color .15s;line-height:1}
    #ns-signin-stats-btn:hover{transform:translateY(-1px);background:#fff;border-color:rgba(245,158,11,.55)}
    html.ns-helper-dark #ns-signin-stats-btn{background:rgba(38,44,54,.88);color:#e2e8f0;border-color:rgba(255,255,255,.14)}
    html.ns-helper-dark #ns-signin-stats-btn:hover{background:#334155;border-color:rgba(251,191,36,.6)}

    #ns-signin-float-ball{position:fixed;z-index:2147482900;width:50px;height:50px;border-radius:999px;display:flex;align-items:center;justify-content:center;cursor:grab;user-select:none;-webkit-user-select:none;touch-action:none;background:linear-gradient(145deg,rgba(255,251,235,.96),rgba(254,243,199,.92));border:1.5px solid rgba(245,158,11,.52);box-shadow:0 10px 26px -6px rgba(217,119,6,.38),0 2px 8px rgba(15,23,42,.12);transition:transform .16s ease,box-shadow .16s ease}
    #ns-signin-float-ball:hover{box-shadow:0 14px 30px -6px rgba(217,119,6,.48),0 4px 12px rgba(15,23,42,.16)}
    #ns-signin-float-ball.is-dragging{cursor:grabbing;transition:none;transform:none}
    html.ns-helper-dark #ns-signin-float-ball{background:linear-gradient(145deg,rgba(46,38,24,.95),rgba(30,36,46,.95));border-color:rgba(251,191,36,.5);box-shadow:0 12px 28px -6px rgba(0,0,0,.62),0 0 0 1px rgba(251,191,36,.18)}
    .ns-ss-fab-icon{font-size:25px;line-height:1;pointer-events:none;filter:drop-shadow(0 2px 3px rgba(0,0,0,.15))}
    .ns-ss-fab-badge{position:absolute;bottom:-6px;left:50%;transform:translateX(-50%);padding:1px 6px;border-radius:999px;font-size:10.5px;font-weight:700;line-height:1.25;white-space:nowrap;pointer-events:none;background:#475569;color:#fff;border:1.5px solid #fff;box-shadow:0 2px 6px rgba(15,23,42,.22)}
    .ns-ss-fab-badge.is-win{background:#10b981}
    .ns-ss-fab-badge.is-lose{background:#ef4444}
    html.ns-helper-dark .ns-ss-fab-badge{border-color:#1e242e}

    .ns-ss-toast,dialog.ns-ss-dialog{box-sizing:border-box;font-family:var(--ns-font);color-scheme:light}
    html.ns-helper-dark :is(.ns-ss-toast,dialog.ns-ss-dialog){color-scheme:dark}
    .ns-ss-toast-hd,.ns-ss-dlg-hd{cursor:grab;touch-action:none;user-select:none}
    .ns-ss-toast-hd:active,.ns-ss-dlg-hd:active{cursor:grabbing}
    .ns-ss-toast-hd::before,.ns-ss-dlg-hd::before{content:"⠿";color:var(--ns-text-2);font-size:16px}
    .ns-ss-toast-hd span,.ns-ss-dlg-hd span{flex:1}
    .ns-ss-dlg-hd{gap:8px}
    .ns-ss-toast{position:fixed;top:12px;right:12px;z-index:2147483000;width:min(392px,calc(100vw - 24px));padding:14px 16px;border-radius:14px;background:var(--ns-surface);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);color:var(--ns-text);border:1px solid var(--ns-border);box-shadow:0 16px 40px -12px rgba(15,23,42,.28);font-size:13px;line-height:1.55;animation:ns-ss-in .18s ease-out;max-height:calc(100dvh - 24px);overflow:auto;overflow-wrap:anywhere}
    @keyframes ns-ss-in{from{opacity:0}to{opacity:1}}
    .ns-ss-toast-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;font-weight:700;font-size:14px}
    .ns-ss-toast-close{border:0;background:transparent;color:inherit;opacity:.6;font-size:18px;line-height:1;cursor:pointer;padding:0 4px}
    .ns-ss-toast-close:hover{opacity:1}
    .ns-ss-summary{white-space:pre-line}
    .ns-ss-subline{margin-top:2px;font-size:12.5px;opacity:.88}
    .ns-ss-toast-diff{margin:8px 0;padding:9px 11px;border-radius:10px;font-weight:600;white-space:pre-line;background:rgba(245,158,11,.12);color:#92400e}
    .ns-ss-toast-diff.is-win{background:rgba(16,185,129,.12);color:#065f46}
    .ns-ss-toast-diff.is-lose{background:rgba(239,68,68,.12);color:#991b1b}
    html.ns-helper-dark .ns-ss-toast-diff{background:rgba(245,158,11,.18);color:#fde68a}
    html.ns-helper-dark .ns-ss-toast-diff.is-win{background:rgba(16,185,129,.18);color:#6ee7b7}
    html.ns-helper-dark .ns-ss-toast-diff.is-lose{background:rgba(239,68,68,.2);color:#fca5a5}
    .ns-ss-toast-ft{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;font-size:12px;color:var(--ns-text-2)}

    .ns-ss-btn{border:1px solid var(--ns-border);background:var(--ns-elevated);color:var(--ns-text);border-radius:8px;padding:5px 10px;font-size:12px;font-weight:600;cursor:pointer}
    .ns-ss-btn:hover{background:var(--ns-active-bg)}
    .ns-ss-btn.primary{background:var(--ns-accent);border-color:var(--ns-accent);color:var(--ns-accent-text)}
    .ns-ss-btn.primary:hover{background:var(--ns-accent-hover)}

    dialog.ns-ss-dialog{position:fixed;margin:auto;padding:0;border:1px solid var(--ns-border);border-radius:16px;width:min(780px,calc(100vw - 24px));max-height:90dvh;background:var(--ns-surface);color:var(--ns-text);box-shadow:0 24px 60px rgba(15,23,42,.3);overflow:hidden;display:flex;flex-direction:column}
    dialog.ns-ss-dialog::backdrop{background:rgba(15,23,42,.5);backdrop-filter:blur(3px)}
    .ns-ss-dlg-hd{display:flex;align-items:center;justify-content:space-between;padding:13px 18px;border-bottom:1px solid var(--ns-border);font-weight:700;font-size:15.5px}
    .ns-ss-tabs{display:flex;gap:8px;padding:10px 18px 0;border-bottom:1px solid var(--ns-border);background:var(--ns-elevated)}
    .ns-ss-tab{border:0;border-bottom:2px solid transparent;background:transparent;color:var(--ns-text-2);padding:7px 10px 9px;font-size:13px;font-weight:600;cursor:pointer;margin-bottom:-1px}
    .ns-ss-tab:hover{color:var(--ns-text)}
    .ns-ss-tab.is-active{color:var(--ns-accent);border-bottom-color:var(--ns-accent)}

    .ns-ss-dlg-body{padding:16px 18px;overflow:auto;display:flex;flex-direction:column;gap:14px}
    .ns-ss-preview{padding:12px 14px;border-radius:12px;background:var(--ns-elevated);border:1px solid var(--ns-border);font-size:13px;line-height:1.55}
    .ns-ss-preview-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;font-size:12px;color:var(--ns-text-2)}
    .ns-ss-sim-group{display:inline-flex;flex-wrap:wrap;gap:4px}
    .ns-ss-sim-btn{border:1px solid var(--ns-border);background:var(--ns-surface);color:var(--ns-text-2);border-radius:999px;padding:2px 9px;font-size:11px;font-weight:600;cursor:pointer}
    .ns-ss-sim-btn.is-active{background:var(--ns-accent);border-color:var(--ns-accent);color:var(--ns-accent-text)}
    .ns-ss-pills{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
    .ns-ss-pill{padding:3px 9px;border-radius:999px;font-size:11.5px;background:var(--ns-active-bg);color:var(--ns-text);font-weight:600}

    .ns-ss-sec-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;font-size:13px;font-weight:700}
    .ns-ss-style-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
    @media (max-width:560px){.ns-ss-style-grid{grid-template-columns:1fr}}
    .ns-ss-style-card{display:flex;flex-direction:column;gap:3px;text-align:left;padding:10px 12px;border-radius:11px;border:1.5px solid var(--ns-border);background:var(--ns-surface);color:inherit;cursor:pointer;transition:border-color .15s,background .15s}
    .ns-ss-style-card.is-full{grid-column:1 / -1}
    .ns-ss-style-card:hover{border-color:var(--ns-accent-soft);background:var(--ns-elevated)}
    .ns-ss-style-card.is-active{border-color:var(--ns-accent);background:var(--ns-accent-soft)}
    .ns-ss-style-card small{font-size:11.5px;color:var(--ns-text-2);line-height:1.4}

    .ns-ss-custom-box{padding:12px 14px;border-radius:12px;background:var(--ns-elevated);border:1px solid var(--ns-accent-soft);display:flex;flex-direction:column;gap:10px}
    .ns-ss-var-chips{display:flex;flex-wrap:wrap;gap:5px}
    .ns-ss-var-chip{display:inline-flex;align-items:center;gap:4px;padding:3px 7px;border-radius:7px;border:1px solid var(--ns-border);background:var(--ns-surface);color:var(--ns-text);font-size:11px;cursor:pointer}
    .ns-ss-var-chip:hover{border-color:var(--ns-accent);background:var(--ns-accent-soft)}
    .ns-ss-var-chip code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;color:var(--ns-accent-hover);font-weight:600}
    .ns-ss-tpl-field{display:flex;flex-direction:column;gap:4px}
    .ns-ss-tpl-field label{font-size:12px;font-weight:600;color:var(--ns-text)}
    .ns-ss-tpl-field textarea{width:100%;box-sizing:border-box;padding:7px 9px;border-radius:8px;border:1px solid var(--ns-border);background:var(--ns-surface);color:var(--ns-text);font:inherit;font-size:12.5px;line-height:1.45;resize:vertical}
    .ns-ss-tpl-field textarea:focus{outline:none;border-color:var(--ns-accent);box-shadow:0 0 0 2px var(--ns-accent-soft)}

    .ns-ss-switches{display:flex;flex-direction:column;gap:8px}
    .ns-ss-sw-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border-radius:11px;background:var(--ns-elevated);border:1px solid var(--ns-border)}
    .ns-ss-sw-info{display:flex;flex-direction:column;gap:2px}
    .ns-ss-sw-info span{font-size:13px;font-weight:600}
    .ns-ss-sw-info small{font-size:11.5px;color:var(--ns-text-2)}
    .ns-ss-sw-ctrl{display:flex;align-items:center;gap:8px;flex-shrink:0}
    .ns-ss-sw-ctrl input[type="checkbox"]{width:17px;height:17px;accent-color:var(--ns-accent);cursor:pointer}

    .ns-ss-toolbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;font-size:12px;color:var(--ns-text-2)}
    .ns-ss-btn-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
    .ns-ss-table-wrap{border:1px solid var(--ns-border);border-radius:12px;overflow:auto;max-height:360px}
    .ns-ss-tabs{flex-wrap:wrap;gap:2px 8px}
    .ns-ss-insights{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,235px),1fr));gap:10px}
    .ns-ss-insights .ns-ss-preview{min-width:0}
    .ns-ss-preview small{display:block;line-height:1.6;color:var(--ns-text-2);overflow-wrap:anywhere}
    .ns-ss-recent{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}
    .ns-ss-recent span{padding:3px 7px;background:var(--ns-surface);border-radius:6px;font-variant-numeric:tabular-nums}
    .ns-ss-recent [data-fixed]{text-decoration:line-through;color:var(--ns-text-2)}
    .ns-ss-distribution{display:grid;grid-template-columns:3em 1fr auto;gap:3px 8px;align-items:center;font-variant-numeric:tabular-nums}
    .ns-ss-distribution progress{width:100%;height:12px;accent-color:var(--ns-accent);min-width:0}
    .ns-ss-table select{font:inherit;color:var(--ns-text);background:var(--ns-elevated);border:1px solid var(--ns-border);border-radius:6px;padding:3px}
    .ns-ss-table{width:100%;border-collapse:collapse;font-size:12.5px;text-align:left}
    .ns-ss-table th,.ns-ss-table td{padding:8px 10px;border-bottom:1px solid var(--ns-border);white-space:nowrap}
    .ns-ss-table thead th{position:sticky;top:0;background:var(--ns-elevated);font-weight:600;z-index:1}
    .ns-ss-pos{color:#059669;font-weight:600}
    .ns-ss-neg{color:#dc2626;font-weight:600}
    html.ns-helper-dark .ns-ss-pos{color:#34d399}
    html.ns-helper-dark .ns-ss-neg{color:#f87171}
    `;
            if (typeof GM_addStyle === 'function') {
                GM_addStyle(css);
            } else {
                const st = document.createElement('style');
                st.id = 'ns-signin-stats-style';
                st.textContent = css;
                (document.head || document.documentElement).appendChild(st);
            }
        }

        // 提示与设置分别记忆位置。拖动只绑定外层，切换标签重绘标题后仍有效。
        function placeWindow(el, x, y) {
            const left = Math.max(0, Math.min(x, window.innerWidth - el.offsetWidth));
            const top = Math.max(0, Math.min(y, window.innerHeight - el.offsetHeight));
            Object.assign(el.style, { margin: '0', inset: `${top}px auto auto ${left}px` });
        }

        function movable(el, kind) {
            const key = STORAGE_KEY + '_position_' + kind;
            const saved = GM_getValue(key, null);
            if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) placeWindow(el, saved.x, saved.y);
            const handle = target => target.closest('.ns-ss-toast-hd, .ns-ss-dlg-hd') &&
                target.closest('.ns-ss-toast, .ns-ss-dialog') === el && !target.closest('button');
            let drag = null;
            el.addEventListener('pointerdown', e => {
                if (drag || e.button !== 0 || !handle(e.target)) return;
                const box = el.getBoundingClientRect();
                drag = { id: e.pointerId, x: e.clientX - box.left, y: e.clientY - box.top };
                e.target.closest('.ns-ss-toast-hd, .ns-ss-dlg-hd').setPointerCapture(e.pointerId);
            });
            el.addEventListener('pointermove', e => {
                if (drag?.id === e.pointerId) placeWindow(el, e.clientX - drag.x, e.clientY - drag.y);
            });
            const finish = e => {
                if (drag?.id !== e.pointerId) return;
                drag = null;
                if (el.style.inset) GM_setValue(key, { x: el.offsetLeft, y: el.offsetTop });
            };
            for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, finish);
            el.addEventListener('dblclick', e => {
                if (!handle(e.target)) return;
                el.style.inset = el.style.margin = '';
                GM_setValue(key, null);
            });
        }

        let statusToastEl = null;
        function showStatusToast(text, autoCloseMs = 0) {
            injectStyles();
            if (!statusToastEl || !statusToastEl.isConnected) {
                statusToastEl = document.createElement('div');
                statusToastEl.className = 'ns-ss-toast';
                (document.querySelector('dialog.ns-ss-dialog[open]') || document.body).appendChild(statusToastEl);
                statusToastEl.innerHTML = `
                    <div class="ns-ss-toast-hd" title="拖动移动，双击复位">
                        <span>🍗 签到鸡腿统计助手</span>
                        <button type="button" class="ns-ss-toast-close" aria-label="关闭">×</button>
                    </div>
                    <div role="status"></div>
                `;
                statusToastEl.lastElementChild.textContent = text;
                movable(statusToastEl, 'toast');
                statusToastEl.querySelector('.ns-ss-toast-close').onclick = removeStatusToast;
            } else {
                statusToastEl.lastElementChild.textContent = text;
            }
            if (autoCloseMs > 0) {
                setTimeout(() => removeStatusToast(), autoCloseMs);
            }
        }

        function removeStatusToast() {
            statusToastEl?.remove();
            statusToastEl = null;
        }

        function getPreviewData(previewMode) {
            const realStats = computeStats(state.records);
            const realTodayRec = state.records[getBeijingToday()] || null;
            if (previewMode === 'real') {
                return { stats: realStats, todayRec: realTodayRec };
            }
            const today = getBeijingToday();
            if (previewMode === 'win') {
                return {
                    stats: {
                        days: 80, actualTotal: 426, fixedTotal: 400, diff: 26, avg: '5.33',
                        luckyDays: 34, equalDays: 22, unluckyDays: 24, winRate: '70.0%',
                        maxGain: 10, minGain: 1, earliestDay: '2026-09-26', latestDay: today
                    },
                    todayRec: { day: today, gain: 7 }
                };
            }
            if (previewMode === 'lose') {
                return {
                    stats: {
                        days: 80, actualTotal: 385, fixedTotal: 400, diff: -15, avg: '4.81',
                        luckyDays: 20, equalDays: 24, unluckyDays: 36, winRate: '55.0%',
                        maxGain: 9, minGain: 1, earliestDay: '2026-09-26', latestDay: today
                    },
                    todayRec: { day: today, gain: 3 }
                };
            }
            return {
                stats: {
                    days: 80, actualTotal: 400, fixedTotal: 400, diff: 0, avg: '5.00',
                    luckyDays: 26, equalDays: 28, unluckyDays: 26, winRate: '67.5%',
                    maxGain: 8, minGain: 2, earliestDay: '2026-09-26', latestDay: today
                },
                todayRec: { day: today, gain: 5 }
            };
        }

        function showSummaryToast({ force = false, previewMode = 'real' } = {}) {
            injectStyles();
            const today = getBeijingToday();
            if (!force && !state.dailyToastEnabled) return;
            const { stats, todayRec } = getPreviewData(previewMode);
            const copy = formatCopy(state.copyStyle, stats, todayRec, state.customTemplates, site.name);
            const diffCls = stats.diff > 0 ? 'is-win' : stats.diff < 0 ? 'is-lose' : '';
            const styleTag = state.copyStyle === 'CUSTOM' ? '自定义' : `风格 ${state.copyStyle}`;

            document.querySelectorAll('.ns-ss-toast').forEach(el => el.remove());
            const toast = document.createElement('div');
            toast.className = 'ns-ss-toast';

            toast.innerHTML = `
                <div class="ns-ss-toast-hd" title="拖动移动，双击复位">
                    <span>🍗 ${escapeHtml(site.name)} 签到鸡腿对比</span>
                    <button type="button" class="ns-ss-toast-close" aria-label="关闭">×</button>
                </div>
                <div class="ns-ss-summary">${copy.summaryHtml}</div>
                <div class="ns-ss-toast-diff ${diffCls}">${escapeHtml(copy.conclusionText)}</div>
                <div class="ns-ss-toast-ft">
                    <span>${escapeHtml(styleTag)} · 仅读账簿不代签</span>
                    <div style="display:flex;gap:6px">
                        <button type="button" class="ns-ss-btn" data-action="settings">设置</button>
                        <button type="button" class="ns-ss-btn primary" data-action="detail">明细</button>
                    </div>
                </div>
            `;

            setTimeout(() => toast.remove(), 5000);
            toast.querySelector('.ns-ss-toast-close').onclick = () => toast.remove();
            toast.querySelector('[data-action="settings"]').onclick = () => {
                toast.remove();
                openModal('settings');
            };
            toast.querySelector('[data-action="detail"]').onclick = () => {
                toast.remove();
                openModal('history');
            };
            (document.querySelector('dialog.ns-ss-dialog[open]') || document.body).appendChild(toast);
            movable(toast, 'toast');

            if (todayRec && !force && previewMode === 'real') {
                state.lastToastDay = today;
                saveState(state);
            }
        }

        let ballObserver;
        function layoutBall(btn = document.querySelector('.ns-toggle-btn')) {
            if (!state?.floatBallEnabled) return;
            const ball = document.getElementById('ns-signin-float-ball');
            if (!ball?.offsetWidth) return;
            const view = Floating.viewport();
            const b = Floating.bounds(ball, view, ball.querySelector('.ns-ss-fab-badge'));
            const pos = state.floatPos || DEFAULT_FLOAT_POS;
            const preferred = Floating.relative(pos) ? pos :
                Floating.save(b, view.right - b.w - pos.right, view.bottom - b.h - pos.bottom);
            if (state.floatPos && !Floating.relative(pos)) {
                state.floatPos = preferred;
                saveState(state);
            }
            // 避让仅调整显示位置，不修改用户保存的偏好。
            const point = Floating.avoidButton(b, Floating.restore(b, preferred), btn);
            ball.style.left = `${point.x}px`;
            ball.style.top = `${point.y}px`;
        }

        function updateFloatBall() {
            const ball = document.getElementById('ns-signin-float-ball');
            if (!ball) return;
            const stats = computeStats(state.records);
            const todayRec = state.records[getBeijingToday()];
            const copy = formatCopy(state.copyStyle, stats, todayRec, state.customTemplates, site.name);
            const badge = ball.querySelector('.ns-ss-fab-badge');
            if (badge) {
                badge.classList.remove('is-win', 'is-lose');
                if (!stats.days) {
                    badge.textContent = '设置';
                } else {
                    const sign = stats.diff > 0 ? `+${stats.diff}` : String(stats.diff);
                    badge.textContent = sign;
                    if (stats.diff > 0) badge.classList.add('is-win');
                    else if (stats.diff < 0) badge.classList.add('is-lose');
                }
            }
            ball.title = `${copy.conclusionText}\n点击打开设置 · 按住可拖动位置`;
        }

        function mountFloatBall() {
            const existing = document.getElementById('ns-signin-float-ball');
            if (!state.floatBallEnabled) {
                ballObserver?.disconnect();
                existing?.remove();
                return;
            }
            if (existing) {
                layoutBall();
                updateFloatBall();
                return;
            }
            injectStyles();
            const ball = document.createElement('div');
            ball.id = 'ns-signin-float-ball';
            ball.setAttribute('role', 'button');
            ball.setAttribute('tabindex', '0');
            ball.setAttribute('aria-label', '打开签到鸡腿设置');
            ball.innerHTML = `<span class="ns-ss-fab-icon">🍗</span><span class="ns-ss-fab-badge">设置</span>`;
            let drag = null;
            ball.addEventListener('pointerdown', e => {
                if (e.button !== 0 || !e.isPrimary || drag) return;
                drag = {
                    id: e.pointerId,
                    startX: e.clientX,
                    startY: e.clientY,
                    x: ball.offsetLeft, y: ball.offsetTop, original: state.floatPos,
                    moved: false
                };
                try { ball.setPointerCapture(e.pointerId); } catch { /* 指针已取消 */ }
            });
            ball.addEventListener('pointermove', e => {
                if (!drag || e.pointerId !== drag.id) return;
                const dx = e.clientX - drag.startX;
                const dy = e.clientY - drag.startY;
                if (!drag.moved && Math.hypot(dx, dy) > 5) {
                    drag.moved = true;
                    ball.classList.add('is-dragging');
                }
                if (drag.moved) {
                    const bounds = Floating.bounds(ball, Floating.viewport(), ball.querySelector('.ns-ss-fab-badge'));
                    state.floatPos = Floating.save(bounds, drag.x + dx, drag.y + dy);
                    layoutBall();
                }
            });
            const endDrag = e => {
                if (!drag || e.pointerId !== drag.id) return;
                const wasMoved = drag.moved;
                drag = null;
                ball.classList.remove('is-dragging');
                if (wasMoved) {
                    saveState(state);
                } else {
                    openModal('settings');
                }
            };
            ball.addEventListener('pointerup', endDrag);
            const cancel = e => {
                if (drag?.id !== e.pointerId) return;
                state.floatPos = drag.original;
                drag = null;
                ball.classList.remove('is-dragging');
                layoutBall();
            };
            ball.addEventListener('pointercancel', cancel);
            ball.addEventListener('lostpointercapture', cancel);
            ball.addEventListener('keydown', e => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openModal('settings');
                }
            });

            document.body.appendChild(ball);
            updateFloatBall();
            layoutBall();
            if (typeof ResizeObserver !== 'undefined') {
                ballObserver = new ResizeObserver(() => layoutBall());
                ballObserver.observe(ball);
                ballObserver.observe(ball.querySelector('.ns-ss-fab-badge'));
            }
        }

        function updateHeaderBadge() {
            const btn = document.getElementById('ns-signin-stats-btn');
            if (!btn) return;
            const stats = computeStats(state.records);
            const todayRec = state.records[getBeijingToday()];
            const copy = formatCopy(state.copyStyle, stats, todayRec, state.customTemplates, site.name);
            if (!stats.days) {
                btn.textContent = '🍗';
                btn.title = '打开签到鸡腿设置与统计';
                return;
            }
            const sign = stats.diff > 0 ? `+${stats.diff}` : String(stats.diff);
            btn.textContent = `🍗 ${sign}`;
            btn.title = `${copy.conclusionText}（点击打开设置）`;
        }

        function mountHeaderButton() {
            const existing = document.getElementById('ns-signin-stats-btn');
            if (!state.headerBtnEnabled) {
                existing?.remove();
                return;
            }
            const head = document.getElementById('nsk-head');
            if (!head) return;
            let btn = existing;
            if (!btn) {
                injectStyles();
                btn = document.createElement('button');
                btn.id = 'ns-signin-stats-btn';
                btn.type = 'button';
                btn.textContent = '🍗';
                btn.onclick = () => openModal('settings');
            }
            const anchor = head.querySelector('.color-theme-switcher') || head.querySelector('.search-box');
            if (anchor && anchor.parentElement === head) {
                if (btn.nextSibling !== anchor) head.insertBefore(btn, anchor);
            } else if (btn.parentElement !== head) {
                head.appendChild(btn);
            }
            updateHeaderBadge();
        }

        function refreshAllWidgets() {
            updateCard();
            mountFloatBall();
            mountHeaderButton();
            updateFloatBall();
            updateHeaderBadge();
        }

        function exportBackupJson() {
            const payload = {
                app: 'NodeSeek SignIn Stats',
                version: '1.4.1',
                site: site.code,
                uid,
                exportedAt: new Date().toISOString(),
                state
            };
            const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `nodeseek-signin-stats-${site.code}-${uid}-${getBeijingToday()}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }

        function importBackupJson(file) {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => {
                    try {
                        const parsed = JSON.parse(String(reader.result || ''));
                        if ((parsed?.uid != null && String(parsed.uid) !== uid) || (parsed?.site && parsed.site !== site.code)) {
                            throw new Error('备份与当前站点或账号不符');
                        }
                        const srcState = parsed?.state && typeof parsed.state === 'object' ? parsed.state : parsed;
                        const recMap = srcState?.records;
                        if (!recMap || typeof recMap !== 'object') {
                            throw new Error('JSON 中缺少 records 签到记录字段');
                        }
                        let added = 0;
                        let updated = 0;
                        for (const [dayKey, item] of Object.entries(recMap)) {
                            if (!item || typeof item !== 'object') continue;
                            const gain = Number(item.gain);
                            const day = typeof item.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.day) ? item.day : dayKey;
                            if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isSafeInteger(gain) || gain <= 0 ||
                                !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) continue;
                            const norm = {
                                day,
                                gain,
                                balance: Number.isFinite(Number(item.balance)) ? Number(item.balance) : null,
                                reason: typeof item.reason === 'string' ? item.reason : '导入记录',
                                time: typeof item.time === 'string' ? item.time : `${day} 00:00:00`,
                                ts: Number.isFinite(Number(item.ts)) ? Number(item.ts) : Date.parse(`${day}T00:00:00+08:00`)
                            };
                            if (gain === 5 && typeof item.manualFixed === 'boolean') norm.manualFixed = item.manualFixed;
                            const res = mergeRecord(state.records, norm);
                            if (res.added) added++;
                            else if (res.changed) updated++;
                        }
                        if (['A', 'B', 'C', 'D', 'CUSTOM'].includes(srcState?.copyStyle)) {
                            state.copyStyle = srcState.copyStyle;
                        }
                        if (srcState?.customTemplates && typeof srcState.customTemplates === 'object') {
                            state.customTemplates = sanitizeCustomTemplates(srcState.customTemplates);
                        }
                        saveState(state);
                        refreshAllWidgets();
                        resolve({ added, updated });
                    } catch (err) {
                        reject(err);
                    }
                };
                reader.onerror = () => reject(new Error('读取文件失败'));
                reader.readAsText(file, 'utf-8');
            });
        }

        function refreshPreviewOnly(dialog, previewMode) {
            const box = dialog.querySelector('#ns-ss-preview-box');
            if (!box) return;
            const { stats, todayRec } = getPreviewData(previewMode);
            const copy = formatCopy(state.copyStyle, stats, todayRec, state.customTemplates, site.name);
            const diffCls = stats.diff > 0 ? 'is-win' : stats.diff < 0 ? 'is-lose' : '';

            const sumEl = box.querySelector('.ns-ss-summary');
            const diffEl = box.querySelector('.ns-ss-toast-diff');
            const pillsEl = box.querySelector('.ns-ss-pills');
            if (sumEl) sumEl.innerHTML = copy.summaryHtml;
            if (diffEl) {
                diffEl.className = `ns-ss-toast-diff ${diffCls}`;
                diffEl.textContent = copy.conclusionText;
            }
            if (pillsEl) {
                pillsEl.innerHTML = `
                    <span class="ns-ss-pill">累计 ${stats.days} 天</span>
                    <span class="ns-ss-pill">实得 ${stats.actualTotal} 🍗</span>
                    <span class="ns-ss-pill">固定保底 ${stats.fixedTotal} 🍗</span>
                    <span class="ns-ss-pill">日均 ${stats.avg} 🍗</span>
                    <span class="ns-ss-pill">欧皇 ${stats.luckyDays} / 持平 ${stats.equalDays} / 非酋 ${stats.unluckyDays}</span>
                `;
            }
            box.querySelectorAll('.ns-ss-sim-btn').forEach(b => {
                b.classList.toggle('is-active', b.dataset.sim === previewMode);
            });
        }

        function insightsHtml(fixed) {
            const stats = computeFunStats(state.records, fixed);
            const avg = value => value == null ? '—' : value.toFixed(2);
            const trend = stats.recent.map(r => {
                const cls = r.gain > 5 ? 'ns-ss-pos' : r.gain < 5 ? 'ns-ss-neg' : '';
                return `<span title="${escapeHtml(r.day)}" class="${cls}" ${fixed.has(r.day) ? 'data-fixed' : ''}>+${r.gain}</span>`;
            }).join('');
            const rows = Object.entries(stats.histogram).map(([gain, count]) => {
                const percent = (100 * count / stats.randomDays).toFixed(1);
                return `<span>${gain} 🍗</span><progress aria-label="${gain} 鸡腿" value="${count}" max="${stats.randomDays}"></progress>
                    <span>${count} 次 · ${percent}%</span>`;
            });
            const best = stats.best;
            return `<div class="ns-ss-insights">
                <div class="ns-ss-preview"><b>随机签到 ${stats.randomDays} 次 · 日均 ${avg(stats.randomMean)} 🍗</b>
                    <small>最近 ${Math.min(stats.randomDays, 7)} 次随机均值 ${avg(stats.last7)} · 排除固定 ${stats.fixedDays} 次</small></div>
                <div class="ns-ss-preview"><b>当前连签 ${stats.streak} 天 · 最长 ${stats.longest} 天</b>
                    <small>随机领取连续超过 5 鸡腿的最长记录为 ${stats.longestWins} 次</small></div>
                <div class="ns-ss-preview"><b>最近 ${stats.recent.length} 次签到</b>
                    <div class="ns-ss-recent">${trend || '暂无记录'}</div><small>划线为固定领取。悬停查看日期。</small></div>
                <div class="ns-ss-preview"><b>签到习惯</b>
                    <small>最常签到时间（北京时间） ${stats.peakHour == null ? '—' : stats.peakHour + ' 点'}</small>
                    <small>${best ? `周${'日一二三四五六'[best.index]}的随机均值最高，${best.count} 次平均 ${avg(best.average)} 🍗` : '各星期至少 2 次随机记录才参与比较'}</small></div>
            </div>
            <div class="ns-ss-preview"><div class="ns-ss-sec-hd">单次随机收益分布</div>
                ${stats.randomDays ? `<div class="ns-ss-distribution">${rows.join('')}</div>` : '暂无可统计的随机记录'}
                <small>连续 8 次及以上领取 5 鸡腿会推定为固定领取。可在历史明细中修正。实际总收益包含所有签到，不受标记影响。</small>
            </div>`;
        }

        // 众包授权和安装凭据与账簿分开，导入和导出均不会携带它们。
        const crowdEnabled = () => GM_getValue(STORAGE_KEY + '_crowd_enabled', false) === true;
        let crowdBusy = false;
        let crowdStatus = '';
        function crowdHtml() {
            const enabled = crowdEnabled();
            return `<div class="ns-ss-preview">
                <label><input type="checkbox" data-crowd-enable ${enabled ? 'checked' : ''}> 允许手动访问众包服务</label>
                <small>默认关闭。服务由 ftmihu 提供（${CROWD_HOST}）。开启后仍需点击按钮才会联网，读取大盘不会上传账簿。</small>
                <small>上传包含站点、账号编号的哈希值、签到日期、收益和手动固定标记。哈希可关联同一账号，并非完全匿名。服务端还会接收网络地址和用于更新、删除的安装凭据。</small>
                <small>关闭不会删除云端数据。如需删除，请在清除本机脚本存储前操作。安装凭据不会随 JSON 备份导出。</small>
            </div>
            <div class="ns-ss-btn-row">
                <button class="ns-ss-btn primary" type="button" data-crowd="GET">读取众包大盘</button>
                <button class="ns-ss-btn" type="button" data-crowd="POST">上传本账号记录</button>
                <button class="ns-ss-btn" type="button" data-crowd="DELETE">删除云端记录</button>
            </div>
            <div role="status" class="ns-ss-preview" data-crowd-status></div>`;
        }

        async function crowdRequest(method) {
            if (!['GET', 'POST', 'DELETE'].includes(method)) throw new Error('众包操作无效');
            if (!crowdEnabled()) throw new Error('众包已关闭');
            if (typeof GM_xmlhttpRequest !== 'function') throw new Error('当前脚本管理器未提供跨域请求权限');
            verifyAccount();
            if (remoteOnly && await fetchAccountId() !== uid) throw new Error('当前账号已变化');
            const headers = {};
            const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
            let payload;
            if (method !== 'GET') {
                const key = STORAGE_KEY + '_crowd_secret';
                let secret = GM_getValue(key, '');
                if (!secret && method === 'DELETE') throw new Error('本机没有此账号的众包安装凭据');
                const bytes = new TextEncoder().encode(`ns-signin-crowd-v1:${site.code}:${uid}`);
                const accountKey = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
                payload = { accountKey };
                if (method === 'POST') {
                    const records = Object.values(state.records)
                        .filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.day) && Number.isSafeInteger(r.gain) && r.gain > 0)
                        .map(r => ({ day: r.day, gain: r.gain, manualFixed: r.manualFixed === true }));
                    if (!records.length) throw new Error('没有可上传的签到记录');
                    Object.assign(payload, { site: site.code, records });
                    if (!secret) {
                        secret = hex(crypto.getRandomValues(new Uint8Array(32)));
                        GM_setValue(key, secret);
                    }
                }
                headers['Content-Type'] = 'application/json';
                headers['X-Install-Secret'] = secret;
            }
            if (!crowdEnabled()) throw new Error('众包已关闭');
            verifyAccount();
            const path = method === 'GET' ? '/api/v1/stats?site=ns' : '/api/v1/sync';
            return new Promise((resolve, reject) => {
                GM_xmlhttpRequest({
                    method, url: 'https://' + CROWD_HOST + path, headers, anonymous: true, redirect: 'error',
                    data: payload && JSON.stringify(payload), timeout: 15000,
                    onload(res) {
                        let data;
                        try { data = JSON.parse(res.responseText); } catch { /* 非 JSON 不作为成功处理 */ }
                        if (res.status >= 200 && res.status < 300 && data && data.ok !== false) resolve(data);
                        else reject(new Error(data?.error || `众包服务返回 HTTP ${res.status}`));
                    },
                    onerror: () => reject(new Error('无法连接到众包服务')),
                    ontimeout: () => reject(new Error('众包请求超时')),
                    onabort: () => reject(new Error('众包请求已取消'))
                });
            });
        }

        function refreshCrowd() {
            // 请求期间用户可能已切换页签，始终更新当前面板。
            const dialog = document.querySelector('dialog.ns-ss-dialog');
            const toggle = dialog?.querySelector('[data-crowd-enable]');
            if (!toggle) return;
            toggle.checked = crowdEnabled();
            toggle.disabled = crowdBusy;
            dialog.querySelectorAll('[data-crowd]').forEach(button => { button.disabled = crowdBusy || !toggle.checked; });
            dialog.querySelector('[data-crowd-status]').textContent = crowdStatus || (toggle.checked ? '请选择操作' : '未开启，仅读取本地统计');
        }

        function installCrowd(dialog) {
            const toggle = dialog.querySelector('[data-crowd-enable]');
            refreshCrowd();
            toggle.onchange = () => {
                GM_setValue(STORAGE_KEY + '_crowd_enabled', toggle.checked);
                crowdStatus = toggle.checked ? '请选择操作' : '众包已关闭';
                refreshCrowd();
            };
            dialog.querySelectorAll('[data-crowd]').forEach(button => {
                const method = button.dataset.crowd;
                button.onclick = async () => {
                    if (crowdBusy || !crowdEnabled()) return;
                    if (method === 'POST' && !confirm(`确认向 ${CROWD_HOST} 上传本账号 ${Object.keys(state.records).length} 条签到记录、账号哈希及固定标记？`)) return;
                    if (method === 'DELETE' && !confirm('确认删除本账号的云端众包记录？此操作不可撤销。本地账簿将保留。')) return;
                    crowdBusy = true;
                    crowdStatus = '请求中…';
                    refreshCrowd();
                    try {
                        const res = await crowdRequest(method);
                        if (method === 'DELETE') {
                            GM_setValue(STORAGE_KEY + '_crowd_enabled', false);
                            crowdStatus = '云端记录已删除，众包已关闭';
                        } else if (method === 'POST') {
                            crowdStatus = '上传成功';
                        } else {
                            const stats = res.stats || res;
                            const days = Number(stats.totalRandomDays);
                            const mean = Number(stats.overallMean);
                            if (!Number.isFinite(days) || (days > 0 && !Number.isFinite(mean))) throw new Error('众包数据不完整');
                            crowdStatus = days ? `${Number(stats.contributorsCount) || 0} 人参与 · ${days} 次随机签到 · 平均 ${mean.toFixed(3)} 🍗` : '暂无众包样本';
                        }
                    } catch (err) {
                        crowdStatus = err.message;
                    } finally {
                        crowdBusy = false;
                        refreshCrowd();
                    }
                };
            });
        }

        function renderModal(dialog, activeTab, previewMode = 'real') {
            const realStats = computeStats(state.records);
            const fixed = detectFixedFiveDays(state.records);
            const { stats, todayRec } = getPreviewData(previewMode);
            const copy = formatCopy(state.copyStyle, stats, todayRec, state.customTemplates, site.name);
            const diffCls = stats.diff > 0 ? 'is-win' : stats.diff < 0 ? 'is-lose' : '';
            const varMap = buildVarMap(stats, todayRec, site.name);

            const styleCardsHtml = COPY_STYLES.map(s => `
                <button type="button" class="ns-ss-style-card ${s.key === 'CUSTOM' ? 'is-full' : ''} ${state.copyStyle === s.key ? 'is-active' : ''}" data-style="${s.key}">
                    <b>${escapeHtml(s.name)}</b>
                    <small>${escapeHtml(s.desc)}</small>
                </button>
            `).join('');

            const varChipsHtml = TEMPLATE_VARS.map(v => {
                const sample = varMap[v.token.slice(1, -1)] ?? '';
                return `<button type="button" class="ns-ss-var-chip" data-token="${escapeHtml(v.token)}" title="${escapeHtml(v.desc)}（当前值：${escapeHtml(sample)}）"><code>${escapeHtml(v.token)}</code><span>${escapeHtml(v.label)}</span></button>`;
            }).join('');

            const customFieldsHtml = CUSTOM_TPL_FIELDS.map(f => `
                <div class="ns-ss-tpl-field">
                    <label>${escapeHtml(f.label)}</label>
                    <textarea rows="2" data-tpl-field="${f.key}">${escapeHtml(state.customTemplates[f.key] ?? '')}</textarea>
                </div>
            `).join('');

            const customEditorHtml = state.copyStyle === 'CUSTOM' ? `
                <div class="ns-ss-custom-box">
                    <div class="ns-ss-sec-hd" style="margin-bottom:0">
                        <span>✍️ 自定义语句编辑器（点下方变量即可插入光标处）</span>
                        <button type="button" class="ns-ss-btn" data-action="reset-custom">↺ 恢复默认模板</button>
                    </div>
                    <div class="ns-ss-var-chips">${varChipsHtml}</div>
                    ${customFieldsHtml}
                </div>
            ` : '';

            const rowsHtml = activeTab !== 'history' ? '' : realStats.list.length
                ? realStats.list.map(r => {
                    const d = r.gain - 5;
                    const dText = d > 0 ? `+${d}` : String(d);
                    const dCls = d > 0 ? 'ns-ss-pos' : d < 0 ? 'ns-ss-neg' : '';
                    return `<tr>
                        <td>${escapeHtml(r.day)}</td>
                        <td><b>+${r.gain}</b> 🍗</td>
                        <td>${r.gain === 5 ? `<select data-fixed-day="${escapeHtml(r.day)}" aria-label="${escapeHtml(r.day)} 领取方式">
                            <option value="auto">自动${r.manualFixed == null ? fixed.has(r.day) ? '（推定固定）' : '（随机）' : ''}</option>
                            <option value="fixed" ${r.manualFixed === true ? 'selected' : ''}>固定</option>
                            <option value="random" ${r.manualFixed === false ? 'selected' : ''}>随机</option>
                        </select>` : '随机'}</td>
                        <td class="${dCls}">${dText}</td>
                        <td>${escapeHtml(r.reason)}</td>
                        <td>${escapeHtml(r.time)}</td>
                    </tr>`;
                }).join('')
                : `<tr><td colspan="6" style="text-align:center;padding:20px;opacity:.7">暂无签到记录，请在设置页点击「重新全量同步账簿」</td></tr>`;

            const simLabels = [
                { key: 'real', label: '真实数据' },
                { key: 'win', label: '模拟赚了' },
                { key: 'lose', label: '模拟亏了' },
                { key: 'tie', label: '模拟持平' }
            ];

            const settingsBodyHtml = `
                <div class="ns-ss-preview" id="ns-ss-preview-box">
                    <div class="ns-ss-preview-bar">
                        <span>效果实时预览</span>
                        <div class="ns-ss-sim-group">
                            ${simLabels.map(s => `<button type="button" class="ns-ss-sim-btn ${previewMode === s.key ? 'is-active' : ''}" data-sim="${s.key}">${s.label}</button>`).join('')}
                        </div>
                    </div>
                    <div class="ns-ss-summary">${copy.summaryHtml}</div>
                    <div class="ns-ss-toast-diff ${diffCls}" style="margin:8px 0 0">${escapeHtml(copy.conclusionText)}</div>
                    <div class="ns-ss-pills">
                        <span class="ns-ss-pill">累计 ${stats.days} 天</span>
                        <span class="ns-ss-pill">实得 ${stats.actualTotal} 🍗</span>
                        <span class="ns-ss-pill">固定保底 ${stats.fixedTotal} 🍗</span>
                        <span class="ns-ss-pill">日均 ${stats.avg} 🍗</span>
                        <span class="ns-ss-pill">欧皇 ${stats.luckyDays} / 持平 ${stats.equalDays} / 非酋 ${stats.unluckyDays}</span>
                    </div>
                </div>

                <div>
                    <div class="ns-ss-sec-hd">
                        <span>提示语风格（5 选 1，点击即时切换）</span>
                        <button type="button" class="ns-ss-btn primary" data-action="preview-toast">🔔 试弹一次提示</button>
                    </div>
                    <div class="ns-ss-style-grid">${styleCardsHtml}</div>
                </div>

                ${customEditorHtml}

                <div>
                    <div class="ns-ss-sec-hd"><span>悬浮窗与界面设置</span></div>
                    <div class="ns-ss-switches">
                        <div class="ns-ss-sw-row">
                            <div class="ns-ss-sw-info">
                                <span>显示 🍗 桌面悬浮窗</span>
                                <small>可拖动位置，关闭后可从助手侧栏重新打开</small>
                            </div>
                            <div class="ns-ss-sw-ctrl">
                                ${state.floatBallEnabled ? '<button type="button" class="ns-ss-btn" data-action="reset-pos">重置位置</button>' : ''}
                                <input type="checkbox" data-action="toggle-float" ${state.floatBallEnabled ? 'checked' : ''}>
                            </div>
                        </div>
                        <div class="ns-ss-sw-row">
                            <div class="ns-ss-sw-info">
                                <span>显示页面顶栏 🍗 快捷按钮</span>
                                <small>在原生网站顶部导航栏显示差值徽章，点开即进入本设置</small>
                            </div>
                            <div class="ns-ss-sw-ctrl">
                                <input type="checkbox" data-action="toggle-header" ${state.headerBtnEnabled ? 'checked' : ''}>
                            </div>
                        </div>
                        <div class="ns-ss-sw-row">
                            <div class="ns-ss-sw-info">
                                <span>每天签到后自动弹出右上角对比提示</span>
                                <small>仅读取账簿后提示一次，不执行自动签到</small>
                            </div>
                            <div class="ns-ss-sw-ctrl">
                                <input type="checkbox" data-action="toggle-toast" ${state.dailyToastEnabled ? 'checked' : ''}>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="ns-ss-toolbar">
                    <span>${realStats.earliestDay ? `已保存记录：${escapeHtml(realStats.earliestDay)} ~ ${escapeHtml(realStats.latestDay)}（共 ${realStats.days} 天）` : '尚未同步历史记录'}</span>
                    <div class="ns-ss-btn-row">
                        <button type="button" class="ns-ss-btn" data-action="export-json">📤 导出JSON</button>
                        <button type="button" class="ns-ss-btn" data-action="import-json">📥 导入JSON</button>
                        <button type="button" class="ns-ss-btn primary" data-action="resync">🔄 重新全量同步账簿</button>
                    </div>
                </div>
            `;

            const historyBodyHtml = `
                <div class="ns-ss-toolbar">
                    <span>数据来源：仅读取 <code>/api/account/credit/page-*</code>（最多回溯近 100 页共 2000 条流水），历史记录永久累计保存。</span>
                    <div class="ns-ss-btn-row">
                        <button type="button" class="ns-ss-btn" data-action="export-json">📤 导出JSON</button>
                        <button type="button" class="ns-ss-btn primary" data-action="resync">🔄 重新全量同步账簿</button>
                    </div>
                </div>
                <div class="ns-ss-table-wrap">
                    <table class="ns-ss-table">
                        <thead>
                            <tr><th>日期 (北京时间)</th><th>实得鸡腿</th><th>领取方式</th><th>比固定5多/少</th><th>账簿理由</th><th>入账时间</th></tr>
                        </thead>
                        <tbody>${rowsHtml}</tbody>
                    </table>
                </div>
            `;

            dialog.innerHTML = `
                <div class="ns-ss-dlg-hd" title="拖动移动，双击复位">
                    <span>🍗 ${escapeHtml(site.name)} 签到鸡腿统计 · ftmihu</span>
                    <button type="button" class="ns-ss-toast-close" data-action="close" aria-label="关闭">×</button>
                </div>
                <div class="ns-ss-tabs">
                    <button type="button" class="ns-ss-tab ${activeTab === 'settings' ? 'is-active' : ''}" data-tab="settings">⚙️ 设置与总览</button>
                    <button type="button" class="ns-ss-tab ${activeTab === 'insights' ? 'is-active' : ''}" data-tab="insights">个人统计</button>
                    <button type="button" class="ns-ss-tab ${activeTab === 'history' ? 'is-active' : ''}" data-tab="history">📋 历史明细 (${realStats.days})</button>
                    <button type="button" class="ns-ss-tab ${activeTab === 'crowd' ? 'is-active' : ''}" data-tab="crowd">众包</button>
                </div>
                <div class="ns-ss-dlg-body">
                    ${activeTab === 'history' ? historyBodyHtml : activeTab === 'insights' ? insightsHtml(fixed) :
                        activeTab === 'crowd' ? crowdHtml() : settingsBodyHtml}
                </div>
                <input type="file" accept=".json,application/json" style="display:none" data-role="import-file">
            `;

            if (dialog.open && dialog.style.inset) placeWindow(dialog, dialog.offsetLeft, dialog.offsetTop);
            let currentPreviewMode = previewMode;
            let lastFocusedInput = dialog.querySelector('textarea[data-tpl-field="conclusionWin"]');

            dialog.querySelector('[data-action="close"]').onclick = () => dialog.close();
            if (activeTab === 'crowd') installCrowd(dialog);
            const table = dialog.querySelector('.ns-ss-table');
            if (table) table.onchange = event => {
                const select = event.target;
                const row = state.records[select.dataset.fixedDay];
                if (!row || row.gain !== 5) return;
                if (select.value === 'auto') delete row.manualFixed;
                else row.manualFixed = select.value === 'fixed';
                saveState(state);
                const wrap = table.parentElement;
                const { scrollTop, scrollLeft } = wrap;
                renderModal(dialog, 'history', currentPreviewMode);
                dialog.querySelector('.ns-ss-table-wrap').scrollTo(scrollLeft, scrollTop);
            };
            dialog.querySelectorAll('[data-tab]').forEach(tabBtn => {
                tabBtn.onclick = () => renderModal(dialog, tabBtn.dataset.tab, currentPreviewMode);
            });

            dialog.querySelectorAll('.ns-ss-sim-btn').forEach(btn => {
                btn.onclick = () => {
                    currentPreviewMode = btn.dataset.sim;
                    refreshPreviewOnly(dialog, currentPreviewMode);
                };
            });

            dialog.querySelectorAll('[data-style]').forEach(card => {
                card.onclick = () => {
                    state.copyStyle = card.dataset.style;
                    saveState(state);
                    refreshAllWidgets();
                    renderModal(dialog, 'settings', currentPreviewMode);
                };
            });

            dialog.querySelectorAll('textarea[data-tpl-field]').forEach(ta => {
                ta.addEventListener('focus', () => {
                    lastFocusedInput = ta;
                });
                ta.addEventListener('input', () => {
                    state.customTemplates[ta.dataset.tplField] = ta.value;
                    saveState(state);
                    refreshAllWidgets();
                    refreshPreviewOnly(dialog, currentPreviewMode);
                });
            });

            dialog.querySelectorAll('.ns-ss-var-chip').forEach(chip => {
                chip.addEventListener('mousedown', e => e.preventDefault());
                chip.addEventListener('click', () => {
                    const target = lastFocusedInput?.isConnected
                        ? lastFocusedInput
                        : dialog.querySelector('textarea[data-tpl-field="conclusionWin"]');
                    if (!target) return;
                    const token = chip.dataset.token || '';
                    const start = target.selectionStart ?? target.value.length;
                    const end = target.selectionEnd ?? start;
                    const nextVal = target.value.slice(0, start) + token + target.value.slice(end);
                    target.value = nextVal;
                    state.customTemplates[target.dataset.tplField] = nextVal;
                    saveState(state);
                    refreshAllWidgets();
                    refreshPreviewOnly(dialog, currentPreviewMode);
                    target.focus();
                    target.setSelectionRange(start + token.length, start + token.length);
                });
            });

            const resetCustomBtn = dialog.querySelector('[data-action="reset-custom"]');
            if (resetCustomBtn) {
                resetCustomBtn.onclick = () => {
                    state.customTemplates = { ...DEFAULT_CUSTOM_TPL };
                    saveState(state);
                    dialog.querySelectorAll('textarea[data-tpl-field]').forEach(ta => {
                        ta.value = state.customTemplates[ta.dataset.tplField] ?? '';
                    });
                    refreshAllWidgets();
                    refreshPreviewOnly(dialog, currentPreviewMode);
                };
            }

            const previewBtn = dialog.querySelector('[data-action="preview-toast"]');
            if (previewBtn) {
                previewBtn.onclick = () => showSummaryToast({ force: true, previewMode: currentPreviewMode });
            }

            const floatToggle = dialog.querySelector('[data-action="toggle-float"]');
            if (floatToggle) {
                floatToggle.onchange = e => {
                    state.floatBallEnabled = Boolean(e.target.checked);
                    saveState(state);
                    refreshAllWidgets();
                    renderModal(dialog, 'settings', currentPreviewMode);
                };
            }

            const resetPosBtn = dialog.querySelector('[data-action="reset-pos"]');
            if (resetPosBtn) {
                resetPosBtn.onclick = () => {
                    state.floatPos = null;
                    saveState(state);
                    refreshAllWidgets();
                };
            }

            const headerToggle = dialog.querySelector('[data-action="toggle-header"]');
            if (headerToggle) {
                headerToggle.onchange = e => {
                    state.headerBtnEnabled = Boolean(e.target.checked);
                    saveState(state);
                    refreshAllWidgets();
                };
            }

            const toastToggle = dialog.querySelector('[data-action="toggle-toast"]');
            if (toastToggle) {
                toastToggle.onchange = e => {
                    state.dailyToastEnabled = Boolean(e.target.checked);
                    saveState(state);
                };
            }

            const exportBtn = dialog.querySelector('[data-action="export-json"]');
            if (exportBtn) {
                exportBtn.onclick = () => exportBackupJson();
            }

            const importBtn = dialog.querySelector('[data-action="import-json"]');
            const fileInput = dialog.querySelector('[data-role="import-file"]');
            if (importBtn && fileInput) {
                importBtn.onclick = () => fileInput.click();
                fileInput.onchange = async () => {
                    const file = fileInput.files?.[0];
                    fileInput.value = '';
                    if (!file) return;
                    try {
                        const res = await importBackupJson(file);
                        renderModal(dialog, activeTab, currentPreviewMode);
                        showStatusToast(`导入完成：新增 ${res.added} 天，更新 ${res.updated} 天。`, 3500);
                    } catch (err) {
                        alert(`导入失败：${err?.message || err}`);
                    }
                };
            }

            const resyncBtn = dialog.querySelector('[data-action="resync"]');
            if (resyncBtn) {
                resyncBtn.onclick = async () => {
                    resyncBtn.disabled = true;
                    resyncBtn.textContent = '同步中…';
                    try {
                        await syncLedger({ full: true, interactive: true });
                        renderModal(dialog, activeTab, currentPreviewMode);
                    } catch (err) {
                        removeStatusToast();
                        alert(`同步失败：${err?.message || err}`);
                        resyncBtn.disabled = false;
                        resyncBtn.textContent = '🔄 重新全量同步账簿';
                    }
                };
            }
        }

        function openModal(initialTab = 'settings') {
            injectStyles();
            document.querySelectorAll('dialog.ns-ss-dialog').forEach(el => {
                try { el.close(); } catch {}
                el.remove();
            });
            const dialog = document.createElement('dialog');
            dialog.className = 'ns-ss-dialog';
            renderModal(dialog, initialTab, 'real');
            dialog.addEventListener('click', e => {
                if (e.target === dialog) dialog.close();
            });
            dialog.addEventListener('close', () => dialog.remove(), { once: true });
            document.body.appendChild(dialog);
            dialog.showModal();
            movable(dialog, 'dialog');
        }

        async function runSync({ full = false, interactive = false, accountConfirmed = false } = {}) {
            if (remoteOnly && !accountConfirmed && await fetchAccountId() !== uid) throw new Error('账号已变化，请刷新页面');
            const records = {};
            const firstPage = await fetchCreditPage(1);
            const totalPages = Math.max(1, Math.min(MAX_LEDGER_PAGES, Math.ceil(firstPage.total / PAGE_SIZE) || 1));
            const maxPagesToScan = full ? totalPages : Math.min(totalPages, 5);
            let newAdded = 0;

            const processRows = rows => {
                let hitKnown = false;
                for (const row of rows) {
                    const parsed = parseCreditRow(row);
                    if (!parsed) continue;
                    const { added } = mergeRecord(records, parsed);
                    if (state.records[parsed.day]) hitKnown = true;
                    else if (added) newAdded++;
                }
                return hitKnown;
            };

            let hitKnown = processRows(firstPage.rows);
            if (full && interactive && totalPages > 1) {
                showStatusToast(`正在同步鸡腿账簿：第 1 / ${maxPagesToScan} 页…`);
            }

            for (let page = 2; page <= maxPagesToScan; page++) {
                if (!full && hitKnown) break;
                await sleep(PAGE_DELAY_MS);
                const res = await fetchCreditPage(page);
                if (!res.rows.length) break;
                hitKnown = processRows(res.rows);
                if (full && interactive) {
                    showStatusToast(`正在同步鸡腿账簿：第 ${page} / ${maxPagesToScan} 页…`);
                }
            }

            verifyAccount();
            for (const item of Object.values(records)) mergeRecord(state.records, item);
            if (full) state.initialSyncDone = true;
            state.lastSyncAt = Date.now();
            saveState(state);
            removeStatusToast();
            refreshAllWidgets();
            return { newAdded, totalPages };
        }

        function syncLedger(opts = {}) {
            if (syncPromise) return opts.full && !syncPromise.full
                ? syncPromise.then(() => syncLedger(opts)) : syncPromise;
            syncPromise = runSync(opts).finally(() => {
                syncPromise = null;
            });
            syncPromise.full = Boolean(opts.full);
            return syncPromise;
        }


        function install(container) {
            card = container;
            const summary = card.querySelector('[data-summary]');
            const open = card.querySelector('[data-open]');
            const auto = card.querySelector('[data-auto]');
            const conflict = () => document.documentElement.hasAttribute('data-ns-signin-stats');
            function connect(current = resolveUserId()) {
                if (state) return uid === current;
                if (conflict()) {
                    summary.textContent = '独立版已运行，请先停用独立版并刷新。';
                    return false;
                }
                uid = current;
                if (!uid) return false;
                STORAGE_KEY = `ledger_ns_${uid}`;
                state = loadState();
                auto.checked = Boolean(GM_getValue(STORAGE_KEY + '_auto', false));
                auto.parentElement.hidden = !state.initialSyncDone;
                if (state.initialSyncDone) refreshAllWidgets();
                window.addEventListener('resize', () => {
                    document.querySelectorAll('.ns-ss-dialog[open], .ns-ss-toast').forEach(el => {
                        if (el.style.inset) placeWindow(el, el.offsetLeft, el.offsetTop);
                    });
                });
                return true;
            }

            auto.onchange = () => GM_setValue(STORAGE_KEY + '_auto', auto.checked);
            open.onclick = async () => {
                if (conflict()) {
                    summary.textContent = '独立版已运行，请先停用独立版并刷新。';
                    return;
                }
                let current = resolveUserId();
                remoteOnly = !current;
                if (!current) {
                    open.disabled = true;
                    summary.textContent = '正在确认账号…';
                    try {
                        current = await fetchAccountId();
                    } catch (err) {
                        summary.textContent = err.message;
                        return;
                    } finally {
                        open.disabled = false;
                    }
                }
                if (!connect(current)) {
                    summary.textContent = '账号已变化，请刷新页面';
                    return;
                }
                if (state.initialSyncDone) updateCard();
                if (!state.initialSyncDone) {
                    open.disabled = true;
                    summary.textContent = '正在读取鸡腿账簿…';
                    try {
                        await syncLedger({ full: true, interactive: true, accountConfirmed: true });
                        auto.parentElement.hidden = false;
                        auto.checked = true;
                        auto.onchange();
                    } catch (err) {
                        removeStatusToast();
                        summary.textContent = `同步失败：${err.message}`;
                        return;
                    } finally {
                        open.disabled = false;
                    }
                }
                openModal();
            };

            if (!connect() || !auto.checked || !state.initialSyncDone) return;
            const today = getBeijingToday();
            const needsSync = !state.records[today] || location.pathname.startsWith('/credit') ||
                Date.now() - state.lastSyncAt >= INCREMENTAL_COOLDOWN_MS;
            setTimeout(async () => {
                if (!auto.checked || conflict() || document.hidden || uid !== resolveUserId()) return;
                if (needsSync) {
                    try { await syncLedger(); }
                    catch (err) { summary.textContent = `同步失败：${err.message}`; return; }
                }
                if (state.records[today] && state.lastToastDay !== today) showSummaryToast();
            }, 2200);
        }

        return { install, layoutBall };
    })();

    // ==================== 模块：WinCheck（中奖检测） ====================
    const WinCheck = (() => {
        let cursor = 0, checking = false;
        let lastCheckedAt = 0;
        // 仅信任当前帖标题和主楼。评论、引用、侧栏以及页面脚本都可能提及其他抽奖。
        const readDraw = (doc, postId) => {
            const config = Util.pageConfig(doc);
            const post = config?.postData;
            if (post && String(post.postId) !== postId) return null;
            const user = (config ? config.user?.member_name :
                doc.querySelector('[data-username]:not(.content-item *, article *)')?.getAttribute('data-username'))?.trim();
            if (!user) return null;
            const title = (post?.title || doc.querySelector('#nsk-frame h1:not(.content-item *), main h1:not(.content-item *), .post-title h1')?.textContent || '').trim();
            const article = doc.querySelector('.content-item[id="0"] article.post-content');
            let body = post?.comments?.find(c => Number(c.floorIndex) === 0)?.markdown || '';
            if (article) {
                article.querySelectorAll('blockquote, pre, code, script, style').forEach(el => el.remove());
                article.querySelectorAll('br, p, li, div, h1, h2, h3, h4').forEach(el => el.append('\n'));
                body = article.textContent;
            }
            const lines = body.replace(/^```[^]*?^```/gm, '').split(/\r?\n/)
                .map(line => line.trim().replace(/^[#*\s]+/, '')).filter(line => line && !line.startsWith('>'));
            const marker = /^(?:[【\[(（]\s*)?(?:本帖|本次抽奖|抽奖)?(?:已开奖|开奖结果|中奖名单)(?=$|[\s:：,，。!！】\])）@*]|恭喜)/;
            const announced = line => marker.test(line) && !/^[\s:：*】）\])]*(?:待|未|暂未|尚未|将于|稍后|敬请期待)/.test(line.replace(marker, ''));
            const titleEnded = announced(title) || /[【\[（(](?:已开奖|开奖结果|中奖名单)[】\]）)]/.test(title);
            if (!titleEnded && !lines.some(announced)) return null;

            // 名字按完整字段比较，不把用户名拼进正则，也不扫描参与者列表。
            const name = user.toLowerCase();
            const isWinner = line => line.replace(marker, '').replace(/\[(@?[^\]]+)\]\([^)]+\)/g, '$1')
                .split(/[\s,，、:：;；!！。()（）【】\[\]*]+/)
                .some(token => token.replace(/^(?:恭喜)?@?/, '').toLowerCase() === name || token.toLowerCase() === name);
            if (announced(title) && isWinner(title)) return { won: true };
            let list = titleEnded;
            for (const line of lines) {
                const result = announced(line) || /^恭喜/.test(line);
                const entry = /^(?:[-*]|\d+[.、])?\s*\[?@/.test(line);
                list = result || (list && entry);
                if (list && isWinner(line)) return { won: true };
            }
            return { won: false };
        };

        const checkWinStatus = async () => {
            if (checking || globalThis.document?.hidden) return;
            lastCheckedAt = Date.now();
            const participated = GM_getValue(Config.WIN_CHECK_KEY) || {};
            const candidates = Object.keys(participated).filter(id => !participated[id].won && !participated[id].ended);
            if (!candidates.length) { cursor = 0; return; }
            const postIds = Array.from({ length: Math.min(2, candidates.length) }, (_, i) => candidates[(cursor + i) % candidates.length]);
            cursor = (cursor + postIds.length) % candidates.length;
            checking = true;
            try { for (const postId of postIds) {
                try {
                    const res = await fetch(`${location.origin}/post-${postId}.html`, { credentials: 'include' });
                    if (!res.ok || (res.url && Util.extractPostId(res.url) !== postId)) continue;
                    const html = await res.text();
                    const draw = readDraw(new DOMParser().parseFromString(html, 'text/html'), postId);
                    if (draw) {
                        participated[postId].ended = true;
                        if (draw.won) {
                            participated[postId].won = true;
                            Util.notify('🎉 恭喜中奖！', `您在「${Util.truncate(participated[postId].title, 20)}」中奖了！`);
                        }
                        GM_setValue(Config.WIN_CHECK_KEY, { ...(GM_getValue(Config.WIN_CHECK_KEY) || {}), [postId]: participated[postId] });
                    }
                } catch {}
            } } finally { checking = false; }
        };

        const monitorLotteryParticipation = () => {
            const postId = Util.extractPostId(location.href);
            if (!postId || !/抽奖|开奖/i.test(document.title)) return;
            setTimeout(() => {
                const config = Util.pageConfig(document);
                const uid = config?.user?.member_id;
                const user = document.querySelector('[data-username]')?.getAttribute('data-username');
                const replied = config?.postData
                    ? uid && String(config.postData.postId) === postId && config.postData.comments?.some(c => c.floorIndex > 0 && c.poster?.uid === uid)
                    : user && Array.from(document.querySelectorAll('.content-item:not([id="0"]) a[href*="/space/"]')).some(a => a.textContent.trim() === user);
                if (replied) {
                    const participated = GM_getValue(Config.WIN_CHECK_KEY) || {};
                    if (!participated[postId]) {
                        participated[postId] = { title: document.title.replace(/ - NodeSeek$/, ''), addedAt: Date.now() };
                        GM_setValue(Config.WIN_CHECK_KEY, participated);
                    }
                }
            }, 2000);
        };

        const checkWhenVisible = () => {
            if (!globalThis.document?.hidden && Date.now() - lastCheckedAt >= Config.WIN_CHECK_INTERVAL) {
                void checkWinStatus();
            }
        };

        return { checkWinStatus, checkWhenVisible, monitorLotteryParticipation };
    })();

    // ==================== 模块：Keyword（关键字监控） ====================
    const Keyword = (() => {
        const getNotifiedPosts = () => {
            try {
                const data = GM_getValue(Config.KEYWORD_NOTIFIED_KEY);
                if (data?.date === Util.getToday() && data.posts && typeof data.posts === 'object') return data.posts;
            } catch {}
            return {};
        };

        const markPostNotified = (postId) => {
            const posts = getNotifiedPosts();
            posts[postId] = 1;
            GM_setValue(Config.KEYWORD_NOTIFIED_KEY, { date: Util.getToday(), posts });
        };

        const matchKeyword = (title, exactList, fuzzyList) => {
            const lower = title.toLowerCase();
            for (const kw of exactList) if (lower.includes(kw.toLowerCase())) return { type: 'exact', kw };
            for (const kw of fuzzyList) if (lower.includes(kw.toLowerCase())) return { type: 'fuzzy', kw };
            return null;
        };

        const normalizeInterval = value => {
            const seconds = Number(value);
            return value !== '' && Number.isFinite(seconds)
                ? Math.max(30, Math.min(1800, Math.round(seconds)))
                : Config.KEYWORD_MONITOR_INTERVAL / 1000;
        };
        const intervalSeconds = () => normalizeInterval(Store.getSetting('keywordInterval'));
        const fetchKeywordMatches = async () => {
            if (!Config.KEYWORD_MONITOR_ENABLED) return [];
            const kw = Store.getKeywords();
            if (!kw.exact.length && !kw.fuzzy.length) return [];
            const posts = await DataSource.fetchPageTitles(Config.HOME_URL, Math.min(120, intervalSeconds()) * 1000);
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
        let reschedule;
        const saveInterval = value => {
            const seconds = normalizeInterval(value);
            Store.saveSetting('keywordInterval', seconds);
            reschedule?.();
            return seconds;
        };
        const startKeywordMonitor = () => {
            if (!Config.KEYWORD_MONITOR_ENABLED || keywordTimer) return;
            let lastCheckedAt = 0;
            const check = async () => {
                if (globalThis.document?.hidden) return;
                lastCheckedAt = Date.now();
                const matches = await fetchKeywordMatches();
                let notified = 0;
                const notifyNew = () => {
                    for (const m of matches) {
                        if (notified >= 3) break;
                        if (getNotifiedPosts()[m.id]) continue;
                        Util.notify(`🔍 ${m.keyword}`, Util.truncate(m.title, 30), () => window.open(m.url, '_blank'));
                        markPostNotified(m.id);
                        notified++;
                    }
                };
                if (navigator.locks) await navigator.locks.request('ns-helper-keyword-notification', notifyNew);
                else notifyNew();
                if (Sidebar.getInstance()) {
                    const card = Sidebar.getInstance().querySelector('.ns-card.keyword');
                    if (card) Sidebar.renderKeywordCard(card, matches);
                }
            };
            setTimeout(check, 3000);
            reschedule = () => {
                if (keywordTimer) clearInterval(keywordTimer);
                keywordTimer = setInterval(check, intervalSeconds() * 1000);
            };
            reschedule();
            if (globalThis.document?.addEventListener) {
                document.addEventListener('visibilitychange', () => {
                    if (!document.hidden && Date.now() - lastCheckedAt >= intervalSeconds() * 1000) void check();
                });
            }
        };

        return { fetchKeywordMatches, matchKeyword, startKeywordMonitor, normalizeInterval, intervalSeconds, saveInterval };
    })();

    // ==================== 模块：AutoPage（自动翻页） ====================
    const AutoPage = (() => {
        let autoPageTimer = null, autoPageCountdown = 0, autoPageRunning = false;
        let intervalSeconds = Config.AUTO_PAGE_INTERVAL, navigating = false;
        const sessionKey = 'ns-helper-auto-page';

        const normalizeInterval = seconds => Number.isFinite(seconds)
            ? Math.max(10, Math.min(300, Math.round(seconds))) : Config.AUTO_PAGE_INTERVAL;
        const getAutoPageInterval = () => normalizeInterval(Store.getSetting('autoPageInterval', Config.AUTO_PAGE_INTERVAL));

        const listRoute = url => {
            const match = /^(\/(?:categories\/[^/]+|award))?(?:\/page-([1-9]\d*))?\/?$/.exec(url.pathname);
            return match && !url.hash ? { base: match[1] || '', page: Number(match[2] || 1) } : null;
        };
        const nextAction = () => {
            const route = listRoute(new URL(location.href));
            if (!route) return { reason: '仅在帖子列表中可用' };
            const more = document.querySelector('#ns-apple-root .ns-load-more, #ns-board-root .wb-stream-more, #ns-tg-root .tg-list-more');
            if (more) {
                const button = more.querySelector('button');
                if (button) return { button, loading: button.disabled };
                if (/已到达底部|已到底部|已加载全部/.test(more.textContent)) return { reason: '已到最后一页' };
                return { loading: true };
            }
            const claudePager = document.querySelector('#ns-claude-code-root .ns-claude-code-pager');
            if (claudePager) {
                const nextBtn = Array.from(claudePager.querySelectorAll('button')).find(b => b.textContent.trim() === '下一页');
                if (nextBtn) return nextBtn.disabled ? { reason: '已到最后一页' } : { button: nextBtn, loading: false };
            }
            const pager = document.querySelector('.nsk-pager, .pagination');
            for (const link of document.querySelectorAll('a.next[href], a[rel="next"][href], .nsk-pager a[href], .pagination a[href]')) {
                if (link.closest('.disabled, [aria-disabled="true"]')) continue;
                const url = new URL(link.href, location.href), next = listRoute(url);
                if (url.origin === location.origin && next?.base === route.base && next.page === route.page + 1) {
                    if (!url.search) url.search = location.search;
                    return { href: url.href };
                }
            }
            if (pager) return { reason: '已到最后一页' };
            return { href: `${location.origin}${route.base}/page-${route.page + 1}${location.search}` };
        };
        const rememberRunning = running => {
            try {
                if (running) sessionStorage.setItem(sessionKey, String(intervalSeconds));
                else sessionStorage.removeItem(sessionKey);
            } catch { /* Storage may be disabled; this page can still run its timer. */ }
        };
        const goToNextPage = () => {
            if (navigating) return;
            const action = nextAction();
            if (action.reason) { stopAutoPage(); return; }
            if (action.loading) { updateAutoPageUI(); return; }
            if (action.button) {
                action.button.click();
                autoPageCountdown = intervalSeconds;
            } else {
                navigating = true;
                clearInterval(autoPageTimer); autoPageTimer = null;
                location.href = action.href;
            }
            updateAutoPageUI();
        };

        const updateAutoPageUI = () => {
            const action = nextAction();
            if (action.reason && autoPageRunning) { stopAutoPage(); return; }
            const timer = document.querySelector('.ns-sidebar .ns-timer');
            const startBtn = document.querySelector('.ns-sidebar .ns-btn.start');
            const stopBtn = document.querySelector('.ns-sidebar .ns-btn.stop');
            const nextBtn = document.querySelector('.ns-sidebar .ns-btn.next');
            if (timer) {
                const text = autoPageRunning ? navigating ? '跳转中…' : `${autoPageCountdown}s` : '停止';
                if (timer.textContent !== text) timer.textContent = text;
                timer.style.color = autoPageRunning ? 'var(--ns-accent)' : 'var(--ns-text-3)';
            }
            if (startBtn) startBtn.style.display = autoPageRunning ? 'none' : 'inline-flex';
            if (stopBtn) stopBtn.style.display = autoPageRunning ? 'inline-flex' : 'none';
            for (const button of [startBtn, nextBtn]) if (button) {
                button.disabled = !!action.reason || !!action.loading || navigating;
                button.title = action.reason || (action.loading ? '正在加载列表' : '');
            }
        };

        const startAutoPage = (interval) => {
            if (autoPageRunning) return;
            if (nextAction().reason) { rememberRunning(false); updateAutoPageUI(); return; }
            autoPageRunning = true;
            intervalSeconds = interval === undefined ? getAutoPageInterval() : normalizeInterval(interval);
            autoPageCountdown = intervalSeconds;
            rememberRunning(true);
            autoPageTimer = setInterval(() => {
                autoPageCountdown = Math.max(0, autoPageCountdown - 1);
                updateAutoPageUI();
                if (autoPageRunning && autoPageCountdown <= 0) goToNextPage();
            }, 1000);
            updateAutoPageUI();
        };

        const stopAutoPage = () => {
            autoPageRunning = false;
            navigating = false;
            rememberRunning(false);
            if (autoPageTimer) { clearInterval(autoPageTimer); autoPageTimer = null; }
            updateAutoPageUI();
        };

        const install = () => {
            let saved;
            try { saved = sessionStorage.getItem(sessionKey); } catch {}
            if (saved !== null && saved !== undefined) startAutoPage(normalizeInterval(Number(saved)));
            else if (Config.AUTO_PAGE_ENABLED) startAutoPage();
            else updateAutoPageUI();
            let timer = 0;
            const schedule = () => { if (!timer) timer = setTimeout(() => { timer = 0; updateAutoPageUI(); }, 100); };
            new MutationObserver(records => {
                if (records.some(record => !record.target.closest?.('.ns-sidebar'))) schedule();
            }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'href'] });
            window.addEventListener('popstate', schedule);
            window.addEventListener('hashchange', schedule);
        };
        return { normalizeInterval, getAutoPageInterval, goToNextPage, startAutoPage, stopAutoPage, install };
    })();

    // ==================== 模块：ConfigBackup（本地配置备份） ====================
    const ConfigBackup = (() => {
        const MAX_BYTES = 4 * 1024 * 1024;
        const settingsKeys = ['sidebarScale', 'sidebarVisible', 'sidebarPosition', 'collapsedCards', 'autoPageInterval', 'keywordInterval', 'showProfileStats'];
        const cardKeys = ['autopage', 'signin-stats', 'settings', 'reply-templates', 'user-marks', 'keyword', 'trade', 'lottery', 'history', 'config-backup'];
        const requireValue = (valid, message) => { if (!valid) throw new Error(message); };
        const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
        const keys = (obj, allowed, label, optional = false) => {
            requireValue(record(obj) && Object.keys(obj).every(k => allowed.includes(k)) &&
                (optional || allowed.every(k => Object.hasOwn(obj, k))), `${label}字段不正确`);
        };
        const pick = (obj, allowed) => {
            requireValue(record(obj), '本地配置格式不正确');
            return Object.fromEntries(allowed.filter(k => Object.hasOwn(obj, k) && obj[k] !== undefined).map(k => [k, obj[k]]));
        };
        const nonblank = s => typeof s === 'string' && s.trim().length > 0;
        const boolean = v => typeof v === 'boolean';
        const inRange = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
        const validate = data => {
            keys(data, ['version', 'ns_settings', 'keywords', 'reply_templates', 'user_marks'], '备份');
            requireValue(data.version === 1, '不支持此备份版本');
            const { ns_settings: s, keywords, reply_templates, user_marks } = data;
            keys(s, settingsKeys, '面板设置', true);
            for (const [k, v] of Object.entries(s)) {
                if (k === 'collapsedCards') {
                    keys(v, cardKeys, '折叠状态', true);
                    requireValue(Object.values(v).every(boolean), '折叠状态必须是开关');
                } else if (k === 'sidebarPosition') {
                    if (v !== null) {
                        keys(v, ['x', 'y', 'rx', 'ry'], '面板位置');
                        if ('rx' in v || 'ry' in v) requireValue(Floating.relative(v), '面板位置比例无效');
                        requireValue(Number.isFinite(v.x) && Number.isFinite(v.y), '面板坐标无效');
                    }
                } else {
                    const valid = k === 'sidebarScale' ? inRange(v, 50, 150) : k === 'autoPageInterval' ? v === AutoPage.normalizeInterval(v)
                        : k === 'keywordInterval' ? v === Keyword.normalizeInterval(v) : boolean(v);
                    requireValue(valid, `面板设置 ${k} 无效`);
                }
            }
            keys(keywords, ['exact', 'fuzzy'], '关键词');
            for (const list of [keywords.exact, keywords.fuzzy]) requireValue(Array.isArray(list) && list.every(nonblank), '关键词列表无效');
            requireValue(Array.isArray(reply_templates) && Array.isArray(user_marks), '模板或用户标记不是列表');
            const ids = new Set();
            for (const item of reply_templates) {
                keys(item, ['id', 'name', 'text'], '回复模板');
                requireValue(nonblank(item.id) && item.id === item.id.trim() && nonblank(item.name) && nonblank(item.text), '模板 ID、名称或内容无效');
                requireValue(!ids.has(item.id), '模板 ID 重复');
                ids.add(item.id);
            }
            const uids = new Set();
            for (const item of user_marks) {
                keys(item, ['uid', 'friend', 'note'], '用户标记');
                requireValue(typeof item.uid === 'string' && /^[1-9]\d*$/.test(item.uid) && String(Number(item.uid)) === item.uid &&
                    Number.isSafeInteger(Number(item.uid)) && !uids.has(item.uid), 'UID 无效或重复');
                requireValue(boolean(item.friend) && typeof item.note === 'string' && (item.friend || nonblank(item.note)), '用户备注或好友标记无效');
                uids.add(item.uid);
            }
            return data;
        };
        const storageKeys = [Config.SETTINGS_KEY, Config.KEYWORD_KEY, Config.REPLY_TEMPLATES_KEY, Config.USER_MARKS_KEY];
        const defaults = () => [{}, { exact: [...Config.KEYWORDS_EXACT], fuzzy: [...Config.KEYWORDS_FUZZY] }, [], {}];
        const readCurrent = () => {
            const fallback = defaults();
            return storageKeys.map((k, i) => GM_getValue(k, fallback[i]) ?? fallback[i]);
        };
        const snapshot = () => {
            const [settings, keywords, templates, marks] = readCurrent();
            const s = pick(settings, settingsKeys);
            if (s.autoPageInterval !== undefined) s.autoPageInterval = AutoPage.normalizeInterval(s.autoPageInterval);
            if (s.keywordInterval !== undefined) s.keywordInterval = Keyword.normalizeInterval(s.keywordInterval);
            if (s.collapsedCards !== undefined) s.collapsedCards = pick(s.collapsedCards, cardKeys);
            if (s.sidebarPosition != null) s.sidebarPosition = pick(s.sidebarPosition, ['x', 'y', 'rx', 'ry']);
            requireValue(Array.isArray(templates) && record(marks), '本地模板或用户标记无效');
            return validate({ version: 1, ns_settings: s, keywords: pick(keywords, ['exact', 'fuzzy']),
                reply_templates: templates.map(t => pick(t, ['id', 'name', 'text'])),
                user_marks: Object.entries(marks).map(([uid, mark]) => ({ uid, ...pick(mark, ['friend', 'note']) })) });
        };
        const restore = data => {
            // 在确认时重新读取；保留本机未导入的偏好及未知设置，不用旧预览覆盖它们。
            const before = readCurrent();
            requireValue(record(before[0]), '本机面板设置无法合并');
            const settings = { ...before[0], ...data.ns_settings };
            if (data.ns_settings.collapsedCards) settings.collapsedCards = { ...before[0].collapsedCards, ...data.ns_settings.collapsedCards };
            const values = [settings, data.keywords, data.reply_templates,
                Object.fromEntries(data.user_marks.map(({ uid, note, friend }) => [uid, { note, friend }]))];
            let index = 0;
            try {
                for (; index < values.length; index++) GM_setValue(storageKeys[index], values[index]);
            } catch {
                let incomplete = false;
                // 含可能写入后才抛错的当前项。无 delete 权限时，未初始化的项恢复为原有效默认值。
                for (let i = index; i >= 0; i--) {
                    try {
                        const now = GM_getValue(storageKeys[i]);
                        if (now !== undefined && JSON.stringify(now) !== JSON.stringify(before[i])) GM_setValue(storageKeys[i], before[i]);
                    } catch { incomplete = true; }
                }
                throw new Error(incomplete ? '回滚未完成，请检查本地配置' : '已撤销本次更改');
            }
        };
        const installCard = card => {
            const body = card.matches('.ns-card-body') ? card : card.querySelector('.ns-card-body');
            body.innerHTML = `<div class="ns-panel">
                <div class="ns-group"><button class="ns-btn" type="button" id="ns-backup-export">下载配置 JSON</button></div>
                <div class="ns-group"><label class="ns-label" for="ns-backup-file">选择本地备份</label>
                    <input class="ns-input" type="file" id="ns-backup-file" accept=".json,application/json"></div>
                <div class="ns-info" id="ns-backup-status" role="status"></div>
                <div class="ns-row"><button class="ns-btn green" type="button" id="ns-backup-confirm" disabled>确认恢复并刷新</button>
                    <button class="ns-btn" type="button" id="ns-backup-cancel" disabled>取消</button></div></div>`;
            const get = id => body.querySelector(`#ns-backup-${id}`);
            const file = get('file'), confirm = get('confirm'), cancel = get('cancel'), status = get('status');
            let generation = 0, pending = null;
            const clear = () => { generation++; pending = null; confirm.disabled = cancel.disabled = true; };
            get('export').onclick = () => {
                clear(); file.value = '';
                try {
                    const blob = new Blob([JSON.stringify(snapshot(), null, 2)], { type: 'application/json' });
                    requireValue(blob.size <= MAX_BYTES, '备份超过 4 MiB');
                    const link = document.createElement('a');
                    link.href = URL.createObjectURL(blob);
                    try {
                        link.download = `nodeseek-helper-v1-${Util.getToday()}.json`;
                        document.body.appendChild(link); link.click();
                    } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 1000); }
                    status.textContent = '已生成配置备份。';
                } catch (e) { status.textContent = `导出失败：${e.message}`; }
            };
            cancel.onclick = () => { clear(); file.value = ''; status.textContent = '已取消，未更改配置。'; };
            file.onchange = async () => {
                clear();
                const selected = file.files[0], ticket = generation;
                if (!selected) { status.textContent = ''; return; }
                cancel.disabled = false;
                status.textContent = '正在校验备份…';
                try {
                    requireValue(selected.size <= MAX_BYTES, '文件超过 4 MiB');
                    const raw = await selected.text();
                    if (ticket !== generation) return;
                    const data = validate(JSON.parse(raw));
                    const { ns_settings: s, keywords: k, reply_templates: t, user_marks: m } = data;
                    status.textContent = `将合并 ${Object.keys(s).length} 项面板设置（其余保留）；将替换全部关键词（精准 ${k.exact.length}、模糊 ${k.fuzzy.length}）、回复模板（${t.length} 条）和用户标记（${m.length} 人）。确认后刷新当前页，未保存的编辑不会保留。`;
                    pending = data; confirm.disabled = false;
                } catch (e) {
                    if (ticket !== generation) return;
                    clear(); file.value = ''; status.textContent = `导入失败：${e instanceof SyntaxError ? '不是有效 JSON' : e.message}`;
                }
            };
            confirm.onclick = () => {
                if (!pending) return;
                const data = pending;
                clear(); file.value = '';
                try { restore(data); } catch (e) { status.textContent = `恢复失败：${e.message}`; return; }
                status.textContent = '已恢复，正在刷新；如未自动刷新，请手动刷新本页。';
                location.reload();
            };
        };
        return { installCard };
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
            const themeRoot = field.closest('#ns-apple-root, #ns-board-root, #ns-tg-root, #ns-claude-code-root');
            if (themeRoot) {
                return field.matches('.ns-composer-textarea, .ns-claude-code-composer-input') &&
                    !!field.closest('.ns-sheet-panel, .tg-composer-wrap, .ns-claude-code-composer-dock') &&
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

    // ==================== 模块：ProfileStats（可见作者资料统计） ====================
    const ProfileStats = (() => {
        const authors = '.ns-post-author[data-author-uid], .wb-row-author > span[data-author-uid], ' +
            '.tg-chat-author[data-author-uid], .ns-author-name[data-author-uid], .tg-peer-name[data-author-uid]';
        const native = '.info-author a[href], .user-card a.Username[href], .user-card .Username a[href], ' +
            '.hover-user-card a[href*="/space/"], .content-item a[href*="/space/"]';
        const header = '.ns-sheet-layer.is-open [role="dialog"][aria-label="用户主页"] .ns-sheet-header';
        const title = `${header} .ns-sheet-header-left strong`;
        const candidates = `${authors}, ${native}, ${title}`;
        const badgeClass = 'ns-helper-profile-stats';
        const explanation = '站方等级是 NodeSeek 账号显示的等级，官方最高 6 级。\n主题旁显示的等级标签，是按鸡腿数续算的超限等级。\n注册天数从账号注册时刻算起，每满 24 小时记一天。\n活跃分为发帖数与评论数之和，由助手计算，仅供参考。';
        const setting = 'showProfileStats';
        const count = value => (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))) &&
            Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : null;
        const uidOf = value => String(count(value) || '');
        const identity = node => {
            if (!node.isConnected || node.closest('.post-content, .ns-prose, .tg-bubble-body, [aria-hidden="true"], [hidden], [inert]')) return '';
            if (node.matches(authors)) return uidOf(node.dataset.authorUid);
            const link = node.matches(title) ? node.closest('.ns-sheet-header').querySelector(':scope > a[href]') : node.matches(native) ? node : null;
            if (!link || link.origin !== location.origin || (!node.matches(title) && !node.textContent.trim())) return '';
            return uidOf(/^\/space\/(\d+)(?:\.html)?\/?$/.exec(link.pathname)?.[1]);
        };
        const summarize = p => {
            const ts = typeof p.created_at === 'string' && /^\d{4}-\d\d-\d\d(?:$|[T ])/.test(p.created_at) ? Date.parse(p.created_at) : NaN;
            const days = Math.floor((Date.now() - ts) / 86400000);
            const posts = count(p.nPost), comments = count(p.nComment);
            const score = posts !== null && comments !== null ? count(posts + comments) : null;
            return `站方等级 ${count(p.rank) ?? '未知'} · 注册 ${days >= 0 ? days + ' 天' : '未知'} · 活跃分 ${score ?? '未知'}`;
        };

        let installed = false;
        const install = () => {
            if (installed) return;
            const toggle = document.getElementById('ns-show-profile-stats');
            if (!toggle) return;
            installed = true;
            GM_addStyle(`
                .${badgeClass}{display:inline-flex;flex-wrap:wrap;align-items:center;gap:0 3px;box-sizing:border-box;min-width:0;max-width:min(100%,320px);margin-inline-start:.35em;padding:2px 6px;border:1px solid var(--ns-border-control,#367859);border-radius:999px;
                    background:linear-gradient(115deg,rgba(255,255,255,.18),transparent),linear-gradient(135deg,#116747,#043d2b);background-clip:padding-box;
                    color:#fff;font:600 11px/1.5 var(--ns-font-sans,system-ui,sans-serif);vertical-align:middle;overflow-wrap:anywhere}
                .${badgeClass} > span{min-width:0;max-width:100%;overflow-wrap:anywhere}
                html.ns-helper-dark .${badgeClass}{border-color:var(--ns-border-control,#61a78b)}
                #ns-board-root .${badgeClass}{border-radius:4px}
                #ns-tg-root .${badgeClass}{border-radius:6px}
                #ns-claude-code-root .${badgeClass}{border-radius:8px}
                ${header}{display:grid;grid-template-columns:34px minmax(0,1fr) 34px;column-gap:8px;min-height:54px;height:auto;padding-block:6px}
                ${header} > .ns-sheet-header-left{grid-column:2;min-width:0;flex-wrap:wrap;justify-content:center;gap:4px 8px;text-align:center}
                ${header} > .ns-sheet-header-left > button{position:absolute;inset-inline-start:14px;inset-block:0;margin-block:auto}
                ${header} > a{grid-column:3;justify-self:end}
                ${title}{min-width:0;max-width:100%;overflow-wrap:anywhere}
                ${header} .${badgeClass}{margin-inline-start:0;justify-content:center}
            `);
            toggle.title = explanation;
            toggle.checked = Store.getSetting(setting, true) === true;
            const bindings = new Map(), cache = new Map(), inFlight = new Map();
            const retryAt = new Map(), failures = new Map();
            let scanTimer = 0, resumeTimer = 0, resumeAt = 0;
            // One timer for both a per-UID retry and the short pause after a failure.
            const scheduleResume = at => {
                if (resumeTimer && resumeAt <= at) return;
                clearTimeout(resumeTimer);
                resumeAt = at;
                resumeTimer = setTimeout(() => { resumeTimer = 0; resumeAt = 0; pump(); }, Math.max(0, at - Date.now()));
            };
            const remember = (uid, text, ttl) => {
                cache.delete(uid);
                cache.set(uid, { text, until: Date.now() + ttl });
                if (cache.size > 256) cache.delete(cache.keys().next().value);
            };
            const render = (node, state, text) => {
                if (!text || !state.visible || identity(node) !== state.uid) return;
                if (!state.badge) {
                    state.badge = document.createElement('small');
                    state.badge.className = badgeClass;
                    state.badge.title = explanation;
                }
                if (state.badge.textContent !== text) {
                    state.badge.replaceChildren(...text.split(' · ').flatMap((part, index) => {
                        const metric = document.createElement('span'); metric.textContent = part;
                        return index ? [document.createTextNode(' · '), metric] : [metric];
                    }));
                }
                if (node.nextSibling !== state.badge) node.after(state.badge);
            };
            const load = async uid => {
                const control = new AbortController();
                inFlight.set(uid, control);
                const timeout = setTimeout(() => control.abort(), 10000);
                try {
                    const res = await fetch(new URL(`/api/account/getInfo/${uid}`, location.origin), {
                        method: 'GET', mode: 'same-origin', credentials: 'same-origin', redirect: 'error', signal: control.signal
                    });
                    if (!res.ok) throw new Error('资料读取失败');
                    const body = await res.json();
                    const p = body?.detail ?? body?.data ?? body;
                    if (body?.success === false || uidOf(p?.member_id) !== uid) throw new Error('无法确认资料 UID');
                    if (control.signal.aborted) return;
                    const text = summarize(p);
                    failures.delete(uid);
                    retryAt.delete(uid);
                    remember(uid, text, 10 * 60000);
                    for (const [node, state] of bindings) {
                        if (state.uid === uid) render(node, state, text);
                    }
                } catch {
                    if (toggle.checked && inFlight.get(uid) === control) {
                        // A transient failure should not hide the badge for the rest of the page's life.
                        const attempt = (failures.get(uid) ?? 0) + 1;
                        failures.set(uid, attempt);
                        const delay = [1000, 3000, 8000][attempt - 1];
                        if (delay) {
                            retryAt.set(uid, Date.now() + delay);
                            for (const [node, state] of bindings) {
                                if (state.uid === uid) state.attempted = false;
                            }
                            scheduleResume(retryAt.get(uid));
                        }
                    }
                } finally {
                    clearTimeout(timeout);
                    if (inFlight.get(uid) === control) inFlight.delete(uid);
                    pump();
                }
            };
            // 每个可见绑定仅主动尝试一次；缓存淘汰、其他组件重绘都不会触发重复查询。
            const pump = () => {
                if (!toggle.checked || document.hidden) return;
                for (const [node, state] of bindings) {
                    if (!state.visible || state.attempted || identity(node) !== state.uid) continue;
                    const hit = cache.get(state.uid);
                    if (hit && hit.until > Date.now()) {
                        state.attempted = true;
                        render(node, state, hit.text);
                    } else if (inFlight.has(state.uid)) state.attempted = true;
                    else if ((retryAt.get(state.uid) ?? 0) > Date.now()) {
                        scheduleResume(retryAt.get(state.uid));
                    } else if (inFlight.size < 2) {
                        if (getComputedStyle(node).visibility !== 'visible' || !node.getClientRects().length) continue;
                        state.attempted = true;
                        retryAt.delete(state.uid);
                        void load(state.uid);
                    }
                }
            };
            const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
                for (const e of entries) {
                    const state = bindings.get(e.target);
                    if (!state) continue;
                    state.visible = e.isIntersecting && e.intersectionRect.width > 0 && e.intersectionRect.height > 0;
                    if (!state.visible) state.attempted = false;
                }
                pump();
            }) : null;
            const scan = () => {
                scanTimer = 0;
                if (!io || !toggle.checked) return;
                for (const [node, state] of bindings) {
                    if (identity(node) !== state.uid) {
                        io.unobserve(node);
                        state.badge?.remove();
                        bindings.delete(node);
                    } else if (state.badge && node.nextSibling !== state.badge) node.after(state.badge);
                }
                for (const node of document.querySelectorAll(candidates)) {
                    if (bindings.has(node)) continue;
                    const uid = identity(node);
                    if (!uid) continue;
                    bindings.set(node, { uid, visible: false, attempted: false, badge: null });
                    io.observe(node);
                }
                pump();
            };
            const schedule = () => { if (!scanTimer && toggle.checked) scanTimer = setTimeout(scan, 60); };
            const mutations = new MutationObserver(schedule);
            const apply = () => {
                mutations.disconnect();
                if (toggle.checked && io) {
                    mutations.observe(document.body, { subtree: true, childList: true, attributes: true,
                        attributeFilter: ['data-author-uid', 'href', 'aria-hidden', 'hidden', 'inert', 'class', 'style'] });
                    schedule();
                } else {
                    io?.disconnect();
                    clearTimeout(scanTimer); scanTimer = 0;
                    clearTimeout(resumeTimer); resumeTimer = 0; resumeAt = 0;
                    retryAt.clear(); failures.clear();
                    for (const state of bindings.values()) state.badge?.remove();
                    bindings.clear();
                    for (const control of inFlight.values()) control.abort();
                    inFlight.clear();
                }
            };
            toggle.addEventListener('change', () => { Store.saveSetting(setting, toggle.checked); apply(); });
            document.addEventListener('visibilitychange', schedule);
            apply();
        };
        return { install };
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

    // ==================== 模块：PostPreview（列表预览与楼层树） ====================
    const PostPreview = (() => {
        const rows = '.post-list:not(.topic-carousel-panel) > .post-list-item, .ns-post-row[data-post-id], .wb-thread-row, .tg-chat-row, .ns-claude-code-feed-row[data-post-id]';
        const floors = '.content-item[id], .ns-prose[data-floor], .ns-comment-item[data-floor], .tg-channel-card[data-floor], .tg-msg-row[data-floor]';
        const owned = '.ns-pp-panel, .ns-pp-trigger, .ns-pp-reader';
        const inflight = new Map(), cache = new Map();
        let preview, reader, observer;
        const node = (tag, text, cls) => {
            const n = document.createElement(tag);
            if (text != null) n.textContent = text;
            if (cls) n.className = cls;
            return n;
        };
        const button = (text, fn) => {
            const b = node('button', text); b.type = 'button';
            b.onclick = e => { e.stopPropagation(); fn(); }; return b;
        };
        const path = (id, page) => `/post-${id}-${page}`;
        const route = (href, base = location.href) => {
            if (!href) return null;
            try {
                const u = new URL(href, base), m = /^\/post-(\d+)-(\d+)(?:\.html)?\/?$/.exec(u.pathname);
                if (u.origin === location.origin && m && +m[1] > 0 && +m[2] > 0) return { id: m[1], page: +m[2], hash: u.hash };
            } catch { /* Not a post link. */ }
            return null;
        };
        const floorNo = v => /^\d+$/.test(v) && Number.isSafeInteger(+v) ? +v : null;
        function reference(body, text, id) {
            // Ordinary links in prose are not replies. Only inspect a leading quote or reply mention.
            const first = body?.firstElementChild;
            const link = first?.matches('blockquote') && first.querySelector('a[href*="#"]');
            const md = /^>\s*@[^\n]*?\s+\[#(\d+)\]\(([^)\s]+)\)/.exec(text);
            if (link || md) {
                const r = route(link ? link.getAttribute('href') : md[2], location.origin + path(id, 1));
                const n = floorNo(r?.hash.slice(1));
                return r?.id === id && n !== null && (link ? link.textContent.trim() === `#${n}` : +md[1] === n) ? n : null;
            }
            return floorNo(/^@[^\s#]+\s+#(\d+)(?=\s|$)/.exec(text)?.[1]);
        }
        const floorNodes = root => [...root.querySelectorAll(floors)].filter(n => !n.closest('.ns-pp-panel, .ns-pp-reader'));
        function fromNode(el, id, page) {
            const floor = floorNo(el.dataset.floor ?? el.id);
            const body = el.matches('.ns-prose') ? el : el.querySelector('article.post-content, .ns-prose');
            if (floor === null || !body) return null;
            const text = body.textContent.trim();
            const author = el.querySelector('.info-author a, [data-author-uid], .author-info a[href*="/space/"]')?.textContent.trim() || '';
            return { floor, page, text, author, parent: reference(body, text, id) };
        }
        function parse(root, id, page) {
            const pd = Util.pageConfig(root)?.postData;
            if (pd && (String(pd.postId) !== id || (pd.postPage != null && +pd.postPage !== page))) throw Error('返回的帖子或页码不符');
            const items = new Map();
            for (const c of Array.isArray(pd?.comments) ? pd.comments : []) {
                const floor = floorNo(c?.floorIndex);
                if (floor === null) continue;
                const text = String(c.markdown || '').trim();
                items.set(floor, { floor, page, text, author: String(c.poster?.name || ''), parent: reference(null, text, id) });
            }
            for (const el of floorNodes(root)) {
                const c = fromNode(el, id, page); if (!c) continue;
                const raw = items.get(c.floor);
                items.set(c.floor, { ...c, text: c.text || raw?.text || '', author: c.author || raw?.author || '', parent: c.parent ?? raw?.parent ?? null });
            }
            if (!items.size && !Array.isArray(pd?.comments)) throw Error('未找到可读取的帖子');
            let total = Math.max(page, floorNo(pd?.postPageCount) || 1);
            for (const a of root.querySelectorAll('.nsk-pager a[href]')) {
                const r = route(a.getAttribute('href')); if (r?.id === id) total = Math.max(total, r.page);
            }
            return { items, total };
        }
        function load(id, page) {
            const key = path(id, page), hit = cache.get(key);
            if (hit?.expires > Date.now()) return Promise.resolve(hit.data);
            if (!inflight.has(key)) {
                const promise = (async () => {
                    const res = await fetch(key, { credentials: 'same-origin', mode: 'same-origin' });
                    const final = res.url && route(res.url);
                    if (!res.ok || (res.url && (final?.id !== id || final.page !== page))) throw Error('帖子加载失败');
                    // Inert template: no scripts, subresource loads, or remote nodes in the live DOM.
                    const template = node('template'); template.innerHTML = await res.text();
                    const data = parse(template.content, id, page);
                    cache.delete(key); cache.set(key, { data, expires: Date.now() + 60_000 });
                    if (cache.size > 48) cache.delete(cache.keys().next().value);
                    return data;
                })().finally(() => inflight.delete(key));
                inflight.set(key, promise);
            }
            return inflight.get(key);
        }
        function renderFloors(root, list, tree, locate, collapsed) {
            const branches = new Map();
            for (const c of [...list.values()].sort((a, b) => a.floor - b.floor)) {
                const el = node('div', null, 'ns-pp-floor'); el.dataset.ppFloor = c.floor;
                const head = node('div', `#${c.floor}${c.author ? ' · ' + c.author : ''}`, 'ns-pp-meta');
                if (tree) head.append(button('定位', () => locate(c)));
                el.append(head, node('div', c.text || '（无文字内容）', 'ns-pp-text'));
                // Only earlier floors can own children: malformed references cannot form cycles.
                const parent = tree && branches.get(c.parent);
                if (parent) {
                    if (!parent.children) {
                        const d = node('details'); d.open = !collapsed.has(c.parent);
                        d.append(node('summary', '分支回复')); parent.el.append(d); parent.children = d;
                        d.ontoggle = () => { if (d.isConnected) d.open ? collapsed.delete(c.parent) : collapsed.add(c.parent); };
                    }
                    parent.children.append(el);
                } else root.append(el);
                branches.set(c.floor, { el });
            }
            if (![...list.keys()].some(n => n > 0)) root.append(node('p', '本页暂无回复', 'ns-pp-state'));
        }
        function reveal(el) {
            if (!el) return;
            el.scrollIntoView({ block: 'center' });
            el.animate?.([{ outline: '2px solid currentColor' }, { outline: '2px solid transparent' }], 1100);
        }
        function closePreview() {
            if (!preview) return;
            preview.trigger.setAttribute('aria-expanded', 'false'); preview.box.remove(); preview = null;
        }
        async function show(s, page, targetFloor) {
            const token = ++s.token; s.page = page;
            const bar = node('div', null, 'ns-pp-bar'), content = node('div', null, 'ns-pp-content');
            const status = node('p', '正在加载…', 'ns-pp-state');
            status.setAttribute('role', 'status'); content.append(status);
            content.setAttribute('aria-busy', 'true'); s.box.setAttribute('aria-label', '帖子预览');
            const close = button('收起', () => { closePreview(); s.trigger.focus({ preventScroll: true }); });
            const original = node('a', '打开原帖'); original.href = path(s.id, page);
            original.addEventListener('click', e => {
                if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                if (Theme.navigateInPlace(original.href)) e.preventDefault();
            });
            bar.append(close, original); s.box.replaceChildren(bar, content);
            const current = () => preview === s && s.token === token && s.box.isConnected;
            try {
                const data = s.pages.get(page) || await load(s.id, page);
                if (!current()) return;
                s.pages.set(page, data);
                const prev = button('上一页', () => show(s, page - 1)), next = button('下一页', () => show(s, page + 1));
                prev.disabled = page <= 1; next.disabled = page >= data.total;
                const toggle = button(s.tree ? '平铺视图' : '树状视图', () => { s.tree = !s.tree; show(s, page); });
                toggle.setAttribute('aria-pressed', String(s.tree));
                const pageStatus = node('span', `${page} / ${data.total}`, 'ns-pp-page');
                pageStatus.setAttribute('aria-label', `第 ${page} 页，共 ${data.total} 页`);
                bar.prepend(prev, pageStatus, next, toggle);
                const list = new Map();
                if (s.tree) for (const p of s.pages.values()) for (const [n, c] of p.items) list.set(n, c);
                else {
                    const op = s.pages.get(1)?.items.get(0); if (op) list.set(0, op);
                    for (const [n, c] of data.items) list.set(n, c);
                }
                content.replaceChildren();
                renderFloors(content, list, s.tree, c => { s.tree = false; show(s, c.page, c.floor); }, s.collapsed);
                if (targetFloor != null) reveal(content.querySelector(`[data-pp-floor="${targetFloor}"]`));
            } catch {
                if (current()) {
                    const error = node('div', null, 'ns-pp-state is-error'); error.setAttribute('role', 'status');
                    error.append(node('span', '无法读取本页。'), button('重试', () => show(s, page)));
                    content.replaceChildren(error);
                }
            } finally {
                if (current()) content.setAttribute('aria-busy', 'false');
            }
        }
        const rowId = row => row.matches('.ns-post-row, .ns-claude-code-feed-row') ? (/^[1-9]\d*$/.test(row.dataset.postId) && row.dataset.postId) :
            route(row.querySelector('.post-title a[href], a.wb-row-title, a.tg-chat-title')?.getAttribute('href'))?.id;
        function wire(row) {
            if (!rowId(row)) return;
            const mount = row.querySelector('.ns-post-meta, .wb-row-foot, .tg-chat-badges, .ns-claude-code-row-meta, .post-title') || row;
            if (mount.querySelector(':scope > .ns-pp-trigger')) return;
            const trigger = button('预览', () => {
                const id = rowId(row), same = preview?.trigger === trigger;
                closePreview(); if (!id || same) return;
                const box = node(row.tagName === 'LI' ? 'li' : 'section', null, 'ns-pp-panel');
                row.after(box); trigger.setAttribute('aria-expanded', 'true');
                preview = { id, row, trigger, box, token: 0, tree: false, pages: new Map(), collapsed: new Set() };
                show(preview, 1);
            });
            trigger.className = 'ns-pp-trigger'; trigger.setAttribute('aria-expanded', 'false'); mount.append(trigger);
        }
        function removeReader() {
            if (!reader) return;
            reader.root.classList.remove('ns-pp-tree-on'); reader.box.remove(); reader = null;
        }
        function paintReader(s) {
            const sources = new Map();
            for (const el of floorNodes(s.root)) {
                const c = fromNode(el, s.id, s.page);
                if (c) { s.items.set(c.floor, c); sources.set(c.floor, el); }
            }
            s.root.classList.toggle('ns-pp-tree-on', s.tree);
            s.box.classList.toggle('is-tree', s.tree);
            s.toggle.textContent = s.tree ? '平铺视图' : '树状视图'; s.toggle.setAttribute('aria-pressed', String(s.tree));
            s.body.replaceChildren();
            if (!s.tree) return;
            renderFloors(s.body, s.items, true, c => {
                const original = sources.get(c.floor);
                if (!original?.isConnected) { location.assign(`${path(s.id, c.page)}#${c.floor}`); return; }
                s.tree = false; paintReader(s); reveal(original);
            }, s.collapsed);
            // Native pagination normally unloads the document. Fetch adjacent pages into this tree on demand.
            if (!s.native) return;
            const total = s.total || (s.total = parse(document, s.id, s.page).total);
            const bar = node('div', null, 'ns-pp-bar'); s.body.prepend(bar);
            const adjacent = [Math.min(...s.loaded) - 1, Math.max(...s.loaded) + 1];
            adjacent.forEach((p, i) => {
                if (p < 1 || p > total) return;
                const b = button(s.failed === p ? '重试' : i ? '加载下一页' : '加载上一页', async () => {
                    if (s.pending) return;
                    s.pending = p; b.disabled = true;
                    try {
                        const data = await load(s.id, p);
                        if (reader !== s) return;
                        for (const [n, c] of data.items) if (!s.items.has(n)) s.items.set(n, c);
                        s.loaded.add(p); s.total = data.total; s.failed = null;
                    } catch { s.failed = p; }
                    finally { s.pending = null; if (reader === s) paintReader(s); }
                });
                b.disabled = !!s.pending; bar.append(b);
            });
        }
        function syncReader(dirty) {
            let root = document.querySelector('.ns-sheet-panel .ns-article-wrap:has([data-floor]), .tg-chat-canvas:has(.tg-msg-row) .tg-stream-inner');
            let r, native = false;
            if (root && !root.closest('[aria-hidden="true"]')) {
                const panel = root.closest('.ns-sheet-panel, .tg-chat-canvas');
                r = route(panel.querySelector('.ns-sheet-header a[href*="/post-"], .tg-chat-header a[href*="/post-"]')?.getAttribute('href')) || route(location.href);
            } else {
                native = true; r = route(location.href);
                root = r && document.querySelector('.content-item[id]:has(article.post-content)')?.parentElement;
            }
            if (!root || !r) { removeReader(); return; }
            if (reader?.root === root && reader.id === r.id && reader.page === r.page && reader.box.isConnected) {
                if (dirty && reader.tree) paintReader(reader);
                return;
            }
            removeReader();
            const box = node('section', null, 'ns-pp-reader'), body = node('div', null, 'ns-pp-content');
            box.setAttribute('aria-label', '评论树阅读工具');
            const s = { root, box, body, id: r.id, page: r.page, tree: false, native, loaded: new Set([r.page]), items: new Map(), collapsed: new Set() };
            s.toggle = button('树状视图', () => { s.tree = !s.tree; paintReader(s); });
            s.toggle.setAttribute('aria-pressed', 'false'); box.append(s.toggle, body);
            const first = floorNodes(root)[0]; if (!first) return;
            const tgStream = root.matches('.tg-stream-inner');
            if (tgStream) root.closest('.tg-chat-canvas').querySelector('.tg-chat-header')?.after(box);
            else if (!native) root.prepend(box); else first.before(box);
            reader = s;
        }
        function install() {
            if (observer) return;
            GM_addStyle(`
                :is(.ns-pp-panel,.ns-pp-reader,.ns-pp-trigger){--pp-surface:var(--ns-bg-surface,#fff);--pp-soft:var(--ns-bg-elevated,#f5f6f8);--pp-ink:var(--ns-text-primary,#1e2530);--pp-muted:var(--ns-text-secondary,#596273);--pp-border:var(--ns-border-subtle,#d2d7df);--pp-control:var(--ns-border-control,#aeb6c3);--pp-accent:var(--ns-accent,#0071e3);--pp-accent-soft:var(--ns-accent-soft,#eaf3ff);--pp-radius:14px;--pp-button-radius:999px;font-family:var(--ns-font-sans,system-ui,sans-serif)}
                html.ns-helper-dark :is(.ns-pp-panel,.ns-pp-reader,.ns-pp-trigger){--pp-surface:var(--ns-bg-surface,#202228);--pp-soft:var(--ns-bg-elevated,#292d35);--pp-ink:var(--ns-text-primary,#e9edf4);--pp-muted:var(--ns-text-secondary,#b6bdca);--pp-border:var(--ns-border-subtle,#454b55);--pp-control:var(--ns-border-control,#667180);--pp-accent:var(--ns-accent,#71acff);--pp-accent-soft:var(--ns-accent-soft,#26384e)}
                .ns-pp-trigger,:is(.ns-pp-panel,.ns-pp-reader) button,.ns-pp-bar a{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;min-height:28px;max-width:100%;padding:3px 9px;border:1px solid var(--pp-control);border-radius:var(--pp-button-radius);font:500 12px/1.5 var(--ns-font-sans,system-ui,sans-serif);color:var(--pp-muted);background:var(--pp-surface);text-decoration:none;white-space:normal;overflow-wrap:anywhere;cursor:pointer;transition:background 120ms ease,border-color 120ms ease,color 120ms ease}
                .ns-pp-trigger{flex:none;margin-inline:4px}
                .ns-pp-trigger:hover,:is(.ns-pp-panel,.ns-pp-reader) button:not(:disabled):hover,.ns-pp-bar a:hover{background:var(--pp-soft);color:var(--pp-ink);border-color:var(--pp-muted)}
                .ns-pp-trigger[aria-expanded=true],:is(.ns-pp-panel,.ns-pp-reader) button[aria-pressed=true]{background:var(--pp-accent-soft);border-color:var(--pp-accent);color:var(--pp-accent)}
                .ns-pp-trigger:focus-visible,:is(.ns-pp-panel,.ns-pp-reader) :is(button,a,summary):focus-visible{outline:2px solid var(--pp-accent);outline-offset:2px}
                :is(.ns-pp-panel,.ns-pp-reader){box-sizing:border-box;display:block;flex-shrink:0;min-width:0;max-width:calc(100% - 24px);margin:10px 12px 14px;padding:10px;border:1px solid var(--pp-border);border-radius:var(--pp-radius);background:var(--pp-surface);color:var(--pp-ink);box-shadow:var(--ns-shadow-card,0 2px 8px #1420380a);list-style:none;font-size:13px;line-height:1.65;text-align:start}
                .ns-pp-reader:not(.is-tree){padding:8px 10px;box-shadow:none}
                .ns-pp-bar,.ns-pp-meta{display:flex;align-items:center;flex-wrap:wrap;min-width:0;gap:6px}
                .ns-pp-bar{padding-bottom:9px;border-bottom:1px solid var(--pp-border)}
                .ns-pp-page{color:var(--pp-muted);font-size:11px;font-variant-numeric:tabular-nums;white-space:nowrap}
                .ns-pp-bar a{margin-inline-start:auto}
                :is(.ns-pp-panel,.ns-pp-reader) button:disabled{opacity:.45;cursor:default}
                .ns-pp-content{box-sizing:border-box;min-width:0;max-height:min(56vh,560px);overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:thin;padding:3px}
                .ns-pp-reader > .ns-pp-content:empty{display:none}
                .ns-pp-reader.is-tree > .ns-pp-content{margin-top:9px;border-top:1px solid var(--pp-border);padding-top:9px}
                .ns-pp-floor{box-sizing:border-box;min-width:0;padding:10px 2px;border-bottom:1px solid var(--pp-border)}
                .ns-pp-floor:last-child{border-bottom:0}
                .ns-pp-meta{margin-bottom:5px;font-size:11px;font-weight:500;line-height:1.6;color:var(--pp-muted);overflow-wrap:anywhere}
                .ns-pp-meta button{min-height:24px;padding:1px 7px;margin-inline-start:auto;font-size:11px}
                .ns-pp-text{min-width:0;white-space:pre-wrap;overflow-wrap:anywhere}
                .ns-pp-floor details{box-sizing:border-box;min-width:0;margin-top:8px;border-inline-start:2px solid var(--pp-accent-soft);padding-inline-start:10px}
                .ns-pp-floor details details details{padding-inline-start:0;border-inline-start:0}
                .ns-pp-floor details details details > .ns-pp-floor{padding-inline:0}
                .ns-pp-floor summary{width:fit-content;max-width:100%;padding:2px 6px;border-radius:4px;color:var(--pp-accent);background:var(--pp-accent-soft);cursor:pointer;font-size:11px}
                .ns-pp-state{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px;min-height:64px;margin:6px 0;padding:10px;color:var(--pp-muted);font-size:12px;text-align:center}
                .ns-pp-state.is-error{color:var(--ns-danger,#bb3c42);background:var(--ns-danger-soft,#fff0f0);border-radius:8px}
                #ns-board-root :is(.ns-pp-panel,.ns-pp-reader,.ns-pp-trigger){--pp-radius:6px;--pp-button-radius:5px}
                #ns-board-root :is(.ns-pp-panel,.ns-pp-reader){margin:6px 10px 10px;max-width:calc(100% - 20px);padding:8px;box-shadow:none;font-size:12px}
                #ns-board-root .ns-pp-floor{padding-block:7px}
                #ns-tg-root :is(.ns-pp-panel,.ns-pp-reader){--pp-surface:var(--tg-channel-card);--pp-soft:var(--tg-input-bg);--pp-radius:12px;box-shadow:var(--tg-channel-card-shadow)}
                #ns-tg-root .ns-pp-floor{margin-top:8px;padding:8px 10px;border:1px solid var(--tg-bubble-in-border);border-radius:12px 12px 12px 4px;background:var(--tg-bubble-in);box-shadow:var(--tg-bubble-in-shadow)}
                #ns-tg-root .ns-pp-floor .ns-pp-floor{padding:7px 0 2px;border:0;border-radius:0;box-shadow:none}
                #ns-tg-root .ns-pp-reader{margin-block:8px;max-height:65vh;overflow:hidden}
                #ns-tg-root .ns-pp-reader > .ns-pp-content{max-height:48vh}
                .ns-pp-tree-on :is(.content-item[id],.ns-prose[data-floor],.ns-comment-item[data-floor],.tg-channel-card[data-floor],.tg-msg-row[data-floor]){display:none!important}
                @media(prefers-reduced-motion:reduce){.ns-pp-trigger,:is(.ns-pp-panel,.ns-pp-reader) button,.ns-pp-bar a{transition:none}}
            `);
            let timer = 0, dirty = false;
            const scan = () => {
                timer = 0;
                if (preview && (!preview.trigger.isConnected || rowId(preview.row) !== preview.id)) closePreview();
                for (const row of document.querySelectorAll(rows)) wire(row);
                syncReader(dirty); dirty = false;
            };
            const schedule = () => { if (!timer) timer = setTimeout(scan, 50); };
            observer = new MutationObserver(records => {
                for (const rec of records) {
                    const el = rec.target.nodeType === 1 ? rec.target : rec.target.parentElement;
                    if (!el || el.closest(owned + ', .ns-sidebar, .ns-pp-floor, .ns-pp-bar')) continue;
                    if (rec.type === 'childList' && [...rec.addedNodes, ...rec.removedNodes].every(n => n.matches?.(owned))) continue;
                    if (reader?.root.contains(el)) dirty = true;
                    schedule();
                }
            });
            observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true, attributeFilter: ['href', 'aria-hidden', 'data-post-id', 'data-floor'] });
            window.addEventListener('popstate', schedule); scan();
        }
        return { install };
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
        const isVisible = sidebar => !sidebar.classList.contains('ns-hidden') && getComputedStyle(sidebar).display !== 'none';

        // 入口保存可移动范围内的比例；面板根据实际缩放尺寸选择展开方向，始终留在可视区域。
        const layoutPosition = () => {
            const btn = toggleBtnRef, sidebar = getInstance();
            if (!btn || !sidebar) return;
            const view = Floating.viewport();
            const { width, left, top } = view;
            const bounds = Floating.bounds(btn, view);
            if (position && !Floating.relative(position) && btn.offsetWidth) {
                position = Floating.save(bounds, position.x, position.y);
                Store.saveSetting('sidebarPosition', position);
            }
            const { x, y } = position && Floating.relative(position) ? Floating.restore(bounds, position)
                : { x: bounds.right, y: Math.min(bounds.bottom, top + 60) };
            const buttonWidth = bounds.w, buttonHeight = bounds.h;
            const anchorX = `clamp(8px, ${x}px, 100% - ${buttonWidth + 8}px)`;
            const anchorY = `clamp(8px, ${y}px, 100% - ${buttonHeight + 8}px)`;
            btn.style.left = anchorX;
            btn.style.right = 'auto';
            btn.style.top = anchorY;
            SigninStats.layoutBall(btn);
            const scale = Store.getScale() / 100;
            sidebar.style.maxWidth = `calc((min(100%, ${width}px) - 16px) / ${scale})`;
            const below = view.bottom - y - buttonHeight - 16;
            const above = y - top - 16;
            const upwards = below < Math.min(240, sidebar.scrollHeight * scale) && above > below;
            const availableHeight = upwards ? `${anchorY} - ${top + 16}px` : `min(100%, ${view.bottom}px) - ${anchorY} - ${buttonHeight + 16}px`;
            sidebar.style.maxHeight = `max(1px, (${availableHeight}) / ${scale})`;
            const panelWidth = sidebar.offsetWidth * scale;
            const alignRight = !position || x + panelWidth > view.right - 8;
            const endInset = `100% - ${anchorX} - ${buttonWidth}px`;
            sidebar.style.left = alignRight ? 'auto' : `clamp(8px, ${anchorX}, 100% - ${panelWidth + 8}px)`;
            sidebar.style.right = alignRight ? `clamp(max(8px, 100% - ${view.right - 8}px), ${endInset}, 100% - ${left + panelWidth + 8}px)` : 'auto';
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
                position = Floating.save(Floating.bounds(btn, Floating.viewport()), dragState.x + dx, dragState.y + dy);
                layoutPosition();
                event.preventDefault();
            }, { passive: false });
            window.addEventListener('pointerup', finishDrag);
            window.addEventListener('pointercancel', finishDrag);
            btn.addEventListener('lostpointercapture', finishDrag);
            window.addEventListener('blur', () => finishDrag());
            window.addEventListener('resize', layoutPosition);
            window.visualViewport?.addEventListener('resize', layoutPosition);
            window.visualViewport?.addEventListener('scroll', layoutPosition);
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
            if (dragState || !pointerInside || !sidebar || isVisible(sidebar)) return;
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
                if (!isVisible(sidebar)) hoverOpenTimer = setTimeout(showForHover, 150);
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
            btn.type = 'button';
            btn.className = 'ns-toggle-btn';
            btn.textContent = '📌 助手';
            btn.title = `拖动移动 / 悬浮预览 / 点击固定${Theme.active ? `（已适配 ${Theme.active.name} 主题）` : ''}`;
            btn.onclick = () => {
                if (suppressDragClick) { suppressDragClick = false; return; }
                clearHoverTimers();
                const sidebar = document.querySelector('.ns-sidebar');
                if (sidebar) {
                    const visible = isVisible(sidebar);
                    if (visible && peekOpen) {
                        // 悬浮预览中点击 → 固定打开
                        peekOpen = false;
                        Store.setSidebarVisible(true);
                        return;
                    }
                    const toShow = !visible;
                    sidebar.classList.toggle('ns-hidden', visible);
                    sidebar.classList.toggle('ns-force-show', toShow);
                    if (toShow) layoutPosition();
                    btn.classList.toggle('active', visible);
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
                                <div class="ns-auto-page-actions">
                                    <button type="button" class="ns-btn green start">启动</button>
                                    <button type="button" class="ns-btn red stop" style="display:none">停止</button>
                                    <button type="button" class="ns-btn blue next">下页</button>
                                </div>
                            </div>
                            <div class="ns-row">
                                <span class="ns-info">间隔(秒):</span>
                                <input type="number" class="ns-input small" id="ns-interval" value="${interval}" min="10" max="300">
                            </div>
                        </div>
                    </div>
                </div>
                <div class="ns-card signin-stats" data-card="signin-stats">
                    <div class="ns-card-header"><span class="ns-card-title"><i class="ns-dot"></i>🍗 签到鸡腿统计</span><span class="ns-card-toggle">−</span></div>
                    <div class="ns-card-body">
                        <div class="ns-panel">
                            <div data-summary role="status" class="ns-info">首次同步后自动更新，可随时关闭</div>
                            <div class="ns-row" style="margin:8px 0 0">
                                <label hidden class="ns-info"><input type="checkbox" data-auto> 自动更新</label>
                                <button type="button" class="ns-btn blue" data-open>同步账簿</button>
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
                                        <button type="button" class="ns-zoom-btn" id="ns-zoom-down">−</button>
                                        <span class="ns-zoom-value" id="ns-zoom-value">${scale}%</span>
                                        <button type="button" class="ns-zoom-btn" id="ns-zoom-up">+</button>
                                    </div>
                                    <button type="button" class="ns-btn blue" id="ns-zoom-reset">重置</button>
                                </div>
                            </div>
                            <div class="ns-group">
                                <div class="ns-label">面板位置</div>
                                <div class="ns-row" style="margin-bottom:0">
                                    <span class="ns-info">拖动「📌 助手」可移动</span>
                                    <button type="button" class="ns-btn blue" id="ns-position-reset">重置位置</button>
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
                            <div class="ns-group">
                                <label class="ns-label" for="ns-kw-interval">监控间隔（30–1800 秒）</label>
                                <input type="number" class="ns-input" id="ns-kw-interval" min="30" max="1800" value="${Keyword.intervalSeconds()}">
                            </div>
                            <button type="button" class="ns-btn green" id="ns-save-kw" style="width:100%;margin-top:4px">保存关键字</button>
                            <div class="ns-group"><label><input type="checkbox" id="ns-show-profile-stats"> 显示作者资料统计</label></div>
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
                <div class="ns-card" data-card="history">
                    <div class="ns-card-header"><span class="ns-card-title"><i class="ns-dot"></i>浏览历史</span><span class="ns-card-toggle">−</span></div>
                    <div class="ns-card-body"></div>
                </div>
                <div class="ns-card" data-card="config-backup">
                    <div class="ns-card-header"><span class="ns-card-title"><i class="ns-dot"></i>配置备份</span><span class="ns-card-toggle">−</span></div>
                    <div class="ns-card-body"></div>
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
            const collapsedByDefault = ['settings', 'reply-templates', 'user-marks', 'history', 'config-backup'];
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
            const intervalInput = sidebar.querySelector('#ns-interval');
            const saveInterval = () => {
                const seconds = AutoPage.normalizeInterval(intervalInput.valueAsNumber);
                intervalInput.valueAsNumber = seconds;
                Store.saveSetting('autoPageInterval', seconds);
                return seconds;
            };
            intervalInput.onchange = saveInterval;
            sidebar.querySelector('.ns-btn.start').onclick = e => { e.stopPropagation(); AutoPage.startAutoPage(saveInterval()); };
            sidebar.querySelector('.ns-btn.stop').onclick = e => { e.stopPropagation(); AutoPage.stopAutoPage(); };
            sidebar.querySelector('.ns-btn.next').onclick = e => { e.stopPropagation(); AutoPage.goToNextPage(); };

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
                const input = sidebar.querySelector('#ns-kw-interval');
                input.value = Keyword.saveInterval(input.value);
                Store.saveKeywords(parse(document.getElementById('ns-kw-exact').value), parse(document.getElementById('ns-kw-fuzzy').value));
                e.target.textContent = '已保存 ✓';
                const card = sidebar.querySelector('.ns-card.keyword');
                if (card) renderKeywordCard(card, await Keyword.fetchKeywordMatches());
                setTimeout(() => e.target.textContent = '保存关键字', 1500);
            };

            SigninStats.install(sidebar.querySelector('[data-card="signin-stats"]'));
            ReadingHistory.installCard(sidebar.querySelector('[data-card="history"] .ns-card-body'));
            ConfigBackup.installCard(sidebar.querySelector('[data-card="config-backup"] .ns-card-body'));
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
                body.innerHTML = `<div class="ns-empty">暂无匹配<br><span style="font-size:8px;color:#bbb">${Util.escapeHtml(Util.truncate(all, 25))}</span></div>`;
                return;
            }
            body.innerHTML = items.slice(0, 6).map(i => `
                <div class="ns-item ns-keyword-match ${i.visited?'visited':''}" data-id="${i.id}">
                    <a href="${Util.escapeHtml(i.url)}" title="${Util.escapeHtml(i.title)}">
                        <div class="ns-item-row">
                            <span class="ns-tag ${i.matchType === 'exact' ? 'exact' : 'fuzzy'}">${Util.escapeHtml(i.tag)}</span>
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
            if (!items?.length) { body.innerHTML = `<div class="ns-empty">${Util.escapeHtml(emptyText)}</div>`; return; }
            body.innerHTML = items.map(i => `
                <div class="ns-item ${i.visited?'visited':''}" data-id="${i.id}">
                    <a href="${Util.escapeHtml(i.url)}" title="${Util.escapeHtml(i.title)}">
                        <div class="ns-item-row">
                            <span class="ns-tag ${['buy', 'sell'].includes(i.type) ? i.type : 'lottery'}">${Util.escapeHtml(i.tag)}</span>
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
        console.log('[NS助手] v2.11.0' + (Theme.active ? `（已适配 ${Theme.active.name} 主题）` : ''));
        // 主题适配：检测 + 深浅色跟随监听
        Theme.watch();
        ReadingHistory.watch();
        Visited.markVisitedPostsOnPage();
        const observer = new MutationObserver(records => {
            if (records.some(record => !record.target.closest?.('.ns-sidebar'))) Visited.markVisitedPostsOnPage();
        });
        observer.observe(document.body, { childList: true, subtree: true });
        void Checkin.doCheckin().catch(e => console.warn('[NS助手] 签到任务失败:', e));
        WinCheck.monitorLotteryParticipation();
        setTimeout(WinCheck.checkWinStatus, 5000);
        setInterval(WinCheck.checkWinStatus, Config.WIN_CHECK_INTERVAL);
        document.addEventListener('visibilitychange', WinCheck.checkWhenVisible);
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
            PostPreview.install();
            ProfileStats.install();
            AutoPage.install();
            await Sidebar.loadSidebarData(sidebar);
        }, 500);
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
