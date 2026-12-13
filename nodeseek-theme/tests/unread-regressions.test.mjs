import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { h, render } from 'preact';
import * as hooks from 'preact/hooks';
import { act } from 'preact/test-utils';
import ts from 'typescript';

const source = readFileSync(new URL('../shared/hooks/useUnreadCounts.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});

function mount(t) {
  const pending = [];
  const services = {
    apiUnreadCount: () => new Promise(resolve => pending.push(resolve)),
  };
  const modules = { 'preact/hooks': hooks, '../services/nodeseek-api': services };
  const exports = {};
  const window = { setInterval() {}, clearInterval() {} };
  new Function('require', 'exports', 'window', outputText)(name => modules[name], exports, window);

  // Render a null component so the real hooks run without a browser DOM.
  globalThis.document = new EventTarget();
  const root = { childNodes: [] };
  let current;
  function Reader({ uid, enabled }) {
    current = exports.useUnreadCounts({
      user: uid ? { member_id: uid } : null,
      enabled, pollSeconds: 90, initialCounts: { reply: 3 },
    });
    return null;
  }
  t.after(async () => {
    await act(() => render(null, root));
    delete globalThis.document;
  });
  return {
    pending,
    get current() { return current; },
    show: (uid, enabled = true) => act(() => render(h(Reader, { uid, enabled }), root)),
    respond: (index, reply) => act(async () => {
      pending[index]({ reply });
      await new Promise(resolve => setImmediate(resolve));
    }),
  };
}

test('unread: switching users starts a new poll and ignores the previous response', async t => {
  const ui = mount(t);
  await ui.show(1);
  assert.equal(ui.current.unreadCounts.all, 3);
  await ui.show(2);
  assert.equal(ui.pending.length, 2);
  assert.equal(ui.current.unreadCounts.all, 0);
  await ui.respond(1, 7);
  await ui.respond(0, 9);
  assert.equal(ui.current.unreadCounts.all, 7);
});

test('unread: logout invalidates the old poll even when the same user signs back in', async t => {
  const ui = mount(t);
  await ui.show(1);
  await ui.show(null);
  assert.equal(ui.current.unreadCounts.all, 0);
  await ui.show(1);
  await ui.respond(0, 9);
  assert.equal(ui.current.unreadCounts.all, 0);
  void ui.current.refreshUnread();
  assert.equal(ui.pending.length, 2, 'stale cleanup must not release the active poll');
  await ui.respond(1, 4);
  assert.equal(ui.current.unreadCounts.all, 4);
});

test('unread: delayed response cannot restore counts after logout', async t => {
  const ui = mount(t);
  await ui.show(1);
  await ui.show(null);
  await ui.respond(0, 9);
  assert.equal(ui.current.unreadCounts.all, 0);
});

test('unread: previous account mutations do not suppress a fresh config', async t => {
  const ui = mount(t);
  await ui.show(1);
  await act(() => ui.current.clearChannelUnread('reply'));
  await ui.show(2);
  await act(() => ui.current.syncFromConfig({ reply: 5 }));
  assert.equal(ui.current.unreadCounts.all, 5);
});
