(() => {
    const params = new URLSearchParams(location.search);
    const prefix = `ns-helper-panel-test:${params.get('session') || 'preview'}:`;
    const themes = { 'apple-ui': 'ns-apple', 'modern-board': 'ns-board', tg: 'ns-tg' };
    const theme = themes[params.get('theme') || 'apple-ui'];
    if (theme) document.documentElement.classList.add(`${theme}-active`);
    document.documentElement.setAttribute('data-ns-theme', params.get('mode') === 'dark' ? 'dark' : 'light');
    if (params.has('themeCss')) {
        const installThemeCss = async () => {
            const themeId = params.get('theme') || 'apple-ui';
            const sheets = { 'apple-ui': ['tokens', 'shell'], 'modern-board': ['tokens', 'overlays', 'workbench'], tg: ['tokens', 'overlays', 'tg'] }[themeId];
            await Promise.all(sheets.map(sheet => new Promise((resolve, reject) => {
                const link = document.createElement('link');
                link.rel = 'stylesheet'; link.href = `/theme/${themeId}/${sheet}.css`;
                link.onload = resolve; link.onerror = reject; document.head.append(link);
            })));
            document.documentElement.dataset.themeCssReady = 'true';
        };
        if (params.get('themeCss') === 'after') window.addEventListener('load', installThemeCss, { once: true });
        else installThemeCss();
    }

    window.GM_getValue = (key, fallback) => {
        const value = localStorage.getItem(prefix + key);
        return value === null ? fallback : JSON.parse(value);
    };
    window.GM_setValue = (key, value) => localStorage.setItem(prefix + key, JSON.stringify(value));
    window.GM_addStyle = (css) => {
        const style = document.createElement('style');
        style.textContent = css;
        document.head.appendChild(style);
    };
    window.GM_notification = () => {};
    // Geometry checks use final layout; manual previews retain the real transitions.
    if (params.get('motion') === 'off') GM_addStyle('.ns-sidebar, .ns-toggle-btn { transition: none !important; }');
    if (params.get('resizeObserver') === 'off') window.ResizeObserver = undefined;
    // Profile-stat unit pages control intersection only; document visibility stays browser-owned.
    if (params.get('profileStatsTest') === 'true') {
        window.IntersectionObserver = class {
            constructor(callback) { this.callback = callback; this.targets = new Set(); }
            observe(target) {
                this.targets.add(target);
                const rect = target.getBoundingClientRect();
                queueMicrotask(() => this.callback([{ target, isIntersecting: true,
                    intersectionRect: { width: rect.width, height: rect.height } }]));
            }
            unobserve(target) { this.targets.delete(target); }
            disconnect() { this.targets.clear(); }
        };
    }
    if (!GM_getValue('ns_settings')) {
        GM_setValue('ns_settings', { sidebarVisible: params.get('visible') !== 'false', sidebarScale: 100 });
    }
    GM_setValue('ns_last_checkin', new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10));

    const escape = text => text.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    const tradeTitle = '出售 VPS CN2 大容量服务器，完整标题应根据面板实际宽度显示，而不是提前按字符截断 <特别版> & 测试';
    const lotteryTitle = '免费服务器体验活动，完整活动标题同样需要保留全部文字，根据实际可用空间决定省略位置';
    window.fetch = async (input) => {
        const url = new URL(String(input), location.origin);
        if (url.origin !== location.origin || !['/', '/categories/trade'].includes(url.pathname)) {
            throw new Error(`Unexpected fixture request: ${url}`);
        }
        return new Response(`<main>
            <a href="${location.origin}/post-123-1.html">${escape(tradeTitle)}</a>
            <a href="${location.origin}/post-456-1.html">【抽奖】${escape(lotteryTitle)}</a>
        </main>`, { status: 200, headers: { 'Content-Type': 'text/html' } });
    };
    window.fixtureEvents = [];
    for (const type of ['mouseenter', 'mouseleave', 'focusin', 'focusout']) {
        document.addEventListener(type, event => {
            const target = event.target;
            if (!target.matches?.('.ns-sidebar, .ns-toggle-btn, input, #outside')) return;
            window.fixtureEvents.push({ type, target: target.id || target.className, related: event.relatedTarget?.id || event.relatedTarget?.className, trusted: event.isTrusted });
            window.fixtureEvents = window.fixtureEvents.slice(-16);
        }, true);
    }
    window.fixturePopstates = 0;
    window.addEventListener('popstate', () => { window.fixturePopstates++; });
})();
