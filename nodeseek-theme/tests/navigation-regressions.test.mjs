import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

function parseSource(path, kind) {
  return ts.createSourceFile(path.pathname, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, kind);
}

function descendants(node, predicate) {
  const matches = [];
  function visit(child) {
    if (predicate(child)) matches.push(child);
    ts.forEachChild(child, visit);
  }
  visit(node);
  return matches;
}

function transpile(code) {
  return ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
}

function evaluate(node, source, scope) {
  return new Function(...Object.keys(scope), `${transpile(`const value = (${node.getText(source)});`)}\nreturn value;`)(
    ...Object.values(scope)
  );
}

// Use the real URL parser too; no feed/API, component or browser-only module is imported.
const routes = parseSource(new URL('../shared/router/routes.ts', import.meta.url), ts.ScriptKind.TS);
const instantiateRoutes = new Function(
  'location',
  'exports',
  `${transpile(routes.statements.filter((node) => !ts.isImportDeclaration(node)).map((node) => node.getText(routes)).join('\n'))}
return exports.parseCurrentRoute;`
);

const callbackNames = [
  'restoreCanvasUrlIfNeeded',
  'handleOpenPost',
  'handleClosePost',
  'handleOpenSpace',
  'handleCloseSpace',
  'onPop',
];

function extractNavigation(theme) {
  const source = parseSource(new URL(`../themes/${theme}/src/App.tsx`, import.meta.url), ts.ScriptKind.TSX);
  const app = source.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === 'App');
  assert.ok(app?.body, `${theme}: App must exist`);
  const declarations = descendants(app.body, ts.isVariableDeclaration);
  const named = (name) => {
    const matches = declarations.filter((node) => ts.isIdentifier(node.name) && node.name.text === name);
    assert.equal(matches.length, 1, `${theme}: expected one ${name} declaration`);
    return matches[0];
  };
  const callbacks = callbackNames.map((name) => {
    const initializer = named(name).initializer;
    const callback = ts.isCallExpression(initializer) ? initializer.arguments[0] : initializer;
    assert.ok(ts.isArrowFunction(callback), `${theme}: ${name} must be an actual callback`);
    return { name, node: callback };
  });
  let hidden;
  if (theme !== 'apple-ui') {
    hidden = named(theme === 'tg' ? 'hideList' : 'hideStream').initializer;
    const reader = theme === 'tg' ? 'TgChatCanvas' : 'PostSheet';
    const element = descendants(app.body, (node) => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))
      .find((node) => node.tagName.getText(source) === reader);
    const toggle = element?.attributes.properties.find((node) => ts.isJsxAttribute(node) && node.name.text === 'onToggleFocus');
    assert.ok(toggle && ts.isJsxExpression(toggle.initializer), `${theme}: the reader focus action must exist`);
    callbacks.push({ name: 'toggleFocus', node: toggle.initializer.expression });
  }

  // Discover only state/ref boundaries read by the actual callbacks and visibility rule.
  // New navigation refs are picked up automatically, rather than replaced by test logic.
  const usedNames = new Set(callbacks.flatMap(({ node }) => descendants(node, ts.isIdentifier).map((id) => id.text)));
  if (hidden) descendants(hidden, ts.isIdentifier).forEach((id) => usedNames.add(id.text));
  const bindings = app.body.statements.filter(ts.isVariableStatement).flatMap((node) => [...node.declarationList.declarations])
    .filter((node) => {
      if (!node.initializer || !ts.isCallExpression(node.initializer)) return false;
      const hook = node.initializer.expression.getText(source);
      if (hook !== 'useState' && hook !== 'useRef') return false;
      return descendants(node.name, ts.isIdentifier).some((id) => usedNames.has(id.text));
    });

  const definitions = callbacks.map(({ name, node }) => `const ${name} = (${node.getText(source)});`).join('\n');
  return { source, callbacks, bindings, definitions, hidden };
}

const navigation = new Map(['apple-ui', 'modern-board', 'tg'].map((theme) => [theme, extractNavigation(theme)]));

