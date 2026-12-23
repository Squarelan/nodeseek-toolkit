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
        const url = new URL('/categories/helper-fixture', location.href);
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
        const page = frame.contentWindow;
        throw new Error(`Fixture did not finish loading: ${JSON.stringify({
            expected: url.href,
            actual: page.location.href,
            trade: page.document.querySelector('.ns-card.trade')?.textContent.trim() || null,
            errors: page.fixtureErrors || [],
        })}`);
    };
    const peek = async page => {
        const button = page.document.querySelector('.ns-toggle-btn');
        mouse(button, 'mouseenter');
        await sleep(230);
        assert(!hidden(page), '停留在入口后应该展开预览');
        mouse(button, 'mouseleave');
        mouse(page.document.querySelector('.ns-sidebar'), 'mouseenter');
    };
    const group = document.querySelector('#suite').value;
    let activeGroup = 'panel';
    const test = async (name, run) => {
        if (group && group !== activeGroup) return;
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

    for (const theme of ['apple-ui', 'modern-board', 'tg']) for (const themeCss of ['before', 'after']) {
        await test(`${theme} 真实主题 CSS ${themeCss}：助手按钮保持紧凑且不污染主题`, async () => {
            const { page } = await fixture({ theme, themeCss, visible: 'true' });
            await until(() => page.document.documentElement.dataset.themeCssReady === 'true', '真实主题 CSS 未加载');
            const controls = [...page.document.querySelectorAll('.ns-card.autopage button')];
            const expectedRadius = { 'apple-ui': '9999px', 'modern-board': '6px', tg: '8px' }[theme];
            for (const element of controls) {
                element.style.display = 'inline-flex';
                const css = page.getComputedStyle(element);
                assert(element.getBoundingClientRect().height === 28, `${element.textContent} 高度被主题覆盖：${element.getBoundingClientRect().height}`);
                assert(css.fontSize === '11px' && css.lineHeight === '16px' && css.whiteSpace === 'nowrap', `${element.textContent} 字体、行高或换行规则错误`);
                assert(css.boxShadow === 'none', `${element.textContent} 不应带亚像素虚边阴影：${css.boxShadow}`);
                assert(css.borderTopLeftRadius === expectedRadius, `${element.textContent} 圆角未与 ${theme} 对齐：${css.borderTopLeftRadius}`);
                assert(element.type === 'button', '助手按钮不能是隐式表单提交按钮');
            }
            const nextStyle = page.getComputedStyle(page.document.querySelector('.ns-btn.next'));
            if (theme === 'modern-board') {
                assert(nextStyle.borderTopStyle === 'solid' && nextStyle.borderTopWidth === '1px' && nextStyle.borderTopColor !== 'rgba(0, 0, 0, 0)', 'modern-board 次按钮缺少 1px 实线边框');
            } else {
                assert(nextStyle.borderTopColor === 'rgba(0, 0, 0, 0)', `${theme} 次按钮不应带外框线：${nextStyle.borderTopColor}`);
            }
            assert(page.getComputedStyle(page.document.querySelector('#ns-backup-confirm')).cursor === 'not-allowed', '禁用按钮仍显示可点击光标');
            const probe = page.document.createElement('button');
            probe.className = 'ns-btn ns-btn-secondary'; probe.textContent = '主题按钮'; page.document.body.append(probe);
            const css = page.getComputedStyle(probe);
            assert(css.fontSize === '13px' && css.paddingTop === '0px', `助手污染主题按钮：${css.fontSize}/${css.paddingTop}`);
            assert([...page.document.querySelectorAll('.ns-sidebar button')].every(button => button.type === 'button'), '存在未声明 type 的面板按钮');
        });
    }

    await test('自动翻页在主题列表复用下页控件，在末页与帖子页禁用', async () => {
        const { page } = await fixture({ theme: 'apple-ui', visible: 'true' });
        const host = page.document.createElement('div'); host.id = 'ns-apple-root';
        host.innerHTML = '<div class="ns-load-more"><button type="button">加载下一页</button></div>';
        page.document.body.append(host);
        let clicked = 0;
        host.querySelector('button').onclick = () => clicked++;
        const start = page.document.querySelector('.ns-btn.start'), next = page.document.querySelector('.ns-btn.next');
        await until(() => !next.disabled, '列表下页入口未启用');
        next.click();
        assert(clicked === 1 && page.location.pathname === '/categories/helper-fixture', '没有复用主题加载控件');
        start.click();
        assert(page.document.querySelector('.ns-timer').textContent === '60s', '启动后未显示倒计时');
        host.querySelector('.ns-load-more').textContent = '已到达底部';
        await until(() => next.disabled && start.disabled && page.document.querySelector('.ns-timer').textContent === '停止', '末页没有停止并禁用入口');
        host.remove();
        page.history.replaceState(null, '', '/post-123-1.html');
        page.dispatchEvent(new page.PopStateEvent('popstate'));
        await until(() => next.disabled && next.title.includes('列表'), '帖子页仍允许错误翻页');
    });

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
        let resizeObserved = false;
        page.addEventListener('resize', () => { resizeObserved = true; }, { once: true });
        try {
            frame.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            frame.style.width = '360px';
            frame.style.height = '400px';
            await until(() => page.innerWidth === 360 && page.innerHeight === 400, '测试窗口没有缩小');
            try {
                await until(() => button.getBoundingClientRect().right <= 353, '缩小后入口仍在屏幕外');
            } catch (error) {
                throw new Error(`${error.message}（视口 ${page.innerWidth}×${page.innerHeight}，文档宽 ${page.document.documentElement.clientWidth}，resize 事件 ${resizeObserved}，按钮 left ${button.style.left}、right ${button.getBoundingClientRect().right}）`);
            }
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

    await test('双入口迁移旧坐标，缩放、尺寸变化和相撞时保留首选位置', async () => {
        const first = await fixture();
        first.page.GM_setValue('ns_settings', { sidebarPosition: { x: 245, y: 120 }, sidebarVisible: false });
        first.page.GM_setValue('ledger_ns_81', { initialSyncDone: true, floatBallEnabled: true, floatPos: { right: 108, bottom: 126 } });
        const { page } = await fixture({ session: first.session });
        const doc = page.document;
        page.__config__ = { user: { member_id: 81 } };
        doc.querySelector('[data-open]').click();
        doc.querySelector('dialog[open]').close();
        const btn = doc.querySelector('.ns-toggle-btn'), ball = doc.querySelector('#ns-signin-float-ball');
        const saved = page.GM_getValue('ns_settings').sidebarPosition;
        const old = page.GM_getValue('ledger_ns_81').floatPos;
        assert(Math.abs(btn.offsetLeft - 245) <= 1 && Number.isFinite(saved.rx), '助手旧坐标迁移失败');
        assert(Math.abs(page.innerWidth - ball.offsetLeft - ball.offsetWidth - 108) <= 1 && Number.isFinite(old.ry), '鸡腿旧坐标迁移失败');
        const moveBall = (x, y) => {
            pointer(page, ball, 'pointerdown', ball.offsetLeft + 10, ball.offsetTop + 10);
            pointer(page, ball, 'pointermove', x + 10, y + 10);
            pointer(page, ball, 'pointerup', x + 10, y + 10);
        };
        moveBall(480, 420);
        const pref = page.GM_getValue('ledger_ns_81').floatPos;
        const width = page.innerWidth, height = page.innerHeight;
        const sameRatio = (el, pos) => Math.abs(el.offsetLeft - (8 + pos.rx * (doc.documentElement.clientWidth - 16 - el.offsetWidth))) <= 1;
        try {
            frame.style.width = '480px';
            frame.style.height = '510px';
            await until(() => page.innerWidth === 480 && sameRatio(btn, saved) && sameRatio(ball, pref), '缩小后未维持相对位置');
            inside(page, btn);
            inside(page, ball);
            ball.style.width = '94px';
            await until(() => sameRatio(ball, pref), '鸡腿图标改变宽度未重新计算');
            ball.style.width = '';
        } finally {
            frame.style.width = '';
            frame.style.height = '';
            await until(() => page.innerWidth === width && page.innerHeight === height, '窗口未还原');
        }
        await until(() => Math.abs(ball.offsetLeft - 480) <= 1 && Math.abs(ball.offsetTop - 420) <= 1, '放大后原位置丢失');
        const separate = () => ball.offsetLeft >= btn.offsetLeft + btn.offsetWidth + 7 ||
            btn.offsetLeft >= ball.offsetLeft + ball.offsetWidth + 7 ||
            ball.offsetTop >= btn.offsetTop + btn.offsetHeight + 7 ||
            btn.offsetTop >= ball.offsetTop + ball.offsetHeight + 7;
        drag(page, 480, 420);
        assert(separate(), '助手移向鸡腿时重叠');
        drag(page, 200, 100);
        assert(Math.abs(ball.offsetLeft - 480) <= 1 && Math.abs(ball.offsetTop - 420) <= 1, '避让覆盖首选位置');
        moveBall(200, 100);
        assert(separate(), '鸡腿移向助手时重叠');
        moveBall(9999, 9999);
        inside(page, ball);
        inside(page, ball.querySelector('.ns-ss-fab-badge'));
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

    await test('窄屏保留展开偏好时第一次点击即可显示面板', async () => {
        const width = frame.style.width;
        try {
            frame.style.width = '390px';
            const { page } = await fixture({ visible: 'true' });
            const sidebar = page.document.querySelector('.ns-sidebar');
            assert(page.getComputedStyle(sidebar).display === 'none', '窄屏应默认收起面板');
            page.document.querySelector('.ns-toggle-btn').click();
            assert(!hidden(page) && page.getComputedStyle(sidebar).display !== 'none', '第一次点击仍未打开面板');
            inside(page, sidebar);
        } finally {
            frame.style.width = width;
        }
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

    const replyControls = page => {
        const get = id => page.document.getElementById(`ns-reply-template-${id}`);
        const select = get('select');
        assert(select, '助手缺少常用回复管理入口');
        return { select, name: get('name'), text: get('text'), save: get('save'), remove: get('delete') };
    };
    const addTemplate = (page, name, text) => {
        const controls = replyControls(page);
        controls.select.value = '';
        controls.select.dispatchEvent(new page.Event('change'));
        controls.name.value = name;
        controls.text.value = text;
        controls.save.click();
        return controls;
    };
    const focusReply = async (page, editor) => {
        editor.focus();
        const menu = page.document.querySelector('.ns-helper-reply-menu');
        assert(menu, '回复框缺少常用回复菜单');
        await until(() => !menu.hidden, '聚焦回复框后没有显示菜单');
        menu.querySelector('summary').click();
        return menu.querySelector('button');
    };

    await test('回复模板可以新增、修改、刷新恢复与删除', async () => {
        const { page, session } = await fixture({ visible: 'true' });
        const controls = addTemplate(page, '致谢', '谢谢分享');
        addTemplate(page, '确认', '已收到');
        controls.select.value = Array.from(controls.select.options).find(option => option.textContent === '致谢').value;
        controls.select.dispatchEvent(new page.Event('change'));
        controls.name.value = '感谢';
        controls.text.value = '多谢分享';
        controls.save.click();

        const { page: restored } = await fixture({ session, theme: 'tg' });
        const saved = replyControls(restored);
        const updated = Array.from(saved.select.options).find(option => option.textContent === '感谢');
        assert(updated && saved.select.options.length === 3, '刷新后模板丢失或修改变成重复新增');
        saved.select.value = updated.value;
        saved.select.dispatchEvent(new restored.Event('change'));
        assert(saved.text.value === '多谢分享', '修改后的正文未保存');
        saved.remove.click();
        assert(Array.from(saved.select.options).map(option => option.textContent).includes('确认') && saved.select.options.length === 2, '删除模板影响了其他记录');
        const { page: reloaded } = await fixture({ session });
        assert(replyControls(reloaded).select.options.length === 2, '删除未写入存储');
    });

    await test('原站回复在选区插入模板并保留引用和草稿', async () => {
        const { page } = await fixture({ theme: 'none', visible: 'true' });
        addTemplate(page, '确认', '**收到**');
        page.history.replaceState(null, '', '/post-101-1.html');
        const form = page.document.createElement('form');
        const editor = page.document.createElement('textarea');
        editor.value = '引用\n旧文\n末尾';
        form.append(editor);
        page.document.querySelector('h1').after(form);
        let inputEvents = 0;
        let submissions = 0;
        form.addEventListener('input', () => { inputEvents++; });
        form.addEventListener('submit', event => { event.preventDefault(); submissions++; });
        const insert = await focusReply(page, editor);
        editor.setSelectionRange(3, 5);
        assert(insert?.textContent === '确认', '菜单未加载已保存模板');
        insert.click();
        assert(editor.value === '引用\n**收到**\n末尾' && editor.selectionStart === 9 && editor.selectionEnd === 9, '未在原选区替换文字并恢复光标');
        assert(page.document.activeElement === editor && inputEvents === 1 && submissions === 0, '插入未走输入更新或触发了提交');
    });

    await test('切帖时旧快捷回复不能写入复用的编辑器', async () => {
        const { page } = await fixture({ visible: 'true' });
        addTemplate(page, '示例', '旧帖模板');
        page.history.replaceState(null, '', '/post-101-1.html');
        const root = page.document.createElement('div');
        root.id = 'ns-apple-root';
        root.innerHTML = '<section class="ns-sheet-panel"><div class="ns-composer-dock"><textarea class="ns-composer-textarea">初始草稿</textarea></div></section>';
        page.document.querySelector('h1').after(root);
        const editor = root.querySelector('textarea');
        const oldOption = await focusReply(page, editor);
        page.history.pushState(null, '', '/post-202-1.html');
        editor.value = '新帖草稿';
        oldOption.click();
        assert(editor.value === '新帖草稿' && oldOption.closest('details').hidden, '旧菜单在切帖后仍可写入');
    });

    await test('资料卡填写 UID，标记随楼层重绘更新并区分同名用户', async () => {
        const { page, session } = await fixture({ theme: 'modern-board', visible: 'true' });
        const root = page.document.createElement('div');
        root.id = 'ns-board-root';
        root.innerHTML = `<button class="fixture-author" data-author-uid="42">同名用户</button>
            <button class="fixture-author" data-author-uid="43">同名用户</button>
            <div class="ns-sheet-layer is-open"><section role="dialog" aria-label="用户主页">
                <div class="ns-sheet-header"><div class="ns-sheet-header-left"><strong>同名用户</strong></div>
                    <a href="/space/42">原主页</a></div>
            </section></div>`;
        page.document.querySelector('h1').after(root);
        const get = id => page.document.getElementById(`ns-user-mark-${id}`);
        assert(get('current'), '用户标记缺少使用当前资料的入口');
        get('current').click();
        assert(get('uid').value === '42', '未从当前资料卡获取 UID');
        get('note').value = '<b>老朋友</b>';
        get('friend').checked = true;
        get('save').click();
        const label = node => node.getAttribute('data-ns-helper-user-label');
        const first = root.querySelector('[data-author-uid="42"]');
        const other = root.querySelector('[data-author-uid="43"]');
        assert(label(first)?.includes('<b>老朋友</b>') && label(first).includes('★') && !first.querySelector('b'), '楼层标记没有按纯文本显示备注与好友');
        assert(!label(other) && label(root.querySelector('strong'))?.includes('老朋友'), '标记串到同名用户或未显示在资料卡');
        other.dataset.authorUid = '42';
        await until(() => label(other) === label(first), '复用楼层节点后限制在当前 UID 的标记没有更新');
        const { page: restored } = await fixture({ theme: 'none', session });
        const card = restored.document.createElement('div');
        card.className = 'user-card-wrapper';
        card.innerHTML = '<div class="user-card"><a class="Username" href="/space/42">用户</a><a class="Username" href="https://example.org/space/42">其他站点</a></div>';
        restored.document.querySelector('h1').after(card);
        const [native, external] = card.querySelectorAll('a');
        await until(() => label(native)?.includes('老朋友'), '刷新后原站资料卡未读到相同记录');
        assert(!label(external), '外站链接被当成 NodeSeek 用户');
        restored.document.getElementById('ns-user-mark-uid').value = '42';
        restored.document.getElementById('ns-user-mark-delete').click();
        assert(!label(native), '删除记录后仍保留标记');
    });

    await test('编辑器不可见时旧菜单不能继续插入', async () => {
        const { page } = await fixture({ theme: 'none', visible: 'true' });
        addTemplate(page, '示例', '不应插入的文字');
        page.history.replaceState(null, '', '/post-101-1.html');
        const editor = page.document.createElement('textarea');
        editor.value = '旧草稿';
        page.document.querySelector('h1').after(editor);
        const oldOption = await focusReply(page, editor);
        editor.style.visibility = 'hidden';
        oldOption.click();
        assert(editor.value === '旧草稿' && oldOption.closest('details').hidden, '保留尺寸的隐藏编辑器仍被写入');
    });

    await test('键盘可进入模板菜单，焦点离开后不能写回旧草稿', async () => {
        const { page } = await fixture({ theme: 'none' });
        addTemplate(page, '问候', '你好');
        page.history.replaceState(null, '', '/post-101-1.html');
        const editor = page.document.createElement('textarea');
        page.document.querySelector('h1').after(editor);
        editor.focus();
        editor.dispatchEvent(new page.KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }));
        const menu = page.document.querySelector('.ns-helper-reply-menu');
        const option = menu.querySelector('button');
        assert(menu.open && page.document.activeElement === option, '键盘无法选取回复模板');
        page.document.querySelector('#outside').focus();
        option.click();
        assert(menu.hidden && editor.value === '', '焦点移到其他控件后旧选项仍能插入');
    });

    await test('后填 UID 后保存时保留未保存的备注和星标', async () => {
        const { page } = await fixture({ theme: 'none', visible: 'true' });
        const get = id => page.document.getElementById(`ns-user-mark-${id}`);
        get('note').value = '待保存的备注';
        get('friend').checked = true;
        get('uid').value = '56';
        get('uid').dispatchEvent(new page.Event('change', { bubbles: true }));
        get('save').click();
        assert(get('select').value === '56' && get('note').value === '待保存的备注' && get('friend').checked,
            '填写 UID 时清除了未保存的备注或星标');
    });

    await test('历史记录从旧版迁移，搜索、删除和清空后跨加载保持', async () => {
        const { page, session } = await fixture({ theme: 'none' });
        const now = Date.now();
        page.GM_setValue('ns_visited_posts', { 123: now - 2000, 456: now - 1000 });
        // 模拟升级前只有已读时间戳的用户。
        page.localStorage.removeItem(`ns-helper-panel-test:${session}:ns_reading_history`);
        const restored = (await fixture({ theme: 'none', session })).page;
        const card = restored.document.querySelector('[data-card="history"]');
        assert(card, '缺少浏览历史卡片');
        card.querySelector('.ns-card-header').click();
        const search = card.querySelector('input[type="search"]');
        search.value = '456';
        search.dispatchEvent(new restored.Event('input'));
        const links = () => Array.from(card.querySelectorAll('a[href]'));
        assert(links().length === 1 && links()[0].pathname === '/post-456-1.html', '旧记录无法按 ID 检索');
        card.querySelector('[data-remove-post]').click();
        assert(!links().length, '已删除条目仍可检索');
        search.value = '';
        search.dispatchEvent(new restored.Event('input'));
        assert(links().length === 1, '删除单条影响了其他记录');
        card.querySelector('[data-clear-history]').click();
        card.querySelector('[data-confirm-clear]').click();
        const next = (await fixture({ theme: 'none', session })).page;
        next.document.querySelector('[data-card="history"] .ns-card-header').click();
        assert(!next.document.querySelector('[data-card="history"] a[href]'), '清空后旧记录再次被导入');
    });

    await test('主题 SPA 切帖、翻页和跳楼按帖去重，异步标题与帖子 ID 配对', async () => {
        const { page } = await fixture({ theme: 'apple-ui' });
        const card = page.document.querySelector('[data-card="history"]');
        assert(card, '缺少历史记录入口');
        card.querySelector('.ns-card-header').click();
        const reader = page.document.createElement('section');
        reader.className = 'ns-sheet-panel';
        reader.innerHTML = '<a aria-label="在新标签打开" href="/post-11-1"></a><h1 class="ns-article-title">十一号帖子</h1>';
        page.history.pushState({}, '', '/post-11-2.html#12');
        page.document.body.append(reader);
        await until(() => card.querySelector('a')?.textContent === '十一号帖子', '主题阅读事件未记录标题');
        page.history.pushState({}, '', '/post-22-1.html');
        page.dispatchEvent(new page.PopStateEvent('popstate'));
        await sleep(120);
        assert(!Array.from(card.querySelectorAll('a')).some(a => a.pathname.includes('-22-') && a.textContent === '十一号帖子'), '旧渲染标题串帖');
        reader.querySelector('a').href = '/post-22-1';
        reader.querySelector('h1').textContent = '二十二号帖子';
        await until(() => card.textContent.includes('二十二号帖子'), '迟到的标题未补齐');
        page.history.replaceState({}, '', '/post-22-3.html#21');
        page.dispatchEvent(new page.PopStateEvent('popstate'));
        await until(() => card.querySelector('a')?.getAttribute('href') === '/post-22-3.html#21', '最近页码或楼层未更新');
        assert(card.querySelectorAll('a').length === 2, '同帖翻页产生重复历史');
        const search = card.querySelector('input[type="search"]');
        search.value = '二十二';
        search.dispatchEvent(new page.Event('input'));
        assert(card.querySelectorAll('a').length === 1, '按标题搜索未过滤其他帖子');
    });

    await test('鸡腿摘要仅显示五秒，悬停和移出不延长时限', async () => {
        const { page } = await fixture({ visible: 'true' });
        page.__config__ = { user: { member_id: 308 } };
        page.fetch = async () => page.Response.json({ total: 0, data: [] });
        const doc = page.document;
        doc.querySelector('[data-open]').click();
        await until(() => doc.querySelector('dialog[open]'), '未打开统计设置');
        const start = performance.now();
        doc.querySelector('[data-action="preview-toast"]').click();
        const toast = doc.querySelector('.ns-ss-toast');
        mouse(toast, 'mouseenter');
        await sleep(4500);
        assert(toast.isConnected, '摘要过早消失');
        mouse(toast, 'mouseleave');
        await until(() => !toast.isConnected, '摘要仍未关闭');
        const elapsed = performance.now() - start;
        assert(elapsed >= 4900 && elapsed < 6000, `摘要实际显示 ${elapsed} 毫秒`);
    });

    await test('统计提示和设置可单独拖动、记忆位置、双击复位，实时跟随深浅色', async () => {
        const { page } = await fixture({ theme: 'modern-board', mode: 'dark', visible: 'true' });
        page.__config__ = { user: { member_id: 309 } };
        page.fetch = async () => page.Response.json({ total: 0, data: [] });
        const doc = page.document;
        doc.querySelector('[data-open]').click();
        await until(() => doc.querySelector('dialog[open]'), '未打开统计设置');
        const dlg = doc.querySelector('dialog[open]');
        const move = (el, dx, dy) => {
            const h = el.querySelector('.ns-ss-dlg-hd, .ns-ss-toast-hd');
            // 合成事件没有真实指针，浏览器不会为它提供捕获。
            h.setPointerCapture = () => {};
            const { left, top } = h.getBoundingClientRect();
            pointer(page, h, 'pointerdown', left + 8, top + 8);
            pointer(page, h, 'pointermove', left + 8 + dx, top + 8 + dy);
            pointer(page, h, 'pointerup', left + 8 + dx, top + 8 + dy);
        };
        move(dlg, -1000, -1000);
        assert(dlg.offsetLeft === 0 && dlg.offsetTop === 0, '设置拖动越界');
        dlg.querySelector('[data-action="preview-toast"]').click();
        const toast = dlg.querySelector('.ns-ss-toast');
        move(toast, -1000, 60);
        assert(toast.offsetLeft === 0 && toast.offsetTop > 12 && dlg.offsetTop === 0, '拖动提示时误移动设置窗口');
        const y = toast.offsetTop;
        toast.querySelector('button').click();
        dlg.querySelector('[data-action="preview-toast"]').click();
        const next = dlg.querySelector('.ns-ss-toast');
        assert(next.offsetTop === y, '提示位置没有记住');
        next.querySelector('.ns-ss-toast-hd').dispatchEvent(new page.MouseEvent('dblclick', { bubbles: true }));
        assert(!next.style.inset && next.offsetTop === 12, '提示位置未复位');
        for (const mode of ['light', 'dark']) {
            doc.body.className = mode === 'dark' ? 'light-layout' : 'dark-layout';
            doc.documentElement.dataset.nsTheme = mode;
            await until(() => page.getComputedStyle(next).colorScheme === mode, '提示配色未跟随主题');
            const surface = page.getComputedStyle(doc.querySelector('.ns-sidebar')).getPropertyValue('--ns-surface');
            for (const win of [dlg, next]) {
                const css = page.getComputedStyle(win);
                assert(css.colorScheme === mode && css.getPropertyValue('--ns-surface') === surface, '弹窗和面板配色不一致');
            }
        }
    });

    await test('投票子页清除查询参数后不会重复初始化助手', async () => {
        const child = document.createElement('iframe');
        child.name = 'ns-toolkit-poll-3757';
        child.src = '/categories/helper-fixture?session=' + crypto.randomUUID();
        try {
            const loaded = new Promise(resolve => child.onload = resolve);
            document.body.append(child);
            await loaded;
            await sleep(850);
            assert(child.contentWindow.GM_getValue && !child.contentDocument.querySelector('.ns-toggle-btn, .ns-sidebar'),
                '投票子页面启动了第二套助手');
        } finally { child.remove(); }
    });

    await test('鸡腿统计在油猴隔离环境中读取页面账号，忽略不完整的页面配置', async () => {
        const { page } = await fixture({ visible: 'true' });
        const doc = page.document;
        const partial = doc.createElement('script');
        partial.type = 'text/plain';
        partial.id = 'temp-script';
        partial.textContent = btoa(JSON.stringify({ pageType: 'post' }));
        doc.head.append(partial);
        page.unsafeWindow = { __config__: { user: { member_id: '1234' } } };
        const calls = [];
        page.fetch = async url => {
            calls.push(url);
            return page.Response.json({ total: 1, data: [[8, 8, '签到', '2026-01-01T00:00:00Z']] });
        };
        doc.querySelector('[data-open]').click();
        await until(() => doc.querySelector('dialog[open]'), '隔离环境下没有打开统计');
        assert(calls.join() === '/api/account/credit/page-1' && page.GM_getValue('ledger_ns_1234')?.initialSyncDone, '没有使用页面账号');
    });

    await test('鸡腿统计只识别主题账户入口，不误用帖子作者头像', async () => {
        for (const [theme, root, btn, avatar] of [
            ['apple-ui', 'ns-apple-root', 'ns-avatar-btn', 'ns-avatar'],
            ['modern-board', 'ns-board-root', 'wb-user-trigger', 'wb-user-avatar'],
            ['tg', 'ns-tg-root', 'tg-drawer-avatar-btn', 'tg-drawer-avatar'],
        ]) {
            const { page } = await fixture({ theme, visible: 'true' });
            const doc = page.document;
            const host = doc.createElement('div');
            host.id = root;
            host.innerHTML = `<article><img src="/avatar/88.png"></article><button class="${btn}"><img class="${avatar}" src="/avatar/55.png"></button>`;
            doc.body.append(host);
            page.fetch = async () => page.Response.json({ total: 0, data: [] });
            doc.querySelector('[data-open]').click();
            await until(() => doc.querySelector('dialog[open]'), theme + ' 账户入口未识别');
            assert(page.GM_getValue('ledger_ns_55')?.initialSyncDone && !page.GM_getValue('ledger_ns_88'), '误用他人账号');
        }
    });

    await test('鸡腿统计无页面配置时按需从首页恢复账号，失败可重试', async () => {
        const { page } = await fixture({ theme: 'native', visible: 'true' });
        const doc = page.document;
        let requests = 0;
        page.fetch = async url => {
            requests++;
            if (requests === 1) return new page.Response('', { status: 503 });
            if (url === '/') return new page.Response(`<script id="temp-script" type="text/plain">${btoa(JSON.stringify({user:{member_id:72}}))}</script>`);
            return page.Response.json({ total: 0, data: [] });
        };
        const open = doc.querySelector('[data-open]');
        open.click();
        await until(() => !open.disabled && doc.querySelector('[data-summary]').textContent.includes('503'), '网络故障被误报为未登录');
        open.click();
        await until(() => doc.querySelector('dialog[open]'), '首页配置恢复失败');
        assert(requests === 3 && page.GM_getValue('ledger_ns_72')?.initialSyncDone, '恢复后未正确保存');
    });

    await test('鸡腿统计历史手动标记、个人分布和按需众包相互隔离', async () => {
        const { page } = await fixture({ visible: 'true', theme: 'modern-board' });
        const doc = page.document;
        page.__config__ = { user: { member_id: 567 } };
        const calls = [];
        page.GM_xmlhttpRequest = options => {
            calls.push(options);
            options.onload({ status: 200, responseText: JSON.stringify({ ok: true, totalRandomDays: 50, overallMean: 5.125, contributorsCount: 8 }) });
        };
        page.fetch = async () => page.Response.json({ total: 2, data: [
            [5, 123, '签到', '2026-02-05T10:00:00Z'], [9, 118, '签到', '2026-02-04T10:00:00Z'],
        ] });
        const click = selector => doc.querySelector(selector).click();
        click('[data-open]');
        await until(() => doc.querySelector('dialog[open]'), '缺少统计弹窗');
        click('[data-tab="history"]');
        const field = doc.querySelector('[data-fixed-day]');
        field.value = 'fixed';
        field.dispatchEvent(new page.Event('change', { bubbles: true }));
        click('[data-action="resync"]');
        await until(() => !doc.querySelector('[data-action="resync"]').disabled, '同步未完成');
        assert(doc.querySelector('[data-fixed-day]').value === 'fixed', '同步覆盖了手动标记');
        click('[data-tab="insights"]');
        assert(doc.querySelector('.ns-ss-insights').textContent.includes('日均 9.00'), '固定日期影响随机均值');
        assert(doc.querySelectorAll('.ns-ss-distribution progress').length === 11, '缺少收益分布');
        click('[data-tab="crowd"]');
        assert(doc.querySelector('[data-crowd="GET"]').disabled && calls.length === 0, '未授权时产生众包请求');
        click('[data-crowd-enable]');
        assert(calls.length === 0, '打开开关即上传了记录');
        click('[data-crowd="GET"]');
        await until(() => doc.querySelector('[data-crowd-status]').textContent.includes('5.125'), '读取众包统计失败');
        assert(calls.length === 1 && !calls[0].data && calls[0].anonymous && !calls[0].headers['X-Install-Secret'], '读取时发送了个人信息');
        page.confirm = () => false;
        click('[data-crowd="POST"]');
        assert(calls.length === 1, '取消上传仍发送请求');
        page.confirm = () => true;
        click('[data-crowd="POST"]');
        await until(() => calls.length === 2, '确认后未请求模拟服务');
        const payload = JSON.parse(calls[1].data);
        assert(calls[1].method === 'POST' && payload.accountKey.length === 64 && payload.records[0].manualFixed, '上传缺少固定标记');
        assert(Object.keys(payload.records[0]).sort().join() === 'day,gain,manualFixed' && !('uid' in payload), '上传多余字段');
        assert(!page.GM_getValue('ledger_ns_567').crowdSecret, '安装凭据不应写入账簿备份');
        click('[data-crowd="DELETE"]');
        await until(() => !doc.querySelector('[data-crowd-enable]').checked, '删除后应停止共享');
        assert(calls[2].method === 'DELETE' && calls[2].headers['X-Install-Secret'] === calls[1].headers['X-Install-Secret'], '删除未使用原安装凭据');
        assert(page.GM_getValue('ledger_ns_567').records['2026-02-05'].manualFixed, '删除云端数据影响本地');
    });

    await test('鸡腿统计按需同步、跨页去重、预览及账号隔离', async () => {
        const { page, session } = await fixture({ visible: 'true', mode: 'dark' });
        const doc = page.document;
        const card = doc.querySelector('[data-card="signin-stats"]');
        const open = card.querySelector('[data-open]');
        const requests = [];
        page.__config__ = { user: { member_id: 123 } };
        page.fetch = async (url, options) => {
            if (!url.startsWith('/api/account/credit/page-') || options.method !== 'GET') throw Error('意外接口');
            requests.push(url);
            const data = url.endsWith('-1')
                ? [[8, 44, '每日签到', '2026-01-01T16:10:00Z'], [7, 43, '每日签到', '2026-01-01T16:00:00Z']]
                : [[4, 36, '签到', '2026-01-01T07:00:00Z'], [20, 32, '发帖', '2025-12-31T07:00:00Z']];
            return page.Response.json({ success: true, total: 22, data });
        };
        assert(!page.GM_getValue('ledger_ns_123'), '未启用就已同步');
        open.click();
        open.click();
        await until(() => doc.querySelector('dialog.ns-ss-dialog[open]'), '同步未打开统计详情：' + card.textContent);
        assert(requests.length === 2 && requests[1].endsWith('-2'), '重复同步或缺页');
        assert(card.textContent.includes('2 天共 12') && card.textContent.includes('比固定 +2'), '累计或盈亏不正确');
        assert(!doc.querySelector('#ns-signin-float-ball'), '默认不应多出悬浮球');
        const dlg = doc.querySelector('dialog.ns-ss-dialog');
        dlg.querySelector('[data-action="preview-toast"]').click();
        assert(dlg.querySelector('.ns-ss-toast'), '预览未出现在模态框中');
        dlg.querySelector('[data-tab="history"]').click();
        assert(dlg.querySelectorAll('tbody tr').length === 2, '历史明细天数不符');
        dlg.querySelector('[data-action="close"]').click();
        card.querySelector('[data-auto]').click();
        assert(page.GM_getValue('ledger_ns_123_auto') === false, '关闭更新未保存');
        page.__config__.user.member_id = 456;
        open.click();
        assert(!doc.querySelector('dialog[open]') && !page.GM_getValue('ledger_ns_456'), '切换账号后沿用原账簿');
        const next = await fixture({ session, visible: 'true' });
        assert(!next.page.document.querySelector('[data-card="signin-stats"]').textContent.includes('2 天共'), '未登录显示了上一账号摘要');
    });

    await test('鸡腿账簿部分失败不写入，可重试；检测独立版避免重复请求', async () => {
        const { page } = await fixture({ visible: 'true', theme: 'native' });
        const doc = page.document;
        const card = doc.querySelector('[data-card="signin-stats"]');
        const open = card.querySelector('[data-open]');
        page.__config__ = { user: { member_id: 789 } };
        let count = 0;
        page.fetch = async () => ++count === 2 ? new page.Response('', { status: 503 })
            : page.Response.json({ total: count === 1 ? 21 : 1, data: [[6, 9, '签到', '2026-03-01T04:00:00Z']] });
        doc.documentElement.setAttribute('data-ns-signin-stats', '1');
        open.click();
        assert(count === 0 && card.textContent.includes('独立版'), '重复运行');
        doc.documentElement.removeAttribute('data-ns-signin-stats');
        open.click();
        await until(() => card.textContent.includes('503') && !open.disabled, '失败后不能重试');
        assert(!page.GM_getValue('ledger_ns_789'), '只同步一半就已保存');
        open.click();
        await until(() => doc.querySelector('dialog[open]'), '重试未成功');
        assert(page.GM_getValue('ledger_ns_789').initialSyncDone && count === 3, '重试请求不符');
    });

    for (const suite of ['testPostPreview', 'testProfileStats', 'testConfigBackup']) {
        activeGroup = suite;
        if (typeof window[suite] === 'function') await window[suite]({ test, fixture, until, assert });
        else await test(suite, () => { throw new Error('测试脚本未加载'); });
    }
    const passed = results.filter(result => result.passed).length;
    document.querySelector('#status').textContent = `测试完成：${passed}/${results.length} 通过`;
    document.querySelector('#summary').textContent = JSON.stringify({ passed, failed: results.length - passed, results }, null, 2);
    document.querySelector('#run').disabled = false;
});
