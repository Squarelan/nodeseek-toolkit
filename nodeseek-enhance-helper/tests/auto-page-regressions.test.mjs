import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const source = readFileSync(new URL('../nodeseek-enhance-helper.user.js', import.meta.url), 'utf8');
const code = source.slice(source.indexOf('    const AutoPage ='), source.indexOf('    const ConfigBackup ='));

function page(path, { session = new Map(), pager = false, hrefs = [], themeMore = null } = {}) {
    let current = new URL(path, 'https://www.nodeseek.com');
    const navigations = [], timers = new Set();
    const controls = Object.fromEntries(['start', 'stop', 'next', 'timer'].map(key => [key, { style: {}, textContent: '', title: '', disabled: false }]));
    const location = { get pathname() { return current.pathname; }, get origin() { return current.origin; },
        get search() { return current.search; }, get hash() { return current.hash; },
        get href() { return current.href; }, set href(value) { navigations.push(value); current = new URL(value, current); } };
    const anchors = hrefs.map(href => ({ href: new URL(href, current).href, closest: () => null }));
    const document = { body: {}, querySelectorAll: () => anchors,
        querySelector: selector => {
            if (selector.includes('.ns-timer')) return controls.timer;
            for (const key of ['start', 'stop', 'next']) if (selector.includes(`.ns-btn.${key}`)) return controls[key];
            if (selector.includes('.ns-load-more')) return themeMore;
            if (selector.includes('a.next')) return anchors[0] || null;
            if (selector.includes('.nsk-pager')) return pager ? { querySelectorAll: () => anchors } : null;
            return null;
        } };
    const ctx = vm.createContext({ location, document, URL,
        Config: { AUTO_PAGE_INTERVAL: 60, AUTO_PAGE_ENABLED: false }, Store: { getSetting: (_, fallback) => fallback },
        sessionStorage: { getItem: key => session.get(key) ?? null, setItem: (key, value) => session.set(key, String(value)), removeItem: key => session.delete(key) },
        setInterval: callback => { timers.add(callback); return callback; }, clearInterval: callback => timers.delete(callback),
        setTimeout: () => 1, clearTimeout: () => {}, window: { addEventListener: () => {} },
        MutationObserver: class { observe() {} },
    });
    vm.runInContext(code + ';globalThis.api = AutoPage;', ctx);
    return { api: ctx.api, controls, session, navigations, tick: () => [...timers].forEach(callback => callback()) };
}

test('帖子与资料页面不会被下页按钮改写为无效分页地址', () => {
    for (const path of ['/post-123-1.html', '/space/42', '/#hot']) {
        const p = page(path, { hrefs: ['/page-2'] });
        p.api.goToNextPage();
        assert.deepEqual(p.navigations, [], path);
        p.api.startAutoPage(10);
        assert.equal(p.controls.start.disabled, true);
        assert.equal(p.controls.next.disabled, true);
    }
});

test('原站明确末页会停止计时且禁用下页', () => {
    const p = page('/categories/trade/page-3', { pager: true, hrefs: ['/categories/trade/page-2'] });
    p.api.startAutoPage(10);
    p.api.goToNextPage();
    assert.deepEqual(p.navigations, []);
    assert.equal(p.controls.start.disabled, true);
    assert.equal(p.controls.next.disabled, true);
});

test('只选择同源同列表的下一页并保留列表参数', () => {
    const p = page('/categories/trade/page-2?sortBy=postTime', { pager: true,
        hrefs: ['https://example.org/page-3', '/categories/trade/page-3?sortBy=postTime'] });
    p.api.goToNextPage();
    assert.deepEqual(p.navigations, ['https://www.nodeseek.com/categories/trade/page-3?sortBy=postTime']);
});

test('主题列表复用加载更多控件并在已到底时停止', () => {
    let clicks = 0;
    const button = { disabled: false, click: () => clicks++ };
    const more = { textContent: '加载下一页', querySelector: () => button };
    const p = page('/', { themeMore: more });
    p.api.goToNextPage();
    assert.equal(clicks, 1);
    assert.deepEqual(p.navigations, []);
    more.querySelector = () => null;
    more.textContent = '已到达底部';
    p.api.startAutoPage(10);
    assert.equal(p.controls.next.disabled, true);
});

test('加载中的主题按钮不会触发整页跳转', () => {
    const p = page('/', { themeMore: { textContent: '加载中…', querySelector: () => ({ disabled: true, click: () => assert.fail('重复加载') }) } });
    p.api.goToNextPage();
    assert.deepEqual(p.navigations, []);
});

test('自动翻页跨文档继续运行，停止后及另一个标签不继承启动状态', () => {
    const p = page('/');
    p.api.startAutoPage(10);
    for (let i = 0; i < 12; i++) p.tick();
    assert.equal(p.navigations.length, 1, '等待导航期间只能跳转一次');
    const next = page('/page-2', { session: p.session });
    next.api.install?.();
    assert.equal(next.controls.timer.textContent, '10s');
    const other = page('/'); other.api.install?.();
    assert.equal(other.controls.timer.textContent, '停止');
    next.api.stopAutoPage();
    const stopped = page('/page-3', { session: p.session }); stopped.api.install?.();
    assert.equal(stopped.controls.timer.textContent, '停止');
});
