window.testPostPreview = async ({ test, fixture, until, assert }) => {
    const button = (root, label) => [...root.querySelectorAll('button')].find(b => b.textContent === label);
    const nativeFloor = (n, html) => `<div class="content-item" id="${n}"><div class="info-author"><a href="/space/7">作者</a></div><article class="post-content">${html}</article></div>`;
    const quote = (post, n) => `<blockquote><p>@作者 <a href="/post-${post}-1#${n}">#${n}</a></p></blockquote>`;
    const nativeRow = id => `<li class="post-list-item"><div class="post-title"><a href="/post-${id}-1.html">标题</a></div></li>`;
    const add = (d, html) => { const host = d.createElement('main'); host.innerHTML = html; d.body.append(host); return host; };
    const response = (page, id, p, html, total = 1) => new page.Response(`<script id="temp-script" type="text/plain">${btoa(JSON.stringify({ postData: { postId: id, postPage: p, postPageCount: total, comments: [] } }))}</script>${html}`);
    for (const theme of ['native', 'apple-ui', 'modern-board', 'tg']) {
        await test(`${theme} 列表可单独预览，阅读页支持折叠、定位`, async () => {
            const { page } = await fixture({ theme });
            const d = page.document;
            const html = {
                native: `<ul class="post-list">${nativeRow(83)}</ul>`,
                'apple-ui': '<article class="ns-post-row" data-post-id="83"><div class="ns-post-meta"></div></article>',
                'modern-board': '<article class="wb-thread-row"><a class="wb-row-title" href="/post-83-1">标题</a><div class="wb-row-foot"></div></article>',
                tg: '<article class="tg-chat-row"><div class="tg-chat-body"><a class="tg-chat-title" href="/post-83-1">标题</a><div class="tg-chat-badges"></div></div></article>'
            }[theme];
            const list = add(d, html);
            let opened = 0, reads = 0;
            list.querySelector('li, article').onclick = () => opened++;
            const baseFetch = page.fetch.bind(page);
            page.fetch = async input => {
                const url = new URL(typeof input === 'string' ? input : input.url, page.location.href);
                if (url.origin !== page.location.origin || !/^\/post-\d+-\d+$/.test(url.pathname)) return baseFetch(input);
                assert(url.href === page.location.origin + '/post-83-1', '不是同源帖子请求');
                reads++; return response(page, 83, 1, nativeFloor(0, '正文 &lt;img src=x&gt;') + nativeFloor(1, '回复一'));
            };
            await until(() => button(list, '预览'), '未找到列表预览入口');
            assert(reads === 0, '未点击即获取帖子');
            button(list, '预览').click();
            await until(() => list.textContent.includes('回复一'), '未展示正文和回复');
            assert(list.textContent.includes('正文 <img src=x>') && !list.querySelector('img') && !opened, '正文被解析为 HTML 或误打开了帖子');
            assert(list.querySelector('.ns-pp-panel a').pathname === '/post-83-1', '打开原帖地址不对');
            button(list, '收起').click();
            assert(!list.querySelector('.ns-pp-panel'), '预览没有收起');
            page.history.replaceState(null, '', '/post-83-1');
            const tg = theme === 'tg';
            const floor = (n, text) => theme === 'native' ? nativeFloor(n, text) : `<div class="${tg ? 'tg-msg-row' : 'ns-comment-item'}" data-floor="${n}"><span data-author-uid="7">作者</span><div class="ns-prose">${text}</div></div>`;
            const floors = floor(1, '父回复') + floor(2, quote(83, 1) + '子回复');
            const reader = add(d, theme === 'native' ? floors : `<section class="${tg ? 'tg-chat-canvas' : 'ns-sheet-panel'}"><header class="${tg ? 'tg-chat-header' : 'ns-sheet-header'}"><a href="/post-83-1">原帖</a></header><div class="${tg ? 'tg-stream-inner' : 'ns-article-wrap'}">${floors}</div></section>`);
            await until(() => button(reader, '树状视图'), '阅读页未安装树状视图');
            button(reader, '树状视图').click();
            const parent = reader.querySelector('[data-pp-floor="1"]');
            assert(parent?.querySelector('[data-pp-floor="2"]'), '未归入引用楼层');
            const branch = parent.querySelector('details');
            assert(branch?.open, '分支未默认展开'); branch.querySelector('summary').click();
            assert(!branch.open, '无法折叠分支'); branch.querySelector('summary').click();
            const source = reader.querySelector(theme === 'native' ? '[id="2"]' : '[data-floor="2"]');
            let located = false; source.scrollIntoView = () => { located = true; };
            button(parent.querySelector('[data-pp-floor="2"]'), '定位').click();
            assert(located && source.getClientRects().length, '没有切回原楼层并定位');
            assert(reads === 1, '查看已渲染阅读页时多发了请求');
        });
    }
    await test('预览跨页归组，保留孤儿，不误认跨帖及正文链接，按页复用', async () => {
        const { page } = await fixture({ theme: 'native' }); const d = page.document;
        const list = add(d, `<ul class="post-list">${nativeRow(91)}</ul>`);
        let reads = 0;
        const baseFetch = page.fetch.bind(page);
        page.fetch = async input => {
            const url = new URL(typeof input === 'string' ? input : input.url, page.location.href);
            if (url.origin !== page.location.origin || !/^\/post-91-\d+$/.test(url.pathname)) return baseFetch(input);
            reads++;
            if (url.pathname.endsWith('-1')) return response(page, 91, 1, nativeFloor(0, '原帖正文') + nativeFloor(1, '真正的父楼'), 2);
            return response(page, 91, 2, nativeFloor(11, quote(91, 1) + '跨页子楼') + nativeFloor(12, quote(91, 6) + '孤儿仍可读') + nativeFloor(13, quote(123, 1) + '跨帖不归组') + nativeFloor(14, '<p>参考 <a href="/post-91-1#1">#1</a></p>'), 2);
        };
        await until(() => button(list, '预览'), '无预览按钮'); button(list, '预览').click();
        await until(() => list.textContent.includes('真正的父楼'), '首屏失败'); button(list, '下一页').click();
        await until(() => list.textContent.includes('跨页子楼'), '翻页失败');
        assert(list.textContent.includes('原帖正文') && !list.textContent.includes('真正的父楼'), '平铺分页未分开主帖与当前页回复');
        button(list, '树状视图').click();
        const parent = list.querySelector('[data-pp-floor="1"]');
        assert(parent?.querySelector('[data-pp-floor="11"]'), '跨页子楼未归组');
        for (const n of [12, 13, 14]) assert(list.querySelector(`[data-pp-floor="${n}"]`) && !parent.querySelector(`[data-pp-floor="${n}"]`), `#${n} 被吞掉或错误归组`);
        button(parent.querySelector('[data-pp-floor="1"]') || parent, '定位').click();
        await until(() => list.textContent.includes('真正的父楼') && !list.textContent.includes('跨页子楼'), '跨页定位未返回原楼所在页');
        assert(reads === 2, '回到已加载页时重复请求');
    });
    await test('快速切帖复用在途请求，过期响应不覆盖当前帖，失败可重试并显示空页', async () => {
        const { page } = await fixture({ theme: 'native' });
        const list = add(page.document, `<ul class="post-list">${nativeRow(31)}${nativeRow(32)}</ul>`);
        let finish, a = 0, b = 0;
        const baseFetch = page.fetch.bind(page);
        page.fetch = async input => {
            const url = new URL(typeof input === 'string' ? input : input.url, page.location.href);
            if (url.origin !== page.location.origin || !/^\/post-(31|32)-\d+$/.test(url.pathname)) return baseFetch(input);
            if (url.pathname.includes('31-1')) { a++; await new Promise(r => { finish = r; }); return response(page, 31, 1, nativeFloor(0, '晚到的旧帖')); }
            if (++b === 1) return new page.Response('', {status: 503});
            return response(page, 32, 1, '');
        };
        const [one, two] = list.querySelectorAll('li');
        await until(() => button(two, '预览'), '缺少预览按钮');
        button(one, '预览').click(); button(two, '预览').click();
        await until(() => button(list, '重试'), '未显示失败状态');
        button(one, '预览').click(); button(two, '预览').click();
        await until(() => list.textContent.includes('暂无回复'), '未显示空页');
        assert(a === 1 && b === 2, '未合并在途请求或未重试');
        finish(); await new Promise(r => setTimeout(r, 30));
        assert(list.querySelectorAll('.ns-pp-panel').length === 1 && !list.textContent.includes('晚到的旧帖'), '旧结果改写了新预览');
        button(list, '收起').click(); button(two, '预览').click();
        await until(() => list.textContent.includes('暂无回复'), '空页不可重新查看'); assert(b === 2, '空页未缓存');
    });
};
