import { render } from 'preact';
import { useState } from 'preact/hooks';
import { useReadMap } from '../../shared/hooks/useReadMap';
import { DEFAULT_SETTINGS, configureStorageNamespace, loadDraft, markPostRead } from '../../shared/services/storage';
import { parsePostDetailFromDoc, seedPostCache } from '../../shared/services/api/post';
import { seedUserBadge } from '../../shared/services/user-badges';
import type { NsCommentItem, NsPostDetail, NsPostListItem, NsUser, SpaceTab } from '../../shared/types/nodeseek';

const params = new URLSearchParams(location.search);
const theme = params.get('theme') || 'apple-ui';
const mode = params.get('mode') === 'dark' ? 'dark' : 'light';
const navSettingsMode = theme === 'apple-ui' && params.get('settings') === 'nav';
const helperMode = !navSettingsMode && params.get('helper') === 'on';
const roots = { 'apple-ui': 'ns-apple-root', 'modern-board': 'ns-board-root', tg: 'ns-tg-root' };
if (!(theme in roots)) throw new Error('Unknown fixture theme');
const rootId = roots[theme as keyof typeof roots];
const exportButtonSelector = theme === 'tg' ? '[aria-label="导出选项"]' : '[aria-label="展开 Markdown 导出选项"]';
const status = document.querySelector<HTMLOutputElement>('#fixture-status')!;
const record = (value: unknown) => { status.textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2); };
const requests: string[] = [];
const errors: string[] = [];
const pendingCollections: Array<() => void> = [];
window.addEventListener('error', event => { errors.push(event.message); record(errors); });
window.addEventListener('unhandledrejection', event => { errors.push(String(event.reason)); record(errors); });

const avatar = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="32" height="32"%3E%3Crect width="32" height="32" fill="%23aad4ee"/%3E%3C/svg%3E';
const user: NsUser = { member_id: 900, member_name: '离线测试用户', rank: 1, coin: 100, stardust: 0, roles: [] };
const listItems: NsPostListItem[] = [101, 202].map(postId => ({
  postId, title: `离线主题回归 · 帖子 ${postId}`, href: `/post-${postId}-1`, authorUid: 901,
  authorName: '离线楼主', authorAvatar: avatar, views: 120, commentsCount: 300, lastActiveRel: '离线示例',
  categoryKey: 'tech', categoryName: '技术',
}));
const quoteTarget = (postId: number) => `/post-${postId}-1#1`;
const comment = (postId: number, floor: number): NsCommentItem => ({
  commentId: postId * 1000 + floor,
  floorIndex: floor,
  poster: { uid: floor % 3 === 0 ? 901 : 902, name: floor % 3 === 0 ? '离线楼主' : '离线回复者', avatar, profile: '/space/901', roles: [] },
  time: { createdDate: '2026-11-30T00:00:00.000Z', createdDateFormated: '2026-11-30', createdDateRel: '离线示例' },
  markdown: floor === 0 ? `离线主题回归正文 ${postId}。\n\n只运行真实阅读组件，不连接 NodeSeek。` : `第 ${floor} 楼离线示例回复`,
  html: (floor >= 2 && floor <= 8 ? `<blockquote><p>@离线回复者 <a href="${floor === 2 ? quoteTarget(postId) : `/post-${postId}-1#${floor - 1}`}">#${floor - 1}</a></p></blockquote>` : '')
    + `<p>${floor === 0 ? `离线主题回归正文 ${postId}。` : `第 ${floor} 楼离线示例回复`}${floor === 8 ? ' · ' + 'long-reply-token'.repeat(24) : ''}</p>`,
  liked: false, disliked: false, upvoted: false, likeCount: 0, dislikeCount: 0, upvoteCount: 0,
});
const post = (postId: number, page = 1): NsPostDetail => ({
  postId, title: `离线主题回归 · 帖子 ${postId}`, category: 'tech', categoryWord: '技术', categoryLink: '/categories/tech',
  postPage: page, postPageCount: 30, commentsPerPage: 10, rank: 0, views: 120, collectionCount: 0,
  collected: false, op: { uid: 901, name: '离线楼主' }, locked: 0, award: 0,
  comments: Array.from({ length: page === 1 ? 11 : 10 }, (_, index) => comment(postId, page === 1 ? index : (page - 1) * 10 + 1 + index)),
  hasVote: false, voteIds: [],
});
for (const uid of [900, 901, 902]) seedUserBadge({ uid, name: '离线用户', roles: [] });
configureStorageNamespace(`ns_fixture_${theme}${helperMode ? '_helper' : ''}`);
for (const id of [101, 202]) {
  const data = post(id);
  if (id === 101) {
    data.comments[0].markdown += '\n\nnsapp\\://vote?id=3757';
    const parsed = parsePostDetailFromDoc(document, { postData: data });
    if (parsed?.comments[0].html.includes('nsapp')) throw new Error('投票标记仍显示在主楼');
    data.voteIds = parsed?.voteIds;
    data.hasVote = parsed?.hasVote;
  }
  seedPostCache(data);
}

if (helperMode) {
  const prefix = `ns_reader_fixture_helper:${theme}:`;
  const getValue = (key: string, fallback?: unknown) => {
    const value = localStorage.getItem(prefix + key);
    return value === null ? fallback : JSON.parse(value);
  };
  const setValue = (key: string, value: unknown) => localStorage.setItem(prefix + key, JSON.stringify(value));
  Object.assign(window, {
    GM_getValue: getValue,
    GM_setValue: setValue,
    GM_addStyle(css: string) {
      const style = document.createElement('style');
      style.textContent = css;
      document.head.appendChild(style);
      return style;
    },
    GM_notification() {},
  });
  setValue('ns_visited_posts', { 101: Date.now(), 202: Date.now() });
  setValue('ns_last_checkin', new Date().toISOString().slice(0, 10));
  if (!getValue('ns_settings')) setValue('ns_settings', { sidebarVisible: false });
  document.documentElement.classList.add(rootId.replace(/-root$/, '-active'));
  document.querySelector<HTMLElement>('#fixture-controls')!.dataset.helper = 'on';
}

// All requests terminate here. Helper mode only permits reads from defined fixtures.
window.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.origin);
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  if (helperMode && method !== 'GET') throw new Error(`Fixture write blocked: ${method} ${url.pathname}`);
  if (helperMode && (url.href === 'https://www.nodeseek.com/' || url.href === 'https://www.nodeseek.com/categories/trade')) {
    requests.push(`${method} ${url.href}`);
    return new Response('<main></main>', { headers: { 'Content-Type': 'text/html' } });
  }
  if (url.origin !== location.origin) throw new Error(`External fixture request blocked: ${url.origin}`);
  requests.push(`${method} ${url.pathname}`);
  const match = /^\/post-(\d+)-(\d+)$/.exec(url.pathname);
  if (match) {
    const config = { postData: post(Number(match[1]), Number(match[2])), commmentPerPage: 10 };
    const bytes = new TextEncoder().encode(JSON.stringify(config));
    const encoded = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
    const floorHtml = helperMode ? config.postData.comments.map(c => `<div class="content-item" id="${c.floorIndex}" data-comment-id="${c.commentId}"><div class="info-author"><a href="/space/${c.poster.uid}">${c.poster.name}</a></div><article class="post-content">${c.html}</article></div>`).join('') : '';
    return new Response(`<script id="temp-script" type="text/plain">${encoded}</script>${floorHtml}`, { headers: { 'Content-Type': 'text/html' } });
  }
  if (helperMode && url.pathname === '/api/admin/ruling/page-1') {
    if (url.searchParams.get('search') !== '离线回复者') throw new Error('管理记录用户名不符');
    return Response.json({ success: true, data: [], total: 0 });
  }
  if (url.pathname === '/api/statistics/collection') {
    record('收藏请求已延迟；切到帖子 B 后点击「返回延迟收藏响应」。');
    return new Promise(resolve => pendingCollections.push(() => resolve(Response.json({ success: true, postCollectionCount: 1 }))));
  }
  if (helperMode && url.pathname === '/api/content/list-discussions' && /^\?uid=90[12]&page=1$/.test(url.search)) {
    return Response.json({ success: true, discussions: [] });
  }
  if (/^\/api\/account\/getInfo\/\d+$/.test(url.pathname)) {
    const uid = Number(url.pathname.split('/').pop());
    const detail = { ...user, member_id: uid, rank: uid === 902 ? 2 : 5,
      nPost: uid === 902 ? 0 : 3, nComment: uid === 902 ? 0 : 8,
      created_at: new Date(Date.now() - (uid === 902 ? 4.5 : 8.5) * 86_400_000).toISOString(),
    };
    if (helperMode && url.search === '?readme=1') {
      if (uid === 901) detail.member_name = '离线楼主';
      if (uid === 902) detail.member_name = '离线回复者';
    }
    return Response.json({ success: true, detail });
  }
  throw new Error(`Unexpected fixture request: ${url.pathname}`);
};

