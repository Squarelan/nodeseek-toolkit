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

// 以站点的 base64 配置模拟 SSR 主楼和评论，实际执行助手的配置解码与轮询。
async function checkDraw({ title = '抽奖', body, name = 'reader', postId = 300, reply = '' }) {
    const saved = storage({ wins: { 100: { ended: true }, 200: { ended: true }, 300: { title: '第三帖' } } });
    const requests = [], notices = [];
    const config = { user: name ? { member_name: name } : null, postData: { postId, title, comments: [
        { floorIndex: 0, markdown: body }, { floorIndex: 1, markdown: reply },
    ] } };
    const encoded = Buffer.from(JSON.stringify(config)).toString('base64');
    class DOMParser {
        parseFromString() {
            return { querySelector: selector => selector === '#temp-script' ? { textContent: encoded } : null };
        }
    }
    const ctx = vm.createContext({ ...saved, location: { origin: 'https://www.nodeseek.com' }, Config: { WIN_CHECK_KEY: 'wins' }, DOMParser, TextDecoder, atob,
        GM_notification: notice => notices.push(notice),
        fetch: async url => { requests.push(url); return { ok: true, text: async () => '' }; } });
    vm.runInContext(section('Util', 'Visited') + section('WinCheck', 'Keyword') + ';globalThis.api = WinCheck;', ctx);
    await ctx.api.checkWinStatus();
    return { record: saved.data.wins[300], requests, notices };
}

test('已结束的未中奖抽奖不阻塞后续检测', async () => {
    const { requests, record, notices } = await checkDraw({ body: '已开奖，恭喜 reader' });
    assert.deepEqual(requests, ['https://www.nodeseek.com/post-300.html']);
    assert.equal(record.won, true);
    assert.equal(notices.length, 1);
});

test('评论、引用、规则说明和其他帖的开奖信息不能结束当前抽奖', async () => {
    for (const fixture of [
        { body: '中奖名单：待公布' },
        { body: '开奖结果：暂未公布' },
        { body: '今晚抽奖', reply: '已开奖，恭喜 reader' },
        { body: '> 已开奖，恭喜 reader\n开奖结果将在明天公布' },
        { body: '已开奖，恭喜 reader', postId: 301 },
        { body: '已开奖，恭喜 reader', name: null },
    ]) {
        const { record, notices } = await checkDraw(fixture);
        assert.equal(record.ended, undefined);
        assert.equal(notices.length, 0);
    }
});

test('仅匹配完整中奖者，忽略用户名正则字符和评论中的提及', async () => {
    for (const fixture of [
        { body: '已开奖，恭喜 reader2', reply: '@reader' },
        { body: '中奖名单：@reader_2\n感谢 @reader 参与' },
        { body: '开奖结果：@axb', name: 'a.b' },
        { body: '已开奖，恭喜 @读者甲', name: '读者' },
    ]) {
        const { record, notices } = await checkDraw(fixture);
        assert.equal(record.ended, true);
        assert.equal(record.won, undefined);
        assert.equal(notices.length, 0);
    }
});

test('正确识别中文、多行名单、Markdown 链接及含特殊字符的用户名', async () => {
    for (const fixture of [
        { body: '中奖名单：\n@甲\n@读者', name: '读者' },
        { body: '开奖结果：[@a+b](/space/123)', name: 'a+b' },
        { title: '抽奖【已开奖】', body: '恭喜 @Reader！' },
    ]) {
        const { record, notices } = await checkDraw(fixture);
        assert.equal(record.won, true);
        assert.equal(notices.length, 1);
    }
});

