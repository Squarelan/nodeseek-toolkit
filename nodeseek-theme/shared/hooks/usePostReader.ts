import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { NsCommentItem, NsPostDetail, ReadingHistoryItem } from '../types/nodeseek';
import {
  fetchAllPostComments,
  fetchPostPage,
  isAbortError,
  peekCachedPostPage,
  prefetchPostPage,
} from '../services/nodeseek-api';
import { markPostRead, recordReadingHistory, type ReadRecord } from '../services/storage';

export interface UsePostReaderOptions {
  initialPostId?: number | null;
  initialPage?: number;
  maxAllCommentPages?: number;
  getReplyCount?: (postId: number) => number | undefined;
  onReadUpdated?: (readMap: Record<string, ReadRecord>) => void;
  onHistoryUpdated?: (history: ReadingHistoryItem[]) => void;
  onError?: (message: string) => void;
}

/**
 * Race-safe post reader controller for NodeSeek themes.
 *
 * Handles:
 * - Instant warm-cache paint (`peekCachedPostPage`) on open
 * - `AbortController` + monotonic `requestId` guard against stale replies
 * - Page switching, full-thread comment expansion (`fetchAllPostComments`), and hover prefetch
 * - Automatic read-state & reading-history persistence
 */
export function usePostReader(options: UsePostReaderOptions = {}) {
  const {
    initialPostId = null,
    initialPage = 1,
    maxAllCommentPages = 40,
    getReplyCount,
    onReadUpdated,
    onHistoryUpdated,
    onError,
  } = options;

  const [postId, setPostId] = useState<number | null>(initialPostId);
  const [page, setPage] = useState<number>(Math.max(1, initialPage));
  const [post, setPost] = useState<NsPostDetail | null>(() =>
    initialPostId ? peekCachedPostPage(initialPostId, Math.max(1, initialPage)) : null
  );
  const [comments, setComments] = useState<NsCommentItem[]>(() => post?.comments || []);
  const [loadedPages, setLoadedPages] = useState<number[]>(() => (post ? [Math.max(1, initialPage)] : []));
  const [loading, setLoading] = useState(false);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [loadingExtraPage, setLoadingExtraPage] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const reqIdRef = useRef(0);
  // Capture the route generation at callback creation. A late edit/send completion
  // from A must not start a refresh against B (or against a reopened A).
  const generation = reqIdRef.current;
  const opCacheRef = useRef<{ postId: number; comment: NsCommentItem } | null>(
    post && initialPostId
      ? (() => {
          const op = post.comments.find((c) => c.floorIndex === 0);
          return op ? { postId: initialPostId, comment: op } : null;
        })()
      : null
  );

  const callbacksRef = useRef({ getReplyCount, onReadUpdated, onHistoryUpdated, onError });
  callbacksRef.current = { getReplyCount, onReadUpdated, onHistoryUpdated, onError };

  const mergeOpIfNeeded = useCallback((pid: number, list: NsCommentItem[]): NsCommentItem[] => {
    const incomingOp = list.find((c) => c.floorIndex === 0);
    if (incomingOp) {
      opCacheRef.current = { postId: pid, comment: incomingOp };
      return list;
    }
    const cachedOp = opCacheRef.current;
    if (cachedOp && cachedOp.postId === pid) {
      return [cachedOp.comment, ...list];
    }
    return list;
  }, []);

  const markRead = useCallback((detail: NsPostDetail) => {
    const count = Math.max(
      callbacksRef.current.getReplyCount?.(detail.postId) || 0,
      (detail.postPageCount - 1) * (detail.commentsPerPage || 10),
      detail.comments.reduce((max, c) => Math.max(max, c.floorIndex), 0)
    );
    const readMap = markPostRead(detail.postId, count);
    callbacksRef.current.onReadUpdated?.(readMap);
  }, []);

  const loadPost = useCallback(async (id: number, pageNo = 1, force = false) => {
    abortRef.current?.abort();
    const reqId = ++reqIdRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setLoadingExtraPage(null);
    setCommentsLoading(false);

    const warm = !force ? peekCachedPostPage(id, pageNo) : null;
    if (warm) {
      setPost(warm);
      setComments(mergeOpIfNeeded(id, warm.comments));
      setLoadedPages([pageNo]);
      setLoading(false);
      setError(null);
    } else {
      setLoading(true);
      setError(null);
    }

    try {
      const detail = await fetchPostPage(id, pageNo, force, controller.signal);
      if (reqId !== reqIdRef.current) return;
      if (detail.postId !== id || detail.postPage !== pageNo) throw new Error('返回的帖子或页码不符');
      setPost(detail);
      setComments(mergeOpIfNeeded(id, detail.comments));
      setLoadedPages([pageNo]);
      markRead(detail);
      const nextHistory = recordReadingHistory({
        postId: id,
        title: detail.title,
        authorName: detail.op.name,
        authorUid: detail.op.uid,
        categoryKey: detail.category,
        categoryName: detail.categoryWord || detail.category,
      });
      callbacksRef.current.onHistoryUpdated?.(nextHistory);
    } catch (err) {
      if (reqId !== reqIdRef.current || isAbortError(err)) return;
      const msg = err instanceof Error ? err.message : '帖子加载失败';
      setError(msg);
      callbacksRef.current.onError?.(msg);
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, [mergeOpIfNeeded, markRead]);

  useEffect(() => {
    if (initialPostId) void loadPost(initialPostId, Math.max(1, initialPage));
    return () => {
      ++reqIdRef.current;
      abortRef.current?.abort();
    };
  }, []);

  const openPost = useCallback((id: number, pageNo = 1) => {
    const safePage = Math.max(1, pageNo);
    if (opCacheRef.current?.postId !== id) opCacheRef.current = null;
    setPage(safePage);
    setPostId(id);
    setPost(null);
    setComments([]);
    setLoadedPages([]);
    void loadPost(id, safePage);
  }, [loadPost]);

  const closePost = useCallback(() => {
    ++reqIdRef.current;
    abortRef.current?.abort();
    opCacheRef.current = null;
    setPostId(null);
    setPost(null);
    setComments([]);
    setLoadedPages([]);
    setLoadingExtraPage(null);
    setCommentsLoading(false);
    setLoading(false);
    setError(null);
  }, []);

  const goPage = useCallback((pageNo: number) => {
    if (!postId || pageNo === page) return;
    openPost(postId, pageNo);
  }, [postId, page, openPost]);

  const goLastPage = useCallback(() => {
    if (!postId || !post) return;
    const last = Math.max(1, post.postPageCount || 1);
    if (page === last) void loadPost(postId, last, true);
    else goPage(last);
  }, [postId, post, page, loadPost, goPage]);

  const reload = useCallback(() => {
    if (!postId) return;
    void loadPost(postId, page, true);
  }, [postId, page, loadPost]);

  /** Refreshes a single comment page in-place (preserving other loaded pages after editing a comment). */
  const refreshCommentPage = useCallback(
    async (pageNo?: number): Promise<void> => {
      if (!postId || generation !== reqIdRef.current) return;
      const targetPage = Math.max(1, pageNo ?? page);
      try {
        const fresh = await fetchPostPage(postId, targetPage, true, abortRef.current?.signal);
        if (generation !== reqIdRef.current) return;
        if (fresh.postId !== postId || fresh.postPage !== targetPage) throw new Error('返回的帖子或页码不符');
        setPost((prev) =>
          prev && prev.postId === postId
            ? { ...prev, postPageCount: Math.max(prev.postPageCount, fresh.postPageCount) }
            : fresh
        );
        setComments((prev) => {
          const byId = new Map<number, NsCommentItem>();
          for (const c of prev) byId.set(c.commentId, c);
          for (const c of fresh.comments) byId.set(c.commentId, c);
          return mergeOpIfNeeded(
            postId,
            Array.from(byId.values()).sort((a, b) => a.floorIndex - b.floorIndex)
          );
        });
        setLoadedPages((prev) =>
          prev.includes(targetPage) ? prev : [...prev, targetPage].sort((a, b) => a - b)
        );
      } catch (err) {
        if (generation !== reqIdRef.current || isAbortError(err)) return;
        const msg = err instanceof Error ? err.message : '刷新评论失败';
        callbacksRef.current.onError?.(msg);
      }
    },
    [generation, postId, page, mergeOpIfNeeded]
  );

  /** Jumps to the latest page after posting a new reply (handles crossing a page boundary). */
  const reloadLatestPage = useCallback(async (): Promise<void> => {
    if (!postId || generation !== reqIdRef.current) return;
    const estLast = Math.max(1, post?.postPageCount || page || 1);
    try {
      let latest = await fetchPostPage(postId, estLast, true, abortRef.current?.signal);
      if (generation !== reqIdRef.current) return;
      if (latest.postId !== postId || latest.postPage !== estLast) throw new Error('返回的帖子或页码不符');
      if (latest.postPageCount > estLast) {
        const target = latest.postPageCount;
        latest = await fetchPostPage(postId, target, true, abortRef.current?.signal);
        if (generation !== reqIdRef.current) return;
        if (latest.postId !== postId || latest.postPage !== target) throw new Error('返回的帖子或页码不符');
      }
      markRead(latest);
      setPage(latest.postPage);
      setPost(latest);
      setComments(mergeOpIfNeeded(postId, latest.comments));
      setLoadedPages([latest.postPage]);
    } catch (err) {
      if (generation !== reqIdRef.current || isAbortError(err)) return;
      const msg = err instanceof Error ? err.message : '加载最新回复失败';
      callbacksRef.current.onError?.(msg);
    }
  }, [generation, postId, post?.postPageCount, page, mergeOpIfNeeded, markRead]);

  const loadAllComments = useCallback(async () => {
    if (!post || commentsLoading || generation !== reqIdRef.current) return;
    setCommentsLoading(true);
    try {
      const merged = await fetchAllPostComments(post, comments, loadedPages, {
        maxPages: maxAllCommentPages,
      });
      if (generation !== reqIdRef.current) return;
      setComments(merged);
      setLoadedPages(Array.from({ length: post.postPageCount }, (_, i) => i + 1));
    } catch (err) {
      if (generation !== reqIdRef.current || isAbortError(err)) return;
      const msg = err instanceof Error ? err.message : '加载全部回复失败';
      callbacksRef.current.onError?.(msg);
    } finally {
      if (generation === reqIdRef.current) setCommentsLoading(false);
    }
  }, [generation, post, comments, loadedPages, commentsLoading, maxAllCommentPages]);

  /** Scheme A cross-page lazy loader: fetches ONLY one target page and merges it into current comments. */
  const loadExtraPage = useCallback(
    async (pageNo: number): Promise<boolean> => {
      if (generation !== reqIdRef.current || !post || !postId || pageNo < 1 || pageNo > post.postPageCount) return false;
      if (loadedPages.includes(pageNo) || loadingExtraPage === pageNo) return true;
      setLoadingExtraPage(pageNo);
      try {
        const res = await fetchPostPage(postId, pageNo, false, abortRef.current?.signal);
        if (generation !== reqIdRef.current) return false;
        if (res.postId !== postId || res.postPage !== pageNo) throw new Error('返回的帖子或页码不符');
        setComments((prev) => {
          const byId = new Map<number, NsCommentItem>();
          for (const c of prev) byId.set(c.commentId, c);
          for (const c of res.comments) {
            if (!byId.has(c.commentId)) byId.set(c.commentId, c);
          }
          return Array.from(byId.values()).sort((a, b) => a.floorIndex - b.floorIndex);
        });
        setLoadedPages((prev) => (prev.includes(pageNo) ? prev : [...prev, pageNo].sort((a, b) => a - b)));
        return true;
      } catch (err) {
        if (generation !== reqIdRef.current || isAbortError(err)) return false;
        const msg = err instanceof Error ? err.message : `加载第 ${pageNo} 页失败`;
        callbacksRef.current.onError?.(msg);
        return false;
      } finally {
        if (generation === reqIdRef.current) setLoadingExtraPage((cur) => (cur === pageNo ? null : cur));
      }
    },
    [generation, post, postId, loadedPages, loadingExtraPage]
  );

  const prefetch = useCallback((id: number) => {
    prefetchPostPage(id);
  }, []);

  const hasMoreComments = Boolean(post && loadedPages.length < post.postPageCount);

  return {
    postId,
    page,
    post,
    comments,
    loadedPages,
    loading,
    commentsLoading,
    loadingExtraPage,
    error,
    hasMoreComments,
    openPost,
    closePost,
    goPage,
    goLastPage,
    reload,
    refreshCommentPage,
    reloadLatestPage,
    loadAllComments,
    loadExtraPage,
    prefetch,
  };
}
