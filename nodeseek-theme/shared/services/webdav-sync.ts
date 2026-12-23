import { importCustomStickersJson, isSafeStickerUrl, loadCustomStickers, MAX_CUSTOM_STICKERS } from './stickers';

const FILE = 'nodeseek-toolkit-stickers-v1.json';
const SCHEMA = 'nodeseek-toolkit-stickers-v1';
const MAX_BYTES = 2 * 1024 * 1024;
type Entry = { name: string; url: string; group?: string };

function publicEntry(raw: unknown): Entry | null {
  if (!raw || typeof raw !== 'object') return null;
  const { name, url, group, localOnly } = raw as Record<string, unknown>;
  if (localOnly || typeof url !== 'string' || url.length > 2048 || !isSafeStickerUrl(url)) return null;
  let image: URL;
  try { image = new URL(url); } catch { return null; }
  if (image.protocol !== 'https:' || image.username || image.password || image.search || image.hash) return null;
  return {
    url,
    name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 40) : '自定义表情',
    group: typeof group === 'string' ? group.trim().slice(0, 24) : undefined,
  };
}

async function parseBackup(response: Response): Promise<Entry[]> {
  if (!response.body || Number(response.headers.get('Content-Length')) > MAX_BYTES) throw new Error('备份为空或超过 2 MB');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '', size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error('备份超过 2 MB');
    }
    text += decoder.decode(value, { stream: true });
  }
  const data = JSON.parse(text + decoder.decode());
  if (data?.schema !== SCHEMA || !Array.isArray(data.stickers) || data.stickers.length > MAX_CUSTOM_STICKERS) {
    throw new Error('备份格式不匹配或表情数量超限');
  }
  return data.stickers.map((item: unknown) => {
    const entry = publicEntry(item);
    if (!entry) throw new Error('远端包含无效或非公开表情链接，已停止同步');
    return entry;
  });
}

// Called only by an explicit button click. Credentials are never serialized into a backup or settings.
export async function syncStickerDav(directory: string, username: string, password: string, upload: boolean) {
  const dir = new URL(directory.trim());
  if (dir.protocol !== 'https:' || dir.username || dir.password || dir.search || dir.hash) {
    throw new Error('请输入不含账号、密码或参数的 HTTPS 目录地址');
  }
  dir.pathname = dir.pathname.replace(/\/*$/, '/') + FILE;
  const headers = new Headers();
  if (username || password) {
    if (!username || username.includes(':')) throw new Error('请输入有效的 WebDAV 用户名');
    const bytes = new TextEncoder().encode(username + ':' + password);
    headers.set('Authorization', 'Basic ' + btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')));
  }
  const request = (method: 'GET' | 'PUT', body?: string) => fetch(dir.href, {
    method, body, headers: new Headers(headers), credentials: 'omit', mode: 'cors', redirect: 'error',
    referrerPolicy: 'no-referrer', cache: 'no-store', signal: AbortSignal.timeout(20000),
  });
  const response = await request('GET');
  const create = response.status === 404 && upload;
  if (!create && response.status !== 200) throw new Error(`读取表情备份失败（HTTP ${response.status}）`);
  const remote = create ? [] : await parseBackup(response);
  const local = loadCustomStickers();
  const localUrls = new Set(local.map(item => item.url));
  const merged = new Map(remote.map(item => [item.url, item]));
  const missing = [...merged.keys()].filter(url => !localUrls.has(url));
  if (local.length + missing.length > MAX_CUSTOM_STICKERS) throw new Error('合并后超过 500 个表情，未改动备份');
  let skipped = 0;
  const previous = merged.size;
  if (upload) {
    for (const item of local) {
      const entry = publicEntry(item);
      if (!entry) skipped++;
      else if (!merged.has(entry.url)) merged.set(entry.url, entry);
    }
    if (merged.size > previous) {
      const etag = response.headers.get('ETag');
      if (create) headers.set('If-None-Match', '*');
      else if (etag && /^"[^"]*"$/.test(etag)) headers.set('If-Match', etag);
      else throw new Error('服务器未公开强 ETag，无法安全更新。可改用仅拉取');
      headers.set('Content-Type', 'application/json');
      const payload = JSON.stringify({ schema: SCHEMA, stickers: [...merged.values()] });
      if (new TextEncoder().encode(payload).length > MAX_BYTES) throw new Error('备份超过 2 MB');
      const result = await request('PUT', payload);
      if (result.status === 412) throw new Error('远端备份已变更，请重新同步');
      if (!result.ok) throw new Error(`上传表情备份失败（HTTP ${result.status}）`);
    }
  }
  const { added } = importCustomStickersJson(JSON.stringify(remote));
  return { added, uploaded: merged.size - previous, skipped };
}
