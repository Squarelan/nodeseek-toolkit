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
    const until = async (predicate, message) => {
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
            if (predicate()) return;
            await sleep(20);
        }
        throw new Error(message);
    };
    const settled = async element => until(() => element.getAnimations().every(animation => animation.playState === 'finished' || animation.playState === 'idle'), '面板动画没有结束');
    const pointer = (page, target, type, x, y, options = {}) => target.dispatchEvent(new page.PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 7, pointerType: 'mouse', isPrimary: true,
        button: 0, buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
        clientX: x, clientY: y, ...options
    }));
    const drag = (page, x, y, options = {}) => {
        const button = page.document.querySelector('.ns-toggle-btn');
        const start = button.getBoundingClientRect();
        pointer(page, button, 'pointerdown', start.left + start.width / 2, start.top + start.height / 2, options);
        pointer(page, page, 'pointermove', x + start.width / 2, y + start.height / 2, options);
        pointer(page, page, 'pointerup', x + start.width / 2, y + start.height / 2, options);
        button.dispatchEvent(new page.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    };
    const inside = (page, element) => {
        const rect = element.getBoundingClientRect();
        assert(rect.left >= 7 && rect.top >= 7 && rect.right <= page.innerWidth - 7 && rect.bottom <= page.innerHeight - 7,
            `控件越过可视边界：${JSON.stringify({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: page.innerWidth, height: page.innerHeight })}`);
    };
    const fixture = async (options = {}) => {
        const session = options.session || crypto.randomUUID();
        const url = new URL('/fixture.html', location.href);
        Object.entries({ theme: 'apple-ui', mode: 'light', visible: 'false', motion: 'off', ...options, session })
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

    await test('拖动入口时展开的面板跟随移动且不误收起', async () => {
        const { page } = await fixture({ visible: 'true' });
        drag(page, 120, 100);
        const button = page.document.querySelector('.ns-toggle-btn');
        const sidebar = page.document.querySelector('.ns-sidebar');
        assert(Math.abs(button.getBoundingClientRect().left - 120) <= 1 && Math.abs(button.getBoundingClientRect().top - 100) <= 1, '入口没有移动到指定位置');
        assert(!hidden(page), '拖动被当成点击，关闭了面板');
        await settled(sidebar);
        assert(Math.abs(sidebar.getBoundingClientRect().left - 120) <= 1, '移到左侧后面板未向右展开');
        inside(page, sidebar);
    });

    await test('收起状态拖动不打开面板，轻点和微小手抖仍可切换', async () => {
        const { page } = await fixture();
        drag(page, 160, 120);
        assert(hidden(page), '拖动入口时错误展开了面板');
        assert(page.GM_getValue('ns_settings').sidebarVisible === false, '拖动改变了开关偏好');
        await sleep(20);
        const button = page.document.querySelector('.ns-toggle-btn');
        const rect = button.getBoundingClientRect();
        pointer(page, button, 'pointerdown', rect.left + 10, rect.top + 10);
        pointer(page, page, 'pointermove', rect.left + 12, rect.top + 12);
        pointer(page, page, 'pointerup', rect.left + 12, rect.top + 12);
        button.dispatchEvent(new page.MouseEvent('click', { bubbles: true, detail: 1 }));
        assert(!hidden(page), '微小移动被误判为拖动，轻点失效');
    });

    await test('入口位置跨加载和三主题保留且不覆盖原有设置', async () => {
        let { page, session } = await fixture();
        drag(page, 140, 110);
        const saved = page.GM_getValue('ns_settings');
        assert(saved.sidebarPosition && Math.abs(saved.sidebarPosition.x - 140) <= 1 && Math.abs(saved.sidebarPosition.y - 110) <= 1, '拖动位置没有保存');
        assert(saved.sidebarScale === 100 && saved.sidebarVisible === false, '保存位置覆盖了其他设置');
        for (const theme of ['modern-board', 'tg', 'none']) {
            ({ page } = await fixture({ theme, session }));
            const rect = page.document.querySelector('.ns-toggle-btn').getBoundingClientRect();
            assert(Math.abs(rect.left - 140) <= 1 && Math.abs(rect.top - 110) <= 1, `${theme} 没有恢复入口位置`);
        }
    });

    await test('四角拖动均限位，面板在底部上方展开且可滚动', async () => {
        const { page } = await fixture({ visible: 'true' });
        const sidebar = page.document.querySelector('.ns-sidebar');
        for (const [x, y] of [[-1000, -1000], [5000, -1000], [5000, 5000], [-1000, 5000]]) {
            drag(page, x, y);
            await settled(sidebar);
            assert(!hidden(page), '边界拖动触发了收起');
            inside(page, page.document.querySelector('.ns-toggle-btn'));
            inside(page, sidebar);
        }
        const button = page.document.querySelector('.ns-toggle-btn').getBoundingClientRect();
        assert(sidebar.getBoundingClientRect().bottom <= button.top - 7, '底部入口的面板覆盖了入口');
        assert(page.getComputedStyle(sidebar).overflowY === 'auto', '限高面板丢失内部滚动');
    });

    await test('150% 缩放后移动仍对齐并保持全部内容在屏幕内', async () => {
        const { page } = await fixture({ visible: 'true' });
        page.document.querySelector('.ns-card.settings .ns-card-header').click();
        for (let i = 0; i < 5; i++) page.document.querySelector('#ns-zoom-up').click();
        assert(page.GM_getValue('ns_settings').sidebarScale === 150, '缩放控制失效');
        drag(page, 120, 90);
        const sidebar = page.document.querySelector('.ns-sidebar');
        await settled(sidebar);
        assert(Math.abs(sidebar.getBoundingClientRect().left - 120) <= 1, '放大后的面板没有跟随入口对齐');
        inside(page, sidebar);
        drag(page, 5000, 5000);
        await settled(sidebar);
        inside(page, sidebar);
    });

    await test('窗口缩小会找回入口并限制面板宽高', async () => {
        const { page } = await fixture({ visible: 'true' });
        const width = page.innerWidth;
        const height = page.innerHeight;
        const button = page.document.querySelector('.ns-toggle-btn');
        button.click();
        button.click();
        drag(page, 5000, 5000);
        try {
            frame.style.width = '360px';
            frame.style.height = '400px';
            await until(() => page.innerWidth === 360 && page.innerHeight === 400, '测试窗口没有缩小');
            await until(() => page.document.querySelector('.ns-toggle-btn').getBoundingClientRect().right <= 353, '缩小后入口仍在屏幕外');
            const sidebar = page.document.querySelector('.ns-sidebar');
            await settled(sidebar);
            inside(page, button);
            inside(page, sidebar);
            assert(sidebar.scrollWidth <= sidebar.clientWidth, '窄屏面板出现横向溢出');
        } finally {
            frame.style.width = '';
            frame.style.height = '';
            await until(() => page.innerWidth === width && page.innerHeight === height, '测试窗口未恢复');
        }
    });

    await test('重置位置只恢复右上角，不重置缩放与卡片偏好', async () => {
        const { page } = await fixture({ visible: 'true' });
        const initial = page.document.querySelector('.ns-toggle-btn').getBoundingClientRect();
        drag(page, 180, 130);
        const settings = page.document.querySelector('.ns-card.settings');
        settings.querySelector('.ns-card-header').click();
        page.document.querySelector('#ns-zoom-down').click();
        const reset = page.document.querySelector('#ns-position-reset');
        assert(reset, '设置缺少重置位置按钮');
        reset.click();
        const rect = page.document.querySelector('.ns-toggle-btn').getBoundingClientRect();
        assert(Math.abs(rect.left - initial.left) <= 1 && Math.abs(rect.top - initial.top) <= 1, '重置后没有返回默认右上角');
        const saved = page.GM_getValue('ns_settings');
        assert(saved.sidebarPosition === null && saved.sidebarScale === 90 && saved.collapsedCards.settings === false, '重置位置影响了其他偏好');
    });

    await test('触屏拖动可移动入口，取消后下一次点击不被吞掉', async () => {
        const { page } = await fixture();
        const button = page.document.querySelector('.ns-toggle-btn');
        const rect = button.getBoundingClientRect();
        const options = { pointerType: 'touch' };
        pointer(page, button, 'pointerdown', rect.left + 10, rect.top + 10, options);
        pointer(page, page, 'pointermove', 210, 160, options);
        pointer(page, page, 'pointercancel', 210, 160, options);
        assert(Math.abs(button.getBoundingClientRect().left - 200) <= 1, '触屏拖动没有移动入口');
        await sleep(20);
        button.click();
        assert(!hidden(page), '取消拖动后遗留状态吞掉了下一次点击');
    });

    await test('预览状态拖动时暂停收起，释放在外部后恢复自动收起', async () => {
        const { page } = await fixture();
        await peek(page);
        const button = page.document.querySelector('.ns-toggle-btn');
        const rect = button.getBoundingClientRect();
        pointer(page, button, 'pointerdown', rect.left + 10, rect.top + 10);
        pointer(page, page, 'pointermove', 160, 120);
        mouse(page.document.querySelector('.ns-sidebar'), 'mouseleave');
        await sleep(480);
        assert(!hidden(page), '拖动中的预览被自动收起');
        pointer(page, page, 'pointerup', -100, -100);
        await sleep(480);
        assert(hidden(page), '释放到外部后自动收起没有恢复');
    });

    await test('面板限高后卡片不压扁，最后一条内容可滚动到达', async () => {
        const { page } = await fixture({ visible: 'true' });
        drag(page, 120, 420);
        const sidebar = page.document.querySelector('.ns-sidebar');
        await settled(sidebar);
        for (const card of sidebar.querySelectorAll('.ns-card:not(.collapsed)')) {
            assert(card.scrollHeight <= card.clientHeight + 1, `${card.dataset.card} 的内容被压缩裁剪`);
        }
        assert(sidebar.scrollHeight > sidebar.clientHeight, '内容超高时没有形成面板内部滚动');
        sidebar.scrollTop = sidebar.scrollHeight;
        const last = sidebar.querySelector('.ns-card.lottery a').getBoundingClientRect();
        const panel = sidebar.getBoundingClientRect();
        assert(last.top >= panel.top - 1 && last.bottom <= panel.bottom + 1 && last.height > 0, '最后一条抽奖内容无法滚动到达');
    });

    await test('第二根手指释放不会中断主指针的拖动', async () => {
        const { page } = await fixture();
        const button = page.document.querySelector('.ns-toggle-btn');
        const rect = button.getBoundingClientRect();
        pointer(page, button, 'pointerdown', rect.left + 10, rect.top + 10);
        pointer(page, page, 'pointermove', 220, 160);
        pointer(page, button, 'lostpointercapture', 220, 160, { pointerId: 8, isPrimary: false });
        pointer(page, page, 'pointermove', 260, 210);
        pointer(page, page, 'pointerup', 260, 210);
        assert(Math.abs(button.getBoundingClientRect().left - 250) <= 1, '其他指针的捕获结束中断了当前拖动');
    });

    await test('没有尺寸观察器时窄屏首次打开也不越界', async () => {
        const width = frame.style.width, height = frame.style.height;
        try {
            frame.style.width = '360px';
            frame.style.height = '600px';
            const { page } = await fixture({ resizeObserver: 'off' });
            page.document.querySelector('.ns-toggle-btn').click();
            const sidebar = page.document.querySelector('.ns-sidebar');
            await settled(sidebar);
            inside(page, sidebar);
        } finally {
            frame.style.width = width;
            frame.style.height = height;
        }
    });

    await test('没有尺寸观察器时窄屏悬浮预览也不越界', async () => {
        const width = frame.style.width, height = frame.style.height;
        try {
            frame.style.width = '360px';
            frame.style.height = '600px';
            const { page } = await fixture({ resizeObserver: 'off' });
            await peek(page);
            const sidebar = page.document.querySelector('.ns-sidebar');
            await settled(sidebar);
            inside(page, sidebar);
        } finally {
            frame.style.width = width;
            frame.style.height = height;
        }
    });

    const passed = results.filter(result => result.passed).length;
    document.querySelector('#status').textContent = `测试完成：${passed}/${results.length} 通过`;
    document.querySelector('#summary').textContent = JSON.stringify({ passed, failed: results.length - passed, results }, null, 2);
    document.querySelector('#run').disabled = false;
});