function createNavigation(theme, startUrl = '/categories/tech?sortBy=postTime') {
  const fixture = navigation.get(theme);
  const location = new URL(startUrl, 'https://www.nodeseek.com');
  location.reload = () => assert.fail('These shell navigation scenarios must not reload the document');
  const parseCurrentRoute = instantiateRoutes(location, {});
  const initial = parseCurrentRoute(false);
  const state = {};
  const refs = {};
  const setters = {};
  for (const declaration of fixture.bindings) {
    const initialValue = evaluate(declaration.initializer.arguments[0], fixture.source, { initial, location });
    if (ts.isArrayBindingPattern(declaration.name)) {
      const [valueName, setterName] = declaration.name.elements.map((node) => node.name.text);
      state[valueName] = typeof initialValue === 'function' ? initialValue() : initialValue;
      setters[setterName] = (next) => {
        state[valueName] = typeof next === 'function' ? next(state[valueName]) : next;
      };
    } else {
      refs[declaration.name.text] = { current: initialValue };
    }
  }

  // Only History, Location and hook state are substituted. Callbacks retain render-time
  // snapshots: setters don't mutate a callback's captured activePost within an event.
  const entries = [{ href: location.href, state: null }];
  let index = 0;
  const history = {
    pushState(data, _title, url) {
      location.href = new URL(url, location).href;
      entries.splice(index + 1, Infinity, { href: location.href, state: data });
      index++;
    },
    replaceState(data, _title, url) {
      location.href = new URL(url, location).href;
      entries[index] = { href: location.href, state: data };
    },
    back() {
      assert.ok(index > 0, 'A prior history entry is required');
      location.href = entries[--index].href;
      act('onPop');
    },
    forward() {
      assert.ok(index + 1 < entries.length, 'A forward history entry is required');
      location.href = entries[++index].href;
      act('onPop');
    },
  };
  const scopeNames = Object.keys({ initial, location, history, parseCurrentRoute, ...state, ...refs, ...setters });
  const instantiate = new Function('scope', transpile(`
const { ${scopeNames.join(', ')} } = scope;
${fixture.definitions}
return { ${fixture.callbacks.map(({ name }) => name).join(', ')}, hidden: ${fixture.hidden?.getText(fixture.source) || 'false'} };
`));
  const render = () => instantiate({ initial, location, history, parseCurrentRoute, ...state, ...refs, ...setters });
  function act(action, ...args) {
    const callbacks = render();
    return typeof action === 'function' ? action(callbacks) : callbacks[action](...args);
  }
  return {
    act,
    history,
    state,
    url: () => `${location.pathname}${location.search}${location.hash}`,
    listHidden: () => render().hidden,
  };
}

for (const theme of ['modern-board', 'tg']) {
  // Catches popstate clearing activePost but leaving the feed hidden by stale focus.
  test(`${theme}: Back from a focused post reveals the discussion list`, () => {
    const app = createNavigation(theme);
    app.act('handleOpenPost', 42, 'Post A', 21);
    app.act('toggleFocus');
    assert.equal(app.listHidden(), true);

    app.history.back();

    assert.equal(app.url(), '/categories/tech?sortBy=postTime');
    assert.equal(app.state.activePost, null);
    assert.equal(app.listHidden(), false, 'The feed must be visible after leaving the reader');
  });

  // A visibility guard alone must not let the next reader inherit an orphaned focus flag.
  test(`${theme}: reopening after Back starts outside focus mode`, () => {
    const app = createNavigation(theme);
    app.act('handleOpenPost', 42, 'Post A');
    app.act('toggleFocus');
    app.history.back();

    app.act('handleOpenPost', 99, 'Post B');

    assert.equal(app.url(), '/post-99-1');
    assert.equal(app.state.activePost.postId, 99);
    assert.equal(app.listHidden(), false, 'A newly opened reader must not reuse abandoned focus');
  });

  test(`${theme}: closing a focused post also resets focus before reopening`, () => {
    const app = createNavigation(theme);
    app.act('handleOpenPost', 42, 'Post A');
    app.act('toggleFocus');
    app.act('handleClosePost');
    assert.equal(app.url(), '/categories/tech?sortBy=postTime');
    assert.equal(app.state.activePost, null);
    assert.equal(app.listHidden(), false);

    app.act('handleOpenPost', 99, 'Post B');

    assert.equal(app.listHidden(), false);
  });

  // Catches overbroad resets on every open/pop, which would cancel deliberate reading focus.
  test(`${theme}: focused reading persists between open posts and post-to-post Back`, () => {
    const app = createNavigation(theme);
    app.act('handleOpenPost', 42, 'Post A', 21);
    app.act('toggleFocus');
    app.act('handleOpenPost', 99, 'Post B');
    assert.equal(app.listHidden(), true);

    app.history.back();

    assert.equal(app.url(), '/post-42-3#21');
    assert.equal(app.state.activePost.postId, 42);
    assert.equal(app.state.activePost.floor, 21);
    assert.equal(app.listHidden(), true, 'Back to another open post must retain deliberate focus');
  });
}