test('长期未结束的抽奖也会公平轮询后续记录', async () => {
    const saved = storage({ wins: { 100: {}, 200: {}, 300: {}, 400: {} } });
    const requests = [];
    const ctx = vm.createContext({ ...saved, location: { origin: 'https://www.nodeseek.com' }, Config: { WIN_CHECK_KEY: 'wins' }, Util: {},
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
        Store: { getSetting: () => undefined, getKeywords: () => ({ exact: ['VPS'], fuzzy: [] }) },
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
        ...saved, AbortSignal,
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
    assert.equal(day, '2026-12-04');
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
        Store: { getSetting: () => undefined, getKeywords: () => ({ exact: ['VPS'], fuzzy: [] }) },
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

test('多标签签到共享冷却，失败后重试成功则当日不再请求', async () => {
    const saved = storage({});
    let now = 1000, calls = 0;
    const tab = () => {
        const ctx = vm.createContext({
            ...saved, AbortSignal, Date: { now: () => now },
            Config: { STORAGE_KEY: 'day', API_URL: '/api/attendance' },
            Util: { getToday: () => '2026-12-29', notify() {} },
            document: { cookie: '', querySelector: () => null, querySelectorAll: () => [] },
            fetch: async () => ({ json: async () => ({ success: ++calls === 3 }) }),
        });
        return vm.runInContext(section('Checkin', 'DataSource') + ';Checkin.doCheckin', ctx);
    };
    const a = tab(), b = tab();
    await Promise.all([a(), b()]);
    assert.equal(calls, 1);
    now += 60000;
    await b();
    now += 119999;
    await a();
    assert.equal(calls, 2);
    now++;
    await a();
    now += 3600000;
    await b();
    assert.equal(calls, 3);
    assert.equal(saved.data.day, '2026-12-29');
});

test('首页并发共享、缩短缓存、限制外链，403/429 退避后恢复', async () => {
    const origin = 'https://nodeseek.com', home = origin + '/';
    let now = 1000, calls = 0, status = 200;
    class DOMParser {
        parseFromString() {
            return { querySelectorAll: () => ['/post-123-1', 'https://example.org/post-456-1'].map(href =>
                ({ getAttribute: () => href, textContent: 'VPS', closest: () => null })) };
        }
    }
    const ctx = vm.createContext({ URL, AbortSignal, DOMParser, location: { origin },
        Date: { now: () => now }, Util: { extractPostId: href => href.match(/post-(\d+)/)[1] },
        fetch: async () => { calls++; return { status, ok: status === 200, text: async () => '' }; },
    });
    const load = vm.runInContext(section('DataSource', 'Trade') + ';DataSource.fetchPageTitles', ctx);
    const [posts] = await Promise.all([load(home), load(home)]);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].url, origin + '/post-123-1');
    now += 30000;
    await load(home);
    assert.equal(calls, 1);
    await load(home, 30000);
    assert.equal(calls, 2);
    for (const code of [403, 429]) {
        status = code;
        now += 120000;
        const before = calls;
        assert.equal((await load(home)).length, 1);
        now += 599999;
        await load(home);
        assert.equal(calls, before + 1);
        now++;
        status = 200;
        await load(home);
        assert.equal(calls, before + 2);
    }
});

test('关键词间隔保存后只保留一个定时器，空输入恢复默认值', () => {
    const timers = new Set();
    let value;
    const ctx = vm.createContext({
        Config: { KEYWORD_MONITOR_ENABLED: true, KEYWORD_MONITOR_INTERVAL: 180000 },
        Store: { getSetting: () => value, saveSetting: (_, v) => { value = v; } },
        setTimeout() {}, clearInterval: id => timers.delete(id),
        setInterval: (_, ms) => { timers.add(ms); return ms; },
    });
    const api = vm.runInContext(section('Keyword', 'AutoPage') + ';Keyword', ctx);
    api.startKeywordMonitor();
    assert.deepEqual([...timers], [180000]);
    for (const [raw, expected] of [['1', 30], ['99', 99], ['9999', 1800], ['', 180]]) {
        assert.equal(api.saveInterval(raw), expected);
        assert.deepEqual([...timers], [expected * 1000]);
    }
});
