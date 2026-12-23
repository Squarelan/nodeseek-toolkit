import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const themes = ['apple-ui', 'modern-board', 'tg'];
const root = new URL('../', import.meta.url);
const source = (path) => ts.createSourceFile(path, readFileSync(new URL(path, root), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const transpile = (code) => ts.transpileModule(code, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, jsxFactory: 'h' },
}).outputText;
function descendants(node, predicate) {
  const result = [];
  function visit(child) { if (predicate(child)) result.push(child); ts.forEachChild(child, visit); }
  visit(node);
  return result;
}
function evaluate(node, file, scope) {
  return new Function(...Object.keys(scope), `${transpile(`const value = (${node.getText(file)});`)}\nreturn value;`)(...Object.values(scope));
}
function declaration(file, name) {
  const matches = descendants(file, ts.isVariableDeclaration).filter((node) => ts.isIdentifier(node.name) && node.name.text === name);
  assert.equal(matches.length, 1, `Expected one production declaration for ${name}`);
  return matches[0].initializer;
}
function callback(file, name, scope) {
  const node = declaration(file, name);
  return evaluate(ts.isCallExpression(node) ? node.arguments[0] : node, file, scope);
}
function classHandler(file, className, event, scope) {
  const element = descendants(file, (node) => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)).find((node) => node.attributes.properties.some((attr) => ts.isJsxAttribute(attr) && attr.name.text === 'class' && attr.initializer?.text === className));
  assert.ok(element, `Expected production element .${className}`);
  const handler = element.attributes.properties.find((attr) => ts.isJsxAttribute(attr) && attr.name.text === event);
  assert.ok(handler, `.${className} needs ${event}`);
  return evaluate(handler.initializer.expression, file, scope);
}
function inputKeyHandler(file, className, scope) {
  return classHandler(file, className, 'onKeyDown', scope);
}
function memoryStorage() {
  const values = new Map();
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}
function storageFixture(extra = {}) {
  extra = { DEFAULT_ENABLED_THEME_STICKER_GROUPS: [], normalizeEnabledThemeStickerGroups: () => [], ...extra };
  const file = source('shared/services/storage.ts');
  const localStorage = memoryStorage();
  const body = file.statements.filter((node) => !ts.isImportDeclaration(node)).map((node) => node.getText(file)).join('\n');
  const exports = {};
  new Function('exports', 'localStorage', ...Object.keys(extra), transpile(body))(exports, localStorage, ...Object.values(extra));
  return { api: exports, localStorage };
}
function historyApi(fixture) {
  assert.equal(typeof fixture.api.loadSearchHistory, 'function', 'Keyword history must exist independently of visited posts');
  return fixture.api;
}

// Removing normalization, deduplication or MRU insertion must break this persisted result.
test('keyword submissions trim, deduplicate and move the existing term to the front', () => {
  const fixture = storageFixture();
  const api = historyApi(fixture);
  api.recordSearchHistory('  VPS  ');
  api.recordSearchHistory('甲骨文');
  api.recordSearchHistory('VPS');
  assert.deepEqual(api.loadSearchHistory(), ['VPS', '甲骨文']);
  assert.deepEqual(JSON.parse(fixture.localStorage.getItem('ns_apple_search_history_v1')), ['VPS', '甲骨文']);
});

test('keyword history ignores blanks and retains only the twenty newest distinct terms', () => {
  const fixture = storageFixture();
  const api = historyApi(fixture);
  api.recordSearchHistory(' \n ');
  assert.equal(fixture.localStorage.values.size, 0, 'Blank submission must not write anything');
  for (let i = 1; i <= 22; i++) api.recordSearchHistory(`词${i}`);
  assert.deepEqual(api.loadSearchHistory(), ['词22', '词21', '词20', '词19', '词18', '词17', '词16', '词15', '词14', '词13', '词12', '词11', '词10', '词9', '词8', '词7', '词6', '词5', '词4', '词3']);
});

