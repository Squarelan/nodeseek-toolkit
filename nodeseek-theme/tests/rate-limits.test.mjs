import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import vm from 'node:vm';
import ts from 'typescript';

const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const clientJs = compile('../shared/services/api/client.ts');
const badgeJs = compile('../shared/services/user-badges.ts');

function fixture(fetch) {
  let now = 1_000_000;
  const document = Object.assign(new EventTarget(), { hidden: false, getElementById: () => null });
  const timers = new Set();
  const window = {
    setTimeout(fn, delay) {
      const timer = { fn, at: now + delay };
      timers.add(timer);
      return timer;
    },
    clearTimeout(timer) { timers.delete(timer); },
  };
  const client = {}, badges = {};
  const modules = {
    './api/client': client,
    './storage': { getStorageNamespace: () => 'rate_test' },
    '../utils/level': { computeJoinDays: () => null, formatJoinDate: () => null },
  };
  const context = vm.createContext({
    fetch, document, window, Error, AbortSignal, DOMException, TextDecoder, atob,
    localStorage: { getItem: () => null, setItem() {} },
    Date: class extends Date { static now() { return now; } },
    DOMParser: class { parseFromString() { return document; } },
  });
  const load = (source, dest) => vm.runInContext(`(function(exports, require) {${source}})`, context)(dest, id => modules[id]);
  load(clientJs, client);
  load(badgeJs, badges);
  async function tick(delay) {
    await setImmediate();
    now += delay;
    for (const timer of Array.from(timers)) {
      if (timer.at <= now && timers.delete(timer)) timer.fn();
    }
    await setImmediate();
  }
  return { client, badges, document, tick };
}

test('rate limiting: reject long Retry-After without holding a queue slot or retrying early', async () => {
  let calls = 0;
  const { client, tick } = fixture(async () => {
    calls++;
    return new Response('', { status: 429, headers: { 'Retry-After': '45' } });
  });
  await assert.rejects(client.fetchDoc('/search?q=foo'), { status: 429 });
  assert.equal(client.getActiveRequestCount(), 0);
  await tick(44_999);
  assert.equal(client.getGlobalRateLimitRemainingMs(), 1);
  await tick(1);
  assert.equal(client.isGlobalRateLimited(), false);
  assert.equal(calls, 1);
});

test('rate limiting: short document retry is cancellable, and HTTP 500 remains distinguishable', async () => {
  let calls = 0;
  const { client, tick } = fixture(async () => ++calls === 1
    ? new Response('', { status: 429, headers: { 'Retry-After': '2' } })
    : new Response('', { status: 500 }));
  const controller = new AbortController();
  const pending = client.fetchDoc('/search?q=foo', controller.signal);
  await tick(100);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await tick(3000);
  assert.equal(calls, 1);
  await assert.rejects(client.fetchDoc('/search?q=bar'), { status: 500, message: 'HTTP 500' });
  assert.equal(client.getActiveRequestCount(), 0);
});

test('rate limiting: queue starts two requests and honours cancellation before handoff', async () => {
  const { client } = fixture();
  const queued = [], controller = new AbortController();
  const run = signal => client.withConcurrency(() => new Promise(resolve => queued.push(resolve)), signal);
  const requests = [run(), run()];
  const cancelled = run(controller.signal);
  requests.push(run());
  assert.equal(queued.length, 2);
  controller.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });
  queued.shift()();
  await setImmediate();
  assert.equal(queued.length, 2);
  queued.forEach(resolve => resolve());
  await Promise.all(requests);
  assert.equal(client.getActiveRequestCount(), 0);
});

test('badges: deduplicate users, pause when hidden and cache profiles with missing fields', async () => {
  const calls = [];
  const { badges, document, tick } = fixture(async url => {
    const uid = Number(url.split('/').at(-1));
    calls.push(uid);
    return Response.json({ detail: { member_id: uid, rank: 1 } });
  });
  document.hidden = true;
  badges.requestUserBadges([7, 7, 8, 9], 'urgent');
  assert.deepEqual(calls, []);
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  await tick(319);
  assert.deepEqual(calls, [7, 8]);
  await tick(1);
  assert.deepEqual(calls, [7, 8, 9]);
  await tick(500);
  badges.requestUserBadges([7, 8, 9], 'urgent');
  assert.equal(badges.getCachedUserBadge(7).hydrated, true);
  assert.deepEqual(calls, [7, 8, 9]);
});

for (const status of [403, 429, 503]) {
  test(`badges: HTTP ${status} on JSON requests suspends the background queue`, async () => {
    const calls = [];
    const { client, badges, tick } = fixture(async url => {
      calls.push(url);
      return new Response('', { status });
    });
    await assert.rejects(client.fetchJson('/api/example'), { status });
    badges.requestUserBadges([11], 'urgent');
    badges.requestUserBadges([12], 'normal');
    await tick(14_000);
    assert.deepEqual(calls, ['/api/example']);
    await tick(12_000);
    assert.deepEqual(calls, ['/api/example', '/api/account/getInfo/11']);
    assert.equal(client.isGlobalRateLimited(), true);
  });
}
