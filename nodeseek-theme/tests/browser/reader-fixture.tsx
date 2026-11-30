import { render } from 'preact';
import { useState } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { DEFAULT_SETTINGS, configureStorageNamespace } from '../../shared/services/storage';
import { seedPostCache } from '../../shared/services/api/post';
import { seedUserBadge } from '../../shared/services/user-badges';
import type { NsCommentItem, NsPostDetail, NsUser } from '../../shared/types/nodeseek';

const params = new URLSearchParams(location.search);
const theme = params.get('theme') || 'apple-ui';
const mode = params.get('mode') === 'dark' ? 'dark' : 'light';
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
const comment = (postId: number, floor: number): NsCommentItem => ({
  commentId: postId * 1000 + floor,
  floorIndex: floor,
  poster: { uid: floor % 3 === 0 ? 901 : 902, name: floor % 3 === 0 ? '离线楼主' : '离线回复者', avatar, profile: '/space/901', roles: [] },
  time: { createdDate: '2026-11-30T00:00:00.000Z', createdDateFormated: '2026-11-30', createdDateRel: '离线示例' },
  markdown: floor === 0 ? `离线主题回归正文 ${postId}。\n\n只运行真实阅读组件，不连接 NodeSeek。` : `第 ${floor} 楼离线示例回复`,
  html: `<p>${floor === 0 ? `离线主题回归正文 ${postId}。` : `第 ${floor} 楼离线示例回复`}</p>`,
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
configureStorageNamespace(`ns_fixture_${theme}`);
for (const id of [101, 202]) seedPostCache(post(id));

// Only the network boundary is substituted. Parsing, caching, state and rendering stay real.
window.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.origin);
  if (url.origin !== location.origin) throw new Error(`External fixture request blocked: ${url.origin}`);
  requests.push(`${init?.method || 'GET'} ${url.pathname}`);
  const match = /^\/post-(\d+)-(\d+)$/.exec(url.pathname);
  if (match) {
    const config = { postData: post(Number(match[1]), Number(match[2])), commmentPerPage: 10 };
    const bytes = new TextEncoder().encode(JSON.stringify(config));
    const encoded = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
    return new Response(`<script id="temp-script" type="text/plain">${encoded}</script>`, { headers: { 'Content-Type': 'text/html' } });
  }
  if (url.pathname === '/api/statistics/collection') {
    record('收藏请求已延迟；切到帖子 B 后点击「返回延迟收藏响应」。');
    return new Promise(resolve => pendingCollections.push(() => resolve(Response.json({ success: true, postCollectionCount: 1 }))));
  }
  if (/^\/api\/account\/getInfo\/\d+$/.test(url.pathname)) {
    return Response.json({ success: true, detail: { ...user, member_id: Number(url.pathname.split('/').pop()), roles: [] } });
  }
  throw new Error(`Unexpected fixture request: ${url.pathname}`);
};

let Reader: any;
if (theme === 'apple-ui') {
  await import('../../themes/apple-ui/src/styles/tokens.css');
  await import('../../themes/apple-ui/src/styles/shell.css');
  ({ PostSheet: Reader } = await import('../../themes/apple-ui/src/components/PostSheet'));
} else if (theme === 'modern-board') {
  await import('../../themes/modern-board/src/styles/tokens.css');
  await import('../../themes/modern-board/src/styles/overlays.css');
  await import('../../themes/modern-board/src/styles/workbench.css');
  ({ PostSheet: Reader } = await import('../../themes/modern-board/src/components/PostSheet'));
} else {
  await import('../../themes/tg/src/styles/tokens.css');
  await import('../../themes/tg/src/styles/overlays.css');
  await import('../../themes/tg/src/styles/tg.css');
  ({ TgChatCanvas: Reader } = await import('../../themes/tg/src/components/TgChatCanvas'));
}
document.documentElement.setAttribute('data-ns-theme', mode);

function Fixture() {
  const [selected, setSelected] = useState({ id: 101, floor: undefined as number | undefined, seq: 1 });
  const [settings, setSettings] = useState({ ...DEFAULT_SETTINGS, theme: mode, postSheetExpanded: true, extendedLevelEnabled: false, autoSplitReportTabs: false });
  const [focused, setFocused] = useState(false);
  const open = (id: number, floor?: number) => setSelected(old => ({ id, floor, seq: old.seq + 1 }));
  document.querySelector<HTMLButtonElement>('#open-a')!.onclick = () => open(101);
  document.querySelector<HTMLButtonElement>('#open-b')!.onclick = () => open(202);
  document.querySelector<HTMLButtonElement>('#jump')!.onclick = () => open(101, 85);
  const noop = () => {};
  const reader = <Reader
    postId={selected.id} targetFloor={selected.floor} openSeq={selected.seq} user={user} settings={settings}
    inline={theme === 'modern-board'} focusMode={focused} wallpaper="pattern" canPrev={false} canNext={false}
    onPrevPost={noop} onNextPost={noop} onClose={noop} onOpenPost={open} onOpenSpace={noop} onSelectCategory={noop}
    onOpenCommunity={noop} onOpenAssets={noop} onOpenInbox={noop} onOpenTransfer={noop} onEditDiscussion={noop}
    onOpenLightbox={noop} onMarkRead={noop} onRecordHistory={noop} onUpdateUser={noop} onBlockUser={noop}
    onToggleExpanded={(expanded: boolean) => setSettings(old => ({ ...old, postSheetExpanded: expanded }))}
    onUpdateSettings={(patch: object) => setSettings(old => ({ ...old, ...patch }))}
    onToggleFocus={() => setFocused(value => !value)} onOpenSettings={noop} onSaveNodeImageKey={noop}
    onToast={(message: string) => record(message)}
  />;
  return <div id={rootId} data-theme={mode}>
    {theme === 'apple-ui' ? reader : <main class={theme === 'tg' ? 'tg-stage-pane' : 'wb-stage-pane'} style={{ marginLeft: focused ? 0 : '420px', minHeight: '100vh' }}>{reader}</main>}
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
const until = async (predicate: () => unknown, message: string) => {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay(20);
  }
  throw new Error(message);
};
const assert = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };
const exportButton = () => document.querySelector<HTMLButtonElement>(exportButtonSelector)!;
const openMenu = async () => {
  if (!document.querySelector('.ns-export-popover')) exportButton().click();
  await until(() => document.querySelector('.ns-export-popover'), '菜单没有展开');
  // Measure only after the existing 180ms entrance animation has settled.
  await delay(240);
};
const closeMenu = () => document.querySelector<HTMLElement>('.ns-popover-backdrop')?.click();
document.querySelector<HTMLButtonElement>('#run-regressions')!.onclick = async event => {
  const control = event.currentTarget as HTMLButtonElement;
  control.disabled = true;
  fixtureState.results = [];
  const test = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
      fixtureState.results.push({ name, passed: true });
    } catch (error) {
      fixtureState.results.push({ name, passed: false, error: String(error) });
    }
    record({ theme, results: fixtureState.results });
  };
  await until(() => exportButton(), '阅读组件未加载');
  for (const palette of ['light', 'dark']) {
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
  document.getElementById(rootId)!.setAttribute('data-theme', mode);
  document.documentElement.setAttribute('data-ns-theme', mode);
  const passed = fixtureState.results.filter(result => result.passed).length;
  record({ theme, viewport: innerWidth, passed, failed: fixtureState.results.length - passed, results: fixtureState.results, runtimeErrors: errors });
  control.disabled = false;
};
record(`${theme} / ${mode} 已加载；点击「运行组件回归」验证真实 DOM、菜单、收藏与分页。`);