test('malformed keyword storage is read safely without rewriting visited history or settings', () => {
  const fixture = storageFixture();
  const api = historyApi(fixture);
  fixture.localStorage.setItem('ns_apple_search_history_v1', '{broken');
  assert.deepEqual(api.loadSearchHistory(), []);
  fixture.localStorage.setItem('ns_apple_search_history_v1', JSON.stringify(['  VPS ', '', null, 3, {}, 'VPS', '内存']));
  fixture.localStorage.setItem('ns_apple_history_v1', '[{"postId":42,"title":"Keep reading"}]');
  fixture.localStorage.setItem('ns_apple_settings_v1', '{"theme":"dark"}');
  assert.deepEqual(api.loadSearchHistory(), ['VPS', '内存']);
  api.removeSearchHistory(' VPS ');
  assert.deepEqual(api.loadSearchHistory(), ['内存']);
  api.clearSearchHistory();
  assert.deepEqual(api.loadSearchHistory(), []);
  assert.equal(fixture.localStorage.getItem('ns_apple_history_v1'), '[{"postId":42,"title":"Keep reading"}]');
  assert.equal(fixture.localStorage.getItem('ns_apple_settings_v1'), '{"theme":"dark"}');
});

test('GM values are authoritative and writes do not leak into localStorage', () => {
  const gm = new Map([['ns_apple_search_history_v1', ['GM term']]]);
  const fixture = storageFixture({ GM_getValue: (key) => gm.get(key), GM_setValue: (key, value) => gm.set(key, value) });
  const api = historyApi(fixture);
  fixture.localStorage.setItem('ns_apple_search_history_v1', '["local term"]');
  assert.deepEqual(api.loadSearchHistory(), ['GM term']);
  api.recordSearchHistory('new');
  assert.deepEqual(gm.get('ns_apple_search_history_v1'), ['new', 'GM term']);
  assert.equal(fixture.localStorage.getItem('ns_apple_search_history_v1'), '["local term"]');
});

test('throwing GM APIs fall back to localStorage and storage denial does not break search', () => {
  const fixture = storageFixture({ GM_getValue() { throw Error('denied'); }, GM_setValue() { throw Error('denied'); } });
  const api = historyApi(fixture);
  api.recordSearchHistory('fallback');
  assert.deepEqual(api.loadSearchHistory(), ['fallback']);
  fixture.localStorage.getItem = () => { throw Error('blocked'); };
  fixture.localStorage.setItem = () => { throw Error('blocked'); };
  assert.doesNotThrow(() => api.recordSearchHistory('still searches'));
  assert.deepEqual(api.loadSearchHistory(), []);
});

test('each theme namespace isolates keyword, delete and clear operations', () => {
  const api = historyApi(storageFixture());
  for (const [prefix, term] of [['ns_apple', 'apple'], ['ns_board', 'board'], ['ns_tg', 'tg']]) {
    api.configureStorageNamespace(prefix);
    api.recordSearchHistory(term);
  }
  api.clearSearchHistory();
  api.configureStorageNamespace('ns_board');
  assert.deepEqual(api.loadSearchHistory(), ['board']);
  api.removeSearchHistory('board');
  api.configureStorageNamespace('ns_apple');
  assert.deepEqual(api.loadSearchHistory(), ['apple']);
  api.configureStorageNamespace('ns_tg');
  assert.deepEqual(api.loadSearchHistory(), []);
});

test('keyword subscribers observe mutations only in their namespace and can unsubscribe', () => {
  const api = historyApi(storageFixture());
  const observed = [];
  const stop = api.subscribeSearchHistory(() => observed.push(api.loadSearchHistory()));
  api.recordSearchHistory('one');
  api.recordSearchHistory('two');
  api.removeSearchHistory('one');
  api.clearSearchHistory();
  api.configureStorageNamespace('ns_tg');
  api.recordSearchHistory('isolated');
  stop();
  api.configureStorageNamespace('ns_apple');
  api.recordSearchHistory('unsubscribed');
  assert.deepEqual(observed, [['one'], ['two', 'one'], ['two'], []]);
});