let Reader: any;
let SettingsModal: typeof import('../../themes/apple-ui/src/components/SettingsModal').SettingsModal | undefined;
let SpaceSheet: typeof import('../../themes/apple-ui/src/components/SpaceSheet').SpaceSheet | undefined;
if (theme === 'apple-ui') {
  await import('../../themes/apple-ui/src/styles/tokens.css');
  await import('../../themes/apple-ui/src/styles/shell.css');
  if (navSettingsMode) ({ SettingsModal } = await import('../../themes/apple-ui/src/components/SettingsModal'));
  else ({ PostSheet: Reader } = await import('../../themes/apple-ui/src/components/PostSheet'));
  if (helperMode) ({ SpaceSheet } = await import('../../themes/apple-ui/src/components/SpaceSheet'));
} else if (theme === 'modern-board') {
  await import('../../themes/modern-board/src/styles/tokens.css');
  await import('../../themes/modern-board/src/styles/overlays.css');
  await import('../../themes/modern-board/src/styles/workbench.css');
  ({ PostSheet: Reader } = await import('../../themes/modern-board/src/components/PostSheet'));
  if (helperMode) ({ SpaceSheet } = await import('../../themes/modern-board/src/components/SpaceSheet'));
} else {
  await import('../../themes/tg/src/styles/tokens.css');
  await import('../../themes/tg/src/styles/overlays.css');
  await import('../../themes/tg/src/styles/tg.css');
  ({ TgChatCanvas: Reader } = await import('../../themes/tg/src/components/TgChatCanvas'));
  if (helperMode) ({ SpaceSheet } = await import('../../themes/tg/src/components/SpaceSheet'));
}
const List: any = !helperMode ? null : theme === 'apple-ui' ? (await import('../../themes/apple-ui/src/components/FeedView')).FeedView
  : theme === 'modern-board' ? (await import('../../themes/modern-board/src/components/StreamPane')).StreamPane
  : (await import('../../themes/tg/src/components/TgChatListPane')).TgChatListPane;
document.documentElement.setAttribute('data-ns-theme', mode);

