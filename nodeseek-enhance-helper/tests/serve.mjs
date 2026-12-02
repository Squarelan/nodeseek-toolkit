import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
    ['/', ['panel.html', 'text/html']],
    ['/fixture.html', ['fixture.html', 'text/html']],
    ['/fixture.js', ['fixture.js', 'text/javascript']],
    ['/fixture-diagnostics.js', ['fixture-diagnostics.js', 'text/javascript']],
    ...['panel-tests.js', 'post-preview-tests.js', 'profile-stats-tests.js', 'config-backup-tests.js']
        .map(name => [`/${name}`, [name, 'text/javascript']]),
    ['/helper.user.js', ['../nodeseek-enhance-helper.user.js', 'text/javascript']]
]);

const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://127.0.0.1').pathname;
    if (path === '/favicon.ico') {
        response.writeHead(204).end();
        return;
    }
    const file = files.get(path);
    if (!file || request.method !== 'GET') {
        response.writeHead(404).end('Not found');
        return;
    }
    try {
        const bytes = await readFile(new URL(file[0], import.meta.url));
        response.writeHead(200, {
            'Content-Type': `${file[1]}; charset=utf-8`,
            'Cache-Control': 'no-store',
            'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; img-src 'none'"
        });
        response.end(bytes);
    } catch (error) {
        console.error(error);
        response.writeHead(500).end('Unable to read test file');
    }
});

server.listen(0, '127.0.0.1', () => {
    console.log(`Panel regression tests: http://127.0.0.1:${server.address().port}/`);
});
