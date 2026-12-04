import { render } from 'preact';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import {
  DEFAULT_SETTINGS,
  clearReadingHistory,
  clearSearchHistory,
  configureStorageNamespace,
  loadReadingHistory,
  loadSearchHistory,
  recordReadingHistory,
  recordSearchHistory,
} from '../../shared/services/storage';
import { useSearchHistory } from '../../shared/hooks/useSearchHistory';
import type { NsCategory, NsPostListItem, NsUser } from '../../shared/types/nodeseek';

const params = new URLSearchParams(location.search);
const roots = { 'apple-ui': 'ns-apple-root', 'modern-board': 'ns-board-root', tg: 'ns-tg-root' };
const theme = params.get('theme') || 'apple-ui';
if (!(theme in roots)) throw Error('Unknown fixture theme');
const mode = params.get('mode') === 'dark' ? 'dark' : 'light';
const rootId = roots[theme as keyof typeof roots];
const status = document.querySelector<HTMLOutputElement>('#search-fixture-status')!;
const requests: string[] = [];
const errors: string[] = [];
const submissions: Array<{ query: string; category: string }> = [];
const regressionResults: Array<{ name: string; passed: boolean; error?: string }> = [];
let regressionRunning = false;
let lastAction: unknown = '就绪；输入但不提交不应产生搜索历史。';
const report = (action?: unknown) => {
  if (action !== undefined) lastAction = action;
  status.textContent = JSON.stringify({ theme, action: lastAction, searchHistory: loadSearchHistory(), readingCount: loadReadingHistory().length, requests, errors, regressionResults }, null, 2);
};
window.addEventListener('error', (event) => { errors.push(event.message); report(); });
window.addEventListener('unhandledrejection', (event) => { errors.push(String(event.reason)); report(); });

// This page never shares storage with installed theme scripts or reader fixtures.
configureStorageNamespace(`ns_search_fixture_${theme}`);
if (loadReadingHistory().length === 0) {
  recordReadingHistory({ postId: 101, title: '离线阅读记录（不是搜索词）', authorUid: 0, authorName: '示例作者', categoryKey: 'tech', categoryName: '技术' });
}
const avatar = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="32" height="32"%3E%3Crect width="32" height="32" fill="%23aad4ee"/%3E%3C/svg%3E';
const categories: NsCategory[] = [{ key: 'tech', cn_text: '技术' }, { key: 'daily', cn_text: '日常' }];
const user: NsUser = { member_id: 900, member_name: '离线测试用户', rank: 1, coin: 100, stardust: 0, roles: [] };
const items: NsPostListItem[] = [{
  postId: 202, title: '离线讨论 · VPS 配置', href: '/post-202-1', authorUid: 0, authorName: '示例作者', authorAvatar: avatar,
  categoryKey: 'tech', categoryName: '技术', commentsCount: 2, views: 20, lastActiveRel: '刚刚',
}];

// Only remote data and callback props are replaced; the search UIs and storage hook are real.
window.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.origin);
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  if (url.origin !== location.origin) throw Error(`External request blocked: ${url.origin}`);
  requests.push(`${method} ${url.pathname}`);
  report();
  if (method !== 'GET') throw Error(`Offline fixture blocks writes: ${method} ${url.pathname}`);
  if (url.pathname.startsWith('/api/account/find/')) {
    return Response.json({ success: true, memberList: [{ member_id: 901, member_name: '离线用户', rank: 1, coin: 0, stardust: 0, nPost: 0, nComment: 0, follows: 0, fans: 0, followed: false }] });
  }
  if (url.pathname === '/api/notification/message/with/901') {
    return Response.json({ success: true, talkTo: { member_id: 901, member_name: '离线用户' }, msgArray: [] });
  }
  if (url.pathname === '/api/notification/message/list') {
    return Response.json({ success: true, msgArray: [{ max_id: 1, sender_id: 901, receiver_id: 900, sender_name: '离线用户', receiver_name: '离线测试用户', content: '只筛选会话，不写关键词。', viewed: 1, created_at: '2026-12-01T12:00:00Z' }] });
  }
  if (/^\/api\/notification\/(reply-to-me|at-me)\/list$/.test(url.pathname)) return Response.json({ success: true, data: [] });
  if (/^\/post-\d+-\d+$/.test(url.pathname)) return new Response('<main></main>', { headers: { 'Content-Type': 'text/html' } });
  throw Error(`Unexpected offline request: ${url.pathname}`);
};
window.open = ((url?: string | URL) => { report({ externalSearch: String(url || '') }); return null; }) as typeof window.open;
document.addEventListener('click', (event) => {
  const anchor = (event.target as Element).closest<HTMLAnchorElement>('a[href]');
  if (anchor && new URL(anchor.href).origin !== location.origin) {
    event.preventDefault();
    report({ externalSearch: anchor.href });
  }
});

