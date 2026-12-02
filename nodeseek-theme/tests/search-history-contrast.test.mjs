import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const styles = readFileSync(new URL('../themes/modern-board/src/styles/overlays.css', import.meta.url), 'utf8');
const tokens = readFileSync(new URL('../themes/modern-board/src/styles/tokens.css', import.meta.url), 'utf8');
const block = (css, selector) => {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `Missing selector ${selector}`);
  return css.slice(start + selector.length + 2, css.indexOf('}', start));
};
const declarations = css => new Map([...css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, key, value]) => [key, value.trim()]));
const resolve = (value, palette) => {
  for (let depth = 0; value.startsWith('var('); depth++) {
    assert.ok(depth < 10, 'Cyclic search-control color token');
    value = palette.get(value.slice(4, -1));
    assert.ok(value, 'Unresolved search-control color token');
  }
  assert.match(value, /^#[\da-f]{6}$/i, 'Contrast check expects the actual opaque text and surface colors');
  return value;
};
const luminance = color => {
  const channels = color.slice(1).match(/../g).map(value => parseInt(value, 16) / 255);
  return channels.map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
};

for (const mode of ['light', 'dark']) {
  test(`Board ${mode}: keyword delete text has readable contrast on its search surface`, () => {
    const palette = declarations(block(tokens, '#ns-board-root'));
    if (mode === 'dark') {
      for (const [key, value] of declarations(block(tokens, '#ns-board-root[data-theme="dark"]'))) palette.set(key, value);
    }
    const remove = block(styles, '#ns-board-root .ns-search-history-remove');
    const color = /(?:^|;)\s*color\s*:\s*([^;]+);/.exec(remove)?.[1].trim();
    assert.ok(color, 'Keyword delete text must declare its action color');
    const foreground = luminance(resolve(color, palette));
    const background = luminance(resolve('var(--ns-bg-surface)', palette));
    const contrast = (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
    assert.ok(contrast >= 4.5, `Keyword delete contrast is only ${contrast.toFixed(2)}:1`);
  });
}
