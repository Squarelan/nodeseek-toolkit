import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const js = ts.transpileModule(readFileSync(new URL('../shared/services/webdav-sync.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const entry = { name: '笑', url: 'https://image.example/1.png', group: '默认' };
const directory = 'https://dav.example/user';
const backup = (stickers, etag = '"v1"') => new Response(JSON.stringify({
  schema: 'nodeseek-toolkit-stickers-v1', stickers,
}), { headers: { ETag: etag } });

function runtime(responses, local = []) {
  const requests = [], imported = [];
  const stickers = {
    loadCustomStickers: () => local, MAX_CUSTOM_STICKERS: 500,
    isSafeStickerUrl: url => /^https?:\/\/\S+$/.test(url),
    importCustomStickersJson(json) { imported.push(...JSON.parse(json)); return { added: imported.length }; },
  };
  const exports = {};
  const fetch = async (url, options) => {
    requests.push({ url, ...options });
    return responses.shift();
  };
  new Function('require', 'exports', 'fetch', js)(() => stickers, exports, fetch);
  return { requests, imported, sync: exports.syncStickerDav };
}

test('WebDAV 不自动联网，拒绝非 HTTPS 和含凭据或参数的目录', async () => {
  const { requests, sync } = runtime([]);
  for (const bad of ['http://dav.example/', 'https://a:b@dav.example/', directory + '?token=abc']) {
    await assert.rejects(sync(bad, '', '', true));
  }
  assert.equal(requests.length, 0);
});

test('首次创建使用条件请求并仅备份公开链接和表情文字', async () => {
  const { requests, sync } = runtime([new Response('', { status: 404 }), new Response('', { status: 201 })], [
    { ...entry, nodeImageApiKey: 'secret', sha256: 'digest' },
    { ...entry, url: 'https://img.example/path?token=secret' },
    { ...entry, url: 'data:image/png;base64,AQ==', localOnly: true },
  ]);
  assert.deepEqual(await sync(directory, '用户名', 'password', true), { added: 0, uploaded: 1, skipped: 2 });
  const [get, put] = requests;
  assert.equal(get.url, directory + '/nodeseek-toolkit-stickers-v1.json');
  assert.equal(get.method, 'GET');
  assert.equal(put.method, 'PUT');
  assert.equal(put.headers.get('If-None-Match'), '*');
  assert.deepEqual(JSON.parse(put.body).stickers, [entry]);
  for (const request of requests) {
    assert.equal(request.credentials, 'omit');
    assert.equal(request.redirect, 'error');
    assert.equal(request.mode, 'cors');
    assert.equal(request.referrerPolicy, 'no-referrer');
    assert.equal(Buffer.from(request.headers.get('Authorization').slice(6), 'base64').toString(), '用户名:password');
  }
});

test('仅拉取清除未知字段且不上传，双向同步保留远端表情', async () => {
  const local = { ...entry, url: 'https://img.example/local.gif' };
  for (const both of [false, true]) {
    const { requests, imported, sync } = runtime([backup([{ ...entry, secret: 'token' }]), new Response('')], [local]);
    await sync(directory, '', '', both);
    assert.deepEqual(imported, [entry]);
    assert.equal(requests.length, both ? 2 : 1);
    if (both) {
      assert.equal(requests[1].headers.get('If-Match'), '"v1"');
      assert.deepEqual(JSON.parse(requests[1].body).stickers, [entry, local]);
    }
  }
});

test('拒绝异常备份、超限内容及无强 ETag 的更新，远端冲突不修改本地', async () => {
  for (const response of [new Response('not json'), new Response('{}'), backup([{ url: 'javascript:alert(1)' }]),
    backup([], 'W/"v1"'), new Response('a'.repeat(2 * 1024 * 1024 + 1)), new Response('', { status: 401 })]) {
    const { sync, requests, imported } = runtime([response], [entry]);
    await assert.rejects(sync(directory, '', '', true));
    assert.equal(requests.length, 1);
    assert.equal(imported.length, 0);
  }
  const { sync, imported } = runtime([backup([]), new Response('', { status: 412 })], [entry]);
  await assert.rejects(sync(directory, '', '', true), /已变更/);
  assert.equal(imported.length, 0);
});
