import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import ts from 'typescript';

// Run the production collector, without importing browser-only parsing/cache code.
// Only fetchPostPage is replaced: pagination, scheduling, merging and progress stay real.
const sourcePath = new URL('../shared/services/api/post.ts', import.meta.url);
const source = ts.createSourceFile(
  sourcePath.pathname,
  readFileSync(sourcePath, 'utf8'),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TS
);
const declaration = source.statements.find(
  (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'fetchAllPostComments'
);
assert.ok(declaration, 'The production fetchAllPostComments declaration must exist');
const { outputText } = ts.transpileModule(declaration.getText(source), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});
const instantiateCollector = new Function(
  'fetchPostPage',
  'exports',
  `${outputText}\nreturn exports.fetchAllPostComments;`
);
const createCollector = (fetchPostPage) => instantiateCollector(fetchPostPage, {});

function comment(floorIndex, overrides = {}) {
  return {
    commentId: 1000 + floorIndex,
    floorIndex,
    poster: {
      name: floorIndex === 0 ? 'Original poster' : `Member ${floorIndex}`,
      uid: floorIndex === 0 ? 7 : 100 + floorIndex,
      avatar: '/avatar.png',
      profile: '/space/7',
      isOp: floorIndex === 0,
    },
    time: {
      createdDate: '2026-11-30T00:00:00.000Z',
      createdDateFormated: '2026-11-30 00:00:00',
      createdDateRel: '刚刚',
    },
    markdown: `Comment on floor ${floorIndex}`,
    html: `<p>Comment on floor ${floorIndex}</p>`,
    liked: false,
    disliked: false,
    upvoted: false,
    likeCount: 0,
    dislikeCount: 0,
    upvoteCount: 0,
    ...overrides,
  };
}

function postPage(page, pageCount, comments = [comment(page - 1)]) {
  return {
    postId: 42,
    title: 'Export pagination regression',
    category: 'tech',
    categoryWord: '技术',
    categoryLink: '/categories/tech',
    postPage: page,
    postPageCount: pageCount,
    commentsPerPage: 10,
    rank: 0,
    views: 100,
    collectionCount: 0,
    collected: false,
    op: { uid: 7, name: 'Original poster' },
    locked: 0,
    award: 0,
    comments,
    hasVote: false,
    voteIds: [],
  };
}

const floors = (comments) => comments.map((entry) => entry.floorIndex);

test('default collection includes all 30 pages instead of silently stopping at 20 or 25', async () => {
  const requested = [];
  const collect = createCollector(async (postId, page, force) => {
    assert.equal(postId, 42);
    assert.equal(force, false);
    requested.push(page);
    return postPage(page, 30);
  });
  const initial = postPage(1, 30);

  const result = await collect(initial, initial.comments, [1]);

  assert.deepEqual(floors(result), [
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
    10, 11, 12, 13, 14, 15, 16, 17, 18, 19,
    20, 21, 22, 23, 24, 25, 26, 27, 28, 29,
  ]);
  assert.deepEqual(requested.sort((a, b) => a - b), [
    2, 3, 4, 5, 6, 7, 8, 9, 10,
    11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
    21, 22, 23, 24, 25, 26, 27, 28, 29, 30,
  ]);
});

test('an explicit maxPages rejects before fetching when it would omit a missing page', async () => {
  const requested = [];
  const collect = createCollector(async (_postId, page) => {
    requested.push(page);
    return postPage(page, 30);
  });
  const initial = postPage(1, 30);

  await assert.rejects(
    collect(initial, initial.comments, [1], { maxPages: 25 }),
    (error) => {
      assert.match(error.message, /25/);
      assert.match(error.message, /30/);
      return true;
    }
  );
  assert.deepEqual(requested, [], 'A known-incomplete export must fail before issuing requests');
});

test('maxPages remains compatible when every page beyond the ceiling is already loaded', async () => {
  const requested = [];
  const collect = createCollector(async (_postId, page) => {
    requested.push(page);
    return postPage(page, 4);
  });

  const result = await collect(postPage(4, 4), [comment(3), comment(1)], [4, 2], { maxPages: 3 });

  assert.deepEqual(floors(result), [0, 1, 2, 3]);
  assert.deepEqual(requested.sort((a, b) => a - b), [1, 3]);
});

test('already-complete input is deduplicated and sorted without requests or progress callbacks', async () => {
  const collect = createCollector(async () => {
    assert.fail('Already-loaded pages must not be fetched again');
  });
  const existing = [comment(2), comment(0), comment(2), comment(1)];
  const before = structuredClone(existing);
  const progress = [];

  const result = await collect(postPage(3, 3), existing, [3, 1, 2], {
    maxPages: 1,
    onProgress: (done, total) => progress.push([done, total]),
  });

  assert.deepEqual(floors(result), [0, 1, 2]);
  assert.deepEqual(existing, before, 'Collection must not reorder or mutate caller-owned input');
  assert.deepEqual(progress, []);
});

test('duplicate comments across fetched pages keep the existing copy and return floor order', async () => {
  const existing = [comment(3), comment(2, { markdown: 'Locally loaded copy' }), comment(2, { markdown: 'Locally loaded copy' })];
  const before = structuredClone(existing);
  const collect = createCollector(async (_postId, page) => {
    if (page === 1) return postPage(1, 3, [comment(2, { markdown: 'Pinned duplicate' }), comment(0)]);
    assert.equal(page, 3);
    return postPage(3, 3, [comment(4), comment(3)]);
  });

  const result = await collect(postPage(2, 3), existing, [2]);

  assert.deepEqual(floors(result), [0, 2, 3, 4]);
  assert.equal(result.find((entry) => entry.commentId === 1002)?.markdown, 'Locally loaded copy');
  assert.deepEqual(existing, before);
});