let Spotlight: typeof import('../../themes/apple-ui/src/components/Spotlight').Spotlight;
let NewPostModal: typeof import('../../themes/apple-ui/src/components/NewPostModal').NewPostModal;
let CommunityView: typeof import('../../themes/apple-ui/src/components/CommunityView').CommunityView;
let TgList: typeof import('../../themes/tg/src/components/TgChatListPane').TgChatListPane | undefined;
let TgDmCanvas: typeof import('../../themes/tg/src/components/TgDmCanvas').TgDmCanvas | undefined;
if (theme === 'apple-ui') {
  await import('../../themes/apple-ui/src/styles/tokens.css');
  await import('../../themes/apple-ui/src/styles/shell.css');
  ({ Spotlight } = await import('../../themes/apple-ui/src/components/Spotlight'));
  ({ NewPostModal } = await import('../../themes/apple-ui/src/components/NewPostModal'));
  ({ CommunityView } = await import('../../themes/apple-ui/src/components/CommunityView'));
} else if (theme === 'modern-board') {
  await import('../../themes/modern-board/src/styles/tokens.css');
  await import('../../themes/modern-board/src/styles/overlays.css');
  await import('../../themes/modern-board/src/styles/workbench.css');
  ({ Spotlight } = await import('../../themes/modern-board/src/components/Spotlight'));
  ({ NewPostModal } = await import('../../themes/modern-board/src/components/NewPostModal'));
  ({ CommunityView } = await import('../../themes/modern-board/src/components/CommunityView'));
} else {
  await import('../../themes/tg/src/styles/tokens.css');
  await import('../../themes/tg/src/styles/overlays.css');
  await import('../../themes/tg/src/styles/tg.css');
  ({ Spotlight } = await import('../../themes/tg/src/components/Spotlight'));
  ({ NewPostModal } = await import('../../themes/tg/src/components/NewPostModal'));
  ({ CommunityView } = await import('../../themes/tg/src/components/CommunityView'));
  ({ TgDmCanvas } = await import('../../themes/tg/src/components/TgDmCanvas'));
  ({ TgChatListPane: TgList } = await import('../../themes/tg/src/components/TgChatListPane'));
}
document.documentElement.setAttribute('data-ns-theme', mode);

