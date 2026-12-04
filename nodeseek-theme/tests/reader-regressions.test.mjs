import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';
import { h, Fragment } from 'preact';
import { createPortal } from 'preact/compat';

// Execute dependency-closed AST slices of the shipped components. Only hook
// scheduling/state, DOM/event boundaries and remote APIs are controlled here;
// pagination, lifecycle callbacks, handlers, collector and MD filtering are real.
const project = new URL('../', import.meta.url);
// Reproduce RED without reverting shared working-tree edits: optionally read only
// these reader components from a git ref. Collector/formatter remain real/live.
const read = (path) => process.env.READER_BASELINE_REF &&
  /^themes\/(apple-ui|modern-board|tg)\/src\/components\/(PostSheet|TgChatCanvas)\.tsx$/.test(path)
  ? execFileSync('git', ['-C', fileURLToPath(project), 'show', `${process.env.READER_BASELINE_REF}:nodeseek-theme/${path}`], { encoding: 'utf8' })
  : readFileSync(new URL(path, project), 'utf8');
const parse = (path) => ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const printer = ts.createPrinter();
const text = (node, source) => printer.printNode(ts.EmitHint.Unspecified, node, source);
function identifiers(node) {
  const names = new Set();
  function visit(child) {
    if (ts.isIdentifier(child)) names.add(child.text);
    ts.forEachChild(child, visit);
  }
  visit(node);
  return names;
}
function bindingNames(node) {
  if (ts.isIdentifier(node)) return [node.text];
  return node.elements.flatMap((element) => ts.isBindingElement(element) ? bindingNames(element.name) : []);
}
function declarations(statements) {
  const byName = new Map();
  for (const statement of statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) byName.set(statement.name.text, statement);
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        for (const name of bindingNames(declaration.name)) byName.set(name, statement);
      }
    }
  }
  return byName;
}
function closeDependencies(roots, byName, selected = new Set()) {
  for (const name of roots) {
    const statement = byName.get(name);
    if (!statement || selected.has(statement)) continue;
    selected.add(statement);
    closeDependencies(identifiers(statement), byName, selected);
  }
  return selected;
}
function compile(code, environment) {
  const js = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React, jsxFactory: 'h', jsxFragmentFactory: 'Fragment' },
    reportDiagnostics: true,
  });
  const errors = js.diagnostics?.filter((item) => item.category === ts.DiagnosticCategory.Error) || [];
  assert.equal(errors.length, 0, 'AST slice must transpile without syntax errors');
  return new Function(...Object.keys(environment), js.outputText)(...Object.values(environment));
}
function actualFunctions(path, roots, environment = {}) {
  const source = parse(path);
  const byName = declarations(source.statements);
  for (const boundary of Object.keys(environment)) byName.delete(boundary);
  const selected = closeDependencies(roots, byName);
  const code = source.statements.filter((node) => selected.has(node))
    .map((node) => text(node, source).replace(/\bexport\s+(?=(?:async\s+)?(?:function|const|let|class))/g, '')).join('\n');
  return compile(`${code}\nreturn {${roots.join(',')}};`, environment);
}
const { stripAnsi } = actualFunctions('shared/utils/rich-render.ts', ['stripAnsi']);
const { formatExactTime } = actualFunctions('shared/services/api/format.ts', ['formatExactTime']);
const markdown = actualFunctions('shared/utils/export-md.ts', ['buildPostMarkdown', 'buildSafeMdFilename'], {
  stripAnsi, formatExactTime,
});
function extractReader(path) {
  const source = parse(path);
  const component = source.statements.find((node) => ts.isFunctionDeclaration(node) &&
    (node.name?.text === 'PostSheet' || node.name?.text === 'TgChatCanvas'));
  assert.ok(component?.body, 'reader component must exist');
  let menu, composerTarget;
  function findMenu(node) {
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(source) === 'ReplyComposer') {
      composerTarget = node.attributes.properties.find(attr => attr.name?.getText(source) === 'replyTarget')?.initializer?.expression;
    }
    if (ts.isJsxExpression(node) && node.expression && identifiers(node).has('exportMenuOpen')) {
      let hasMenuRole = false;
      function findRole(child) {
        if (ts.isJsxAttribute(child) && child.name.getText(source) === 'role' &&
          child.initializer && ts.isStringLiteral(child.initializer) && child.initializer.text === 'menu') hasMenuRole = true;
        ts.forEachChild(child, findRole);
      }
      findRole(node);
      if (hasMenuRole && !menu) menu = node.expression;
    }
    ts.forEachChild(node, findMenu);
  }
  findMenu(component);
  assert.ok(menu, 'actual dropdown render expression must exist');
  const statements = [...source.statements.filter((node) => ts.isFunctionDeclaration(node) && node !== component),
    ...component.body.statements.filter((node) => !ts.isReturnStatement(node))];
  const byName = declarations(statements);
  const roots = ['handleSubmitComment', 'activePost', 'handleCollect', 'handleExportMarkdown', 'openExportMenu', 'prevUnloadedPage', 'nextUnloadedPage'];
  assert.ok(composerTarget, 'reader must pass a target to its composer');
  const selected = closeDependencies([...roots, ...identifiers(menu), ...identifiers(composerTarget)], byName);
  // Retain the actual navigation/unmount/menu effects and synchronous ref writes.
  for (const statement of statements) {
    if (ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression) &&
        ['useEffect', 'useLayoutEffect'].includes(statement.expression.expression.getText(source))) {
      const names = identifiers(statement.expression.arguments[0]);
      if (['abortRef', 'scrollRafRef', 'exportMenuOpen'].some((name) => names.has(name))) {
        selected.add(statement);
        closeDependencies(identifiers(statement), byName, selected);
      }
    }
  }
  for (const statement of statements) {
    if ((ts.isExpressionStatement(statement) && !ts.isCallExpression(statement.expression)) || ts.isIfStatement(statement)) {
      if ([...identifiers(statement)].some((name) => selected.has(byName.get(name)))) {
        selected.add(statement);
        closeDependencies(identifiers(statement), byName, selected);
      }
    }
  }
  const exposed = [...byName].filter(([, statement]) => selected.has(statement)).map(([name]) => name);
  const body = statements.filter((node) => selected.has(node)).map((node) => text(node, source)).join('\n');
  return (environment) => compile(`return function ${component.name.text}(${text(component.parameters[0], source)}) {
    ${body}
    return {${exposed.join(',')}, composerTarget: (${text(composerTarget, source)}), renderMenu: () => (${text(menu, source)})};
  };`, environment);
}

