import type { NsCommentItem, NsPageConfig, NsPostDetail, NsVoteInfo } from '../../types/nodeseek';
import { seedUserBadge } from '../user-badges';
import {
  cacheGet,
  cacheSet,
  dedupeInflight,
  fetchDoc,
  fetchJson,
  generateCsrfToken,
  getActiveRequestCount,
  isGlobalRateLimited,
  invalidateCache,
  parseIntSafe,
} from './client';
import { renderBasicMarkdown } from './format';

/* ── Parse Post Detail & Comments (+ Embedded Vote IDs) ───────────────────── */
// Both raw Markdown and rendered HTML can contain an escaped scheme (nsapp\://).
function collectVoteIds(source: string, ids: Set<number>, html = false): void {
  if (!source) return;
  const normalized = source.replace(/\\([:/?=&])/g, '$1').replace(/&amp;/gi, '&');
  const markers = /\bnsapp:\/\/vote\/?\?([^\s"'<>()[\]，。！？、；）]+)|\bdata-vote-id\s*=\s*["'](\d+)["']/gi;
  for (const match of normalized.matchAll(markers)) {
    const raw = match[1] ? new URLSearchParams(match[1]).get('id') : html ? match[2] : null;
    if (!raw || !/^\d+$/.test(raw)) continue;
    const id = Number(raw);
    if (id > 0 && Number.isSafeInteger(id)) ids.add(id);
  }
}

export function extractVoteIdsFromHtml(html: string): number[] {
  const ids = new Set<number>();
  collectVoteIds(html, ids, true);
  return [...ids];
}

// Replace only standalone vote markers. Keep descriptive links and code examples.
function removeVoteMarkers(html: string): string {
  if (!/nsapp|vote-panel/i.test(html) || typeof document.createElement !== 'function') return html;
  const template = document.createElement('template');
  template.innerHTML = html;
  // Do not copy a hydrated native form without its original event handlers.
  for (const panel of template.content.querySelectorAll('.vote-panel')) {
    if (panel.querySelector('.embed-vote') && !panel.closest('pre,code')) panel.remove();
  }
  const marker = /^nsapp\\?:\/\/vote\/?\?id=[1-9]\d*$/i;
  for (const link of template.content.querySelectorAll('a')) {
    if (!link.closest('pre,code') && marker.test(link.textContent?.trim() || '')) link.remove();
  }
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (!node.parentElement?.closest('pre,code,a') && marker.test(node.data.trim())) node.data = '';
  }
  return template.innerHTML;
}

