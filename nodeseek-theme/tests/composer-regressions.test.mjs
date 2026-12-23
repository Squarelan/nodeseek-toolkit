import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';
import { h, Fragment } from 'preact';

const themes = ['apple-ui', 'modern-board', 'tg'];
const project = new URL('../', import.meta.url);
const composerUtils = {};
new Function('exports', ts.transpileModule(
  readFileSync(new URL('shared/utils/reply-composer.ts', project), 'utf8'),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }
).outputText)(composerUtils);
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function runtime() {
  const slots = [], timers = new Map();
  let cursor = 0, timerId = 0, dirty = false;
  return {
    timers,
    begin() { cursor = 0; dirty = false; },
    get dirty() { return dirty; },
    useState(initial) {
      const slot = slots[cursor++] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slot.value, (update) => {
        const next = typeof update === 'function' ? update(slot.value) : update;
        if (!Object.is(next, slot.value)) { slot.value = next; dirty = true; }
      }];
    },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useEffect(effect, deps) {
      const slot = slots[cursor++] ??= {};
      if (!slot.deps || deps.some((value, i) => !Object.is(value, slot.deps[i]))) {
        slot.pending = effect; slot.deps = deps;
      }
    },
    flush() {
      for (const slot of slots) if (slot.pending) {
        slot.cleanup?.(); const effect = slot.pending; slot.pending = undefined; slot.cleanup = effect();
      }
    },
    unmount() { for (const slot of slots) slot.cleanup?.(); },
    setTimeout(callback) { const id = ++timerId; timers.set(id, callback); return id; },
    clearTimeout(id) { timers.delete(id); },
    tick() { const pending = [...timers.values()]; timers.clear(); for (const callback of pending) callback(); },
  };
}
function component(theme, name, expose, environment) {
  const path = `themes/${theme}/src/components/${name}.tsx`;
  const content = process.env.COMPOSER_BASELINE_REF
    ? execFileSync('git', ['-C', fileURLToPath(project), 'show', `${process.env.COMPOSER_BASELINE_REF}:nodeseek-theme/${path}`], { encoding: 'utf8' })
    : readFileSync(new URL(path, project), 'utf8');
  const source = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declaration = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  const printer = ts.createPrinter();
  const print = node => printer.printNode(ts.EmitHint.Unspecified, node, source);
  for (const node of source.statements) if (ts.isImportDeclaration(node)) {
    for (const binding of node.importClause?.namedBindings?.elements || []) {
      if (binding.name.text.startsWith('Icon')) environment[binding.name.text] = () => null;
    }
  }
  const body = declaration.body.statements.map(node => ts.isReturnStatement(node)
    ? `return {${expose.join(',')}, tree: (${print(node.expression)})};` : print(node)).join('\n');
  const js = ts.transpileModule(`return function (${print(declaration.parameters[0])}) { ${body} };`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, jsxFactory: 'h', jsxFragmentFactory: 'Fragment' },
  }).outputText;
  return new Function(...Object.keys(environment), js)(...Object.values(environment));
}
function find(tree, predicate) {
  if (!tree || typeof tree !== 'object') return undefined;
  if (predicate(tree)) return tree;
  for (const child of [tree.props?.children].flat(Infinity)) {
    const match = find(child, predicate); if (match) return match;
  }
}
function fixture(theme, kind = 'reply') {
  const rt = runtime(), sent = deferred(), uploaded = deferred(), drafts = new Map([['post:101', 'saved normal draft']]);
  const requests = [], loaded = [], toasts = [], threadResponses = [];
  const tg = theme === 'tg', dm = kind === 'dm';
  const name = dm ? tg ? 'TgDmCanvas' : 'InboxSheet' : 'ReplyComposer';
  const expose = dm ? tg ? ['input', 'loadedUid', 'sending', 'uploading', 'loadThread', 'handleSend', 'handleUpload']
    : ['dmInput', 'loadedThreadUid', 'sending', 'uploading', 'loadThread', 'handleSendDm', 'handleDmUpload', 'setActivePeerUid', 'setTab']
    : ['content', 'submitting', 'uploading', 'handleSend', 'handleUploadFiles'];
  const environment = {
    h, Fragment, ...Object.fromEntries(['useState', 'useRef', 'useEffect', 'setTimeout', 'clearTimeout'].map(key => [key, rt[key].bind(rt)])),
    window: { setTimeout: rt.setTimeout.bind(rt), clearTimeout: rt.clearTimeout.bind(rt) },
    requestAnimationFrame: () => 0,
    loadDraft: key => drafts.get(key) || '', saveDraft: (key, value) => drafts.set(key, value), clearDraft: key => drafts.delete(key),
    ...composerUtils, MarkdownToolbar: () => null, StickerPicker: () => null, bindStickerImageFallbacks: () => {},
    STICKER_GROUPS: [{ group: 'test', files: [], cn_text: '测试' }],
    renderBasicMarkdown: value => value, formatRelativeTime: value => value,
    apiReplyToMeList: async () => [], apiAtMeList: async () => [], apiMessageList: async () => [],
    apiMessagesWith: async uid => { loaded.push(uid); return threadResponses.shift()?.promise ?? { msgArray: [], talkTo: { member_name: `peer-${uid}` } }; },
    apiSendMessage: (...args) => { requests.push(args); return sent.promise; },
    uploadToNodeImage: () => uploaded.promise, extractImagesFromDataTransfer: () => [],
  };
  let props = {
    postId: 101, isLoggedIn: true, replyTarget: null, settings: {}, open: true, initialTab: 'message',
    initialPeerUid: 101, peerUid: 101, user: { member_id: 7 },
    onToast: (...args) => toasts.push(args), onClearTarget() { props = { ...props, replyTarget: null }; },
    onSubmitComment: (...args) => { requests.push(args); return sent.promise; },
    onRefreshUnread() {}, onMessageSent() {}, onSaveNodeImageKey() {}, onDecrementUnread() {},
  };
  const renderComponent = component(theme, name, expose, environment);
  let state;
  const render = (patch = {}, effects = true) => {
    props = { ...props, ...patch };
    for (let i = 0; i < 8; i++) {
      rt.begin(); state = renderComponent(props);
      if (effects) rt.flush();
      if (!rt.dirty) return state;
    }
    throw new Error('component did not settle');
  };
  render();
  return {
    render, rt, drafts, sent, uploaded, requests, loaded, toasts,
    deferThread() { const response = deferred(); threadResponses.push(response); return response; },
    get state() { return state; },
    get value() { return dm ? tg ? state.input : state.dmInput : state.content; },
    input(value) { find(state.tree, node => node.type === 'textarea').props.onInput({ target: { value } }); render(); },
    send() { return dm && !tg ? state.handleSendDm() : state.handleSend(); },
    upload() { return (dm ? tg ? state.handleUpload : state.handleDmUpload : state.handleUploadFiles)([{ name: 'sample.png' }]); },
    navigate(uid, effects = true) {
      if (dm && !tg) state.setActivePeerUid(uid);
      return render(dm ? tg ? { peerUid: uid } : {} : { postId: uid, replyTarget: null }, effects);
    },
    edit(id = 7) { render({ replyTarget: { mode: 'edit', postId: 101, commentId: id, floorIndex: 1, initialMarkdown: `editing-${id}` } }); },
  };
}