function hooks() {
  const slots = [];
  let cursor = 0;
  const changed = (a, b) => !a || !b || a.length !== b.length || a.some((value, i) => !Object.is(value, b[i]));
  return {
    begin() { cursor = 0; },
    useState(initial) {
      const index = cursor++;
      const slot = slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slot.value, (update) => { slot.value = typeof update === 'function' ? update(slot.value) : update; }];
    },
    useRef(initial) { return (slots[cursor++] ??= { current: initial }); },
    useMemo(factory, deps) {
      const slot = slots[cursor++] ??= {};
      if (changed(slot.deps, deps)) { slot.value = factory(); slot.deps = deps; }
      return slot.value;
    },
    useCallback(fn, deps) { return this.useMemo(() => fn, deps); },
    useEffect(effect, deps) {
      const slot = slots[cursor++] ??= {};
      if (changed(slot.deps, deps)) { slot.pending = effect; slot.deps = deps; }
    },
    useLayoutEffect(effect, deps) {
      const slot = slots[cursor++] ??= {};
      if (changed(slot.deps, deps)) { slot.pendingLayout = effect; slot.deps = deps; }
    },
    commit() {
      for (const slot of slots) if (slot.pendingLayout) {
        slot.cleanup?.();
        const effect = slot.pendingLayout;
        slot.pendingLayout = undefined;
        slot.cleanup = effect();
      }
    },
    flush() {
      for (const slot of slots) if (slot.pending) {
        slot.cleanup?.();
        const effect = slot.pending;
        slot.pending = undefined;
        slot.cleanup = effect();
      }
    },
    unmount() { for (const slot of slots) slot.cleanup?.(); },
  };
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function fixtureComment(floor, uid = 7, content = `page-${floor}-op-reply`) {
  return {
    commentId: floor + 1000, floorIndex: floor, hot: false, pined: false,
    poster: { uid, name: uid === 7 ? 'original-poster' : 'other-reader', info: '',
      avatar: '', profile: `/space/${uid}`, isOp: uid === 7, isMe: false, roles: [] },
    time: { createdDate: '2026-11-01T00:00:00Z', createdDateFormated: '2026-11-01', createdDateRel: 'earlier' },
    markdown: content, html: `<p>${content}</p>`, liked: false, disliked: false, upvoted: false,
    likeCount: 0, dislikeCount: 0, upvoteCount: 0, signature: '', blocked: false,
  };
}
function fixturePost(postId = 101, page = 1, pages = 9) {
  return { postId, title: `post-${postId}`, category: 'test', categoryWord: 'Test', categoryLink: '/categories/test',
    postPage: page, postPageCount: pages, commentsPerPage: 10, rank: 0, views: 10, collectionCount: 4,
    collected: false, op: { uid: 7, name: 'original-poster' }, locked: 0, award: 0, hasVote: false, voteIds: [],
    comments: page === 1 ? [fixtureComment(0, 7, 'original-body')] :
      [fixtureComment((page - 1) * 10 + 1, 7, `op-on-page-${page}`),
        fixtureComment((page - 1) * 10 + 2, 8, `other-on-page-${page}`)] };
}
function eventTarget() {
  const listeners = new Map();
  return {
    addEventListener(name, listener) { (listeners.get(name) || (listeners.set(name, new Set()), listeners.get(name))).add(listener); },
    removeEventListener(name, listener) { listeners.get(name)?.delete(listener); },
    emit(name, event = {}) { for (const listener of listeners.get(name) || []) listener(event); },
  };
}
const themes = [
  { name: 'apple-ui', component: 'PostSheet', rootId: 'ns-apple-root' },
  { name: 'modern-board', component: 'PostSheet', rootId: 'ns-board-root' },
  { name: 'tg', component: 'TgChatCanvas', rootId: 'ns-tg-root' },
];
function createReader(theme, options = {}) {
  const runtime = hooks();
  const window = Object.assign(eventTarget(), { innerWidth: 2560, setTimeout, clearTimeout });
  const root = { id: theme.rootId };
  const button = { rect: { top: 80, bottom: 108, left: 1880, right: 1908, width: 28, height: 28 },
    getBoundingClientRect() { return { ...this.rect }; } };
  let hasRoot = true;
  const document = Object.assign(eventTarget(), { getElementById: (id) => hasRoot && id === root.id ? root : null });
  const observers = [];
  class ResizeObserver {
    constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); }
    observe(target) { this.targets.push(target); }
    disconnect() { this.targets = []; }
    fire() { this.callback(this.targets.map((target) => ({ target }))); }
  }
  const collection = deferred();
  const downloads = [];
  const toasts = [];
  const fetchedPages = [];
  const pages = options.pages ?? 9;
  const fetchPostPage = async (pid, page) => {
    fetchedPages.push(page);
    if (page === options.rejectPage) throw new Error('offline page failed');
    if (options.fetchResponse) await options.fetchResponse.promise;
    return fixturePost(pid, page, pages);
  };
  const { fetchAllPostComments } = actualFunctions('shared/services/api/post.ts', ['fetchAllPostComments'], { fetchPostPage });
  const environment = {
    h, Fragment, createPortal, window, document, ResizeObserver, AbortController, setTimeout, clearTimeout,
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    ...Object.fromEntries(['useState', 'useRef', 'useMemo', 'useCallback', 'useEffect', 'useLayoutEffect'].map((name) => [name, runtime[name].bind(runtime)])),
    ...markdown, fetchAllPostComments, fetchPostPage, isAbortError: (error) => error?.name === 'AbortError',
    apiToggleCollection: () => collection.promise,
    apiNewComment: () => collection.promise, apiEditComment: () => collection.promise,
    getRuntimePageConfig: () => ({}), peekCachedPostPage: (pid, page) => fixturePost(pid, page, pages),
    parsePostDetailFromDoc() { throw new Error('SSR not used in this fixture'); }, seedPostCache() {},
    downloadMarkdownFile: (filename, content) => downloads.push({ filename, content }),
    navigator: { clipboard: { writeText: async (content) => downloads.push({ content }) } },
  };
  // Icons contribute no behavior; use actual Preact VNodes without mounting them.
  const source = parse(`themes/${theme.name}/src/components/${theme.component}.tsx`);
  for (const statement of source.statements) if (ts.isImportDeclaration(statement)) {
    for (const element of statement.importClause?.namedBindings?.elements || []) {
      if (/^Icon/.test(element.name.text)) environment[element.name.text] = () => null;
    }
  }
  const component = extractReader(`themes/${theme.name}/src/components/${theme.component}.tsx`)(environment);
  let props = { postId: 101, user: { member_id: 8 }, settings: { postSheetExpanded: true, defaultMdExportMode: 'op-replies' },
    onToast: (...args) => toasts.push(args), onMarkRead() {}, onRecordHistory() {} };
  let state;
  const render = (patch = {}) => { props = { ...props, ...patch }; runtime.begin(); state = component(props); runtime.commit(); return state; };
  render(); runtime.flush(); render();
  return {
    get state() { return state; }, render, flush: () => runtime.flush(), unmount: () => runtime.unmount(),
    collection, downloads, toasts, fetchedPages, window, root, button, observers,
    setRoot(value) { hasRoot = value; },
    openMenu() { state.exportBtnRef.current = button; state.openExportMenu(); render(); runtime.flush(); return render().renderMenu(); },
  };
}
function walkVnodes(vnode, predicate) {
  if (!vnode || typeof vnode !== 'object') return undefined;
  if (predicate(vnode)) return vnode;
  for (const child of Object.values(vnode.props || {}).flat(Infinity)) {
    const found = walkVnodes(child, predicate);
    if (found) return found;
  }
}