let toggleHot: (hot: boolean) => void;
function Fixture() {
  const { readMap, markRead } = useReadMap();
  const [hot, setHot] = useState(false);
  toggleHot = setHot;
  const [selected, setSelected] = useState({ id: 101, floor: undefined as number | undefined, seq: 1 });
  const [settings, setSettings] = useState<typeof DEFAULT_SETTINGS>({ ...DEFAULT_SETTINGS, theme: mode, postSheetExpanded: true, extendedLevelEnabled: false, autoSplitReportTabs: false });
  const [focused, setFocused] = useState(false);
  const [space, setSpace] = useState<{ uid: number; tab?: SpaceTab } | null>(null);
  const open = (id: number, floor?: number) => {
    setSpace(null);
    setSelected(old => ({ id, floor, seq: old.seq + 1 }));
  };
  document.querySelector<HTMLButtonElement>('#open-a')!.onclick = () => open(101);
  document.querySelector<HTMLButtonElement>('#open-b')!.onclick = () => open(202);
  document.querySelector<HTMLButtonElement>('#jump')!.onclick = () => open(101, 85);
  const noop = () => {};
  if (SettingsModal) {
    return <div id={rootId} data-theme={mode}>
      <SettingsModal open categories={[]} settings={settings} officialBlockedCount={0} readingHistoryCount={0}
        onClose={noop} onClearHistory={noop} onToast={record}
        onUpdateSettings={patch => setSettings(old => ({ ...old, ...patch }))} />
    </div>;
  }
  const reader = <Reader
    postId={selected.id} targetFloor={selected.floor} openSeq={selected.seq} user={user} settings={settings}
    inline={theme === 'modern-board'} focusMode={focused} wallpaper="pattern" canPrev={false} canNext={false}
    onPrevPost={noop} onNextPost={noop} onClose={noop} onOpenPost={open} onSelectCategory={noop}
    onOpenSpace={helperMode ? (uid: number, tab?: SpaceTab) => setSpace({ uid, tab }) : noop}
    onOpenCommunity={noop} onOpenAssets={noop} onOpenInbox={noop} onOpenTransfer={noop} onEditDiscussion={noop}
    onOpenLightbox={noop} onMarkRead={markRead} onRecordHistory={noop} onUpdateUser={noop} onBlockUser={noop}
    onToggleExpanded={(expanded: boolean) => setSettings(old => ({ ...old, postSheetExpanded: expanded }))}
    onUpdateSettings={(patch: object) => setSettings(old => ({ ...old, ...patch }))}
    onToggleFocus={() => setFocused(value => !value)} onOpenSettings={noop} onSaveNodeImageKey={noop}
    onToast={(message: string) => record(message)}
  />;
  const activeStage = theme === 'tg' ? 'has-active-canvas' : theme === 'modern-board' ? 'has-active-post' : undefined;
  const list = helperMode && List ? <List activeCategory={hot ? 'hot' : 'all'} categories={[]} items={listItems} hotItems={hot ? listItems.map(item => ({ ...item, heatScore: 1 })) : []} hotSort="composite" hotTimeRange="24h"
    hotCategoryFilter="all" hotSampledCount={0} hotFetchedAt={null} rotateTopics={[]} loading={false} loadingMore={false}
    hasMore={false} error={null} sort="replyTime" selectedIndex={-1} activePostId={selected.id} readMap={readMap}
    settings={settings} officialBlockedNames={new Set<string>()} width={420} user={user} inboxMode={false} inboxTab="message"
    activeDmPeerUid={null} inboxRefreshSeq={0} unreadCounts={{ message: 0, atMe: 0, reply: 0, all: 0 }}
    onOpenPost={(id: number) => open(id)} onOpenSpace={noop} onOpenSettings={noop} onUpdateSettings={noop}
    onChangeSort={noop} onChangeSearchCategory={noop} onChangeHotSort={noop} onChangeHotTimeRange={noop}
    onChangeHotCategory={noop} onRefresh={noop} onLoadMore={noop} onOpenSpotlight={noop} onOpenCommunity={noop}
    onOpenAssets={noop} onSelectCategory={noop} onToggleMobileMenu={noop} onOpenDrawer={noop} onChangeInboxTab={noop}
    onSelectDmPeer={noop} onRefreshUnread={noop} onDecrementUnread={noop} onClearChannelUnread={noop}
    onSearchPosts={noop} onOpenNewPost={noop} onToast={record} /> : null;
  return <div id={rootId} data-ns-theme-root="" class={helperMode ? activeStage : undefined} data-theme={mode} data-reader-post={space ? undefined : selected.id}>
    {theme === 'apple-ui' ? reader : <main class={theme === 'tg' ? 'tg-stage-pane' : 'wb-stage-pane'} style={{ marginLeft: helperMode || focused ? 0 : '420px', minHeight: '100vh' }}>{reader}</main>}
    {list}
    {SpaceSheet && <SpaceSheet uid={space?.uid ?? null} initialTab={space?.tab} me={user} extendedLevelEnabled={settings.extendedLevelEnabled}
      onClose={() => setSpace(null)} onOpenPost={(id, _title, floor) => open(id, floor)} onOpenLightbox={noop}
      onMessageUser={noop} onTransferUser={noop} onOpenAssets={noop} onToast={record} />}
  </div>;
}
render(<Fixture />, document.querySelector('#app')!);
document.querySelector<HTMLButtonElement>('#finish-collect')!.onclick = () => {
  for (const finish of pendingCollections.splice(0)) finish();
  record('已返回离线收藏响应；当前帖子正文应保持不变。');
};
document.querySelector<HTMLButtonElement>('#check-menu')!.onclick = () => {
  const button = document.querySelector<HTMLElement>(exportButtonSelector);
  const menu = document.querySelector<HTMLElement>('.ns-export-popover');
  if (!button || !menu) { record('先点击 MD 旁的下拉箭头打开菜单，再验证对齐。'); return; }
  const b = button.getBoundingClientRect();
  const m = menu.getBoundingClientRect();
  const horizontalError = Math.abs(m.right - b.right);
  const verticalGap = m.top - b.bottom;
  record({ theme, mode, viewportWidth: innerWidth, horizontalError, verticalGap, pass: horizontalError <= 1 && Math.abs(verticalGap - 8) <= 1 });
};
const downloads: Blob[] = [];
const createObjectURL = URL.createObjectURL.bind(URL);
URL.createObjectURL = blob => {
  if (blob instanceof Blob && blob.type.startsWith('text/markdown')) downloads.push(blob);
  return createObjectURL(blob);
};
document.addEventListener('click', event => {
  const anchor = (event.target as Element | null)?.closest('a[download]');
  if (anchor?.getAttribute('href')?.startsWith('blob:')) event.preventDefault();
}, true);
const fixtureState = { requests, errors, pendingCollections, downloads, results: [] as Array<{ name: string; passed: boolean; error?: string }> };
Object.assign(window, { themeFixture: fixtureState });
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const until = async (predicate: () => unknown, message: string | (() => string)) => {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay(20);
  }
  throw new Error(typeof message === 'string' ? message : message());
};
const assert = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };
const exportButton = () => document.querySelector<HTMLButtonElement>(exportButtonSelector)!;
// Geometry and contrast checks target final styles, even when background painting is paused.
const finishAnimations = () => {
  const root = document.getElementById(rootId)!;
  for (const animation of root.getAnimations({ subtree: true })) {
    const endTime = animation.effect?.getComputedTiming().endTime;
    if (typeof endTime === 'number' && Number.isFinite(endTime)) animation.finish();
  }
};
const openMenu = async () => {
  finishAnimations();
  if (!document.querySelector('.ns-export-popover')) exportButton().click();
  await until(() => document.querySelector('.ns-export-popover'), '菜单没有展开');
  finishAnimations();
};
const closeMenu = () => document.querySelector<HTMLElement>('.ns-popover-backdrop')?.click();

type RunTest = (name: string, run: () => Promise<void>) => Promise<void>;

