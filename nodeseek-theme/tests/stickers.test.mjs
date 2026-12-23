import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const code = new Map();
function runtime() {
  const values = new Map();
  const localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const modules = new Map();
  const ctx = vm.createContext({ URL, localStorage, window: new EventTarget(), CustomEvent });
  function load(specifier, parent = import.meta.url) {
    const file = new URL(specifier + '.ts', parent);
    if (modules.has(file.href)) return modules.get(file.href);
    if (!code.has(file.href)) {
      const js = ts.transpileModule(readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      code.set(file.href, new vm.Script('(function(require, exports) {' + js + '\n})', { filename: file.pathname }));
    }
    const exports = {};
    modules.set(file.href, exports);
    code.get(file.href).runInContext(ctx)(name => load(name, file), exports);
    return exports;
  }
  return { ...load('../shared/services/stickers'), ...load('../shared/services/api/format'), values };
}

test('官方表情与视频正确渲染，不改写代码或图片属性里的表情代码', () => {
  const { renderBasicMarkdown, stickerMarkdown } = runtime();
  assert.equal(stickerMarkdown('ac', '01.png'), ':ac01:');
  const html = renderBasicMarkdown(':ac01: :emoji00: `:ac01:` ![:ac01:](https://img.example/a.png)');
  assert.match(html, /src="\/static\/image\/sticker\/ac\/01.png"/);
  assert.match(html, /<video .*width="88".*emoji\/00.webm/);
  assert.match(html, /<code>:ac01:<\/code>/);
  assert.match(html, /alt=":ac01:"/);
  assert.equal((html.match(/<img /g) || []).length, 2);
});

test('内置表情包可关闭与去重，预览带备用镜像，普通图片不受影响', () => {
  const api = runtime();
  const [pack] = api.getEnabledThemeStickerGroups();
  assert.equal(api.getEnabledThemeStickerGroups([]).length, 0);
  assert.equal(api.normalizeEnabledThemeStickerGroups([pack.id, 'missing', pack.id]).length, 1);
  const md = api.themeStickerMarkdown(pack, pack.files[0]);
  const html = api.renderBasicMarkdown(md);
  assert.match(html, /class="sticker ns-large-sticker"/);
  assert.match(html, /data-ns-fallback-src="https:\/\//);
  assert.match(api.renderBasicMarkdown('![picture](https://img.example/a.jpg)'), /class="ns-md-img"/);
});

test('自定义表情支持多种链接输入、去重、置顶与 JSON 往返，清空后不恢复旧数据', () => {
  const api = runtime();
  const { items, added } = api.addCustomStickersFromText(
    '甲|https://img.example/a.png\n![乙](https://img.example/b.gif)\nhttps://img.example/a.png'
  );
  assert.equal(added, 2);
  assert.equal(api.pinCustomSticker(items[1].id)[0].name, '乙');
  const backup = api.exportCustomStickersJson();
  api.values.set('ns_shared_custom_stickers_v1', '[]');
  assert.equal(api.loadCustomStickers().length, 0);
  assert.equal(api.importCustomStickersJson(backup).added, 2);
  assert.equal(api.importCustomStickersJson(backup).added, 0);
  assert.match(api.renderBasicMarkdown(api.customStickerMarkdown(items[0])), /class="sticker ns-large-sticker"/);
  api.clearCustomStickers();
  assert.equal(api.loadCustomStickers().length, 0);
});

test('超限导入不会挤掉用户已有的表情', () => {
  const api = runtime();
  api.addCustomSticker({ url: 'https://img.example/keep.jpg' });
  const batch = Array.from({ length: api.MAX_CUSTOM_STICKERS }, (_, i) => ({ url: 'https://img.example/' + i }));
  assert.throws(() => api.importCustomStickersJson(JSON.stringify(batch)), /上限/);
  assert.equal(api.loadCustomStickers()[0].url, 'https://img.example/keep.jpg');
});

test('官方、主题和自定义表情均先插入一次，再关闭选择器', () => {
  const api = runtime();
  const source = readFileSync(new URL('../shared/components/StickerPicker.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, jsxFactory: 'h', jsxFragmentFactory: 'Fragment' },
  }).outputText;
  const [pack] = api.getEnabledThemeStickerGroups();
  const item = { id: 'sample', name: '图', url: 'https://img.example/sample.png' };
  const data = { officialGroups: api.STICKER_GROUPS, enabledThemeGroups: [pack], customStickers: [item] };
  for (const [tab, markdown] of [
    ['official:ac', ':ac01:'],
    ['theme:' + pack.id, api.themeStickerMarkdown(pack, pack.files[0])],
    ['custom', api.customStickerMarkdown(item)],
  ]) {
    const events = [], cells = [];
    const hooks = {
      useState: initial => [typeof initial === 'function' ? tab : initial, () => {}],
      useMemo: fn => fn(), useEffect() {}, useRef: current => ({ current }),
    };
    const dependencies = { 'preact/hooks': hooks, '../services/stickers': api, '../hooks/useStickers': { useStickers: () => data } };
    const exports = {};
    vm.runInNewContext(compiled, {
      require: name => dependencies[name], exports, Fragment: Symbol(),
      h(tag, props) { if (tag === 'button' && props?.class === 'ns-spk-cell') cells.push(props); },
    });
    exports.StickerPicker({ settings: {}, onSelect: value => events.push(value.trim()), onClose: () => events.push('close') });
    cells[0].onClick();
    assert.deepEqual(events, [markdown, 'close']);
  }
});
