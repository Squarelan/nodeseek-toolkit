window.testProfileStats = async ({ test, fixture, until, assert }) => {
    const setup = async (html, respond) => {
        const { page } = await fixture({ profileStatsTest: 'true', visible: 'true' });
        assert(!page.document.hidden, '测试浏览器仍将页面标记为后台，无法验证前台资料请求；未改写浏览器可见性或移除生产保护');
        const root = page.document.createElement('div');
        root.style.cssText = 'display:block;position:relative;margin:16px;padding:8px;background:white;min-height:180px;overflow:auto';
        const requests = [];
        const fallback = page.fetch;
        page.fetch = async (input, options = {}) => {
            const url = new URL(input, page.location.href);
            const uid = /^\/api\/account\/getInfo\/(\d+)$/.exec(url.pathname)?.[1];
            if (!uid) return fallback(input, options);
            requests.push({ uid, sameOrigin: url.origin === page.location.origin, method: options.method || 'GET' });
            return page.Response.json({ success: true, detail: await respond(uid) });
        };
        root.innerHTML = html;
        page.document.body.append(root);
        return { root, page, requests };
    };
    const badges = root => [...root.querySelectorAll('.ns-helper-profile-stats')];

    await test('资料统计：同 UID 的原站、列表、楼层及资料卡共享请求，真实零值保留', async () => {
        const { root, requests } = await setup(`
            <div class="info-author"><a href="/space/201">原站作者</a></div>
            <article class="ns-post-row" data-author-uid="999"><span class="ns-post-author" data-author-uid="201">Apple 作者</span></article>
            <div class="wb-row-author"><span data-author-uid="201">Board 作者</span></div>
            <span class="tg-chat-author" data-author-uid="201">TG 作者</span>
            <div><button class="tg-peer-name" data-author-uid="201">楼层</button></div>
            <div class="ns-sheet-layer is-open"><section role="dialog" aria-label="用户主页"><div class="ns-sheet-header">
            <div class="ns-sheet-header-left"><strong>资料卡</strong></div><a href="/space/201">原主页</a></div></section></div>`,
            async () => ({ member_id: 201, rank: 0, nPost: 0, nComment: 0, created_at: new Date(Date.now() - 3600000).toISOString() }));
        await until(() => badges(root).length === 6, '六处作者信息未全部显示');
        assert(requests.length === 1 && requests[0].uid === '201' && requests[0].sameOrigin && requests[0].method === 'GET', '应仅同源读取 UID 201 一次');
        assert(root.querySelector('.ns-post-author + .ns-helper-profile-stats'), 'Apple 统计未放在作者名旁');
        assert(badges(root).every(b => b.textContent === '站方等级 0 · 注册 0 天 · 活跃分 0'), '标签应显示站方等级和「活跃分」并保留真实零值');
    });

    await test('资料统计：设置开关的悬浮说明使用中文计算口径', async () => {
        const { page } = await fixture({ visible: 'true' });
        const title = page.document.querySelector('#ns-show-profile-stats').title;
        assert(!/\b(?:rank|created_at|nPost|nComment)\b/.test(title), '悬浮说明暴露了接口字段名');
        assert(title.includes('账号注册') && title.includes('每满 24 小时') && title.includes('\n活跃分为发帖数与评论数之和，由助手计算'), '悬浮说明的指标名称或计算口径不准确');
        assert(title.includes('超限等级') && title.includes('主题旁显示的等级标签'), '悬浮说明没有用通用说法解释主题的超限等级');
        assert(!/\bLv\d+\b/.test(title), '悬浮说明不应写死某个具体等级');
    });

    for (const mode of ['light', 'dark']) {
        await test(`资料统计：${mode} 资料卡标题和绿色渐变标签居中，窄宽度可换行`, async () => {
            const { root, page } = await setup(`
                <style>
                    .ns-sheet-header { position: relative; display: flex; justify-content: space-between; align-items: center; box-sizing: border-box; height: 54px; padding: 0 14px; }
                    .ns-sheet-header-left { display: flex; gap: 4px; align-items: center; flex-shrink: 0; }
                    .ns-sheet-header .ns-icon-btn { width: 34px; height: 34px; display: inline-grid; place-items: center; }
                </style>
                <div class="ns-sheet-layer is-open"><section role="dialog" aria-label="用户主页">
                    <div class="ns-sheet-header">
                        <div class="ns-sheet-header-left"><button class="ns-icon-btn" aria-label="关闭">×</button><strong>离线用户</strong></div>
                        <a class="ns-icon-btn" href="/space/501" aria-label="在新标签打开原主页">↗</a>
                    </div>
                </section></div>`, () => ({ member_id: 501, rank: 5, nPost: 300, nComment: 489 }));
            page.document.documentElement.setAttribute('data-ns-theme', mode);
            const controlBorder = mode === 'dark' ? 'rgba(255, 255, 255, 0.28)' : 'rgba(16, 24, 40, 0.24)';
            root.style.setProperty('--ns-border-control', controlBorder);
            await until(() => badges(root).length === 1, '资料卡标签未显示');
            const badge = badges(root)[0];
            assert(badge.title === page.document.querySelector('#ns-show-profile-stats').title, '标签与设置开关的说明不一致');
            const style = page.getComputedStyle(badge);
            assert(style.color === 'rgb(255, 255, 255)' && Number(style.fontWeight) >= 600, '资料指标应显示加粗白字');
            assert(style.borderTopColor === controlBorder && style.borderTopWidth === '1px', '资料标签边框应使用主题控件边框色');
            assert(style.backgroundImage.includes('linear-gradient(115deg') &&
                style.backgroundImage.includes('linear-gradient(135deg, rgb(17, 103, 71), rgb(4, 61, 43))'), '资料指标缺少白色高光或绿色渐变');
            const header = root.querySelector('.ns-sheet-header');
            const name = header.querySelector('strong');
            const close = header.querySelector('button');
            const original = header.querySelector('a');
            for (const width of [520, 260]) {
                header.style.width = `${width}px`;
                if (width === 260) name.textContent = '较长的用户名'.repeat(4);
                const head = header.getBoundingClientRect(), user = name.getBoundingClientRect(), stats = badge.getBoundingClientRect();
                const left = Math.min(user.left, stats.left), right = Math.max(user.right, stats.right);
                assert(Math.abs((left + right - head.left - head.right) / 2) <= 1, `${width}px 时名字与标签未整体居中`);
                assert(left >= close.getBoundingClientRect().right && right <= original.getBoundingClientRect().left, `${width}px 时标题覆盖两侧操作`);
                assert(stats.bottom <= head.bottom && badge.scrollWidth <= badge.clientWidth + 1, `${width}px 时标签内容溢出`);
            }
        });
    }

    await test('资料统计：临时请求失败后自动重试，恢复后显示资料', async () => {
        let calls = 0;
        const { root } = await setup('<span class="ns-author-name" data-author-uid="601">作者</span>', async () => {
            calls++;
            if (calls === 1) throw new Error('临时网络错误');
            return { member_id: 601, rank: 3, nPost: 10, nComment: 20 };
        });
        await until(() => /站方等级 3 · 注册 未知 · 活跃分 30/.test(root.textContent), '首次失败后没有自动重试显示资料');
        assert(calls >= 2, '失败后没有重新请求资料');
    });

    await test('资料统计：持续失败最多重试三次后停止，不会无限请求', async () => {
        let calls = 0;
        const { root } = await setup('<span class="ns-author-name" data-author-uid="603">作者</span>', async () => {
            calls++;
            throw new Error('资料服务不可用');
        });
        const deadline = Date.now() + 20000;
        while (calls < 4 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 200));
        assert(calls >= 4, `首次失败后没有按退避重试，实际请求 ${calls} 次`);
        await new Promise(resolve => setTimeout(resolve, 2000));
        assert(calls === 4, `应在初次请求失败后最多重试三次，实际请求 ${calls} 次`);
        assert(!badges(root).length, '失败后不应展示空资料');
    });

    await test('资料统计：虚拟节点换 UID，迟到的旧响应不会覆盖，缺失字段不算零', async () => {
        let release;
        const { root, requests } = await setup('<span class="ns-author-name" data-author-uid="301">作者</span>',
            uid => uid === '301' ? new Promise(resolve => { release = resolve; }) : { member_id: 302, rank: 4, nPost: 0 });
        await until(() => !!release, '未读取初始 UID');
        const author = root.querySelector('.ns-author-name');
        author.dataset.authorUid = '302';
        await until(() => /站方等级 4.*注册 未知.*活跃分 未知/.test(root.textContent), '新 UID 缺失字段被补零或没有更新');
        release({ member_id: 301, rank: 99, nPost: 2, nComment: 3 });
        await new Promise(resolve => setTimeout(resolve, 80));
        assert(!root.textContent.includes('99') && badges(root).length === 1, '旧 UID 的迟到响应串入新节点');
        delete author.dataset.authorUid;
        await until(() => !badges(root).length, '失去 UID 后仍展示旧资料');
        assert(requests.length === 2, '节点复用引发重复请求');
    });

    await test('资料统计：不可见或无效 UID 不加载，响应身份不符不展示，设置即时生效', async () => {
        const { root, page, requests } = await setup(`<span class="ns-author-name" data-author-uid="401" hidden>隐藏</span>
            <div class="info-author"><a href="https://example.org/space/402">外站</a></div>
            <div class="post-content"><div class="info-author"><a href="/space/403">正文</a></div></div>
            <div class="info-author"><a href="/space/404">作者</a></div>`, uid => ({ member_id: uid === '404' ? 999 : uid, rank: 7, nPost: 1, nComment: 2 }));
        await until(() => requests.some(r => r.uid === '404'), '可见作者未加载');
        const toggle = page.document.querySelector('#ns-show-profile-stats');
        toggle.click();
        root.querySelector('[hidden]').hidden = false;
        await new Promise(resolve => setTimeout(resolve, 100));
        assert(requests.length === 1 && !badges(root).length && page.GM_getValue('ns_settings').showProfileStats === false, '关闭、隐藏或身份校验失效');
        toggle.click();
        await until(() => /活跃分 3/.test(root.textContent), '开启后未恢复资料加载或未按发帖与评论求和');
        assert(!root.querySelector('a[href="/space/404"] + .ns-helper-profile-stats'), '未校验响应 UID');
    });
};