async function runHelperRegressions(test: RunTest) {
  const element = <T extends HTMLElement,>(selector: string, parent: ParentNode = document) => {
    const match = parent.querySelector<T>(selector);
    if (!match) throw new Error(`找不到 ${selector}`);
    return match;
  };
  const composer = () => element<HTMLTextAreaElement>('textarea.ns-composer-textarea');
  const setSidebarOpen = (open: boolean) => {
    if (element('.ns-sidebar').classList.contains('ns-hidden') === open) element('.ns-toggle-btn').click();
  };
  const openHelperCard = async (control: string) => {
    await until(() => document.querySelector(control), '助手面板未加载');
    setSidebarOpen(true);
    const card = element(control).closest<HTMLElement>('.ns-card');
    if (card?.classList.contains('collapsed')) element('.ns-card-header', card).click();
  };
  const openPost = async (id: 101 | 202) => {
    const root = element(`#${rootId}`);
    if (root.dataset.readerPost !== String(id)) {
      const button = element(id === 101 ? '#open-a' : '#open-b');
      button.focus();
      button.click();
    }
    await until(() => root.querySelector('[data-floor="0"]')?.textContent?.includes(`离线主题回归正文 ${id}`), `帖子 ${id} 的正文未加载`);
    await until(() => root.querySelector(`[data-floor="1"][data-comment-id="${id * 1000 + 1}"]`), `帖子 ${id} 的第 1 楼未加载`);
    await until(() => root.querySelector('textarea.ns-composer-textarea'), `帖子 ${id} 的回复框未加载`);
  };
  const writeDraft = (editor: HTMLTextAreaElement, text: string) => {
    editor.value = text;
    editor.dispatchEvent(new Event('input', { bubbles: true }));
  };

  await test('原站投票确认层可见，可取消，保留新标签入口', async () => {
    await openPost(101);
    const root = element(`#${rootId}`);
    const link = element<HTMLAnchorElement>('.ns-vote-card a', root);
    assert(link.getAttribute('href') === '/post-101-1?ns_native=1#0' && link.target === '_blank', '投票链接未指向原帖');
    assert(root.querySelectorAll('.ns-vote-card').length === 1, '同帖出现重复投票入口');
    const frame = element<HTMLIFrameElement>('.ns-native-vote', root);
    await until(() => frame.style.visibility === 'visible', '未显示原生投票');
    const doc = frame.contentDocument!;
    assert(!doc.querySelector('header')?.offsetHeight, '显示了原站导航');
    assert(!doc.querySelector('.ns-toggle-btn')?.getBoundingClientRect().width &&
      !doc.getElementById('ns-signin-float-ball')?.offsetWidth, '投票内重复显示悬浮入口');
    assert(document.querySelector('.ns-toggle-btn')?.getBoundingClientRect().width, '主页面助手被误隐藏');
    const floating = doc.createElement('button');
    floating.style.cssText = 'position:fixed;right:8px;top:40%;width:36px;height:36px';
    doc.body.append(floating);
    await until(() => !floating.offsetWidth, '延迟挂载的边缘浮标未隐藏');
    const count = element('.vote-stat span', doc);
    assert(doc.defaultView!.getComputedStyle(count).color !== 'rgb(102, 102, 102)', '票数仍为低对比度灰色');
    frame.dispatchEvent(new Event('load'));
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)));
    assert(frame.isConnected && frame.style.visibility === 'visible', '重复 load 导致投票消失');
    // Only exercise the local fixture. Never submit or confirm a live vote.
    assert(doc.location.hostname === '127.0.0.1', '投票测试只允许本地页面');
    element<HTMLInputElement>('#vote-item-3757-17019', doc).click();
    element('#submit', doc).click();
    const cancel = element('#cancel', doc);
    const box = cancel.getBoundingClientRect();
    assert(box.width > 0 && box.height > 0 && box.bottom <= frame.clientHeight &&
      doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === cancel, '确认弹窗隐藏或不可点击');
    cancel.click();
    assert(!doc.querySelector('[role="dialog"]') && !doc.body.dataset.submitted, '取消未生效');
    assert(element<HTMLInputElement>('#vote-item-3757-17019', doc).checked, '取消后选项丢失');
    assert(!requests.some(r => r.includes('/api/vote/')), '主题不应读写投票接口');
    await openPost(202);
    assert(!root.querySelector('.ns-vote-card'), '普通帖子出现投票入口');
    await openPost(101);
  });

  await test('管理记录按需加载、关闭后重开复用缓存', async () => {
    await openPost(101);
    const calls = () => requests.filter(r => r.includes('/api/admin/ruling/')).length;
    const before = calls();
    const trigger = element('[data-floor="1"] .ns-ruling-trigger-btn');
    for (let i = 0; i < 2; i++) {
      trigger.click();
      await until(() => document.querySelector('.ns-rm-clean'), '管理记录空态未显示');
      element('.ns-rm-close').click();
      assert(!document.querySelector('.ns-rm-bg'), '管理记录关闭失败');
    }
    assert(calls() - before <= 1 && calls() > 0, '管理记录重复请求');
  });

  await test('Markdown 工具和表情保留已有文字，选中后关闭面板', async () => {
    await openPost(101);
    const editor = element<HTMLTextAreaElement>('.ns-composer-textarea');
    const previous = editor.value;
    try {
      editor.focus();
      writeDraft(editor, '测试草稿');
      await until(() => document.querySelector('.ns-md-tool'), '聚焦后缺少 Markdown 工具栏');
      editor.setSelectionRange(4, 4);
      element('.ns-md-tool[title="插入加粗"]').click();
      await until(() => editor.value.includes('测试草稿**加粗文字**'), '加粗未插入');
      element('[title="选择表情"]').click();
      await until(() => document.querySelector('.ns-spk-cell'), '表情面板未加载');
      element('.ns-spk-cell').click();
      await until(() => !document.querySelector('.ns-spk-cell') && editor.value.length > 12, '插入后未关闭表情面板');
      assert(editor.value.includes('测试草稿**加粗文字**'), '插入表情覆盖了草稿');
    } finally { writeDraft(editor, previous); }
  });

  await test('返回列表同步其他标签页的已读记录，新增回复及热门榜不取消灰色', async () => {
    await openPost(101);
    const root = element(`#${rootId}`);
    const title = () => root.querySelector<HTMLElement>(theme === 'apple-ui' ? '[data-post-id="202"] .ns-post-title' :
      'a:is(.wb-row-title,.tg-chat-title)[href="/post-202-1"]');
    const isRead = () => title()?.closest('.is-read');
    markPostRead(202, 298);
    window.dispatchEvent(new Event('focus'));
    await until(isRead, '返回标签页后帖子 B 未标为已读');
    const checkGray = () => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--ns-text-read)';
      root.append(probe);
      const expected = getComputedStyle(probe).color;
      probe.remove();
      assert(getComputedStyle(title()!).color === expected, '标题颜色被助手或其他样式覆盖');
    };
    await until(() => document.querySelector('.ns-toggle-btn'), '助手未启动');
    checkGray();
    if (theme === 'apple-ui') {
      try {
        toggleHot(true);
        await until(() => title()?.closest('.is-hot-row.is-read'), '热门帖子未标灰');
        assert(isRead()?.querySelector('.ns-reply-pill')?.textContent === '+2', '新增回复数丢失');
        checkGray();
      } finally { toggleHot(false); }
    }
  });

  await test('真实主题阅读器按同帖引用归组，并显示作者资料指标', async () => {
    await openPost(101);
    const root = element(`#${rootId}`);
    const treeButton = () => root.querySelector<HTMLButtonElement>('.ns-pp-reader > button');
    await until(() => treeButton()?.textContent === '树状视图', '阅读页缺少树状视图入口');
    treeButton()!.click();
    try {
      await until(() => root.querySelector('.ns-pp-reader [data-pp-floor="1"] [data-pp-floor="2"]'), '第 2 楼未归入引用的第 1 楼');
    } finally {
      if (treeButton()?.textContent === '平铺视图') treeButton()!.click();
    }
    for (const [floor, uid, level, score] of [[1, 902, 2, 0], [3, 901, 5, 11]]) {
      const author = element(`[data-floor="${floor}"] [data-author-uid="${uid}"]`, root);
      author.scrollIntoView({ block: 'center' });
      await until(() => {
        const badge = author.nextElementSibling;
        return badge?.matches('.ns-helper-profile-stats') && badge.textContent?.includes(`站方等级 ${level}`) &&
          badge.textContent?.endsWith(` · 活跃分 ${score}`) && /注册 \d+ 天/.test(badge.textContent);
      }, `第 ${floor} 楼 UID ${uid} 的等级、天数或活跃分错误`);
    }
  });

  await test('列表展开预览后留在原帖，原标题仍能导航', async () => {
    await openPost(101);
    const root = element(`#${rootId}`);
    const title = () => theme === 'apple-ui' ? root.querySelector<HTMLElement>('[data-post-id="202"] .ns-post-title') :
      root.querySelector<HTMLElement>('a:is(.wb-row-title,.tg-chat-title)[href="/post-202-1"]');
    await until(title, '缺少帖子 B 的原标题');
    const row = title()!.closest<HTMLElement>('article, .tg-chat-row')!;
    const preview = () => row.querySelector<HTMLButtonElement>('.ns-pp-trigger');
    await until(preview, '列表行缺少预览按钮');
    preview()!.click();
    const panel = () => row.nextElementSibling?.matches('.ns-pp-panel') ? row.nextElementSibling : null;
    await until(() => panel()?.textContent?.includes('离线主题回归正文 202') && panel()?.textContent?.includes('第 1 楼离线示例回复'), '预览未显示 B 的正文与评论');
    assert(root.dataset.readerPost === '101', '展开预览误切换阅读器');
    panel()!.querySelectorAll<HTMLButtonElement>('button').forEach(button => { if (button.textContent === '收起') button.click(); });
    assert(!panel(), '预览未收起');
    title()!.click();
    await until(() => root.dataset.readerPost === '202', '原标题未打开 B');
  });

  for (const palette of ['light', 'dark']) {
    await test(`${palette} 预览有主题表面与边界，深层回复在窄卡片中不挤压正文`, async () => {
      await openPost(101);
      const root = element(`#${rootId}`);
      root.setAttribute('data-theme', palette);
      document.documentElement.setAttribute('data-ns-theme', palette);
      const title = theme === 'apple-ui' ? element('[data-post-id="202"] .ns-post-title', root) :
        element('a:is(.wb-row-title,.tg-chat-title)[href="/post-202-1"]', root);
      const row = title.closest<HTMLElement>('article, .tg-chat-row')!;
      await until(() => row.querySelector('.ns-pp-trigger'), '缺少列表预览入口');
      element('.ns-pp-trigger', row).click();
      await until(() => row.nextElementSibling?.querySelector('[data-pp-floor="8"]'), '预览未加载深层样本');
      const panel = row.nextElementSibling as HTMLElement;
      try {
        finishAnimations();
        const style = getComputedStyle(panel);
        assert(parseFloat(style.borderTopWidth) >= 1 && style.borderTopStyle === 'solid', '预览缺少独立卡片边界');
        assert(style.backgroundColor !== 'rgba(0, 0, 0, 0)', '预览没有主题表面色');
        const radius = parseFloat(style.borderTopLeftRadius);
        assert(theme === 'modern-board' ? radius <= 8 : radius >= 10, '预览圆角没有沿用当前主题的视觉形状');
        for (const button of panel.querySelectorAll<HTMLButtonElement>('.ns-pp-bar button')) {
          assert(button.getBoundingClientRect().height >= 28, `预览操作 ${button.textContent} 的点击区域过小`);
        }
        const tree = Array.from(panel.querySelectorAll('button')).find(button => button.textContent === '树状视图')!;
        tree.click();
        await until(() => panel.querySelector('[data-pp-floor="1"] [data-pp-floor="8"]'), '深层引用未按原层级归组');
        assert(Array.from(panel.querySelectorAll('button')).some(button => button.textContent === '平铺视图' && button.getAttribute('aria-pressed') === 'true'), '预览树开关没有可感知的选中状态');
        panel.style.width = '280px';
        panel.style.maxWidth = '100%';
        const content = element('.ns-pp-content', panel);
        assert(['auto', 'scroll'].includes(getComputedStyle(content).overflowY), '长预览缺少独立滚动区域');
        assert(content.scrollWidth <= content.clientWidth + 1, '窄预览产生水平溢出');
        const deepest = element('[data-pp-floor="8"] > .ns-pp-text', panel);
        assert(deepest.getBoundingClientRect().width >= 150, '深层缩进挤掉了回复正文');
        const summary = element<HTMLDetailsElement>('[data-pp-floor="1"] > details', panel);
        element('summary', summary).click();
        assert(!summary.open, '分支未折叠');
        element('summary', summary).click();
        assert(summary.open, '分支无法重新展开');
      } finally {
        Array.from(panel.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent === '收起')?.click();
      }
    });
    await test(`${palette} 阅读树保留主题卡片且资料徽章不会撑开作者栏`, async () => {
      await openPost(101);
      const root = element(`#${rootId}`);
      root.setAttribute('data-theme', palette);
      document.documentElement.setAttribute('data-ns-theme', palette);
      await until(() => root.querySelector('.ns-pp-reader'), '阅读页树工具未挂载');
      const reader = element('.ns-pp-reader', root);
      const toggle = element<HTMLButtonElement>(':scope > button', reader);
      toggle.click();
      try {
        await until(() => reader.querySelector('[data-pp-floor="8"]'), '阅读树缺少楼层');
        finishAnimations();
        assert(getComputedStyle(reader).backgroundColor !== 'rgba(0, 0, 0, 0)', '阅读树没有主题表面色');
        const content = element('.ns-pp-content', reader);
        assert(['auto', 'scroll'].includes(getComputedStyle(content).overflowY), '阅读树不能独立滚动');
        assert(content.scrollWidth <= content.clientWidth + 1, '阅读树正文横向溢出');
      } finally {
        if (toggle.getAttribute('aria-pressed') === 'true') toggle.click();
      }
      const author = element('[data-floor="1"] [data-author-uid="902"]', root);
      author.scrollIntoView({ block: 'center' });
      await until(() => author.nextElementSibling?.matches('.ns-helper-profile-stats'), '作者指标未加载');
      const badge = author.nextElementSibling as HTMLElement;
      const computed = getComputedStyle(badge);
      // Flex items compute inline-flex to flex when their parent is a flex container.
      const flexItem = computed.display === 'flex' && getComputedStyle(badge.parentElement!).display.endsWith('flex');
      assert((computed.display === 'inline-flex' || flexItem) && computed.flexWrap === 'wrap', '资料指标没有可换行的紧凑布局');
      assert(badge.scrollWidth <= badge.clientWidth + 1, '资料指标撑开作者栏');
      assert(badge.title.includes('发帖数与评论数之和，由助手计算'), '资料指标丢失计算说明');
    });
  }

  await test('常用回复替换选区，保留引用并按帖继续草稿', async () => {
    await openPost(101);
    await openHelperCard('#ns-reply-template-select');
    const select = element<HTMLSelectElement>('#ns-reply-template-select');
    const runId = crypto.randomUUID().slice(0, 8);
    const title = `离线模板 ${runId}`;
    const template = '多谢分享\n已记下。';
    select.value = '';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    element<HTMLInputElement>('#ns-reply-template-name').value = title;
    element<HTMLTextAreaElement>('#ns-reply-template-text').value = template;
    element('#ns-reply-template-save').click();
    assert(Array.from(select.options).some(option => option.value && option.text === title), '新建模板未保存');
    setSidebarOpen(false);

    const editor = composer();
    const prefix = '草稿开头 ';
    const selected = '待替换';
    const suffix = ' 草稿结尾';
    const draft = prefix + selected + suffix;
    writeDraft(editor, draft);
    const floor = element('[data-floor="1"]');
    const quote = Array.from(floor.querySelectorAll('button')).find(button => button.title === '引用' || button.textContent?.trim() === '引用');
    if (!quote) throw new Error('第 1 楼引用入口缺失');
    quote.focus();
    quote.click();
    const quoteLink = '[#1](https://www.nodeseek.com/post-101-1#1)';
    const replyBar = () => document.querySelector('.ns-composer-reply-bar');
    const hasQuoteTarget = () => replyBar()?.textContent?.includes('引用回复 @离线回复者 (#1)');
    await until(() => document.activeElement === editor && editor.value.includes(quoteLink) && hasQuoteTarget(),
      () => `第 1 楼引用未就绪：链接${editor.value.includes(quoteLink) ? '正确' : '缺失'}，引用栏=${replyBar()?.textContent ?? '无'}，回复框${editor.isConnected ? '已挂载' : '已替换'}，焦点=${document.activeElement === editor ? '回复框' : document.activeElement?.outerHTML.slice(0, 100)}`);
    assert(editor.value.startsWith(draft), '引用覆盖了原草稿');
    const reference = editor.value.slice(draft.length);
    editor.setSelectionRange(prefix.length, prefix.length + selected.length);

    const menu = element<HTMLDetailsElement>('details.ns-helper-reply-menu');
    await until(() => !menu.hidden && menu.getBoundingClientRect().width > 0, '聚焦回复框后未显示常用回复');
    const summary = element('summary', menu);
    assert(summary.textContent?.trim() === '常用回复', '常用回复菜单名称不正确');
    summary.click();
    assert(menu.open, '常用回复菜单未展开');
    const option = Array.from(menu.querySelectorAll('button')).find(button => button.textContent?.trim() === title);
    if (!option) throw new Error('菜单中找不到刚保存的模板');
    option.click();
    const replacement = prefix + template + suffix + reference;
    const caret = prefix.length + template.length;
    assert(editor.value === replacement, '模板未准确替换选区或改变了引用');
    assert(document.activeElement === editor && editor.selectionStart === caret && editor.selectionEnd === caret, '插入后无法从模板末尾继续输入');
    assert(replyBar()?.textContent?.includes('引用回复 @离线回复者 (#1)'), '插入后丢失了主题引用对象');
    await until(() => loadDraft('post:101') === replacement, '模板插入未通过 ReplyComposer 的 onInput 保存草稿');

    const continuation = '（补充）';
    editor.setRangeText(continuation, editor.selectionStart, editor.selectionEnd, 'end');
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    const draftA = prefix + template + continuation + suffix + reference;
    await until(() => loadDraft('post:101') === draftA, '引用草稿的后续输入未保存');

    const previousB = loadDraft('post:202');
    await openPost(202);
    await until(() => composer().value === previousB && !replyBar(),
      () => `切到 B 后回复框状态不符：预期草稿=${JSON.stringify(previousB)}，实际草稿=${JSON.stringify(composer().value)}，引用栏=${replyBar()?.textContent ?? '无'}`);
    const draftB = `帖子 B 的独立草稿 ${runId}`;
    writeDraft(composer(), draftB);
    await until(() => loadDraft('post:202') === draftB, 'B 的草稿未保存');
    await openPost(101);
    await until(() => composer().value === draftA, '返回 A 后未恢复原草稿和引用内容');
    assert(loadDraft('post:202') === draftB, '返回 A 时覆盖了 B 的草稿');
  });

  await test('楼层作者打开资料，按当前 UID 显示好友和备注', async () => {
    await openPost(101);
    const author = element('[data-floor="1"] [data-author-uid="902"]');
    author.click();
    const profile = () => document.querySelector<HTMLElement>('.ns-sheet-layer.is-open [role="dialog"][aria-label="用户主页"]');
    await until(() => profile()?.textContent?.includes('离线回复者')
      && profile()?.querySelector('a[aria-label="在新标签打开原主页"]')?.getAttribute('href') === '/space/902', '作者没有打开 UID 902 的真实资料卡');
    await openHelperCard('#ns-user-mark-current');
    const uid = element<HTMLInputElement>('#ns-user-mark-uid');
    uid.value = '';
    element('#ns-user-mark-current').click();
    assert(uid.value === '902', `使用当前资料得到的 UID 不正确（${uid.value}）`);
    const note = `离线标记 ${crypto.randomUUID().slice(0, 8)}`;
    element<HTMLTextAreaElement>('#ns-user-mark-note').value = note;
    element<HTMLInputElement>('#ns-user-mark-friend').checked = true;
    element('#ns-user-mark-save').click();
    setSidebarOpen(false);

    const marker = 'data-ns-helper-user-label';
    const hasMark = (node: Element) => {
      const label = node.getAttribute(marker);
      return label?.includes(note) && label.includes('好友');
    };
    await until(() => hasMark(author), '楼层作者没有显示好友和备注');
    await until(() => Array.from(profile()?.querySelectorAll(`[${marker}]`) ?? []).some(hasMark), '资料卡没有显示好友和备注');
    const otherAuthor = element('[data-floor="3"] [data-author-uid="901"]');
    assert(!hasMark(otherAuthor), 'UID 902 的标记串到 UID 901');
  });
}