test('non-contiguous and repeated loadedPages skip only those exact pages', async () => {
  const requested = [];
  const collect = createCollector(async (_postId, page) => {
    requested.push(page);
    return postPage(page, 6);
  });
  const loaded = [4, 2, 4];

  const result = await collect(postPage(4, 6), [comment(3), comment(1)], loaded);

  assert.deepEqual(floors(result), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(requested.sort((a, b) => a - b), [1, 3, 5, 6]);
  assert.deepEqual(loaded, [4, 2, 4]);
});

test('a page failure rejects with the original error instead of returning partial comments', async () => {
  const failure = new Error('Page 3 unavailable');
  const collect = createCollector(async (_postId, page) => {
    if (page === 3) throw failure;
    return postPage(page, 4);
  });
  const initial = postPage(1, 4);

  await assert.rejects(collect(initial, initial.comments, [1]), (error) => error === failure);
});

test('the collector stops scheduling queued pages after a fetch fails', async () => {
  const failure = new Error('Page 2 unavailable');
  const requested = [];
  const progress = [];
  const collect = createCollector(async (_postId, page) => {
    requested.push(page);
    if (page === 2) throw failure;
    await setImmediate();
    return postPage(page, 6);
  });
  const initial = postPage(1, 6);

  await assert.rejects(
    collect(initial, initial.comments, [1], {
      onProgress: (done, total) => progress.push([done, total]),
    }),
    (error) => error === failure
  );
  await setImmediate(); // Let the already-active requests finish, without starting more work.

  assert.deepEqual(requested, [2, 3, 4]);
  assert.deepEqual(progress, [[0, 5], [1, 5], [2, 5], [3, 5]]);
});

test('at most three page requests are active while still collecting every page', async () => {
  let active = 0;
  let peak = 0;
  const collect = createCollector(async (_postId, page) => {
    active++;
    peak = Math.max(peak, active);
    try {
      await setImmediate();
      return postPage(page, 12);
    } finally {
      active--;
    }
  });
  const initial = postPage(1, 12);

  const result = await collect(initial, initial.comments, [1]);

  assert.deepEqual(floors(result), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.ok(peak <= 3, `Expected at most 3 active requests, observed ${peak}`);
  assert.equal(active, 0);
});

test('progress counts only missing pages and ends at the actual 30-page completion', async () => {
  const progress = [];
  const collect = createCollector(async (_postId, page) => {
    await setImmediate();
    return postPage(page, 30);
  });

  const result = await collect(postPage(30, 30), [comment(29), comment(0)], [30, 1], {
    onProgress: (done, total) => progress.push([done, total]),
  });

  assert.equal(result.length, 30);
  assert.deepEqual(progress[0], [0, 28]);
  assert.deepEqual(progress.at(-1), [28, 28]);
  assert.deepEqual(progress.map(([done]) => done), [
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
    10, 11, 12, 13, 14, 15, 16, 17, 18, 19,
    20, 21, 22, 23, 24, 25, 26, 27, 28,
  ]);
  assert.ok(progress.every(([, total]) => total === 28));
});

for (const [change, responseCounts] of [
  ['increases', { 2: 5, 3: 5 }],
  // An already-active page 3 can still carry the old count while page 2 reports a decrease.
  ['decreases', { 2: 2, 3: 3 }],
]) {
  test(`collection rejects when the post page count ${change} instead of returning a partial snapshot`, async () => {
    const collect = createCollector(async (_postId, page) => postPage(page, responseCounts[page]));
    const initial = postPage(1, 3);

    await assert.rejects(collect(initial, initial.comments, [1]), {
      message: '帖子页数已变化，请刷新后重试',
    });
  });
}

for (const [change, responsePageCount] of [['increases', 7], ['decreases', 5]]) {
  test(`the collector stops scheduling queued pages when the post page count ${change}`, async () => {
    const requested = [];
    const progress = [];
    const collect = createCollector(async (_postId, page) => {
      requested.push(page);
      if (page === 2) return postPage(2, responsePageCount);
      await setImmediate();
      return postPage(page, 6);
    });
    const initial = postPage(1, 6);

    await assert.rejects(
      collect(initial, initial.comments, [1], {
        onProgress: (done, total) => progress.push([done, total]),
      }),
      { message: '帖子页数已变化，请刷新后重试' }
    );
    await setImmediate(); // Drain the two already-active requests, not the queued pages.

    assert.deepEqual(requested, [2, 3, 4]);
    assert.deepEqual(progress, [[0, 5], [1, 5], [2, 5], [3, 5]]);
  });
}

for (const [field, wrongValue] of [['postId', 99], ['postPage', 1]]) {
  test(`a fetched page with a mismatched ${field} rejects instead of claiming completeness`, async () => {
    const collect = createCollector(async () => ({ ...postPage(2, 2), [field]: wrongValue }));
    const initial = postPage(1, 2);

    await assert.rejects(collect(initial, initial.comments, [1]), /帖子|页面|页码|post|page/i);
  });

  test(`a mismatched ${field} takes priority over a changed post page count`, async () => {
    const collect = createCollector(async () => ({ ...postPage(2, 5), [field]: wrongValue }));
    const initial = postPage(1, 2);

    await assert.rejects(collect(initial, initial.comments, [1]), (error) => {
      assert.match(error.message, /请求帖子 42 第 2 页，却收到帖子/);
      assert.doesNotMatch(error.message, /帖子页数已变化/);
      return true;
    });
  });
}
