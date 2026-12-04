import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const source = readFileSync(new URL('../nodeseek-enhance-helper.user.js', import.meta.url), 'utf8');
const section = (name, next) => source.slice(source.indexOf(`    const ${name} =`), source.indexOf(`    const ${next} =`));
const clone = value => value === undefined ? value : JSON.parse(JSON.stringify(value));
const storage = initial => {
    const data = clone(initial);
    return { data, GM_getValue: (key, fallback) => clone(data[key] ?? fallback), GM_setValue: (key, value) => { data[key] = clone(value); } };
};

test('已结束的未中奖抽奖不阻塞后续检测', async () => {
    const saved = storage({ wins: { 100: { ended: true }, 200: { ended: true }, 300: { title: '第三帖' } } });
    const requests = [], notices = [];
    const ctx = vm.createContext({ ...saved, Config: { WIN_CHECK_KEY: 'wins' },
        Util: { truncate: text => text, notify: (...args) => notices.push(args) },
        fetch: async url => { requests.push(url); return { ok: true, text: async () => '<div data-username="reader">已开奖，恭喜 reader</div>' }; } });
    vm.runInContext(section('WinCheck', 'Keyword') + ';globalThis.api = WinCheck;', ctx);
    await ctx.api.checkWinStatus();
    assert.deepEqual(requests, ['https://www.nodeseek.com/post-300.html']);
    assert.equal(saved.data.wins[300].won, true);
    assert.equal(notices.length, 1);
});

test('长期未结束的抽奖也会公平轮询后续记录', async () => {
    const saved = storage({ wins: { 100: {}, 200: {}, 300: {}, 400: {} } });
    const requests = [];
    const ctx = vm.createContext({ ...saved, Config: { WIN_CHECK_KEY: 'wins' }, Util: {},
        fetch: async url => { requests.push(url); return { ok: true, text: async () => '<div data-username="reader">抽奖进行中</div>' }; } });
    vm.runInContext(section('WinCheck', 'Keyword') + ';globalThis.api = WinCheck;', ctx);
    await ctx.api.checkWinStatus();
    await ctx.api.checkWinStatus();
    assert.equal(requests.length, 4);
    assert.equal(new Set(requests).size, 4);
});

function keywordTab(saved, notices, locks) {
    const scheduled = [];
    const ctx = vm.createContext({ ...saved,
        Config: { KEYWORD_NOTIFIED_KEY: 'notified', KEYWORD_MONITOR_ENABLED: true, KEYWORD_MONITOR_INTERVAL: 30000 },
        Util: { getToday: () => '2026-12-04', truncate: text => text, notify: (_, text) => notices.push(text) },
        Store: { getKeywords: () => ({ exact: ['VPS'], fuzzy: [] }) },
        DataSource: { fetchPageTitles: async () => [{ id: '1', title: 'VPS first', url: '/post-1-1' }] },
        Visited: { isVisited: () => false }, Sidebar: { getInstance: () => null }, navigator: { locks },
        setTimeout: fn => { scheduled.push(fn); return 1; }, setInterval: () => 1,
    });
    vm.runInContext(section('Keyword', 'AutoPage') + ';globalThis.api = Keyword;', ctx);
    ctx.api.startKeywordMonitor();
    return { api: ctx.api, check: () => scheduled[0]() };
}

test('跨标签顺序通知读取最新记录且不覆盖其他标签的新记录', async () => {
    const saved = storage({}), notices = [];
    const a = keywordTab(saved, notices), b = keywordTab(saved, notices);
    await a.api.fetchKeywordMatches();
    await b.api.fetchKeywordMatches();
    saved.GM_setValue('notified', { date: '2026-12-04', posts: { 99: 1 } });
    await a.check();
    await b.check();
    assert.deepEqual(notices, ['VPS first']);
    assert.deepEqual(saved.data.notified.posts, { 1: 1, 99: 1 });
});

test('同时到达的监控请求在共享锁内复查记录后只通知一次', async () => {
    const saved = storage({}), notices = [];
    let tail = Promise.resolve(), lockCalls = 0;
    const locks = { request: (_, fn) => { lockCalls++; const task = tail.then(fn); tail = task.catch(() => {}); return task; } };
    const a = keywordTab(saved, notices, locks), b = keywordTab(saved, notices, locks);
    await Promise.all([a.api.fetchKeywordMatches(), b.api.fetchKeywordMatches()]);
    await Promise.all([a.check(), b.check()]);
    assert.deepEqual(notices, ['VPS first']);
    assert.equal(lockCalls, 2);
});