export function parsePostDetailFromDoc(doc: Document, config: NsPageConfig | null): NsPostDetail | null {
  const pd = config?.postData;
  if (!pd) return null;

  const htmlByCommentId = new Map<number, string>();
  const htmlByFloor = new Map<number, string>();
  const seenVotes = new Set<number>();

  doc.querySelectorAll('.content-item').forEach((item) => {
    const cid = parseInt(item.getAttribute('data-comment-id') || '0', 10);
    const floor = parseInt(item.getAttribute('id') || '-1', 10);
    const article = item.querySelector('article.post-content');
    if (!article) return;
    const html = article.innerHTML;
    // Skip dead xterm.js DOM so we cleanly render from c.markdown with our ANSI + Magic Tabs renderer
    const mutatedByXterm = Boolean(article.querySelector('.terminal-container, .xterm'));
    if (!mutatedByXterm) {
      if (cid) htmlByCommentId.set(cid, html);
      if (floor >= 0) htmlByFloor.set(floor, html);
    }
    collectVoteIds(html, seenVotes, true);
  });

  const rawComments = pd.comments || [];
  const comments: NsCommentItem[] = new Array(rawComments.length);
  for (let i = 0; i < rawComments.length; i++) {
    const c = rawComments[i];
    collectVoteIds(c.markdown, seenVotes);
    if (c.poster?.uid && c.poster.roles && c.poster.roles.length > 0) {
      seedUserBadge({
        uid: c.poster.uid,
        name: c.poster.name,
        roles: c.poster.roles,
      });
    }
    const html = htmlByCommentId.get(c.commentId) ??
      htmlByFloor.get(c.floorIndex) ?? renderBasicMarkdown(c.markdown || '');
    comments[i] = {
      ...c,
      html: c.floorIndex === 0 ? removeVoteMarkers(html) : html,
    };
  }

  const voteIds = [...seenVotes];
  const hasVote = voteIds.length > 0 || Boolean(doc.querySelector('.vote-wrapper, [data-vote-id], .nsk-vote, .vote-panel .embed-vote'));

  // Cross-check pagination from `.nsk-pager` DOM in case `pd.postPageCount` is absent or stale
  let pagerCurrentPage = 0;
  let pagerMaxPage = 1;
  doc.querySelectorAll('.nsk-pager').forEach((pager) => {
    const curEl = pager.querySelector('.pager-cur');
    if (curEl) {
      const cur = parseIntSafe(curEl.textContent);
      if (cur > pagerCurrentPage) pagerCurrentPage = cur;
    }
    pager.querySelectorAll('.pager-pos, a[href]').forEach((el) => {
      const href = el.getAttribute('href') || '';
      const hrefMatch = /\/post-\d+-(\d+)/.exec(href);
      if (hrefMatch) {
        const n = parseInt(hrefMatch[1], 10);
        if (n > pagerMaxPage) pagerMaxPage = n;
      }
      if (el.classList.contains('pager-pos') && !el.classList.contains('pager-next') && !el.classList.contains('pager-prev')) {
        const n = parseIntSafe(el.textContent);
        if (n > pagerMaxPage) pagerMaxPage = n;
      }
    });
  });

  const commentsPerPage = Math.max(1, Number(config?.commmentPerPage) || 10);
  const resolvedPostPage = Math.max(1, Number(pd.postPage) || pagerCurrentPage || 1);
  const resolvedPageCount = Math.max(1, Number(pd.postPageCount) || 1, pagerMaxPage, resolvedPostPage);

  return {
    postId: pd.postId,
    title: pd.title,
    category: pd.category,
    categoryWord: pd.categoryWord,
    categoryLink: pd.categoryLink,
    postPage: resolvedPostPage,
    postPageCount: resolvedPageCount,
    commentsPerPage,
    rank: pd.rank || 0,
    views: parseIntSafe(String(pd.views)),
    collectionCount: pd.collectionCount || 0,
    collected: Boolean(pd.collected),
    op: pd.op,
    locked: pd.locked || 0,
    award: pd.award || 0,
    comments,
    hasVote,
    voteIds,
  };
}

export function peekCachedPostPage(postId: number, page = 1): NsPostDetail | null {
  return cacheGet<NsPostDetail>(`post:${postId}:${page}`);
}

export function seedPostCache(post: NsPostDetail): void {
  cacheSet(`post:${post.postId}:${post.postPage || 1}`, post, 45_000);
}

const prefetchInFlight = new Set<number>();
export function prefetchPostPage(postId: number): void {
  if (!postId || prefetchInFlight.has(postId)) return;
  if (peekCachedPostPage(postId, 1)) return;
  if (isGlobalRateLimited() || getActiveRequestCount() >= 2) return;
  prefetchInFlight.add(postId);
  void fetchPostPage(postId, 1, false)
    .catch(() => {})
    .finally(() => {
      prefetchInFlight.delete(postId);
    });
}

