import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setImmediate } from 'node:timers/promises';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const compiled = new Map();
function runtime() {
  const values = new Map();
  const timers = [];
  const intervals = [];
  const effects = [];
  let now = Date.parse('2026-12-03T15:59:59.900Z');
  class ClockDate extends Date { static now() { return now; } }
  const doc = { hidden: false, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const context = vm.createContext({
    Error, URL, URLSearchParams, AbortSignal, AbortController, DOMException, TextDecoder,
    Uint8Array, atob, Date: ClockDate, document: doc,
    location: { pathname: '/', search: '', hash: '' },
    DOMParser: class { parseFromString() { return doc; } },
    localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) },
    fetch: async () => { throw new Error('Unexpected fetch'); },
  });
  context.window = {
    setTimeout: (fn, ms) => { if (ms === 180) { fn(); return 0; } timers.push(fn); return timers.length; }, clearTimeout() {},
    setInterval: fn => { intervals.push(fn); return intervals.length; }, clearInterval() {},
  };
  const modules = new Map();
  function load(relative) {
    const filename = path.resolve(root, relative.endsWith('.ts') ? relative : `${relative}.ts`);
    if (modules.has(filename)) return modules.get(filename).exports;
    if (!compiled.has(filename)) {
      compiled.set(filename, ts.transpileModule(readFileSync(filename, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText);
    }
    const module = { exports: {} };
    modules.set(filename, module);
    const execute = vm.runInContext(`(function(require,module,exports){${compiled.get(filename)}\n})`, context, { filename });
    execute(specifier => specifier === 'preact/hooks'
      ? { useRef: value => ({ current: value }), useEffect: effect => effects.push(effect) }
      : load(path.resolve(path.dirname(filename), specifier)), module, module.exports);
    return module.exports;
  }
  return { context, load, timers, intervals, effects, setNow: value => { now = value; } };
}
const response = (body, status = 200) => ({ status, ok: status >= 200 && status < 300, json: async () => body, text: async () => '', url: 'https://www.nodeseek.com/' });
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
function collectionFixture() {
  const env = runtime();
  const api = env.load('shared/services/nodeseek-api');
  const reads = [];
  env.context.fetch = async url => {
    if (url === '/api/statistics/collection') return response({ success: true });
    assert.match(url, /^\/api\/statistics\/list-collection\?page=/);
    const pending = deferred();
    reads.push(pending);
    return pending.promise;
  };
  return { api, reads, finish: (index, postId) => reads[index].resolve(response({ success: true, collections: [{ postId }] })) };
}

test('a read after a successful collection write does not reuse the pre-write request', async () => {
  // Given a pending collection read from before the successful write.
  const { api, reads, finish } = collectionFixture();
  const old = api.apiUserCollections();
  await api.apiToggleCollection(42, true);
  // When the collection is read again after the write.
  const fresh = api.apiUserCollections();
  assert.equal(reads.length, 2);
  finish(1, 43);
  await fresh;
  finish(0, 42);
  await old;
  // Then the stale response cannot restore the removed collection.
  assert.equal(api.peekCachedUserCollections()[0].postId, 43);
});

for (const invalidate of [undefined, 'space:col:']) {
  test(`old completion cannot remove a newer in-flight read after invalidation (${invalidate ?? 'all'})`, async () => {
    const { api, reads, finish } = collectionFixture();
    const old = api.apiUserCollections();
    api.invalidateCache(invalidate);
    const fresh = api.apiUserCollections();
    assert.equal(reads.length, 2);
    // When the old request completes while its replacement is still pending.
    finish(0, 42);
    await old;
    assert.equal(api.peekCachedUserCollections(), null);
    const joined = api.apiUserCollections();
    assert.equal(reads.length, 2);
    finish(1, 43);
    await fresh;
    assert.equal((await joined)[0].postId, 43);
  });
}

test('a forced read wins the cache even when the earlier read finishes last', async () => {
  const { api, reads, finish } = collectionFixture();
  const old = api.apiUserCollections();
  // When an explicit refresh supersedes the pending normal read.
  const forced = api.apiUserCollections(1, true);
  assert.equal(reads.length, 2);
  finish(1, 43);
  await forced;
  finish(0, 42);
  await old;
  assert.equal(api.peekCachedUserCollections()[0].postId, 43);
});

test('prefix invalidation preserves unrelated in-flight cache writes', async () => {
  const { api, finish } = collectionFixture();
  const pending = api.apiUserCollections();
  api.invalidateCache('post:42:');
  finish(0, 43);
  await pending;
  assert.equal(api.peekCachedUserCollections()[0].postId, 43);
});

test('a forced member search cannot be overwritten by the earlier search response', async () => {
  const env = runtime();
  const api = env.load('shared/services/nodeseek-api');
  const requests = [];
  env.context.fetch = () => { const pending = deferred(); requests.push(pending); return pending.promise; };
  const old = api.apiSearchMemberCards('alice');
  // When a fresh search completes before the earlier response.
  const fresh = api.apiSearchMemberCards('alice', true);
  requests[1].resolve(response({ success: true, memberList: [{ member_id: 43, member_name: 'alice new' }] }));
  await fresh;
  requests[0].resolve(response({ success: true, memberList: [{ member_id: 42, member_name: 'alice old' }] }));
  await old;
  assert.equal((await api.apiSearchMemberCards('alice'))[0].uid, 43);
});

test('aborting one joined reader leaves the shared request and cache available', async () => {
  const env = runtime();
  const api = env.load('shared/services/api/client');
  const responseBody = deferred();
  const controller = new AbortController();
  const shared = api.dedupeInflight('post:42:1', () => responseBody.promise, { ttlMs: 45_000 });
  const joined = api.dedupeInflight('post:42:1', () => assert.fail('must reuse the shared request'), controller.signal);
  // When only the joined reader cancels, the underlying read is still usable.
  controller.abort();
  await assert.rejects(joined, { name: 'AbortError' });
  responseBody.resolve({ title: 'available' });
  await shared;
  assert.equal(api.cacheGet('post:42:1').title, 'available');
});

test('an invalidated signal-owned read cannot overwrite a newer forced read', async () => {
  const env = runtime();
  const api = env.load('shared/services/api/client');
  const responseBody = deferred();
  const controller = new AbortController();
  const old = api.dedupeInflight('post:42:1', () => responseBody.promise, { signal: controller.signal, ttlMs: 45_000 });
  api.invalidateCache('post:42:');
  // When the replacement finishes first, the signal-owned old request is also stale.
  await api.dedupeInflight('post:42:1', async () => ({ title: 'fresh' }), { bypass: true, ttlMs: 45_000 });
  responseBody.resolve({ title: 'old' });
  await old;
  assert.equal(api.cacheGet('post:42:1').title, 'fresh');
});

for (const kind of ['hot', 'lottery']) {
  test(`${kind} rejects the original error without caching when every source fails`, async () => {
    const env = runtime();
    const api = env.load('shared/services/nodeseek-api');
    const failure = new Error('network failure');
    env.context.fetch = async () => { throw failure; };
    const read = () => kind === 'hot' ? api.fetchHotList({ timeRange: '6h' }) : api.fetchLotteryFeedPage(2, 'replyTime');
    // When every requested source fails, the original failure must reach the UI.
    await assert.rejects(read(), error => error === failure);
    assert.equal(kind === 'hot' ? api.peekCachedHotList('all', '6h') : api.peekCachedLotteryPage(2, 'replyTime'), null);
    // A retry is allowed to reach the recovered server.
    let requests = 0;
    env.context.fetch = async () => { requests++; return response({}); };
    await read();
    assert.ok(requests > 0);
  });

  test(`${kind} preserves successful sources when another source fails`, async () => {
    const env = runtime();
    const api = env.load('shared/services/nodeseek-api');
    const item = { postId: 42, title: '抽奖活动', commentsCount: 2, views: 3, isPinned: false };
    api.seedFeedCache('all', 1, 'replyTime', { items: [item], rotateTopics: [], maxPage: 2, currentPage: 1 });
    env.context.fetch = async () => { throw new Error('one source unavailable'); };
    // When the cached recent feed is available and other sources fail.
    const result = kind === 'hot' ? await api.fetchHotList({ timeRange: '6h' }) : await api.fetchLotteryFeedPage(1, 'replyTime');
    assert.equal(result.items[0].postId, 42);
  });

  test(`${kind} propagates cancellation without caching partial results`, async () => {
    const env = runtime();
    const api = env.load('shared/services/nodeseek-api');
    const controller = new AbortController();
    controller.abort();
    const pending = kind === 'hot'
      ? api.fetchHotList({ timeRange: '6h', signal: controller.signal })
      : api.fetchLotteryFeedPage(1, 'replyTime', { signal: controller.signal });
    await assert.rejects(pending, { name: 'AbortError' });
    assert.equal(kind === 'hot' ? api.peekCachedHotList('all', '6h') : api.peekCachedLotteryPage(1, 'replyTime'), null);
  });
}

for (const body of [{ success: true, gain: 5, current: 105 }, { success: false, message: '今天已完成签到，请勿重复操作' }]) {
  test(`a delayed ${body.success ? 'successful' : 'already completed'} attendance response cannot mark the next day`, async () => {
    const env = runtime();
    const api = env.load('shared/services/nodeseek-api');
    const storage = env.load('shared/services/storage');
    const pending = deferred();
    env.context.fetch = () => pending.promise;
    const request = api.apiAttendance(false);
    // When the response arrives after Beijing midnight.
    env.setNow(Date.parse('2026-12-03T16:00:00.100Z'));
    pending.resolve(response(body, body.success ? 200 : 500));
    const result = await request;
    storage.markCheckedInToday(7, result.dateKey);
    assert.equal(storage.hasCheckedInToday(7), false);
  });
}

test('automatic check-in retries the new day after a response crosses midnight', async () => {
  const env = runtime();
  const hook = env.load('shared/hooks/useAutoCheckin');
  const storage = env.load('shared/services/storage');
  const requests = [];
  env.context.fetch = () => { const pending = deferred(); requests.push(pending); return pending.promise; };
  hook.useAutoCheckin({ user: { member_id: 7, coin: 100 }, enabled: true, autoCheckinEnabled: true, mode: 'fixed', onUpdateUser() {}, onToast() {} });
  env.effects[0]();
  env.timers[0]();
  env.setNow(Date.parse('2026-12-03T16:00:00.100Z'));
  requests[0].resolve(response({ success: true, gain: 5, current: 105 }));
  await setImmediate();
  // When the next automatic check runs, the new day remains eligible.
  env.intervals[0]();
  assert.equal(requests.length, 2);
  requests[1].resolve(response({ success: true, gain: 5, current: 110 }));
  await setImmediate();
  assert.equal(storage.hasCheckedInToday(7), true);
});

test('same-day attendance marking remains compatible with manual callers', () => {
  const env = runtime();
  const storage = env.load('shared/services/storage');
  storage.markCheckedInToday(7);
  assert.equal(storage.hasCheckedInToday(7), true);
});

test('vote markers: escaped Markdown, HTML links and widget IDs are merged exactly once', () => {
  const { load, context } = runtime();
  const api = load('shared/services/api/post');
  const html = '<a href="nsapp://vote?source=feed&amp;id=3757">投票</a>' +
    '<span data-href="nsapp://vote?id=3757"></span><div data-vote-id="42"></div>';
  assert.deepEqual([...api.extractVoteIdsFromHtml(html)], [3757, 42]);
  const markdown = 'nsapp\\://vote?id=3757 [投票](nsapp://vote?id=42) nsapp://vote?id=3757';
  const parse = text => api.parsePostDetailFromDoc(context.document, {
    postData: { postId: 1, postPage: 1, postPageCount: 1, comments: [{ floorIndex: 0, markdown: text }] },
  });
  assert.deepEqual([...parse(markdown).voteIds], [3757, 42]);
  assert.deepEqual([...parse('nsapp\\://vote?id=3757').voteIds], [3757]);
  assert.deepEqual([...parse('nsapp://vote?uid=15 nsapp://vote?id=2oops nsapp://vote?id=0 nsapp://vote?id=99999999999999999999').voteIds], []);
});

test('vote API: normalize option IDs, preserve unknown counts, reject mismatched votes', async () => {
  const { load, context } = runtime();
  context.location.origin = 'https://www.nodeseek.com';
  const api = load('shared/services/api/post');
  const items = [{ vote_item_id: '17019', vote_id: 3757, text: 'A' }, { vote_item_id: 17020, vote_id: 3757, text: 'B' }];
  context.fetch = async (url, init) => {
    assert.equal(url, '/api/vote/info/3757');
    assert.equal(init.referrer, 'https://www.nodeseek.com/post-1137364-1');
    assert.equal(init.cache, 'no-store');
    return response({ success: true, vote: { items } });
  };
  const vote = await api.apiVoteInfo(3757, 1137364);
  assert.equal(vote.id, 3757);
  assert.deepEqual(Array.from(vote.items, item => item.id), [17019, 17020]);
  assert.equal(vote.items[0].count, null);
  items[0].vote_id = 123;
  await assert.rejects(api.apiVoteInfo(3757, 1137364), /编号异常/);
  context.fetch = async () => response({ success: false, message: '投票已删除' });
  await assert.rejects(api.apiVoteInfo(3757, 1137364), /投票已删除/);
});
