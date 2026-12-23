import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import monkey from 'vite-plugin-monkey';

const THEME_ROOT = __dirname;
const SCRIPT_FILENAME = 'seek-li-mail-shell.user.js';
const RAW_BASE = 'https://raw.githubusercontent.com/Squarelan/nodeseek-toolkit/main/nodeseek-theme';

export default defineConfig({
  root: THEME_ROOT,
  plugins: [
    preact(),
    monkey({
      entry: resolve(THEME_ROOT, 'src/main.tsx'),
      userscript: {
        name: 'NodeSeek Mail 全站深度主题 (Apple UI / Modern Board / TG / Claude Code)',
        namespace: 'https://github.com/Squarelan/nodeseek-toolkit',
        version: '0.6.3',
        description:
          'seek.li 全站结构级四套主题引擎（完整保留原版全部功能与后台）：侧栏原生嵌入 Apple UI / Modern Board / TG / Claude Code 与跟随系统/浅/深切换，后台通透分层，登录页全适配，SafeLine 安全校验零侵入。',
        author: 'nodeseek-toolkit',
        license: 'MIT',
        homepage: 'https://github.com/Squarelan/nodeseek-toolkit/tree/main/nodeseek-theme/themes/seek-mail',
        homepageURL: 'https://github.com/Squarelan/nodeseek-toolkit/tree/main/nodeseek-theme/themes/seek-mail',
        source: 'https://github.com/Squarelan/nodeseek-toolkit.git',
        supportURL: 'https://github.com/Squarelan/nodeseek-toolkit/issues',
        updateURL: `${RAW_BASE}/themes/seek-mail/dist/${SCRIPT_FILENAME}`,
        downloadURL: `${RAW_BASE}/themes/seek-mail/dist/${SCRIPT_FILENAME}`,
        match: ['https://seek.li/*'],
        'run-at': 'document-end',
        noframes: true,
        grant: [
          'GM_getValue',
          'GM_setValue',
          'GM_registerMenuCommand',
          'GM_addStyle',
        ],
      },
      build: {
        fileName: SCRIPT_FILENAME,
        cssSideEffects: () => {
          return (cssText: string) => {
            if (
              !document.getElementById('app') ||
              document.getElementById('sl-box') ||
              document.getElementById('slg-box') ||
              document.getElementById('slg-bg')
            ) {
              return;
            }
            if (typeof GM_addStyle === 'function') {
              GM_addStyle(cssText);
              return;
            }
            const mountCss = () => {
              const target = document.head || document.documentElement;
              if (!target) return false;
              const styleEl = document.createElement('style');
              styleEl.textContent = cssText;
              target.append(styleEl);
              return true;
            };
            if (!mountCss()) {
              const observer = new MutationObserver(() => {
                if (mountCss()) observer.disconnect();
              });
              observer.observe(document, { childList: true, subtree: true });
            }
          };
        },
      },
    }),
  ],
  build: {
    outDir: resolve(THEME_ROOT, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
    minify: 'esbuild',
  },
});
