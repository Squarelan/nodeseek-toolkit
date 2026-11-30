document.querySelector('#run').addEventListener('click', async () => {
    document.querySelector('#run').disabled = true;
    document.querySelector('#results').replaceChildren();
    document.querySelector('#summary').textContent = '';
    const frame = document.querySelector('iframe');
    const results = [];
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const assert = (condition, message) => { if (!condition) throw new Error(message); };
    const hidden = page => page.document.querySelector('.ns-sidebar').classList.contains('ns-hidden');
    const mouse = (element, type) => element.dispatchEvent(new MouseEvent(type));
    const fixture = async (options = {}) => {
        const session = options.session || crypto.randomUUID();
        const url = new URL('/fixture.html', location.href);
        Object.entries({ theme: 'apple-ui', mode: 'light', visible: 'false', ...options, session })
            .forEach(([key, value]) => url.searchParams.set(key, value));
        await new Promise(resolve => {
            frame.addEventListener('load', resolve, { once: true });
            frame.src = url;
        });
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
            const page = frame.contentWindow;
            if (page.location.href === url.href && page.document.querySelector('.ns-card.trade .ns-title')) {
                page.focus();
                return { page, session };
            }
            await sleep(20);
        }
        throw new Error('Fixture did not finish loading');
    };
    const peek = async page => {
        const button = page.document.querySelector('.ns-toggle-btn');
        mouse(button, 'mouseenter');
        await sleep(230);
        assert(!hidden(page), '停留在入口后应该展开预览');
        mouse(button, 'mouseleave');
        mouse(page.document.querySelector('.ns-sidebar'), 'mouseenter');
    };
    const test = async (name, run) => {
        document.querySelector('#status').textContent = `测试中：${name}`;
        const row = document.createElement('li');
        document.querySelector('#results').appendChild(row);
        try {
            await run();
            results.push({ name, passed: true });
            row.className = 'pass';
            row.textContent = `PASS ${name}`;
        } catch (error) {
            results.push({ name, passed: false, error: error.message });
            row.className = 'fail';
            row.textContent = `FAIL ${name}：${error.message}`;
        }
    };

    for (const theme of ['apple-ui', 'modern-board', 'tg']) {
        for (const mode of ['light', 'dark']) {
            await test(`${theme} ${mode} 卡片轮廓清晰且不挤宽布局`, async () => {
                const { page } = await fixture({ theme, mode, visible: 'true' });
                const sidebar = page.document.querySelector('.ns-sidebar');
                assert(sidebar.getBoundingClientRect().width === 340, '面板应保持 340px 宽');
                for (const card of sidebar.querySelectorAll('.ns-card')) {
                    const style = page.getComputedStyle(card);
                    assert(style.borderTopStyle === 'solid' && style.borderTopWidth === '1px', '缺少 1px 实线卡片边框');
                    const alpha = Number(style.borderTopColor.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/)?.[1] ?? 1);
                    assert(alpha >= (mode === 'dark' ? 0.2 : 0.15), '卡片边框太淡');
                    assert(card.getBoundingClientRect().width <= sidebar.clientWidth, '卡片边框使宽度溢出');
                }
                assert(sidebar.scrollWidth <= sidebar.clientWidth, '面板出现横向溢出');
            });
        }
    }

    await test('长标题保留原文，由可用宽度决定省略', async () => {
        const { page } = await fixture({ visible: 'true' });
        const title = '出售 VPS CN2 大容量服务器，完整标题应根据面板实际宽度显示，而不是提前按字符截断 <特别版> & 测试';
        for (const kind of ['trade', 'keyword']) {
            page.document.querySelector('.ns-sidebar').style.width = '340px';
            const element = page.document.querySelector(`.ns-card.${kind} .ns-title`);
            assert(element.textContent === title, `${kind} 标题被提前按字符截断`);
            assert(!element.querySelector('*'), '标题被当成 HTML 解析');
            const style = page.getComputedStyle(element);
            assert(style.textOverflow === 'ellipsis', '长标题应由 CSS 省略');
            const width = element.clientWidth;
            const sidebar = page.document.querySelector('.ns-sidebar');
            sidebar.style.width = '420px';
            assert(element.clientWidth > width, '增宽面板后标题没有获得更多可用宽度');
        }
        const lottery = page.document.querySelector('.ns-card.lottery .ns-title');
        assert(lottery.textContent === '免费服务器体验活动，完整活动标题同样需要保留全部文字，根据实际可用空间决定省略位置', `抽奖标题不完整：${lottery.textContent}`);
    });

    await test('设置默认折叠，展开与其他卡片折叠状态跨加载保留', async () => {
        let { page, session } = await fixture({ visible: 'true' });
        const settings = page.document.querySelector('.ns-card.settings');
        assert(settings.classList.contains('collapsed'), '首次使用时设置应默认折叠');
        settings.querySelector('.ns-card-header').click();
        page.document.querySelector('.ns-card.trade .ns-card-header').click();
        ({ page } = await fixture({ session, visible: 'true' }));
        assert(!page.document.querySelector('.ns-card.settings').classList.contains('collapsed'), '设置展开偏好丢失');
        assert(page.document.querySelector('.ns-card.trade').classList.contains('collapsed'), '交易卡片折叠偏好丢失');
        assert(page.GM_getValue('ns_settings').sidebarScale === 100, '保存折叠偏好覆盖了其他设置');
    });

    await test('折叠标题可用键盘操作并同步展开状态', async () => {
        const { page } = await fixture({ visible: 'true' });
        const header = page.document.querySelector('.ns-card.settings .ns-card-header');
        assert(header.tabIndex === 0 && header.getAttribute('role') === 'button', '折叠标题不可通过键盘访问');
        header.focus();
        header.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        assert(header.getAttribute('aria-expanded') === 'true', 'Enter 未展开设置');
        header.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
        assert(header.getAttribute('aria-expanded') === 'false', '空格未折叠设置');
    });

    await test('快速掠过入口不弹出面板', async () => {
        const { page } = await fixture();
        const button = page.document.querySelector('.ns-toggle-btn');
        mouse(button, 'mouseenter');
        assert(hidden(page), '鼠标刚进入就展开，缺少防误触延迟');
        mouse(button, 'mouseleave');
        await sleep(250);
        assert(hidden(page), '离开入口后遗留的计时器仍打开了面板');
    });

    await test('悬浮展开、移入面板与离开自动收起保持有效', async () => {
        const { page } = await fixture();
        await peek(page);
        await sleep(480);
        assert(!hidden(page), '从入口移入面板时被误收起');
        assert(page.GM_getValue('ns_settings').sidebarVisible === false, '临时预览不应保存为固定打开');
        mouse(page.document.querySelector('.ns-sidebar'), 'mouseleave');
        await sleep(480);
        assert(hidden(page), '离开面板后没有自动收起');
    });

    await test('编辑设置时鼠标离开不收起，焦点离开后再收起', async () => {
        const { page } = await fixture();
        await peek(page);
        const sidebar = page.document.querySelector('.ns-sidebar');
        const settings = sidebar.querySelector('.ns-card.settings');
        if (settings.classList.contains('collapsed')) settings.querySelector('.ns-card-header').click();
        const input = page.document.querySelector('#ns-kw-exact');
        input.focus();
        mouse(sidebar, 'mouseleave');
        await sleep(480);
        assert(!hidden(page), '输入框仍在编辑时面板被收起');
        page.document.querySelector('#ns-kw-fuzzy').focus();
        await sleep(480);
        assert(!hidden(page), '面板内部切换输入框时被收起');
        page.document.querySelector('#outside').focus();
        await sleep(480);
        assert(hidden(page), `焦点与鼠标均离开后未收起预览：${JSON.stringify({ active: page.document.activeElement.id, events: page.fixtureEvents })}`);
    });

    await test('点击固定后离开不收起，再次点击关闭且不被旧计时器唤回', async () => {
        const { page } = await fixture();
        await peek(page);
        const button = page.document.querySelector('.ns-toggle-btn');
        button.click();
        mouse(page.document.querySelector('.ns-sidebar'), 'mouseleave');
        await sleep(480);
        assert(!hidden(page), '固定打开后仍被自动收起');
        assert(page.GM_getValue('ns_settings').sidebarVisible === true, '固定状态未保存');
        button.click();
        await sleep(250);
        assert(hidden(page), '主动关闭后被旧计时器重新打开');
        assert(page.GM_getValue('ns_settings').sidebarVisible === false, '关闭状态未保存');
    });

    await test('等待悬浮展开期间的主动关闭会取消延迟', async () => {
        const { page } = await fixture();
        const button = page.document.querySelector('.ns-toggle-btn');
        mouse(button, 'mouseenter');
        button.click();
        assert(!hidden(page), '等待悬浮期间点击未立即打开');
        button.click();
        await sleep(230);
        assert(hidden(page), '关闭后遗留的展开计时器再次唤回面板');
        mouse(button, 'mouseleave');
        mouse(button, 'mouseenter');
        page.document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await sleep(230);
        assert(hidden(page), 'Esc 未取消等待中的悬浮展开');
    });

    await test('编辑中 Esc 和外部点击仍可主动关闭', async () => {
        const { page } = await fixture();
        await peek(page);
        const settings = page.document.querySelector('.ns-card.settings');
        if (settings.classList.contains('collapsed')) settings.querySelector('.ns-card-header').click();
        page.document.querySelector('#ns-kw-exact').focus();
        page.document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        assert(hidden(page), '焦点保护阻止了 Esc 关闭');
        await peek(page);
        page.document.querySelector('#outside').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        assert(hidden(page), '焦点保护阻止了外部点击关闭');
    });

    await test('主题内普通点击仍请求原地导航并收起面板', async () => {
        const { page } = await fixture({ visible: 'true' });
        const link = page.document.querySelector('.ns-card.trade a');
        const modified = new MouseEvent('click', { button: 0, ctrlKey: true, bubbles: true, cancelable: true });
        // 只观察助手的拦截行为，阻止测试页面真的弹出新标签。
        page.document.addEventListener('click', event => event.preventDefault(), { once: true });
        link.dispatchEvent(modified);
        assert(page.fixturePopstates === 0 && !hidden(page), 'Ctrl 点击被助手错误拦截');
        link.click();
        assert(page.location.pathname === '/post-123-1.html', '普通点击没有请求帖子路由');
        assert(page.fixturePopstates === 1 && page.history.state.nsApple === true, '主题导航事件或 state 丢失');
        assert(hidden(page), '打开帖子后面板没有收起');
    });

    const passed = results.filter(result => result.passed).length;
    document.querySelector('#status').textContent = `测试完成：${passed}/${results.length} 通过`;
    document.querySelector('#summary').textContent = JSON.stringify({ passed, failed: results.length - passed, results }, null, 2);
    document.querySelector('#run').disabled = false;
});