function Fixture() {
  const [open, setOpen] = useState(theme !== 'tg');
  const [preview, setPreview] = useState<'post' | 'community' | 'dm' | null>(null);
  const [inboxMode, setInboxMode] = useState(false);
  const [inboxTab, setInboxTab] = useState<'message' | 'reply' | 'atMe'>('message');
  const [search, setSearch] = useState<{ query: string; category: string } | null>(null);
  const [readingHistory, setReadingHistory] = useState(loadReadingHistory);
  const { searchHistory } = useSearchHistory();
  const noop = () => {};
  const searchPosts = (query: string, category = 'all') => {
    const term = query.trim();
    if (!term) return;
    recordSearchHistory(term);
    submissions.push({ query: term, category });
    setSearch({ query: term, category });
    setInboxMode(false);
    report({ postSearch: term, category });
  };
  useEffect(() => { report(); }, [searchHistory]);
  // The first test may send Escape before the browser paints an already open Spotlight.
  useLayoutEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) setOpen(false);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  document.querySelector<HTMLButtonElement>('#open-search')!.onclick = () => setOpen(true);
  document.querySelector<HTMLButtonElement>('#seed-search')!.onclick = () => {
    for (const term of ['VPS 香港', '内存', '中文 输入法', '包含"引号"与\\符号', '很长的搜索词用于验证截断和删除按钮始终可见'.repeat(4)]) recordSearchHistory(term);
    report('已添加示例搜索词；刷新页面可验证持久化。');
  };
  document.querySelector<HTMLButtonElement>('#reset-search')!.onclick = () => { clearSearchHistory(); report('已清空关键词；最近阅读必须保留。'); };
  document.querySelector<HTMLButtonElement>('#toggle-inbox')!.onclick = () => setInboxMode((value) => !value);
  useLayoutEffect(() => {
    const setSurface = (event: Event) => setPreview((event as CustomEvent<typeof preview>).detail);
    window.addEventListener('fixture-preview', setSurface);
    return () => window.removeEventListener('fixture-preview', setSurface);
  }, []);

  return <div id={rootId} data-theme={mode}>
    <main class="search-fixture-stage">
      {TgList && <TgList width={400} hidden={false} inboxMode={inboxMode} inboxTab={inboxTab} activeDmPeerUid={null} inboxRefreshSeq={0}
        unreadCounts={{ message: 0, atMe: 0, reply: 0, all: 0 }} user={user} activeCategory={search ? 'search' : 'all'} categories={categories}
        searchQuery={search?.query} searchCategory={search?.category} items={items} hotItems={[]} hotSort="composite" hotTimeRange="24h"
        hotCategoryFilter="all" hotSampledCount={0} hotFetchedAt={null} loading={false} loadingMore={false} hasMore={false} error={null}
        sort="replyTime" selectedIndex={-1} activePostId={null} readMap={{}} officialBlockedNames={new Set()}
        settings={{ ...DEFAULT_SETTINGS, extendedLevelEnabled: false }}
        onOpenDrawer={noop} onChangeInboxTab={setInboxTab} onSelectDmPeer={(uid) => report({ dm: uid })} onRefreshUnread={noop}
        onDecrementUnread={noop} onClearChannelUnread={noop} onChangeSort={noop} onChangeSearchCategory={(category) => setSearch((old) => old && ({ ...old, category }))}
        onChangeHotSort={noop} onChangeHotTimeRange={noop} onChangeHotCategory={noop} onRefresh={noop} onLoadMore={noop}
        onSearchPosts={searchPosts} onOpenSpotlight={() => setOpen(true)} onOpenNewPost={noop} onOpenPost={(postId) => report({ post: postId })}
        onOpenSpace={(uid) => report({ member: uid })} onSelectCategory={noop} onUpdateSettings={noop} onOpenSettings={noop} onToast={report}
      />}
      <section class="search-fixture-info">
        <h1>三主题关键词历史离线回归</h1>
        <p>历史词条回填搜索框。确认提交时使用当前 Spotlight 范围并保存关键词。</p>
        <p>TG 顶部框也支持回填历史词条，按 Enter 提交全站搜索。</p>
        <p>删除与清空不应影响最近阅读。刷新后关键词应保留；主题之间互相隔离。</p>
      </section>
    </main>
    {preview === 'post' && <NewPostModal open editData={null} categories={categories} user={user} settings={DEFAULT_SETTINGS}
      onClose={() => setPreview(null)} onSuccess={noop} onSaveNodeImageKey={noop} onToast={report} />}
    {preview === 'community' && <CommunityView view="members" categories={categories} user={user}
      onChangeView={noop} onBackToFeed={() => setPreview(null)} onOpenPost={noop} onOpenSpace={noop}
      onMessageUser={noop} onTransferUser={noop} onOpenAssets={noop} onToast={report} />}
    {preview === 'dm' && TgDmCanvas && <TgDmCanvas peerUid={901} initialPeerName="离线用户" wallpaper="solid"
      user={user} settings={DEFAULT_SETTINGS} onClose={() => setPreview(null)} onCycleWallpaper={noop} onOpenSpace={noop}
      onOpenPost={noop} onOpenLightbox={noop} onRefreshUnread={noop} onDecrementUnread={noop} onMessageSent={noop}
      onSaveNodeImageKey={noop} onToast={report} />}
    <Spotlight open={open} activeCategory="tech" initialSearchCategory={search?.category || 'all'} categories={categories} feedItems={items}
      hotItems={[]} readingHistory={readingHistory} user={null} settings={{ ...DEFAULT_SETTINGS, theme: mode }}
      onClose={() => setOpen(false)} onSearchPosts={searchPosts} onOpenPost={(postId) => report({ post: postId })}
      onSelectCategory={(category) => report({ category })} onOpenCommunity={(view, query) => report({ community: view, query })}
      onOpenSpace={(uid) => report({ member: uid })} onOpenInbox={noop} onOpenNewPost={noop} onOpenAssets={noop} onOpenTransfer={noop}
      onOpenSettings={noop} onChangeTheme={noop} onToggleSetting={noop} onToggleOriginal={noop} onUpdateUser={noop}
      onClearHistory={() => setReadingHistory(clearReadingHistory())} onToast={report}
    />
  </div>;
}
render(<Fixture />, document.querySelector('#app')!);
report();