test('mounted search-history consumers stay synchronized after add/delete/clear and unsubscribe on unmount', () => {
  const path = new URL('shared/hooks/useSearchHistory.ts', root);
  assert.ok(existsSync(path), 'Search surfaces need a shared subscribed state hook');
  const file = source('shared/hooks/useSearchHistory.ts');
  const fixture = storageFixture();
  const states = [];
  const effects = [];
  const body = file.statements.filter((node) => !ts.isImportDeclaration(node)).map((node) => node.getText(file)).join('\n');
  const mount = () => {
    const index = states.length;
    const scope = { ...fixture.api, exports: {},
      useState: (initial) => { states.push(typeof initial === 'function' ? initial() : initial); return [states[index], (next) => { states[index] = next; }]; },
      useEffect: (effect) => effects.push(effect),
    };
    const hook = new Function(...Object.keys(scope), `${transpile(body)}\nreturn exports.useSearchHistory;`)(...Object.values(scope));
    const value = hook();
    return { value, unmount: effects.pop()() };
  };
  const top = mount();
  const spotlight = mount();
  fixture.api.recordSearchHistory('VPS');
  assert.deepEqual(states, [['VPS'], ['VPS']]);
  top.value.removeSearchHistory('VPS');
  assert.deepEqual(states, [[], []]);
  fixture.api.recordSearchHistory('next');
  spotlight.value.clearSearchHistory();
  assert.deepEqual(states, [[], []]);
  top.unmount();
  fixture.api.recordSearchHistory('after');
  assert.deepEqual(states, [[], ['after']]);
  spotlight.unmount();
});

function appSearch(theme, fixture, tier3 = false) {
  const file = source(`themes/${theme}/src/App.tsx`);
  const state = {};
  const loads = [];
  const location = {};
  Object.defineProperty(location, 'href', { set(value) { state.href = value; state.historyAtNavigation = fixture.api.loadSearchHistory?.(); } });
  const setters = Object.fromEntries(descendants(file, ts.isIdentifier).map((node) => node.text).filter((name) => /^set[A-Z]/.test(name)).map((name) => [name, (value) => { state[name] = typeof value === 'function' ? value({}) : value; }]));
  const run = callback(file, 'handleSearchPosts', {
    ...setters, initial: { tier3 }, sort: 'replyTime', location, URLSearchParams,
    recordSearchHistory: fixture.api.recordSearchHistory,
    loadFeed: (...args) => { loads.push(args); },
  });
  return { run, state, loads };
}
for (const theme of themes) {
  // A missing App write, pre-trim write or a write after Tier3 navigation breaks these.
  test(`${theme}: explicit post search records the trimmed term and preserves selected scope`, () => {
    const fixture = storageFixture();
    const app = appSearch(theme, fixture);
    app.run('  内存 & VPS  ', 'tech');
    assert.equal(app.state.setSearchQuery, '内存 & VPS');
    assert.deepEqual(fixture.api.loadSearchHistory?.(), ['内存 & VPS']);
    assert.deepEqual(app.loads, [['search', 'replyTime', { query: '内存 & VPS', searchCategory: 'tech', pushUrl: true }]]);
  });
  test(`${theme}: Tier3 records before redirect and refuses blank submissions`, () => {
    const fixture = storageFixture();
    const app = appSearch(theme, fixture, true);
    app.run('  VPS  ', 'tech');
    assert.equal(app.state.href, '/search?q=VPS&category=tech');
    assert.deepEqual(app.state.historyAtNavigation, ['VPS']);
    const blank = appSearch(theme, fixture, true);
    blank.run('  ');
    assert.deepEqual(blank.state, {});
  });
}

