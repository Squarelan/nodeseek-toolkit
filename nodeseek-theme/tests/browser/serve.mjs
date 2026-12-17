import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { build, preview } from 'vite';
import preact from '@preact/preset-vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
const outDir = await mkdtemp(join(tmpdir(), 'nodeseek-theme-regressions-'));
const headers = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; frame-src 'none'",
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