// Runs native DOM interactions against the mounted production components, not a copied UI.
const runButton = document.querySelector<HTMLButtonElement>('#run-search-regressions')!;
const borderButton = document.querySelector<HTMLButtonElement>('#run-border-regressions')!;
const runRegressions = async (button: HTMLButtonElement) => {
  if (regressionRunning) return;
  regressionRunning = true;
  runButton.disabled = borderButton.disabled = true;
  button.dataset.result = 'running';
  regressionResults.splice(0);
  const savedHistory = loadSearchHistory();
  const savedReading = JSON.stringify(loadReadingHistory());
  const errorCount = errors.length;
  const root = document.getElementById(rootId)!;
  const assert: (condition: unknown, message: string) => asserts condition = (condition, message) => {
    if (!condition) throw Error(message);
  };
  const settle = () => new Promise<void>((resolve) => window.setTimeout(resolve, 100));
  const until = async (predicate: () => unknown, message: string) => {
    const deadline = performance.now() + 4000;
    while (!predicate()) {
      if (performance.now() > deadline) throw Error(message);
      await new Promise((resolve) => window.setTimeout(resolve, 25));
    }
    await settle();
  };
  const element = <T extends HTMLElement = HTMLElement>(selector: string, parent: ParentNode = document): T => {
    const found = parent.querySelector<T>(selector);
    assert(found, `找不到 ${selector}`);
    return found;
  };
  const labelled = (label: string, parent: ParentNode = root) => {
    const found = Array.from(parent.querySelectorAll<HTMLButtonElement>('button[aria-label]'))
      .find((button) => button.getAttribute('aria-label') === label);
    assert(found, `找不到操作「${label}」`);
    return found;
  };
  const spotAction = (key: string) => {
    const found = Array.from(root.querySelectorAll<HTMLElement>('[data-spot-key]')).find((node) => node.dataset.spotKey === key);
    assert(found, `找不到 Spotlight 动作 ${key}`);
    return found;
  };
  const type = async (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
  };
  const key = async (input: HTMLInputElement, value: string, extra: KeyboardEventInit = {}) => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true, ...extra }));
    await settle();
  };
  const closeSpotlight = async () => {
    const input = root.querySelector<HTMLInputElement>('.ns-spotlight-input');
    if (input) await key(input, 'Escape');
    await until(() => !root.querySelector('.ns-modal-layer'), 'Spotlight 没有关闭');
  };
  const openSpotlight = async () => {
    await closeSpotlight();
    element<HTMLButtonElement>('#open-search').click();
    await until(() => root.querySelector('.ns-spotlight-input'), 'Spotlight 没有打开');
    const input = element<HTMLInputElement>('.ns-spotlight-input', root);
    await until(() => input.value === '' && document.activeElement === input, 'Spotlight 未重置或未聚焦');
    return input;
  };
  const scopeTech = async () => {
    const selector = '[title="仅在「技术」版块内搜索"]';
    await until(() => root.querySelector(selector), '未显示技术搜索范围');
    const chip = element<HTMLButtonElement>(selector, root);
    chip.click();
    await until(() => chip.classList.contains('is-active'), '技术搜索范围未选中');
  };
  const seed = async (...terms: string[]) => {
    clearSearchHistory();
    terms.forEach(recordSearchHistory);
    await settle();
  };
  const check = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
      regressionResults.push({ name, passed: true });
    } catch (error) {
      regressionResults.push({ name, passed: false, error: String(error) });
    }
    report({ regression: name });
  };
  const themeColor = (token: string) => {
    const sample = document.createElement('span');
    sample.style.color = `var(${token})`;
    root.append(sample);
    const color = getComputedStyle(sample).color;
    sample.remove();
    return color;
  };
  const assertEdge = (selector: string, side: 'top' | 'bottom' = 'top', token = '--ns-border-control') => {
    const style = getComputedStyle(element(selector, root));
    const border = `border-${side}`;
    assert(style.getPropertyValue(`${border}-width`) === '1px' && style.getPropertyValue(`${border}-style`) === 'solid', `${selector} 缺少 1px 边框`);
    assert(style.getPropertyValue(`${border}-color`) === themeColor(token), `${selector} 没有使用 ${token} 边框色`);
  };
  const checkFocus = async (selector: string, side: 'top' | 'bottom', inputSelector = selector, token = '--ns-accent') => {
    const control = element(selector, root);
    const input = element(inputSelector, root);
    const transition = control.style.transition;
    control.style.transition = 'none';
    input.blur();
    try {
      const { offsetWidth, offsetHeight } = control;
      assertEdge(selector, side);
      input.focus({ preventScroll: true });
      assertEdge(selector, side, token);
      assert(control.offsetWidth === offsetWidth && control.offsetHeight === offsetHeight, `${selector} 聚焦时尺寸发生变化`);
    } finally {
      input.blur();
      control.style.transition = transition;
    }
  };
  const withPreview = async (surface: 'post' | 'community' | 'dm', selector: string, test: () => Promise<void>) => {
    window.dispatchEvent(new CustomEvent('fixture-preview', { detail: surface }));
    try {
      await until(() => root.querySelector(selector), `找不到 ${selector}`);
      await test();
    } finally {
      window.dispatchEvent(new CustomEvent('fixture-preview', { detail: null }));
      await until(() => !root.querySelector(selector), `${selector} 未关闭`);
    }
  };
  try {
    await check('搜索行、范围按钮和 TG 列表控件使用清晰的边框', async () => {
      await closeSpotlight();
      if (theme === 'tg') {
        await checkFocus('.tg-search-pill', 'top', '.tg-search-input', '--tg-accent');
        assertEdge('.tg-sort-seg');
        const toggle = element<HTMLButtonElement>('#toggle-inbox');
        toggle.click();
        try {
          await until(() => root.querySelector('.tg-list-pane[aria-label="消息与私信列表"]'), '未切换到收件箱');
          assertEdge('.tg-search-pill');
        } finally {
          toggle.click();
          await until(() => root.querySelector('.tg-list-pane[aria-label="讨论列表"]'), '未返回讨论列表');
        }
      }
      await openSpotlight();
      try {
        assertEdge('.ns-spotlight-input-row', 'bottom');
        assertEdge('.ns-spotlight-scope-bar', 'bottom');
        assertEdge('.ns-scope-chip:not(.is-active)');
        if (theme === 'tg') assertEdge('.ns-scope-chip.is-active', 'top', '--ns-accent');
      } finally {
        await closeSpotlight();
      }
    });
    await check('发帖标题、正文和阅读限制边框可见，切换预览时分段控件高度稳定', async () => {
      await withPreview('post', '.ns-new-post-title', async () => {
        await checkFocus('.ns-new-post-title', 'bottom');
        await checkFocus('.ns-new-post-editor', 'top');
        assertEdge('select.ns-input');
        assertEdge('.ns-seg-inline');
        const track = element('.ns-seg-inline', root);
        const height = track.offsetHeight;
        const next = element<HTMLButtonElement>('.ns-seg-inline-btn:not(.is-active)', track);
        const transition = next.style.transition;
        next.style.transition = 'none';
        try {
          const inactive = getComputedStyle(next).backgroundColor;
          next.click();
          await until(() => next.classList.contains('is-active'), '预览选项未选中');
          const selected = themeColor(theme === 'tg' ? '--tg-sidebar-bg' : '--ns-bg-seg-thumb');
          const active = getComputedStyle(next).backgroundColor;
          assert(active === selected && active !== inactive, `预览选项填充色不正确（${inactive} → ${active}，预期 ${selected}）`);
          assert(track.offsetHeight === height, '切换预览时分段控件高度发生变化');
        } finally {
          next.style.transition = transition;
        }
      });
    });
    await check('社区分段控件和筛选框使用主题边框', async () => {
      await withPreview('community', '.ns-inline-filter', async () => {
        assertEdge('.ns-seg-inline');
        await checkFocus('.ns-inline-filter', 'top', '.ns-inline-filter input');
      });
    });
    if (theme === 'tg') {
      await check('TG 私信输入框聚焦前后使用对应的主题边框', async () => {
        await withPreview('dm', '.tg-dm-input', () => checkFocus('.tg-dm-input', 'top', '.tg-dm-input', '--tg-accent'));
      });
    }
    if (button === borderButton) return;
    await check('Spotlight 输入、取消与 IME 确认均不保存关键词', async () => {
      await seed();
      const input = await openSpotlight();
      const count = submissions.length;
      await type(input, '  离线未提交中文词  ');
      assert(loadSearchHistory().length === 0, '仅输入就写入了历史');
      await key(input, 'Enter', { isComposing: true });
      await key(input, 'Enter', { keyCode: 229 });
      assert(submissions.length === count && loadSearchHistory().length === 0, 'IME 确认误提交搜索');
      await closeSpotlight();
      assert(loadSearchHistory().length === 0, '取消后产生了历史');
    });
    await check('Spotlight 有即时匹配时，Enter 默认提交当前范围的站内搜索', async () => {
      await seed();
      const input = await openSpotlight();
      await scopeTech();
      await type(input, '  VPS  ');
      const match = spotAction('post:202');
      match.dispatchEvent(new MouseEvent('mouseenter'));
      const count = submissions.length;
      await key(input, 'Enter');
      await until(() => submissions.length === count + 1 && !root.querySelector('.ns-modal-layer'), 'Enter 没有打开站内搜索结果');
      const last = submissions.at(-1)!;
      assert(last.query === 'VPS' && last.category === 'tech', '搜索词或技术范围传递错误');
      assert(JSON.stringify(loadSearchHistory()) === '["VPS"]', '提交没有写入规范化关键词');
    });
    await check('Spotlight 上下键选词后先回填，再按 Enter 按当前范围搜索', async () => {
      await seed('回归甲', 'VPS');
      const input = await openSpotlight();
      await scopeTech();
      assert(root.querySelectorAll('.ns-search-history-row').length === 2, '最近搜索没有显示两个词');
      assert(spotAction('search-history:VPS').classList.contains('is-active'), '首条历史未纳入初始键盘选择');
      await key(input, 'ArrowDown');
      assert(spotAction('search-history:回归甲').classList.contains('is-active'), '下键没有选择第二条历史');
      await key(input, 'ArrowUp');
      assert(spotAction('search-history:VPS').classList.contains('is-active'), '上键没有返回首条历史');
      const count = submissions.length;
      await key(input, 'Enter');
      assert(input.value === 'VPS' && document.activeElement === input && submissions.length === count, '键盘选中历史后应回填并保持焦点');
      assert(spotAction('search:posts').classList.contains('is-active'), '回填后应默认选择站内搜索');
      await type(input, 'VPS 配置');
      assert(submissions.length === count, '编辑回填词时不应提交搜索');
      await key(input, 'Enter');
      assert(submissions.length === count + 1 && submissions.at(-1)?.query === 'VPS 配置' && submissions.at(-1)?.category === 'tech', '确认提交没有使用编辑后的词和当前技术范围');
      assert(!root.querySelector('.ns-modal-layer'), '确认提交后未关闭 Spotlight');
    });
    await check('Spotlight 单删最后一项、清空与特殊字符点击不影响最近阅读', async () => {
      const term = '包含"引号"与\\符号';
      await seed(term);
      const input = await openSpotlight();
      await scopeTech();
      const count = submissions.length;
      spotAction(`search-history:${term}`).click();
      await until(() => input.value === term, '点击后未回填完整词条');
      assert(document.activeElement === input && submissions.length === count, '点击历史应保持输入焦点和当前页面');
      await key(input, 'Enter');
      assert(submissions.at(-1)?.query === term && submissions.at(-1)?.category === 'tech', '确认提交时特殊字符或范围丢失');
      await openSpotlight();
      labelled(`删除搜索词「${term}」`).click();
      await until(() => !root.querySelector('.ns-search-history'), '删除最后一项后残留历史 UI');
      assert(loadSearchHistory().length === 0 && submissions.length === count + 1, '删除最后一项误提交或未删除');
      await seed('回归甲', '回归乙');
      await until(() => root.querySelectorAll('.ns-search-history-row').length === 2, '订阅未更新打开的 Spotlight');
      labelled('清空搜索历史').click();
      await until(() => !root.querySelector('.ns-search-history'), '清空后历史没有消失');
      assert(loadSearchHistory().length === 0, '清空后存储仍含关键词');
      assert(JSON.stringify(loadReadingHistory()) === savedReading, '关键词操作改变了最近阅读');
    });
    await check('Spotlight 用户、Google、命令和阅读动作均不记录帖子词', async () => {
      await seed();
      const count = submissions.length;
      const external: string[] = [];
      let googleHref: string | null = null;
      const realOpen = window.open;
      // Stop external navigation in the offline check; both anchor and window.open variants count.
      const blockExternalNavigation = (event: MouseEvent) => {
        if ((event.target as Element).closest('a[data-spot-key="search:google"]')) event.preventDefault();
      };
      window.open = ((url: string | URL) => { external.push(String(url)); return null; }) as typeof window.open;
      root.addEventListener('click', blockExternalNavigation, true);
      try {
        for (const action of ['search:members', 'search:google']) {
          const input = await openSpotlight();
          await type(input, '离线非帖子搜索');
          const target = spotAction(action);
          if (action === 'search:google') googleHref = target.getAttribute('href');
          target.click();
          await until(() => !root.querySelector('.ns-modal-layer'), `${action} 没有关闭面板`);
        }
      } finally {
        root.removeEventListener('click', blockExternalNavigation, true);
        window.open = realOpen;
      }
      assert(googleHref?.startsWith('https://www.google.com/search') ||
        external.some((url) => url.startsWith('https://www.google.com/search')), '外部搜索没有交给浏览器打开');
      await openSpotlight();
      spotAction('cmd:hot-list').click();
      await until(() => !root.querySelector('.ns-modal-layer'), '快捷命令没有关闭面板');
      await openSpotlight();
      spotAction('hist:101').click();
      await until(() => !root.querySelector('.ns-modal-layer'), '最近阅读没有打开帖子');
      assert(loadSearchHistory().length === 0 && submissions.length === count, '非帖子搜索污染了关键词历史');
    });
    if (theme === 'tg') {
      const topInput = () => element<HTMLInputElement>('.tg-search-input', root);
      const focusTop = async () => {
        await closeSpotlight();
        const input = topInput();
        input.focus();
        input.click();
        await settle();
        return input;
      };
      await check('TG 顶部 focus 显示、输入过滤与 IME 不提交，鼠标选择不被 blur 吞掉', async () => {
        await seed('内存', 'VPS 香港');
        const input = await focusTop();
        await type(input, '');
        assert(root.querySelectorAll('.tg-search-history-term').length === 2, '顶部 focus 未显示历史');
        const before = JSON.stringify(loadSearchHistory());
        const count = submissions.length;
        await type(input, ' VPS ');
        assert(root.querySelectorAll('.tg-search-history-term').length === 1, '顶部没有按输入过滤历史');
        await key(input, 'Enter', { isComposing: true });
        await key(input, 'Enter', { keyCode: 229 });
        assert(JSON.stringify(loadSearchHistory()) === before && submissions.length === count, '输入过滤或 IME 确认误记录');
        const option = labelled('搜索历史词「VPS 香港」');
        const keptFocus = !option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        assert(keptFocus && document.activeElement === input, '鼠标按下没有保留输入焦点');
        option.click();
        await until(() => input.value === 'VPS 香港' && !root.querySelector('.tg-search-history'), '点击后未回填完整词条或关闭下拉');
        assert(document.activeElement === input && submissions.length === count && JSON.stringify(loadSearchHistory()) === before, '点击历史应只回填并保持焦点');
        await key(input, 'Enter');
        assert(submissions.length === count + 1 && submissions.at(-1)?.query === 'VPS 香港' && submissions.at(-1)?.category === 'all', '顶部确认提交没有全站搜索');
      });
      await check('TG 顶部上下键选择历史并 Enter，再与 Spotlight 同步删除清空', async () => {
        await seed('回归甲', '回归乙');
        const input = await focusTop();
        await type(input, '');
        await key(input, 'ArrowDown');
        await key(input, 'ArrowDown');
        await key(input, 'ArrowUp');
        assert(root.querySelector('.tg-search-history-term.is-active')?.textContent?.trim() === '回归乙', '上下键历史索引错误');
        const count = submissions.length;
        await key(input, 'Enter');
        assert(input.value === '回归乙' && submissions.length === count, '顶部键盘选中历史后应先回填');
        await key(input, 'Enter');
        assert(submissions.length === count + 1 && submissions.at(-1)?.query === '回归乙', '顶部键盘未确认提交回填词');
        await openSpotlight();
        labelled('删除搜索词「回归乙」').click();
        await until(() => loadSearchHistory().length === 1, 'Spotlight 删除没有写入存储');
        await focusTop();
        await type(input, '');
        assert(root.querySelectorAll('.tg-search-history-term').length === 1 && root.querySelector('.tg-search-history-term')?.textContent?.trim() === '回归甲', '顶部没有同步 Spotlight 删除');
        labelled('删除搜索词「回归甲」').click();
        await until(() => !root.querySelector('.tg-search-history'), '删除顶部最后一项后下拉仍显示');
        assert(input.getAttribute('aria-expanded') === 'false' && loadSearchHistory().length === 0, '空历史仍标为展开');
        await seed('同步清空');
        await focusTop();
        labelled('清空搜索历史').click();
        await until(() => loadSearchHistory().length === 0 && !root.querySelector('.tg-search-history'), '顶部清空未完成');
        await openSpotlight();
        assert(!root.querySelector('.ns-search-history'), 'Spotlight 没有同步顶部清空');
      });
      await check('TG 空结果全站按钮保存关键词；inbox 不显示历史且 Enter 只筛选', async () => {
        await seed('仅供验证历史');
        const input = await focusTop();
        await type(input, '离线空结果词');
        const count = submissions.length;
        const searchButton = Array.from(root.querySelectorAll<HTMLButtonElement>('.tg-empty-btns button')).find((button) => button.textContent?.includes('全站搜索'));
        assert(searchButton, '空结果没有全站搜索入口');
        searchButton.click();
        await until(() => submissions.length === count + 1, '空结果按钮没有提交搜索');
        assert(loadSearchHistory()[0] === '离线空结果词', '空结果搜索词未保存');
        element<HTMLButtonElement>('#toggle-inbox').click();
        await until(() => root.querySelector('.tg-list-pane')?.getAttribute('aria-label') === '消息与私信列表', '未切换到 inbox');
        input.blur();
        input.focus();
        input.click();
        await type(input, '只筛选会话');
        const historyBefore = JSON.stringify(loadSearchHistory());
        const submissionsBefore = submissions.length;
        await key(input, 'ArrowDown');
        await key(input, 'Enter');
        assert(!root.querySelector('.tg-search-history'), 'inbox 错误显示帖子搜索历史');
        assert(JSON.stringify(loadSearchHistory()) === historyBefore && submissions.length === submissionsBefore, 'inbox Enter 误提交帖子搜索');
        element<HTMLButtonElement>('#toggle-inbox').click();
        await until(() => root.querySelector('.tg-list-pane')?.getAttribute('aria-label') === '讨论列表', '无法返回讨论');
        await type(input, '');
      });
    }
  } catch (error) {
    regressionResults.push({ name: '回归运行器', passed: false, error: String(error) });
  } finally {
    await check('测试结束最近阅读不变且没有浏览器运行异常', async () => {
      assert(JSON.stringify(loadReadingHistory()) === savedReading, '最近阅读意外改变');
      assert(errors.length === errorCount, `浏览器异常：${errors.slice(errorCount).join('; ')}`);
    });
    if (button === runButton) {
      clearSearchHistory();
      [...savedHistory].reverse().forEach(recordSearchHistory);
      await settle();
    }
    regressionRunning = false;
    runButton.disabled = borderButton.disabled = false;
    const passed = regressionResults.filter((result) => result.passed).length;
    const result = passed === regressionResults.length ? 'pass' : 'fail';
    button.dataset.result = result;
    status.dataset.regressionResult = result;
    report({ regressions: `${passed}/${regressionResults.length}`, result, restoredFixtureKeywords: true });
  }
};
runButton.onclick = () => void runRegressions(runButton);
borderButton.onclick = () => void runRegressions(borderButton);