function spotlightActions(theme, query = '', fuzzyPostHits = []) {
  const file = source(`themes/${theme}/src/components/Spotlight.tsx`);
  const searched = [];
  const other = [];
  const input = { value: query, focused: false };
  const scope = {
    setQuery: (value) => { input.value = value; },
    inputRef: { current: { focus() { input.focused = true; } } },
    setActiveIdx() {},
    trimmed: query, scopeCat: 'tech', fuzzyPostHits, members: [{ uid: 7 }],
    searchHistory: ['VPS', '内存'], recentHistory: [{ postId: 42, title: 'Reading' }],
    commands: [{ id: 'hot', run: () => other.push('command') }], isTier3: false,
    onOpenPost: (...args) => other.push(['post', ...args]), onClose: () => other.push('close'),
    onSearchPosts: (...args) => searched.push(args), onOpenCommunity: (...args) => other.push(args),
    onOpenSpace: (...args) => other.push(args), window: { open: (...args) => other.push(args) },
  };
  return { file, scope, searched, other, input, actions: callback(file, 'flatActions', scope)() };
}
for (const theme of themes) {
  test(`${theme}: Enter submits the typed search even when a fuzzy post matches`, () => {
    const hits = [{ post: { postId: 202, title: 'VPS 配置' } }];
    const typed = spotlightActions(theme, 'VPS', hits);
    let selectedAction = 0;
    classHandler(typed.file, 'ns-spotlight-input', 'onInput', {
      ...typed.scope, trimmed: '',
      setActiveIdx: (next) => { selectedAction = typeof next === 'function' ? next(selectedAction) : next; },
    })({ target: { value: ' VPS ' } });
    const actionIndexMap = new Map(typed.actions.map(({ key }, index) => [key, index]));
    const activeIdx = evaluate(declaration(typed.file, 'activeIdx'), typed.file, { selectedAction, actionIndexMap });
    inputKeyHandler(typed.file, 'ns-spotlight-input', { ...typed.scope, flatActions: typed.actions, activeIdx })({ key: 'Enter', preventDefault() {} });
    assert.deepEqual(typed.searched, [['VPS', 'tech']]);
    assert.deepEqual(typed.other, ['close']);

    const explicit = spotlightActions(theme, 'VPS', hits);
    const bindings = { ...explicit.scope, flatActions: explicit.actions, setActiveIdx: (index) => { selectedAction = index; } };
    inputKeyHandler(explicit.file, 'ns-spotlight-input', { ...bindings, activeIdx })({ key: 'ArrowUp', preventDefault() {} });
    inputKeyHandler(explicit.file, 'ns-spotlight-input', { ...bindings, activeIdx: selectedAction })({ key: 'Enter', preventDefault() {} });
    assert.deepEqual(explicit.searched, []);
    assert.deepEqual(explicit.other, [['post', 202, 'VPS 配置'], 'close']);
  });
  test(`${theme}: activating a recent keyword fills the focused input without searching`, () => {
    const { file, scope, searched, other, input, actions } = spotlightActions(theme);
    const index = actions.findIndex((action) => action.key === 'search-history:VPS');
    assert.notEqual(index, -1, 'Saved terms must be keyboard-selectable, not just decorative chips');
    let prevented = false;
    inputKeyHandler(file, 'ns-spotlight-input', { ...scope, flatActions: actions, activeIdx: index })({ key: 'Enter', preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.deepEqual(searched, []);
    assert.deepEqual(other, []);
    assert.deepEqual(input, { value: 'VPS', focused: true });
    const filled = spotlightActions(theme, input.value);
    filled.actions.find((action) => action.key === 'search:posts').run();
    assert.deepEqual(filled.searched, [['VPS', 'tech']]);
  });
  test(`${theme}: composing Enter does not launch a keyword search`, () => {
    const { file, scope, searched, actions } = spotlightActions(theme, '中文');
    inputKeyHandler(file, 'ns-spotlight-input', { ...scope, flatActions: actions, activeIdx: 0 })({ key: 'Enter', isComposing: true, preventDefault() {} });
    assert.deepEqual(searched, []);
  });
  test(`${theme}: user search, external search, commands and reading history never submit post keywords`, () => {
    const typed = spotlightActions(theme, 'VPS');
    for (const key of ['search:members', 'search:google', 'cmd:hot', 'member:7']) typed.actions.find((action) => action.key === key).run();
    const empty = spotlightActions(theme);
    empty.actions.find((action) => action.key === 'hist:42').run();
    assert.deepEqual(typed.searched, []);
    assert.deepEqual(empty.searched, []);
  });
}

function labelledElement(file, label, scope) {
  const elements = descendants(file, (node) => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node));
  const element = elements.find((node) => node.attributes.properties.some((attr) => {
    if (!ts.isJsxAttribute(attr) || attr.name.text !== 'aria-label') return false;
    try { return ts.isStringLiteral(attr.initializer) ? attr.initializer.text === label : evaluate(attr.initializer.expression, file, scope) === label; } catch { return false; }
  }));
  assert.ok(element, `Expected accessible control: ${label}`);
  return element;
}
function labelledHandler(file, label, event, scope) {
  const element = labelledElement(file, label, scope);
  const attr = element.attributes.properties.find((node) => ts.isJsxAttribute(node) && node.name.text === event);
  assert.ok(attr, `${label} must handle ${event}`);
  return evaluate(attr.initializer.expression, file, scope);
}
for (const theme of themes) {
  test(`${theme}: keyword delete and clear controls preserve reading history without searching`, () => {
    const fixture = storageFixture();
    const api = historyApi(fixture);
    api.recordSearchHistory('VPS');
    api.recordSearchHistory('内存');
    api.recordReadingHistory({ postId: 42, title: 'Reading' });
    const file = source(`themes/${theme}/src/components/Spotlight.tsx`);
    const scope = { ...api, term: 'VPS', onSearchPosts: () => assert.fail('Deletion must never submit a search') };
    labelledHandler(file, '删除搜索词「VPS」', 'onClick', scope)();
    assert.deepEqual(api.loadSearchHistory(), ['内存']);
    labelledHandler(file, '清空搜索历史', 'onClick', scope)();
    assert.deepEqual(api.loadSearchHistory(), []);
    assert.equal(api.loadReadingHistory()[0].postId, 42);
  });
}

const tgFile = source('themes/tg/src/components/TgChatListPane.tsx');
function tgInput(overrides = {}) {
  const state = { quickInput: 'typed', inboxMode: false, historyOpen: true, historyIndex: -1, filteredSearchHistory: ['VPS', '内存'], ...overrides };
  const searched = [];
  const controls = {
    quickInputRef: { current: { focus() { state.focused = true; } } },
    setQuickInput: (value) => { state.quickInput = value; },
    setHistoryOpen: (value) => { state.historyOpen = value; },
    setHistoryIndex: (value) => { state.historyIndex = typeof value === 'function' ? value(state.historyIndex) : value; },
  };
  const fillSearchHistory = callback(tgFile, 'fillSearchHistory', controls);
  const scope = () => ({ ...state, ...controls, fillSearchHistory,
    composingRef: { current: false }, onSearchPosts: (...args) => searched.push(args),
  });
  return { state, searched, scope, key(key, extra = {}) { inputKeyHandler(tgFile, 'tg-search-input', scope())({ key, target: { blur() {} }, preventDefault() {}, ...extra }); } };
}
test('TG quick input filters saved terms without submitting while typing', () => {
  const initializer = declaration(tgFile, 'filteredSearchHistory');
  const result = evaluate(initializer, tgFile, { useMemo: (fn) => fn(), searchHistory: ['VPS 香港', '内存', 'vps 日本'], quickInput: ' VPS ' });
  assert.deepEqual(result, ['VPS 香港', 'vps 日本']);
});
test('TG arrows and Enter fill a saved term before a separate Enter submits it', () => {
  const input = tgInput();
  input.key('ArrowDown');
  input.key('ArrowDown');
  input.key('Enter');
  assert.deepEqual(input.searched, []);
  assert.equal(input.state.quickInput, '内存');
  assert.equal(input.state.historyOpen, false);
  input.key('Enter');
  assert.deepEqual(input.searched, [['内存', 'all']]);
});
test('TG Enter submits explicit text without selecting history; IME and inbox never submit', () => {
  const explicit = tgInput({ quickInput: '  new term ' });
  explicit.key('Enter');
  assert.deepEqual(explicit.searched, [['new term', 'all']]);
  const composing = tgInput();
  composing.key('Enter', { isComposing: true });
  composing.key('Enter', { keyCode: 229 });
  assert.deepEqual(composing.searched, []);
  const inbox = tgInput({ inboxMode: true });
  inbox.key('ArrowDown');
  inbox.key('Enter');
  assert.deepEqual(inbox.searched, []);
});
test('TG focus opens keyword suggestions only for posts; leaving the search closes them', () => {
  const changes = [];
  classHandler(tgFile, 'tg-search-input', 'onFocus', { inboxMode: false, setHistoryOpen: (value) => changes.push(value), setHistoryIndex() {} })();
  classHandler(tgFile, 'tg-search-input', 'onFocus', { inboxMode: true, setHistoryOpen: (value) => changes.push(value), setHistoryIndex() {} })();
  const blur = classHandler(tgFile, 'tg-search-pill', 'onBlur', { setHistoryOpen: (value) => changes.push(value) });
  blur({ currentTarget: { contains: () => true }, relatedTarget: {} });
  assert.deepEqual(changes, [true], 'Tabbing inside the suggestion controls must not dismiss them');
  blur({ currentTarget: { contains: () => false }, relatedTarget: null });
  assert.deepEqual(changes, [true, false]);
});
test('TG pointer selection survives the input blur ordering and deletes do not search', () => {
  let prevented = false;
  classHandler(tgFile, 'tg-search-history', 'onMouseDown', {})({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true, 'Preserve input focus until click can use the selected suggestion');
  const fixture = storageFixture();
  const api = historyApi(fixture);
  api.recordSearchHistory('VPS');
  api.recordSearchHistory('内存');
  const input = tgInput();
  const scope = { ...api, ...input.scope(), term: 'VPS' };
  labelledHandler(tgFile, '搜索历史词「VPS」', 'onClick', scope)();
  assert.deepEqual(input.searched, []);
  assert.equal(input.state.quickInput, 'VPS');
  assert.equal(input.state.historyOpen, false);
  assert.deepEqual(api.loadSearchHistory(), ['内存', 'VPS']);
  labelledHandler(tgFile, '删除搜索词「VPS」', 'onClick', scope)();
  assert.deepEqual(api.loadSearchHistory(), ['内存']);
  labelledHandler(tgFile, '清空搜索历史', 'onClick', scope)();
  assert.deepEqual(api.loadSearchHistory(), []);
  assert.deepEqual(input.searched, []);
});

// Execute the App's actual ref-backed window handler with render-time state.
// Only hook state and the final post-navigation boundary are substituted.
function appKeyboard(theme, initial = {}) {
  const file = source(`themes/${theme}/src/App.tsx`);
  const assignment = descendants(file, ts.isBinaryExpression).find((node) => node.left.getText(file) === 'keyHandlerRef.current');
  assert.ok(assignment && ts.isArrowFunction(assignment.right), `${theme}: global key handler must exist`);
  const state = {
    settings: { enabled: true }, activeView: 'feed', spotlightOpen: false, lightbox: null,
    transferState: { open: false }, settingsOpen: false, newPostOpen: false, spaceState: { uid: null },
    inboxState: { open: false }, inboxMode: false, assetTab: null, drawerOpen: false,
    mobileMenuOpen: false, focusMode: false, activeDmPeer: null, activePost: null,
    visibleFeedListRef: { current: [{ postId: 202, title: 'Selected feed post' }] },
    navFeedList: [], selectedIndex: 0, activeCategory: 'all', hotCategoryFilter: 'all',
    hotTimeRange: '24h', hotSort: 'composite', sort: 'replyTime', searchQuery: '', searchCategory: 'all',
    ...initial,
  };
  const openedPosts = [];
  const setters = {};
  for (const node of descendants(assignment.right, ts.isIdentifier)) {
    if (!/^set[A-Z]/.test(node.text)) continue;
    const name = node.text;
    const field = name[3].toLowerCase() + name.slice(4);
    setters[name] = (value) => { state[field] = typeof value === 'function' ? value(state[field]) : value; };
  }
  const unexpected = () => assert.fail('This keyboard scenario must not invoke another navigation or load');
  const actions = {
    ...setters, updateSettings: (patch) => { state.settings = { ...state.settings, ...patch }; }, pushToast() {},
    handleOpenPost: (...args) => openedPosts.push(args), handleSelectCategory: unexpected,
    restoreCanvasUrlIfNeeded: unexpected, handleCloseSpace: unexpected, handleCloseAssets: unexpected,
    handleCloseInbox: unexpected, handleClosePost: unexpected, invalidateCache: unexpected,
    loadHot: unexpected, loadFeed: unexpected,
  };
  return { state, openedPosts, handle(event) { evaluate(assignment.right, file, { ...state, ...actions })(event); } };
}
function keyboardEvent(key, target, extra = {}) {
  return {
    key, target, currentTarget: target, isComposing: false, keyCode: 0,
    altKey: false, shiftKey: false, ctrlKey: false, metaKey: false,
    defaultPrevented: false, cancelBubble: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.cancelBubble = true; },
    ...extra,
  };
}
for (const theme of themes) {
  for (const [description, flags] of [['isComposing', { isComposing: true }], ['keyCode 229', { keyCode: 229 }]]) {
    // A component-only IME guard cannot catch a missing guard in the window listener.
    test(`${theme}: App global IME guard keeps Spotlight open for composing Escape (${description})`, () => {
      const app = appKeyboard(theme, { spotlightOpen: true });
      const spot = spotlightActions(theme, '中文');
      const event = keyboardEvent('Escape', { tagName: 'INPUT' }, flags);
      inputKeyHandler(spot.file, 'ns-spotlight-input', { ...spot.scope, flatActions: spot.actions, activeIdx: 0 })(event);
      if (!event.cancelBubble) app.handle(event);
      assert.equal(app.state.spotlightOpen, true, 'IME Escape must not bubble into closing Spotlight');
      assert.equal(event.defaultPrevented, false, 'The IME must retain its default key behavior');
      assert.deepEqual(app.openedPosts, []);
    });
  }
  test(`${theme}: App global IME guard preserves normal Escape closing Spotlight`, () => {
    const app = appKeyboard(theme, { spotlightOpen: true });
    const spot = spotlightActions(theme, '中文');
    const event = keyboardEvent('Escape', { tagName: 'INPUT' });
    inputKeyHandler(spot.file, 'ns-spotlight-input', { ...spot.scope, flatActions: spot.actions, activeIdx: 0 })(event);
    if (!event.cancelBubble) app.handle(event);
    assert.equal(app.state.spotlightOpen, false);
    assert.deepEqual(app.openedPosts, []);
  });
}

// Follow the selected production JSX control and its real ancestor key handlers,
// then the actual App window listener. Native button activation occurs only if
// no keydown handler cancelled it; no browser or component UI is reimplemented.
function historyButtonKeydown(label, event, scope, app) {
  const button = labelledElement(tgFile, label, scope);
  const ancestors = [];
  for (let node = button; node; node = node.parent) {
    if (node === button) ancestors.push(node);
    else if (ts.isJsxElement(node) && node.openingElement !== button) ancestors.push(node.openingElement);
  }
  for (const element of ancestors) {
    const attr = element.attributes.properties.find((node) => ts.isJsxAttribute(node) && node.name.text === 'onKeyDown');
    if (attr) evaluate(attr.initializer.expression, tgFile, scope)(event);
    if (event.cancelBubble) break;
  }
  if (!event.cancelBubble) app.handle(event);
  if (event.key === 'Enter' && !event.defaultPrevented) {
    labelledHandler(tgFile, label, 'onClick', scope)();
  }
}
for (const [name, label, expectedHistory, expectedInput] of [
  ['term', '搜索历史词「VPS」', ['VPS', '内存'], 'VPS'],
  ['delete', '删除搜索词「VPS」', ['内存'], 'typed'],
  ['clear', '清空搜索历史', [], 'typed'],
]) {
  // Missing event isolation lets App prevent default and open the selected feed post.
  test(`TG history button Enter (${name}) survives the real App bubbling chain without opening the selected post`, () => {
    const api = historyApi(storageFixture());
    api.recordSearchHistory('内存');
    api.recordSearchHistory('VPS');
    const app = appKeyboard('tg');
    const input = tgInput();
    const scope = { ...api, ...input.scope(), term: 'VPS' };
    const event = keyboardEvent('Enter', { tagName: 'BUTTON', isContentEditable: false });
    historyButtonKeydown(label, event, scope, app);
    assert.deepEqual(app.openedPosts, [], 'Tab-focused history controls must not open the selected feed post');
    assert.equal(event.defaultPrevented, false, 'Keep native Enter-to-click activation for history buttons');
    assert.deepEqual(input.searched, []);
    assert.equal(input.state.quickInput, expectedInput);
    assert.deepEqual(api.loadSearchHistory(), expectedHistory);
  });
}
test('TG history button event isolation leaves unrelated button Enter navigation unchanged', () => {
  const app = appKeyboard('tg');
  const event = keyboardEvent('Enter', { tagName: 'BUTTON', isContentEditable: false });
  app.handle(event);
  assert.deepEqual(app.openedPosts, [[202, 'Selected feed post']]);
  assert.equal(event.defaultPrevented, true);
});