export async function fetchPostPage(
  postId: number,
  page = 1,
  force = false,
  signal?: AbortSignal
): Promise<NsPostDetail> {
  const url = `/post-${postId}-${page}`;
  const cacheKey = `post:${postId}:${page}`;
  if (!force) {
    const cached = cacheGet<NsPostDetail>(cacheKey);
    if (cached) return cached;
  }
  return dedupeInflight(
    cacheKey,
    async () => {
      const { doc, config } = await fetchDoc(url, signal);
      const parsed = parsePostDetailFromDoc(doc, config);
      if (!parsed) {
        throw new Error('该帖子可能需要更高权限查看或已被删除');
      }
      return parsed;
    },
    { signal, bypass: force, ttlMs: 45_000 }
  );
}

export async function fetchAllPostComments(
  post: NsPostDetail,
  existingComments: NsCommentItem[],
  loadedPages: number[],
  options?: { maxPages?: number; onProgress?: (done: number, total: number) => void }
): Promise<NsCommentItem[]> {
  const pageCount = post.postPageCount;
  const loadedSet = new Set(loadedPages);
  const missing: number[] = [];
  for (let p = 1; p <= pageCount; p++) {
    if (!loadedSet.has(p)) missing.push(p);
  }
  const maxPages = options?.maxPages;
  if (maxPages !== undefined && missing.some((page) => !(page <= maxPages))) {
    throw new Error(`无法完整导出：帖子共 ${pageCount} 页，maxPages=${maxPages} 未覆盖所有未加载页面`);
  }

  const byId = new Map<number, NsCommentItem>();
  for (const c of existingComments) byId.set(c.commentId, c);

  let done = 0;
  let next = 0;
  let failed = false;
  if (missing.length > 0) options?.onProgress?.(0, missing.length);

  // Limit the export queue as well as the client's global network concurrency.
  await Promise.all(
    Array.from({ length: Math.min(3, missing.length) }, async () => {
      while (!failed && next < missing.length) {
        const page = missing[next++];
        try {
          const res = await fetchPostPage(post.postId, page, false);
          if (res.postId !== post.postId || res.postPage !== page) {
            throw new Error(`无法完整导出：请求帖子 ${post.postId} 第 ${page} 页，却收到帖子 ${res.postId} 第 ${res.postPage} 页`);
          }
          if (res.postPageCount !== pageCount) {
            throw new Error('帖子页数已变化，请刷新后重试');
          }
          for (const c of res.comments) {
            if (!byId.has(c.commentId)) byId.set(c.commentId, c);
          }
        } catch (error) {
          failed = true;
          throw error;
        } finally {
          done++;
          options?.onProgress?.(done, missing.length);
        }
      }
    })
  );

  return Array.from(byId.values()).sort((a, b) => a.floorIndex - b.floorIndex);
}

/* ── Vote APIs ────────────────────────────────────────────────────────────── */
type VoteResponse = {
  success: boolean;
  message?: string;
  vote?: Omit<NsVoteInfo, 'id' | 'items'> & {
    id?: number | string;
    items: Array<{ vote_item_id?: number | string; vote_id?: number | string; id?: number | string;
      text: string; voted?: boolean; count?: number }>;
  };
};

export async function apiVoteInfo(voteId: number, postId: number): Promise<NsVoteInfo> {
  const res = await fetchJson<VoteResponse>(`/api/vote/info/${voteId}`, {
    cache: 'no-store',
    referrer: new URL(`/post-${postId}-1`, location.origin).href,
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  if (!res.success) throw new Error(typeof res.message === 'string' && res.message.trim()
    ? res.message.slice(0, 160) : '站点未返回投票内容');
  const vote = res.vote;
  if (!vote || (vote.id != null && Number(vote.id) !== voteId) || !Array.isArray(vote.items) || !vote.items.length) {
    throw new Error('投票信息不完整');
  }
  const ids = new Set<number>();
  const items = vote.items.map(item => {
    const id = Number(item.vote_item_id ?? item.id);
    if (!Number.isSafeInteger(id) || id <= 0 || ids.has(id) || typeof item.text !== 'string' ||
        (item.vote_id != null && Number(item.vote_id) !== voteId)) {
      throw new Error('投票选项编号异常');
    }
    ids.add(id);
    return { id, text: item.text, voted: !!item.voted, count: item.count ?? null };
  });
  return { ...vote, id: voteId, items };
}

export async function apiVoteSubmit(ids: number[]): Promise<{ success: boolean; message?: string }> {
  return fetchJson('/api/vote/voteforitem', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  });
}

/* ── Reactions & Content Write APIs ───────────────────────────────────────── */
export async function apiUpvote(commentId: number): Promise<{ success: boolean; current?: number; message?: string }> {
  return fetchJson('/api/statistics/upvote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ commentId, action: 'add' }),
  });
}