async function runReaderRegressions(test: RunTest) {
  await until(() => exportButton(), '阅读组件未加载');
  if (theme !== 'tg') {
    await test('快捷定位栏随回复框增高，始终位于阅读区内', async () => {
      const scroll = document.querySelector<HTMLElement>('.ns-sheet-scroll')!;
      const editor = document.querySelector<HTMLTextAreaElement>('.ns-composer-textarea')!;
      const previous = editor.value;
      const top = scroll.scrollTop;
      const input = (value: string) => {
        editor.value = value;
        editor.dispatchEvent(new Event('input', { bubbles: true }));
      };
      try {
        scroll.scrollTop = 550;
        await until(() => document.querySelector('.ns-sheet-quickjump'), '快捷定位栏未出现');
        const dock = document.querySelector<HTMLElement>('.ns-composer-dock')!;
        const height = dock.offsetHeight;
        input('多行回复\n'.repeat(8));
        await until(() => dock.offsetHeight > height, '回复框未增高');
        finishAnimations();
        const jump = document.querySelector<HTMLElement>('.ns-sheet-quickjump')!.getBoundingClientRect();
        assert(jump.bottom <= dock.getBoundingClientRect().top && jump.top >= scroll.getBoundingClientRect().top,
          '快捷定位栏遮挡回复框或顶部导航');
      } finally {
        input(previous);
        scroll.scrollTop = top;
      }
    });
  }
  for (const palette of ['light', 'dark']) {
    await test(`${palette} 工具按钮与回复框边界清晰，交互时尺寸稳定`, async () => {
      const root = document.getElementById(rootId)!;
      root.setAttribute('data-theme', palette);
      document.documentElement.setAttribute('data-ns-theme', palette);
      finishAnimations();
      const chip = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.trim() === '只看楼主')!;
      const split = exportButton().closest<HTMLElement>('.ns-split-btn')!;
      const surface = getComputedStyle(root).getPropertyValue('--ns-bg-surface').trim();
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d')!;
      const rgb = (color: string, background: string) => {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = background;
        context.fillRect(0, 0, 1, 1);
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        return Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3);
      };
      const luminance = (channels: number[]) => channels.map(value => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
      const assertEdge = (node: HTMLElement, sides: string[], label: string, underlying = surface) => {
        const style = getComputedStyle(node);
        const background = style.backgroundColor === 'rgba(0, 0, 0, 0)' ? underlying : style.backgroundColor;
        for (const side of sides) {
          const prefix = `border-${side}`;
          assert(parseFloat(style.getPropertyValue(`${prefix}-width`)) >= 1 && style.getPropertyValue(`${prefix}-style`) === 'solid', `${label} ${side} 缺少完整的 1px 边界`);
          const edge = luminance(rgb(style.getPropertyValue(`${prefix}-color`), background));
          const base = luminance(rgb(background, surface));
          const contrast = (Math.max(edge, base) + 0.05) / (Math.min(edge, base) + 0.05);
          assert(contrast >= 1.5, `${label} ${side} 边界对比仅 ${contrast.toFixed(2)}`);
        }
      };
      assertEdge(chip, ['top', 'right', 'bottom', 'left'], '只看楼主');
      assertEdge(split, ['top', 'right', 'bottom', 'left'], 'MD 按钮组');
      assertEdge(exportButton(), ['left'], 'MD 分隔线');
      const input = root.querySelector<HTMLTextAreaElement>('textarea.ns-composer-textarea');
      const box = input?.closest<HTMLElement>('.ns-composer-box');
      if (!input || !box) throw new Error('找不到帖子回复框');
      const draft = input.value;
      const transition = box.style.transition;
      try {
        box.style.transition = 'none';
        input.focus({ preventScroll: true });
        input.value = '离线回复示例';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await until(() => box.querySelector('.ns-composer-toolbar'), '回复工具栏未展开');
        const toolbar = box.querySelector<HTMLElement>('.ns-composer-toolbar')!;
        const sides = ['top', 'right', 'bottom', 'left'];
        assertEdge(box, sides, '聚焦的回复框');
        const focusedBorder = getComputedStyle(box).borderTopColor;
        const boxBefore = box.getBoundingClientRect();
        input.blur();
        assertEdge(box, sides, '回复框');
        assertEdge(toolbar, ['top'], '回复工具栏分隔线', getComputedStyle(box).backgroundColor);
        assert(getComputedStyle(box).borderTopColor !== focusedBorder, '回复框缺少聚焦描边');
        const boxAfter = box.getBoundingClientRect();
        assert(boxBefore.width === boxAfter.width && boxBefore.height === boxAfter.height, '聚焦改变了回复框尺寸');
      } finally {
        input.blur();
        input.value = draft;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        box.style.transition = transition;
      }
      const before = chip.getBoundingClientRect();
      const borderColor = getComputedStyle(chip).borderTopColor;
      chip.click();
      try {
        await until(() => chip.classList.contains('is-active'), '只看楼主未切换选中状态');
        finishAnimations();
        assertEdge(chip, ['top', 'right', 'bottom', 'left'], '选中的只看楼主');
        assert(getComputedStyle(chip).borderTopColor !== borderColor, '选中后边界未区分状态');
        const after = chip.getBoundingClientRect();
        assert(before.width === after.width && before.height === after.height, '选中状态改变了按钮尺寸');
      } finally {
        if (chip.classList.contains('is-active')) chip.click();
        await until(() => !chip.classList.contains('is-active'), '未恢复全部楼层');
        finishAnimations();
      }
    });
    await test(`${palette} 菜单与按钮对齐且不溢出`, async () => {
      document.getElementById(rootId)!.setAttribute('data-theme', palette);
      document.documentElement.setAttribute('data-ns-theme', palette);
      await openMenu();
      const b = exportButton().getBoundingClientRect();
      const menu = document.querySelector<HTMLElement>('.ns-export-popover')!;
      const m = menu.getBoundingClientRect();
      assert(Math.abs(m.right - b.right) <= 1, `水平误差 ${m.right - b.right}px`);
      assert(Math.abs(m.top - b.bottom - 8) <= 1, `垂直间隔 ${m.top - b.bottom}px`);
      assert(m.left >= 0 && m.right <= innerWidth && m.bottom <= innerHeight, '菜单超出可视区域');
      assert(menu.closest(`#${rootId}`), '菜单失去主题根节点及配色上下文');
      closeMenu();
      await until(() => !document.querySelector('.ns-export-popover'), '外部点击未关闭');
    });
  }
  await test('Esc 关闭菜单而不关闭正文', async () => {
    await openMenu();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await until(() => !document.querySelector('.ns-export-popover'), 'Esc 未关闭菜单');
    assert(document.body.textContent?.includes('离线主题回归正文 101'), '菜单关闭时正文丢失');
  });
  await test('窗口改变后关闭过期菜单', async () => {
    await openMenu();
    window.dispatchEvent(new Event('resize'));
    await until(() => !document.querySelector('.ns-export-popover'), 'resize 后仍保留旧坐标菜单');
  });
  await test('A 的迟到收藏响应不覆盖已打开的 B', async () => {
    document.querySelector<HTMLButtonElement>('[aria-label="收藏帖子"]')!.click();
    await until(() => pendingCollections.length === 1, '收藏请求未开始');
    document.querySelector<HTMLButtonElement>('#open-b')!.click();
    await until(() => document.body.textContent?.includes('离线主题回归正文 202'), 'B 未加载');
    pendingCollections.splice(0).forEach(finish => finish());
    await delay(80);
    assert(document.body.textContent?.includes('离线主题回归正文 202'), '迟到响应覆盖了 B');
  });
  await test('通知跳到 #85 后可以加载第 8 页前文', async () => {
    document.querySelector<HTMLButtonElement>('#jump')!.click();
    await until(() => document.querySelector('[data-floor="85"]'), '通知目标楼层未加载');
    const previous = () => Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(button => /加载更早的第 8 页/.test(button.textContent || ''));
    await until(previous, '第 8 页上翻入口缺失');
    previous()!.click();
    await until(() => document.querySelector('[data-floor="75"]'), '上翻没有补齐第 8 页');
  });
  for (const [label, all] of [['保存主帖 + 楼主回复', false], ['保存完整帖含全部评论', true]] as const) {
    await test(`${label} 包含第 30 页且范围正确`, async () => {
      await openMenu();
      const before = downloads.length;
      const choice = Array.from(document.querySelectorAll<HTMLButtonElement>('.ns-export-popover button')).find(button => button.textContent?.includes(label));
      assert(choice, '找不到导出选项');
      choice!.click();
      await until(() => downloads.length > before, '导出没有完成');
      const markdown = await downloads[downloads.length - 1].text();
      assert(markdown.includes('### #300'), '第 30 页楼主回复缺失');
      assert(markdown.includes('### #299') === all, '导出范围未正确筛选楼主 / 全部评论');
      await delay(40);
    });
  }
}

