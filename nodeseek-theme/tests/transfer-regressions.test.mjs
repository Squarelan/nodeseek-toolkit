import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';
import { h } from 'preact';

function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function mount(theme) {
  const path = `themes/${theme}/src/components/StardustTransferModal.tsx`;
  const source = process.env.TRANSFER_BASELINE_REF
    ? execFileSync('git', ['-C', fileURLToPath(new URL('../', import.meta.url)), 'show', `${process.env.TRANSFER_BASELINE_REF}:nodeseek-theme/${path}`], { encoding: 'utf8' })
    : readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const ast = ts.createSourceFile('transfer.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const printer = ts.createPrinter();
  const component = ast.statements.find(node => ts.isFunctionDeclaration(node));
  const code = printer.printNode(ts.EmitHint.Unspecified, component, ast).replace('export ', '');
  const js = ts.transpileModule(code, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, jsxFactory: 'h',
  } }).outputText;
  const slots = [];
  let index = 0;
  const checks = [];
  const environment = {
    h, IconClose: () => null, IconExchange: () => null, IconSparkles: () => null,
    useState(initial) {
      const slot = slots[index++] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slot.value, update => { slot.value = typeof update === 'function' ? update(slot.value) : update; }];
    },
    useRef(value) { return slots[index++] ??= { current: value }; },
    useEffect(effect, deps) {
      const slot = slots[index++] ??= {};
      if (!slot.deps || deps.some((value, i) => value !== slot.deps[i])) {
        slot.pending = effect;
        slot.deps = deps;
      }
    },
    apiStardustPrepare(uid) { const pending = deferred(); checks.push({uid, ...pending}); return pending.promise; },
  };
  const renderComponent = new Function(...Object.keys(environment), `${js}\nreturn StardustTransferModal;`)(...Object.values(environment));
  let props = { open: true, initialUid: 9, initialName: '九号用户', user: { member_id: 7, stardust: 100 }, onToast() {}, onClose() {}, onUpdateUser() {} };
  let tree;
  const render = patch => { props = {...props, ...patch}; index = 0; tree = renderComponent(props); return tree; };
  const flush = () => {
    for (const slot of slots) if (slot.pending) {
      slot.cleanup?.();
      const fn = slot.pending; slot.pending = undefined; slot.cleanup = fn();
    }
  };
  function nodes(node, predicate, result = []) {
    if (!node || typeof node !== 'object') return result;
    if (predicate(node)) result.push(node);
    for (const child of [node.props?.children].flat(Infinity)) nodes(child, predicate, result);
    return result;
  }
  const verify = () => nodes(tree, node => node.type === 'button' && ['核验', '核验中…'].includes(node.props.children))[0];
  const changeUid = value => {
    nodes(tree, node => node.props?.id === 'ns-transfer-uid')[0].props.onInput({target: {value}});
    render();
  };
  render(); flush(); render();
  return { render, flush, verify, changeUid, checks };
}

for (const theme of ['apple-ui', 'modern-board', 'tg']) {
  test(`${theme}: changing UID during verification releases its disabled button`, async () => {
    const ui = mount(theme);
    ui.verify().props.onClick(); ui.render();
    assert.equal(ui.verify().props.disabled, true);
    ui.changeUid('10');
    assert.equal(ui.verify().props.disabled, false);
    ui.checks[0].resolve({success: true, receiver_name: '过期用户'});
    await Promise.resolve(); await Promise.resolve(); ui.render();
    assert.equal(ui.verify().props.disabled, false);
    ui.verify().props.onClick();
    assert.equal(ui.checks[1].uid, 10);
  });

  test(`${theme}: reopening after a cancelled verification restores the button`, async () => {
    const ui = mount(theme);
    ui.verify().props.onClick(); ui.render();
    ui.render({open: false}); ui.flush();
    ui.checks[0].resolve({success: true, receiver_name: '旧用户'});
    await Promise.resolve(); await Promise.resolve();
    ui.render({open: true}); ui.flush(); ui.render();
    assert.equal(ui.verify().props.disabled, false);
  });

  test(`${theme}: a current verification completes normally`, async () => {
    const ui = mount(theme);
    ui.verify().props.onClick(); ui.render();
    assert.equal(ui.verify().props.disabled, true);
    ui.checks[0].resolve({success: true, receiver_name: '九号用户'});
    await Promise.resolve(); await Promise.resolve(); ui.render();
    assert.equal(ui.verify().props.disabled, false);
  });

  test(`${theme}: stale verification cannot release a newer verification`, async () => {
    const ui = mount(theme);
    ui.verify().props.onClick(); ui.render();
    ui.changeUid('10');
    ui.verify().props.onClick(); ui.render();
    ui.checks[0].resolve({success: true, receiver_name: '过期用户'});
    await Promise.resolve(); await Promise.resolve(); ui.render();
    assert.equal(ui.verify().props.disabled, true);
    ui.checks[1].reject(new Error('offline'));
    await Promise.resolve(); await Promise.resolve(); ui.render();
    assert.equal(ui.verify().props.disabled, false);
  });
}