for (const theme of themes) {
  test(`${theme}: entering edit preserves a draft even if the composer closes before its debounce`, () => {
    const f = fixture(theme); f.input('unsaved ordinary draft');
    f.edit(); f.rt.unmount();
    assert.equal(f.drafts.get('post:101'), 'unsaved ordinary draft');
  });
  for (const outcome of ['success', 'cancel']) test(`${theme}: ${outcome} restores the unsaved ordinary draft after editing`, async () => {
    // Given a draft that has not reached the debounced storage write.
    const f = fixture(theme); f.input('unsaved ordinary draft'); f.edit();
    // When editing finishes.
    if (outcome === 'success') { const pending = f.send(); f.sent.resolve(true); await pending; }
    else find(f.state.tree, node => node.props?.['aria-label'] === '取消回复对象').props.onClick();
    f.render(); f.rt.tick(); f.render();
    // Then both the visible editor and persistent draft retain the ordinary reply.
    assert.equal(f.value, 'unsaved ordinary draft');
    assert.equal(f.drafts.get('post:101'), 'unsaved ordinary draft');
    f.rt.unmount();
  });
  test(`${theme}: rejected edit keeps edit text and the ordinary draft`, async () => {
    const f = fixture(theme); f.edit(); f.input('edited text');
    const pending = f.send(); f.sent.resolve(false); await pending; f.render();
    assert.equal(f.value, 'edited text'); assert.equal(f.drafts.get('post:101'), 'saved normal draft');
    f.rt.unmount();
  });
  for (const mode of ['reply', 'quote']) test(`${theme}: ${mode} preserves the edit session and ordinary draft`, async () => {
    const f = fixture(theme);
    f.input('unsaved ordinary draft');
    f.edit(7);
    f.input('edited text');
    f.render({ commentsPerPage: 20, replyTarget: {
      mode, postId: 101, commentId: 1002, floorIndex: 19, authorName: 'reader', snippet: 'source',
    } });
    f.rt.tick();
    const expected = mode === 'quote'
      ? '> @reader [#19](https://www.nodeseek.com/post-101-1#19)\n> source\n\nedited text'
      : '@reader #19 \nedited text';
    assert.equal(f.value, expected);
    assert.equal(f.drafts.get('post:101'), 'unsaved ordinary draft');
    const pending = f.send();
    assert.deepEqual(f.requests, [[expected, 7, 1]]);
    f.sent.resolve(true);
    await pending;
    f.render();
    assert.equal(f.value, 'unsaved ordinary draft');
    f.rt.unmount();
  });
  test(`${theme}: ordinary success clears only the submitted draft`, async () => {
    const f = fixture(theme);
    const pending = f.send(); f.sent.resolve(true); await pending; f.render(); f.rt.tick();
    assert.equal(f.value, ''); assert.ok(!f.drafts.get('post:101'));
    f.rt.unmount();
  });
  for (const kind of ['reply', 'dm']) {
    test(`${theme} ${kind}: success preserves text entered during the request`, async () => {
      const f = fixture(theme, kind); f.input('submitted text');
      const pending = f.send(); f.input('new text while waiting'); f.sent.resolve(kind === 'dm' ? { success: true } : true); await pending; f.render();
      assert.equal(f.value, 'new text while waiting'); f.rt.unmount();
    });
    test(`${theme} ${kind}: same-turn repeated send submits once`, async () => {
      const f = fixture(theme, kind); f.input('submitted text');
      const first = f.send(), second = f.send(); f.sent.resolve(kind === 'dm' ? { success: true } : true); await Promise.all([first, second]);
      assert.equal(f.requests.length, 1); f.rt.unmount();
    });
    test(`${theme} ${kind}: IME composition does not send with Ctrl+Enter`, () => {
      const f = fixture(theme, kind); f.input('中文输入');
      find(f.state.tree, node => node.type === 'textarea').props.onKeyDown({ key: 'Enter', ctrlKey: true, isComposing: true, preventDefault() {} });
      assert.equal(f.requests.length, 0); f.rt.unmount();
    });
    test(`${theme} ${kind}: IME keyCode 229 does not send after isComposing becomes false`, () => {
      const f = fixture(theme, kind); f.input('中文输入');
      find(f.state.tree, node => node.type === 'textarea').props.onKeyDown({ key: 'Enter', ctrlKey: true, isComposing: false, keyCode: 229, preventDefault() {} });
      assert.equal(f.requests.length, 0); f.rt.unmount();
    });
    test(`${theme} ${kind}: Ctrl+Enter sends when composition has finished`, async () => {
      const f = fixture(theme, kind); f.input('ready');
      find(f.state.tree, node => node.type === 'textarea').props.onKeyDown({ key: 'Enter', ctrlKey: true, isComposing: false, preventDefault() {} });
      f.sent.resolve(kind === 'dm' ? { success: true } : true);
      await Promise.resolve();
      assert.equal(f.requests.length, 1); f.rt.unmount();
    });
    test(`${theme} ${kind}: upload completion cannot write into another target`, async () => {
      const f = fixture(theme, kind); f.input('draft A');
      const pending = f.upload(); f.navigate(202); f.input('draft B'); f.uploaded.resolve({ markdown: '![image](a.png)', directUrl: 'a.png' }); await pending; f.render();
      assert.equal(f.value, 'draft B'); assert.equal(f.toasts.length, 0); f.rt.unmount();
    });
    test(`${theme} ${kind}: successful upload appends markup in the current editor`, async () => {
      const f = fixture(theme, kind); f.input('keep draft');
      const pending = f.upload(); f.uploaded.resolve({ markdown: '![image](a.png)', directUrl: 'a.png' }); await pending; f.render();
      assert.match(f.value, /^keep draft\n!\[image\]\(a\.png\)/); assert.equal(f.state.uploading, false);
      assert.equal(f.toasts.at(-1)?.[1], 'success'); f.rt.unmount();
    });
    test(`${theme} ${kind}: failed upload retains the draft and restores controls`, async () => {
      const f = fixture(theme, kind); f.input('keep draft');
      const pending = f.upload(); f.uploaded.reject(new Error('upload failed')); await pending; f.render();
      assert.equal(f.value, 'keep draft'); assert.equal(f.state.uploading, false);
      assert.equal(f.toasts.at(-1)?.[1], 'error'); f.rt.unmount();
    });
    test(`${theme} ${kind}: sending is disabled while an image upload is pending`, async () => {
      const f = fixture(theme, kind); f.input('keep draft'); const pending = f.upload(); f.render();
      await f.send();
      const sendButton = find(f.state.tree, node => node.type === 'button' &&
        (node.props.class?.includes('ns-btn-primary') || node.props.class?.includes('tg-send-circle')));
      assert.equal(sendButton.props.disabled, true); assert.equal(f.requests.length, 0);
      f.uploaded.resolve({ markdown: '![image](a.png)', directUrl: 'a.png' }); await pending; f.rt.unmount();
    });
    test(`${theme} ${kind}: completion after unmount does not change draft or emit a toast`, async () => {
      const f = fixture(theme, kind); f.input('keep after close');
      const pending = f.send(); f.rt.unmount(); f.sent.resolve(kind === 'dm' ? { success: true } : true); await pending; f.render({}, false);
      assert.equal(f.value, 'keep after close'); assert.equal(f.toasts.length, 0);
    });
  }
  test(`${theme} dm: changing peer restores each peer's draft`, () => {
    const f = fixture(theme, 'dm'); f.input('draft A');
    f.navigate(202); assert.equal(f.value, ''); f.input('draft B'); f.navigate(101);
    assert.equal(f.value, 'draft A'); f.navigate(202); assert.equal(f.value, 'draft B'); f.rt.unmount();
  });
  for (const route of [[202], [202, 101]]) test(`${theme} dm: stale send cannot refresh or clear route ${route.join('→')}`, async () => {
    const f = fixture(theme, 'dm'); f.input('submitted A'); const pending = f.send();
    for (const uid of route) f.navigate(uid, false);
    f.render(); f.input('current draft'); const count = f.loaded.length;
    f.sent.resolve({ success: true }); await pending; f.render();
    assert.equal(f.value, 'current draft'); assert.equal(f.loaded.length, count); f.rt.unmount();
  });
  for (const route of [[202], [202, 101]]) test(`${theme} dm: stale thread load cannot replace route ${route.join('→')} before effects`, async () => {
    const f = fixture(theme, 'dm'); await Promise.resolve(); f.render();
    const response = f.deferThread(); const pending = f.state.loadThread(101);
    for (const uid of route) f.navigate(uid, false);
    const before = theme === 'tg' ? f.state.loadedUid : f.state.loadedThreadUid;
    response.resolve({ msgArray: [{ id: 8, viewed: 1, content: 'obsolete', sender_id: 9, receiver_id: 7 }], talkTo: { member_name: 'obsolete' } });
    await pending; f.render({}, false);
    assert.equal(theme === 'tg' ? f.state.loadedUid : f.state.loadedThreadUid, before);
    assert.ok(!find(f.state.tree, node => node.props?.dangerouslySetInnerHTML?.__html === 'obsolete')); f.rt.unmount();
  });
  for (const operation of ['send', 'upload', 'load']) test(`${theme} dm: closing invalidates pending ${operation}`, async () => {
    const f = fixture(theme, 'dm'); f.input('draft on close');
    const response = operation === 'load' ? f.deferThread() : operation === 'send' ? f.sent : f.uploaded;
    const pending = operation === 'load' ? f.state.loadThread(101) : operation === 'send' ? f.send() : f.upload();
    if (theme === 'tg') f.rt.unmount(); else f.render({ open: false }, false);
    const before = f.loaded.length;
    response.resolve({ success: true, markdown: '![image](a.png)', msgArray: [], talkTo: { member_name: 'obsolete' } });
    await pending; f.render({}, false);
    assert.equal(f.value, 'draft on close'); assert.equal(f.toasts.length, 0); assert.equal(f.loaded.length, before);
    f.rt.unmount();
  });
  test(`${theme} dm: current successful send clears input and reloads its own thread`, async () => {
    const f = fixture(theme, 'dm'); f.input('submitted A'); const before = f.loaded.length;
    const pending = f.send(); f.sent.resolve({ success: true }); await pending; f.render();
    assert.equal(f.value, ''); assert.equal(f.loaded.length, before + 1); assert.equal(f.loaded.at(-1), 101); f.rt.unmount();
  });
  for (const rejection of [false, true]) test(`${theme} dm: ${rejection ? 'network rejection' : 'server failure'} retains the current draft`, async () => {
    const f = fixture(theme, 'dm'); f.input('retry me'); const pending = f.send();
    if (rejection) f.sent.reject(new Error('offline')); else f.sent.resolve({ success: false });
    await pending; f.render();
    assert.equal(f.value, 'retry me'); assert.equal(f.state.sending, false); assert.equal(f.toasts.at(-1)?.[1], 'error'); f.rt.unmount();
  });
}