for (const [floor, expectedUrl] of [
  [undefined, '/post-42-1'],
  [0, '/post-42-1#0'],
  [10, '/post-42-1#10'],
  [21, '/post-42-3#21'],
]) {
  // Catches Space close restoring the category while its parent PostSheet is still open.
  test(`apple-ui: closing Space restores its visible parent post at floor ${floor ?? 'default'}`, () => {
    const app = createNavigation('apple-ui');
    app.act('handleOpenPost', 42, 'Post A', floor);
    app.act('handleOpenSpace', 7, 'comments');
    assert.equal(app.url(), '/space/7#comments');

    app.act('handleCloseSpace');

    assert.equal(app.state.spaceState.uid, null);
    assert.equal(app.state.activePost.postId, 42);
    assert.equal(app.url(), expectedUrl);
    app.act('handleClosePost');
    assert.equal(app.url(), '/categories/tech?sortBy=postTime', 'The parent route must not replace the canvas origin');
  });
}

for (const postUrl of [
  '/post-42-7?sortBy=postTime&source=search#61',
  '/post-42-7?source=search',
]) {
  // Catches reconstructing a loaded post URL from floor alone, losing its page/query/hash.
  test(`apple-ui: Space close preserves the exact loaded post route ${postUrl}`, () => {
    const app = createNavigation('apple-ui', postUrl);
    app.act('handleOpenSpace', 7);

    app.act('handleCloseSpace');

    assert.equal(app.state.activePost.postId, 42);
    assert.equal(app.url(), postUrl);
    app.act('handleClosePost');
    assert.equal(app.url(), '/', 'A directly loaded post has the default canvas, not itself, as origin');
  });
}

test('apple-ui: Space opened from the feed closes to canvas without inventing a parent post', () => {
  const app = createNavigation('apple-ui');
  app.act('handleOpenSpace', 7, 'collections');

  app.act('handleCloseSpace');

  assert.equal(app.state.spaceState.uid, null);
  assert.equal(app.state.activePost, null);
  assert.equal(app.url(), '/categories/tech?sortBy=postTime');
});

test('apple-ui: Back out of Space restores the post, then a new post owns the next Space return', () => {
  const app = createNavigation('apple-ui');
  app.act('handleOpenPost', 42, 'Post A', 21);
  app.act('handleOpenSpace', 7);

  app.history.back();

  assert.equal(app.state.spaceState.uid, null);
  assert.equal(app.state.activePost.postId, 42);
  assert.equal(app.state.activePost.floor, 21);
  assert.equal(app.url(), '/post-42-3#21');
  app.history.back();
  assert.equal(app.state.activePost, null);
  app.act('handleOpenPost', 99, 'Post B', 11);
  app.act('handleOpenSpace', 8);
  app.act('handleCloseSpace');
  assert.equal(app.url(), '/post-99-2#11', 'An old Space origin must not resurrect Post A');
  app.act('handleClosePost');
  assert.equal(app.url(), '/categories/tech?sortBy=postTime');
});

test('apple-ui: Forward to standalone Space cannot resurrect a parent removed by popstate', () => {
  const app = createNavigation('apple-ui');
  app.act('handleOpenPost', 42, 'Post A', 21);
  app.act('handleOpenSpace', 7);
  app.history.back();
  app.history.forward();
  assert.equal(app.state.activePost, null);
  assert.equal(app.state.spaceState.uid, 7);

  app.act('handleCloseSpace');

  assert.equal(app.state.activePost, null);
  assert.equal(app.url(), '/categories/tech?sortBy=postTime');
});

test('apple-ui: the Space close/open-post handoff does not make a new post its own canvas origin', () => {
  const app = createNavigation('apple-ui');
  app.act('handleOpenPost', 42, 'Post A', 21);
  app.act('handleOpenSpace', 7);

  // SpaceSheet invokes these callbacks consecutively in the same event.
  app.act(({ handleCloseSpace, handleOpenPost }) => {
    handleCloseSpace();
    handleOpenPost(99, 'Post B', 11);
  });

  assert.equal(app.state.spaceState.uid, null);
  assert.equal(app.state.activePost.postId, 99);
  assert.equal(app.url(), '/post-99-2#11');
  app.act('handleOpenSpace', 8, 'collections');
  app.act('handleCloseSpace');
  assert.equal(app.url(), '/post-99-2#11');
  app.act('handleClosePost');
  assert.equal(app.url(), '/categories/tech?sortBy=postTime');
});
