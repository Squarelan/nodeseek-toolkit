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
          res.end(`<!doctype html><html><body><header>原站导航</header><article class="post-content">
            <div class="vote-panel"><div class="embed-vote"><h2>原生投票</h2>
            <input type="radio" name="vote-item" id="vote-item-3757-17019"><label class="vote-item-text">甲</label>
            <input type="radio" name="vote-item" id="vote-item-3757-17020"><label class="vote-item-text">乙</label>
            <input type="radio" name="vote-item" id="vote-item-3757-17021"><label class="vote-item-text">丙</label>
            </div></div></article></body></html>`);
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