async function runNavSettingsRegressions(test: RunTest) {
  const root = document.getElementById(rootId)!;
  const groups = [
    ['.ns-nav-pin-item', ['top', 'right', 'bottom', 'left']],
    ['.ns-nav-pin-actions', ['left']],
    ['.ns-nav-pool-chip', ['top', 'right', 'bottom', 'left']],
  ] as const;
  const controls = [...root.querySelectorAll<HTMLElement>(groups.map(([selector]) => selector).join(','))];
  const color = document.createElement('canvas').getContext('2d')!;
  const normalizeColor = (value: string) => {
    color.fillStyle = value;
    return color.fillStyle;
  };
  // Read the end of each color change even when the background tab stops painting.
  controls.forEach(control => { control.style.transition = 'none'; });
  try {
    for (const palette of ['light', 'dark']) {
      await test(`${palette} 顶栏版块胶囊和操作分隔线有完整边框`, async () => {
        root.setAttribute('data-theme', palette);
        const borderColor = normalizeColor(getComputedStyle(root).getPropertyValue('--ns-border-control').trim());
        for (const [selector, sides] of groups) {
          const group = controls.filter(control => control.matches(selector));
          assert(group.length > 0, `缺少 ${selector}`);
          for (const control of group) {
            const style = getComputedStyle(control);
            for (const side of sides) {
              assert(style.getPropertyValue(`border-${side}-width`) === '1px' &&
                style.getPropertyValue(`border-${side}-style`) === 'solid' &&
                normalizeColor(style.getPropertyValue(`border-${side}-color`)) === borderColor,
                `${selector} ${side} 应使用主题的 1px 实线边框`);
            }
          }
        }
      });
    }
  } finally {
    controls.forEach(control => { control.style.removeProperty('transition'); });
  }
}

