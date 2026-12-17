import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { build, preview } from 'vite';
import preact from '@preact/preset-vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
const outDir = await mkdtemp(join(tmpdir(), 'nodeseek-theme-regressions-'));
const headers = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; frame-src 'self'",
};

// Test a fixed production build: development hot reload must not reset a run.
await build({
  configFile: false,
  root,
  plugins: [preact()],
  resolve: { alias: { '@ns-shared': resolve(root, 'shared') } },
  build: {
    outDir,
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: { input: { reader: resolve(root, 'tests/browser/index.html'), search: resolve(root, 'tests/browser/search.html') } },
  },
});
const server = await preview({
  configFile: false,
  root,
  plugins: [{
    name: 'fixture-profile-avatars',
    configurePreviewServer({ middlewares }) {
      middlewares.use((req, res, next) => {
        if (req.url === '/post-101-1?ns_native=1&ns_poll=3757') {
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-fixture'; form-action 'none'");
          res.end(`<!doctype html><html><body><header>原站导航</header>
            <button class="ns-toggle-btn">助手</button><div id="ns-signin-float-ball">鸡腿</div>
            <section id="nsk-frame"><article class="post-content"><div class="vote-panel">
              <div class="embed-vote"><h2>离线投票</h2><span class="vote-item-text" hidden></span>
                <label><input type="radio" id="vote-item-3757-17019"><span class="vote-item-text">测试选项</span></label>
                <div class="vote-stat"><span style="color:#666">31</span><span>33%</span></div>
                <button type="button" id="submit">提交投票</button>
              </div>
            </div></article></section>
            <script nonce="fixture">
              document.querySelector('#submit').onclick = () => {
                const overlay = document.createElement('div');
                overlay.setAttribute('role', 'dialog');
                overlay.style.cssText = 'position:fixed;inset:0;background:#222;color:white;display:grid;place-content:center;z-index:10';
                overlay.innerHTML = '<p>确认提交投票？</p><button id="agree">同意</button><button id="cancel">不同意</button>';
                overlay.querySelector('#agree').onclick = () => document.body.dataset.submitted = 'yes';
                overlay.querySelector('#cancel').onclick = () => overlay.remove();
                document.body.append(overlay);
              };
            </script></body></html>`);
          return;
        }
        if (req.url === '/post-101-1?ns_native=1') {
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end('<!doctype html><title>原帖测试</title><article id="0">原站投票入口</article>');
          return;
        }
        if (req.method !== 'GET' || !/^\/avatar\/90[12]\.png$/.test(req.url || '')) return next();
        res.setHeader('Content-Type', 'image/svg+xml');
        res.end('<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72"><rect width="72" height="72" fill="#aad4ee"/></svg>');
      });
    },
  }],
  build: { outDir },
  preview: { host: '127.0.0.1', port: 0, strictPort: true, headers },
});
const address = server.httpServer.address();
console.log(`Theme browser regressions: http://127.0.0.1:${address.port}/tests/browser/`);
let closing = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (closing) return;
    closing = true;
    await server.close();
    await rm(outDir, { recursive: true, force: true });
    process.exit(0);
  });
}
