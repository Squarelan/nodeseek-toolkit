import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

function load(path, modules = {}, globals = {}) {
  const source = readFileSync(new URL(`../shared/${path}.ts`, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  new Function('exports', 'require', ...Object.keys(globals), outputText)(
    exports, key => modules[key], ...Object.values(globals)
  );
  return exports;
}
const utils = load('utils/ruling', { './categories': load('utils/categories') });

test('ruling: UID takes precedence over a similar or renamed account', () => {
  const items = [
    { target_member_id: 42, target_member_name: 'old' },
    { target_member_id: 43, target_member_name: 'Reader' },
    { target_member_id: 44, target_member_name: 'reader2' },
    { target_member_name: 'reader' },
  ];
  const { exact, related } = utils.partitionUserRulings(items, { uid: 42, name: 'reader' });
  assert.deepEqual(exact, [items[0], items[3]]);
  assert.deepEqual(related, [items[1], items[2]]);
});

test('ruling: translated actions, penalties and floor links', () => {
  assert.deepEqual(utils.formatRulingAction('{"postSummary":{"category":"trade"}}'), ['移动至「交易」版块']);
  assert.equal(utils.isWarningRulingLine('取消禁言'), false);
  assert.equal(utils.isWarningRulingLine('禁言 3 天'), true);
  assert.equal(utils.buildRulingPostHref({ post_id: 11, floor_index: 21 }), '/post-11-3#21');
});

class Element extends EventTarget {
  children = [];
  style = {};
  classList = { toggle() {}, contains() { return false; } };
  setAttribute() {}
  getAttribute() { return null; }
  focus() {}
  append(...nodes) { for (const node of nodes) this.appendChild(node); }
  appendChild(node) { node.parent = this; this.children.push(node); }
  replaceChildren() { this.children = []; }
  remove() { this.parent.children = this.parent.children.filter(child => child !== this); }
  find(text) { return this.textContent === text ? this : this.children.map(node => node.find(text)).find(Boolean); }
  click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('ruling: local API is lazy, filtered per page, cached, refreshable and dismissible', async () => {
  const body = new Element(), window = new EventTarget(), calls = [];
  const document = { body, documentElement: new Element(), createElement: () => new Element(), querySelector: () => null };
  const { openUserRulingModal } = load('services/user-ruling-modal', {
    '../utils/ruling': utils, './api/client': load('services/api/client'),
    './api/community': {
      async apiRulingList(page, search) {
        calls.push([page, search]);
        return { items: [{ target_member_id: 8, target_member_name: 'reader2', request: '{}' }], totalPages: 2 };
      },
    },
  }, { document, window, HTMLElement: Element });
  assert.deepEqual(calls, []);
  const target = { uid: 7, name: 'reader' };
  openUserRulingModal(target);
  await settle();
  assert.ok(body.find('本页未找到该用户的管理记录'));
  assert.ok(!body.find('reader2'));
  body.find('本页全部 (1)').click();
  assert.ok(body.find('reader2'));
  body.find('下一页').click();
  await settle();
  body.find('上一页').click();
  await settle();
  assert.deepEqual(calls, [[1, 'reader'], [2, 'reader']]);
  body.find('刷新').click();
  await settle();
  assert.deepEqual(calls.at(-1), [1, 'reader']);
  assert.equal(calls.length, 3);
  openUserRulingModal(target);
  await settle();
  assert.equal(body.children.length, 1);
  assert.equal(calls.length, 3);
  window.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.equal(body.children.length, 0);
});