const runButton = document.querySelector<HTMLButtonElement>('#run-regressions')!;
if (navSettingsMode) {
  runButton.textContent = '运行顶栏设置回归';
  for (const id of ['open-a', 'open-b', 'jump', 'finish-collect', 'check-menu']) {
    document.getElementById(id)!.hidden = true;
  }
} else if (helperMode) {
  runButton.textContent = '运行助手集成回归';
  document.querySelector<HTMLButtonElement>('#finish-collect')!.hidden = true;
  const { default: helperUrl } = await import('../../../nodeseek-enhance-helper/nodeseek-enhance-helper.user.js?url');
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = helperUrl;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('本地助手脚本未加载'));
    document.head.appendChild(script);
  });
}
runButton.onclick = async () => {
  runButton.disabled = true;
  fixtureState.results = [];
  const test: RunTest = async (name, run) => {
    try {
      await run();
      fixtureState.results.push({ name, passed: true });
    } catch (error) {
      fixtureState.results.push({ name, passed: false, error: String(error) });
    }
    record({ theme, results: fixtureState.results });
  };
  try {
    const run = navSettingsMode ? runNavSettingsRegressions : helperMode ? runHelperRegressions : runReaderRegressions;
    await run(test);
    const passed = fixtureState.results.filter(result => result.passed).length;
    record({ theme, viewport: innerWidth, passed, failed: fixtureState.results.length - passed, results: fixtureState.results, runtimeErrors: errors });
  } finally {
    document.getElementById(rootId)!.setAttribute('data-theme', mode);
    document.documentElement.setAttribute('data-ns-theme', mode);
    runButton.disabled = false;
  }
};
record(navSettingsMode
  ? 'Apple 顶栏设置已加载；点击「运行顶栏设置回归」检查浅深色边框。'
  : helperMode
    ? `${theme} / ${mode} 已加载；点击「运行助手集成回归」验证模板、草稿和用户标记。`
    : `${theme} / ${mode} 已加载；点击「运行组件回归」验证真实 DOM、菜单、收藏与分页。`);