for (const theme of themes) {
  for (const event of ['keydown', 'resize']) test(`${theme.name}: visible MD menu handles ${event} before passive effects`, () => {
    const reader = createReader(theme);
    reader.state.exportBtnRef.current = reader.button;
    reader.state.openExportMenu();
    assert.ok(reader.render().renderMenu(), 'menu is committed and visible');
    reader.window.emit(event, { key: 'Escape', preventDefault() {}, stopImmediatePropagation() {} });
    assert.equal(reader.render().exportMenuOpen, false);
    reader.unmount();
  });
  test(`${theme.name}: successful reply refresh cannot overwrite a later post`, async () => {
    const fetchResponse = deferred();
    const reader = createReader(theme, { fetchResponse });
    const pending = reader.state.handleSubmitComment('new text');
    reader.collection.resolve({ success: true });
    await Promise.resolve();
    assert.deepEqual(reader.fetchedPages, [1]);
    reader.render({ postId: 202 }); reader.flush(); reader.render();
    const before = reader.state.post;
    fetchResponse.resolve();
    assert.equal(await pending, false);
    assert.equal(reader.render().post, before);
    assert.equal(reader.state.activePost.postId, 202);
    reader.unmount();
  });
  test(`${theme.name}: successful reply scroll cannot move a later post before navigation effects`, async () => {
    const reader = createReader(theme);
    let scrollCallback;
    reader.window.setTimeout = callback => { scrollCallback = callback; return 1; };
    reader.window.clearTimeout = () => {};
    const pending = reader.state.handleSubmitComment('new text');
    reader.collection.resolve({ success: true });
    assert.equal(await pending, true);
    assert.equal(typeof scrollCallback, 'function');
    reader.render({ postId: 202 });
    const scrolls = [];
    reader.state.scrollRef.current = { scrollHeight: 1000, scrollTo: options => scrolls.push(options) };
    scrollCallback();
    assert.deepEqual(scrolls, []);
    reader.unmount();
  });
  for (const edit of [undefined, 1001]) {
    for (const route of [[202], [202, 101]]) test(`${theme.name}: pending ${edit ? 'edit' : 'reply'} cannot reload after navigation ${route.join('→')}`, async () => {
      // Given an outstanding submit from post A.
      const reader = createReader(theme);
      const pending = reader.state.handleSubmitComment('new text', edit);
      // When navigation changes before effects run, then the old API resolves.
      for (const postId of route) reader.render({ postId });
      reader.flush(); reader.render();
      const before = reader.state.post;
      reader.collection.resolve({ success: true });
      await pending;
      // Then the current reader stays intact without stale refreshes or toasts.
      assert.equal(reader.render().post, before);
      assert.equal(reader.state.activePost.postId, route.at(-1));
      assert.deepEqual(reader.fetchedPages, []);
      assert.deepEqual(reader.toasts, []);
      reader.unmount();
    });
    test(`${theme.name}: pending ${edit ? 'edit' : 'reply'} cannot reload after unmount`, async () => {
      const reader = createReader(theme);
      const pending = reader.state.handleSubmitComment('new text', edit);
      reader.unmount(); reader.collection.resolve({ success: true }); await pending;
      assert.deepEqual(reader.fetchedPages, []); assert.deepEqual(reader.toasts, []);
    });
    test(`${theme.name}: current ${edit ? 'edit' : 'reply'} refreshes after successful submit`, async () => {
      const reader = createReader(theme);
      const pending = reader.state.handleSubmitComment('new text', edit);
      reader.collection.resolve({ success: true });
      assert.equal(await pending, true); assert.ok(reader.fetchedPages.length > 0);
      assert.equal(reader.render().activePost.postId, 101); reader.unmount();
    });
    test(`${theme.name}: failed ${edit ? 'edit' : 'reply'} leaves current reader intact`, async () => {
      const reader = createReader(theme); const before = reader.state.post;
      const pending = reader.state.handleSubmitComment('new text', edit);
      reader.collection.resolve({ success: false });
      assert.equal(await pending, false); assert.equal(reader.render().post, before);
      assert.equal(reader.toasts.at(-1)?.[1], 'error'); reader.unmount();
    });
  }
  test(`${theme.name}: composer target belongs to the selected post before effects run`, () => {
    const reader = createReader(theme);
    const quote = { postId: 101, mode: 'quote', floorIndex: 1, commentId: 1001, authorName: 'A' };
    reader.state.setReplyTarget(quote);
    assert.equal(reader.render().composerTarget, quote);
    assert.equal(reader.render({ postId: 202 }).composerTarget, null);
    reader.flush();
    assert.equal(reader.render({ postId: 101 }).composerTarget, null);
  });
  test(`${theme.name}: navigating floors keeps the current edit target and its unsaved text`, () => {
    const reader = createReader(theme);
    const edit = { postId: 101, mode: 'edit', floorIndex: 1, commentId: 1001, authorName: 'A', initialMarkdown: 'original' };
    reader.state.setReplyTarget(edit);
    assert.equal(reader.render().composerTarget, edit);
    reader.render({ targetFloor: 1 });
    reader.flush();
    assert.equal(reader.render().composerTarget, edit, 'unchanged target identity keeps the editor from reinserting the initial markdown');
  });
  test(`${theme.name}: viewport-positioned MD menu escapes the transformed panel through its theme root`, () => {
    // Break caught: rendering viewport coordinates inside the transformed panel.
    const reader = createReader(theme);
    const rendered = reader.openMenu();
    const portal = walkVnodes(rendered, (node) => node.containerInfo === reader.root);
    assert.ok(portal, 'MD menu must be portaled to the existing theme root, not its transformed panel/body');
    const menu = walkVnodes(portal, (node) => node.props?.role === 'menu');
    assert.equal(menu.props.style.top, '116px');
    assert.equal(menu.props.style.right, '652px');
    const backdrop = walkVnodes(portal, (node) => node.props?.class === 'ns-popover-backdrop');
    backdrop.props.onClick();
    assert.equal(reader.render().exportMenuOpen, false);
    reader.unmount();
  });
  test(`${theme.name}: the initial unchanged ResizeObserver delivery keeps the MD menu open`, () => {
    const reader = createReader(theme);
    reader.openMenu();
    for (const observer of reader.observers) observer.fire();
    assert.equal(reader.render().exportMenuOpen, true);
    reader.unmount();
  });
  test(`${theme.name}: no MD overlay renders without its theme root`, () => {
    const reader = createReader(theme);
    reader.setRoot(false);
    assert.ok(!reader.openMenu(), 'missing root must not fall back to panel/body');
    reader.unmount();
  });
  for (const trigger of ['resize', 'panel-layout', 'anchor-height', 'Escape']) test(`${theme.name}: ${trigger} dismisses an open MD menu`, () => {
    const reader = createReader(theme);
    reader.openMenu();
    if (trigger === 'resize') reader.window.emit('resize');
    else if (trigger === 'panel-layout' || trigger === 'anchor-height') {
      assert.ok(reader.observers.some((observer) => observer.targets.length), 'open menu must observe its anchor layout');
      if (trigger === 'anchor-height') reader.button.rect.bottom += 12;
      else reader.button.rect.right -= 160;
      for (const observer of reader.observers) observer.fire();
    } else reader.window.emit('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
    assert.equal(reader.render().exportMenuOpen, false);
    reader.unmount();
  });
  for (const sequence of [[202], [202, 101]]) test(`${theme.name}: pending collect cannot overwrite navigation ${[101, ...sequence].join(' -> ')}`, async () => {
    // Break caught: stale closure writes its entire captured post after A/B/A.
    const reader = createReader(theme);
    const pending = reader.state.handleCollect();
    for (const postId of sequence) { reader.render({ postId }); reader.flush(); reader.render(); }
    const current = { ...reader.state.post, title: 'current reader data', collectionCount: 19 };
    reader.state.setPost(current); reader.render();
    reader.collection.resolve({ success: true, postCollectionCount: 5 });
    await pending;
    assert.deepEqual(reader.render().post, current);
    assert.equal(reader.toasts.length, 0, 'stale completion must not toast success on the new reader');
    reader.unmount();
  });
  for (const sequence of [[202], [202, 101]]) test(`${theme.name}: collect is invalidated synchronously before navigation effects for ${sequence.join(' -> ')}`, async () => {
    const reader = createReader(theme);
    const pending = reader.state.handleCollect();
    for (const postId of sequence) reader.render({ postId });
    const current = { ...fixturePost(sequence.at(-1)), title: 'rendered before effects' };
    reader.state.setPost(current); reader.render();
    reader.collection.resolve({ success: true, postCollectionCount: 5 });
    await pending;
    assert.deepEqual(reader.render().post, current);
    assert.equal(reader.toasts.length, 0);
    reader.unmount();
  });
  test(`${theme.name}: collect success preserves newer post fields and uses current fallback count`, async () => {
    const reader = createReader(theme);
    const pending = reader.state.handleCollect();
    reader.state.setPost((post) => ({ ...post, title: 'refreshed title', views: 900, postPageCount: 12, collectionCount: 17 }));
    reader.render();
    reader.collection.resolve({ success: true });
    await pending;
    const post = reader.render().post;
    assert.equal(post.title, 'refreshed title');
    assert.equal(post.views, 900);
    assert.equal(post.postPageCount, 12);
    assert.equal(post.collected, true);
    assert.equal(post.collectionCount, 18);
    assert.equal(reader.toasts.at(-1)?.[1], 'success');
    reader.unmount();
  });
  test(`${theme.name}: current collect accepts authoritative server count`, async () => {
    const reader = createReader(theme);
    const pending = reader.state.handleCollect();
    reader.collection.resolve({ success: true, postCollectionCount: 42 });
    await pending;
    assert.equal(reader.render().post.collectionCount, 42);
    assert.equal(reader.state.post.collected, true);
    reader.unmount();
  });
  test(`${theme.name}: collect completion does not write after unmount`, async () => {
    const reader = createReader(theme);
    const pending = reader.state.handleCollect();
    const before = reader.state.post;
    reader.unmount();
    reader.collection.resolve({ success: true, postCollectionCount: 5 });
    await pending;
    assert.deepEqual(reader.render().post, before);
    assert.equal(reader.toasts.length, 0);
  });
  for (const fixture of [
    { loaded: [1, 9], want: 8, next: 2 },
    { loaded: [1, 8, 9], want: 7, next: 2 },
    { loaded: [1, 2, 3], want: null, next: 4 },
    { loaded: [1, 6, 9], targetFloor: 51, want: 5, next: 2 },
    { loaded: [1, 6, 9], targetCommentId: 1051, want: 5, next: 2 },
  ]) test(`${theme.name}: upward page for ${JSON.stringify(fixture)} follows the reply window without changing downward paging`, () => {
    const reader = createReader(theme);
    reader.state.setLoadedPages(fixture.loaded);
    reader.state.setComments([fixtureComment(0), fixtureComment(51)]);
    reader.render({ targetFloor: fixture.targetFloor, targetCommentId: fixture.targetCommentId });
    assert.equal(reader.state.prevUnloadedPage, fixture.want);
    assert.equal(reader.state.nextUnloadedPage, fixture.next);
    reader.unmount();
  });
  test(`${theme.name}: OP replies export collects real missing pages before actual author filtering`, async () => {
    const reader = createReader(theme, { pages: 3 });
    await reader.state.handleExportMarkdown('op-replies');
    assert.equal(reader.downloads.length, 1);
    const { content } = reader.downloads[0];
    assert.match(content, /original-body/);
    assert.match(content, /op-on-page-2/);
    assert.match(content, /op-on-page-3/);
    assert.doesNotMatch(content, /other-on-page/);
    assert.match(content, /楼主补充与回复（共 2 条）/);
    assert.deepEqual(reader.fetchedPages.sort((a, b) => a - b), [2, 3]);
    reader.unmount();
  });
  test(`${theme.name}: complete discussion export includes page 30 without the legacy page-25 ceiling`, async () => {
    const reader = createReader(theme, { pages: 30 });
    await reader.state.handleExportMarkdown('all', { fetchAllPages: true });
    assert.equal(reader.downloads.length, 1, 'full export must not fail/truncate at 25 pages');
    assert.match(reader.downloads[0].content, /op-on-page-30/);
    assert.match(reader.downloads[0].content, /other-on-page-30/);
    reader.unmount();
  });
  test(`${theme.name}: OP-only export does not fetch reply pages`, async () => {
    const reader = createReader(theme, { pages: 30 });
    await reader.state.handleExportMarkdown('op');
    assert.equal(reader.downloads.length, 1);
    assert.deepEqual(reader.fetchedPages, []);
    reader.unmount();
  });
  test(`${theme.name}: failed OP-replies collection cannot download a partial file`, async () => {
    const reader = createReader(theme, { pages: 3, rejectPage: 2 });
    await reader.state.handleExportMarkdown('op-replies');
    assert.deepEqual(reader.downloads, []);
    assert.equal(reader.toasts.at(-1)?.[1], 'error');
    assert.equal(reader.render().exportingMd, false);
    reader.unmount();
  });
}