export async function apiLikeOrDislike(
  commentId: number,
  type: 'like' | 'dislike'
): Promise<{ success: boolean; current?: number; coin?: number; message?: string }> {
  return fetchJson(`/api/statistics/${type}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ commentId, action: 'add' }),
  });
}

export async function apiToggleCollection(
  postId: number,
  collected: boolean
): Promise<{ success: boolean; message?: string; postCollectionCount?: number }> {
  const res = await fetchJson<{ success: boolean; message?: string; postCollectionCount?: number }>(
    '/api/statistics/collection',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ postId, action: collected ? 'remove' : 'add' }),
    }
  );
  if (res.success) {
    invalidateCache(`post:${postId}:`);
    invalidateCache('space:col:');
  }
  return res;
}

export async function apiPinComment(
  postId: number,
  commentId: number,
  pined: boolean
): Promise<{ success: boolean; message?: string }> {
  const res = await fetchJson<{ success: boolean; message?: string }>('/api/content/pin-comment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ postId, commentId, action: pined ? 'remove' : 'add' }),
  });
  if (res.success) invalidateCache(`post:${postId}:`);
  return res;
}

export async function apiNewComment(
  postId: number,
  content: string
): Promise<{ success: boolean; message?: string; redirect?: string; redirectHash?: string }> {
  const res = await fetchJson<{ success: boolean; message?: string; redirect?: string; redirectHash?: string }>(
    '/api/content/new-comment',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'csrf-token': generateCsrfToken(16),
      },
      body: JSON.stringify({ content, mode: 'new-comment', postId }),
    }
  );
  if (res.success) invalidateCache(`post:${postId}:`);
  return res;
}

export async function apiNewDiscussion(payload: {
  title: string;
  content: string;
  category: string;
  rank: number;
}): Promise<{ success: boolean; message?: string; redirect?: string; redirectHash?: string }> {
  const res = await fetchJson<{ success: boolean; message?: string; redirect?: string; redirectHash?: string }>(
    '/api/content/new-discussion',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'csrf-token': generateCsrfToken(16),
      },
      body: JSON.stringify({ ...payload, mode: 'new-discussion' }),
    }
  );
  if (res.success) invalidateCache('feed:');
  return res;
}

export async function apiEditDiscussion(payload: {
  postId: number;
  title: string;
  content: string;
  rank: number;
}): Promise<{ success: boolean; message?: string }> {
  const res = await fetchJson<{ success: boolean; message?: string }>('/api/content/edit-discussion', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'csrf-token': generateCsrfToken(16),
    },
    body: JSON.stringify({ ...payload, mode: 'edit-discussion' }),
  });
  if (res.success) invalidateCache(`post:${payload.postId}:`);
  return res;
}

export async function apiEditComment(payload: {
  commentId: number;
  content: string;
  postId: number;
}): Promise<{ success: boolean; message?: string }> {
  const res = await fetchJson<{ success: boolean; message?: string }>('/api/content/edit-comment', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'csrf-token': generateCsrfToken(16),
    },
    body: JSON.stringify({ commentId: payload.commentId, content: payload.content, mode: 'edit-comment' }),
  });
  if (res.success) invalidateCache(`post:${payload.postId}:`);
  return res;
}