test('关键词空态和匹配标签均以文本输出不可信输入', () => {
    const unsafe = '<svg/onload=alert(1)>';
    const ctx = vm.createContext({ Store: { getKeywords: () => ({ exact: [unsafe], fuzzy: [] }) } });
    const render = source.slice(source.indexOf('        const renderKeywordCard ='), source.indexOf('        const renderItemCard ='));
    vm.runInContext(section('Util', 'Visited') + render + ';globalThis.render = renderKeywordCard;', ctx);
    const body = { innerHTML: '', querySelectorAll: () => [] }, card = { querySelector: () => body };
    ctx.render(card, []);
    assert.equal(body.innerHTML.includes('<svg'), false);
    assert.equal(body.innerHTML.includes('&lt;svg/onload=alert(1)&gt;'), true);
    ctx.render(card, [{ id: '1', url: '/post-1-1', title: unsafe, tag: '精准:' + unsafe, matchType: 'exact' }]);
    assert.equal(body.innerHTML.includes('<svg'), false);
    assert.equal(body.innerHTML.includes('精准:&lt;svg/onload=alert(1)&gt;'), true);
});

test('Util.getToday 按北京时间切日，凌晨不落到前一天', () => {
    const ctx = vm.createContext({ GM_notification: () => {} });
    vm.runInContext(section('Util', 'Visited') + ';globalThis.Util = Util;', ctx);
    assert.equal(ctx.Util.getToday(Date.UTC(2026, 11, 3, 15, 59, 0)), '2026-12-03');
    assert.equal(ctx.Util.getToday(Date.UTC(2026, 11, 3, 16, 0, 0)), '2026-12-04');
});

test('跨北京时间零点返回的签到响应不会把次日标为已签', async () => {
    const saved = storage({});
    let day = '2026-12-03';
    const ctx = vm.createContext({
        ...saved,
        Config: { STORAGE_KEY: 'checkin', API_URL: '/api/attendance', RANDOM_MODE: true },
        Util: { getToday: () => day, notify: () => {} },
        document: { cookie: '', querySelector: () => null, querySelectorAll: () => [] },
        fetch: async () => {
            day = '2026-12-04';
            return { json: async () => ({ success: true, message: 'ok' }) };
        },
        console: { log: () => {}, warn: () => {}, error: () => {} },
    });
    vm.runInContext(section('Checkin', 'DataSource') + ';globalThis.Checkin = Checkin;', ctx);
    await ctx.Checkin.doCheckin();
    assert.equal(saved.data.checkin, undefined);
});

test('后台隐藏标签页跳过抽奖中奖检测与关键词轮询', async () => {
    const saved = storage({ wins: { 100: { title: '抽奖帖' } } });
    let winFetches = 0;
    const winCtx = vm.createContext({
        ...saved,
        document: { hidden: true },
        Config: { WIN_CHECK_KEY: 'wins' },
        Util: { truncate: text => text, notify: () => {} },
        fetch: async () => { winFetches++; return { ok: true, text: async () => '' }; },
    });
    vm.runInContext(section('WinCheck', 'Keyword') + ';globalThis.api = WinCheck;', winCtx);
    await winCtx.api.checkWinStatus();
    assert.equal(winFetches, 0);

    let kwFetches = 0;
    const scheduled = [];
    const kwCtx = vm.createContext({
        ...storage({}),
        document: { hidden: true, addEventListener: () => {} },
        Config: { KEYWORD_NOTIFIED_KEY: 'notified', KEYWORD_MONITOR_ENABLED: true, KEYWORD_MONITOR_INTERVAL: 30000 },
        Util: { getToday: () => '2026-12-04', truncate: text => text, notify: () => {} },
        Store: { getKeywords: () => ({ exact: ['VPS'], fuzzy: [] }) },
        DataSource: { fetchPageTitles: async () => { kwFetches++; return []; } },
        Visited: { isVisited: () => false },
        Sidebar: { getInstance: () => null },
        navigator: {},
        setTimeout: fn => { scheduled.push(fn); return 1; },
        setInterval: () => 2,
    });
    vm.runInContext(section('Keyword', 'AutoPage') + ';globalThis.api = Keyword;', kwCtx);
    kwCtx.api.startKeywordMonitor();
    await scheduled[0]();
    assert.equal(kwFetches, 0);
});
