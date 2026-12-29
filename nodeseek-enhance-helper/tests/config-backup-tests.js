window.testConfigBackup = async ({ test, fixture, until, assert }) => {
    const controls = page => {
        const get = name => page.document.getElementById(`ns-backup-${name}`);
        assert(get('file') && get('confirm'), '备份卡片未安装');
        return { file: get('file'), confirm: get('confirm'), cancel: get('cancel'), status: get('status'), download: get('export') };
    };
    const choose = (page, ui, data) => {
        const transfer = new page.DataTransfer();
        transfer.items.add(new page.File([typeof data === 'string' ? data : JSON.stringify(data)], 'backup.json', { type: 'application/json' }));
        ui.file.files = transfer.files;
        ui.file.dispatchEvent(new page.Event('change', { bubbles: true }));
    };
    const sample = () => ({ version: 1, ns_settings: { sidebarScale: 120 }, keywords: { exact: ['VPS'], fuzzy: [] },
        reply_templates: [{ id: 't-1', name: '问候', text: ' 你好\n' }], user_marks: [{ uid: '42', note: '', friend: true }] });
    const backupFixture = async (options = {}) => {
        const session = crypto.randomUUID();
        const prefix = `ns-helper-panel-test:${session}:`;
        // 在助手启动前准备运行状态，避免历史迁移和夹具中两个帖子的关键词通知干扰写入计数。
        localStorage.setItem(prefix + 'ns_reading_history', JSON.stringify([{ id: '77', time: Date.now(), page: 1, title: '本机阅读历史' }]));
        localStorage.setItem(prefix + 'ns_keyword_notified', JSON.stringify({ date: new Date().toISOString().slice(0, 10), posts: { 123: 1, 456: 1 } }));
        return fixture({ ...options, session });
    };
    const watchWrites = page => {
        const writes = [];
        const original = page.GM_setValue;
        page.GM_setValue = (key, value) => { writes.push(key); original(key, value); };
        return writes;
    };
    await test('自动翻页间隔在读取、修改和直接启动时使用相同的整数范围', async () => {
        const first = await backupFixture();
        first.page.GM_setValue('ns_settings', { autoPageInterval: 301, sidebarScale: 110 });
        const { page } = await fixture({ session: first.session });
        const input = page.document.querySelector('#ns-interval');
        const settings = () => page.GM_getValue('ns_settings');
        assert(input.value === '300', '旧间隔 301 未按上限显示为 300');
        for (const [raw, expected] of [['1', 10], ['42.7', 43], ['301', 300], ['', 60]]) {
            input.value = raw;
            input.dispatchEvent(new page.Event('change', { bubbles: true }));
            assert(settings().autoPageInterval === expected && input.valueAsNumber === expected, `保存 ${JSON.stringify(raw)} 后应显示并存储 ${expected}`);
        }
        input.value = '19.5';
        page.document.querySelector('.ns-btn.start').click();
        try {
            assert(page.document.querySelector('.ns-timer').textContent === '20s' && input.valueAsNumber === 20 && settings().autoPageInterval === 20, '直接启动未同步输入、倒计时和存储');
            assert(settings().sidebarScale === 110, '保存间隔影响了缩放设置');
        } finally { page.document.querySelector('.ns-btn.stop').click(); }
    });
    await test('备份文件往返四类配置，预览不写入，刷新后控件采用新值', async () => {
        const { page } = await backupFixture({ visible: 'true' });
        const ui = controls(page);
        page.GM_setValue('ns_settings', { autoPageInterval: 301.5, sidebarScale: 120, collapsedCards: { lottery: true, privateCard: true }, privateSetting: '源端私有' });
        const interval = page.document.querySelector('#ns-kw-interval');
        assert(interval.valueAsNumber === 180, '监控默认间隔应为 180 秒');
        interval.value = '45';
        page.document.querySelector('#ns-save-kw').click();
        assert(page.GM_getValue('ns_settings').keywordInterval === 45, '监控间隔保存失败');
        page.GM_setValue('ns_keywords', { exact: ['VPS'], fuzzy: [], token: '源端私有' });
        page.GM_setValue('ns_reply_templates', [{ ...sample().reply_templates[0], privateField: '源端私有' }]);
        page.GM_setValue('ns_user_marks', { '42': { note: '', friend: true, privateField: '源端私有' } });
        page.GM_setValue('ns_visited_posts', { secret: '源端私有' });
        let blob, filename;
        const create = page.URL.createObjectURL;
        const click = page.HTMLAnchorElement.prototype.click;
        try {
            page.URL.createObjectURL = value => { blob = value; return create.call(page.URL, value); };
            page.HTMLAnchorElement.prototype.click = function () { filename = this.download; };
            ui.download.click();
        } finally { page.URL.createObjectURL = create; page.HTMLAnchorElement.prototype.click = click; }
        assert(blob && /\.json$/i.test(filename), '未下载本地 JSON 文件');
        const json = await blob.text();
        assert(JSON.parse(json).ns_settings.autoPageInterval === 300 && page.GM_getValue('ns_settings').autoPageInterval === 301.5, '导出应仅规范化备份中的旧间隔');
        assert(!/源端私有|privateCard|ns_visited_posts|ns_reading_history|本机阅读历史/.test(json), '导出包含白名单外数据');
        const history = JSON.stringify(page.GM_getValue('ns_reading_history'));
        page.GM_setValue('ns_settings', { sidebarScale: 90, privateSetting: '本机', collapsedCards: { privateCard: false } });
        page.GM_setValue('ns_keywords', { exact: [], fuzzy: ['旧'] });
        page.GM_setValue('ns_reply_templates', []);
        page.GM_setValue('ns_user_marks', {});
        const writes = watchWrites(page);
        choose(page, ui, json);
        await until(() => !ui.confirm.disabled, '未显示可确认的预览');
        assert(['设置', '关键词', '模板', '用户'].every(s => ui.status.textContent.includes(s)) && /[12]/.test(ui.status.textContent), '缺少四类影响范围或数量');
        assert(!writes.length, '确认前发生写入');
        const oldDocument = page.document;
        ui.confirm.click();
        await until(() => page.document !== oldDocument && page.document.querySelector('#ns-zoom-value')?.textContent === '120%', '恢复后页面未刷新到新缩放');
        const settings = page.GM_getValue('ns_settings');
        assert(settings.keywordInterval === 45 && page.document.querySelector('#ns-kw-interval').valueAsNumber === 45, '刷新后未恢复监控间隔');
        assert(settings.privateSetting === '本机' && settings.collapsedCards.privateCard === false && settings.collapsedCards.lottery, '本机设置丢失或折叠状态未恢复');
        assert(page.document.querySelector('#ns-kw-exact').value === 'VPS' && page.document.querySelector('#ns-kw-fuzzy').value === '', '关键词未恢复');
        assert(page.GM_getValue('ns_reply_templates')[0]?.text === ' 你好\n' && page.GM_getValue('ns_user_marks')['42']?.friend === true, '模板或标记未恢复');
        assert(page.GM_getValue('ns_visited_posts').secret === '源端私有' && JSON.stringify(page.GM_getValue('ns_reading_history')) === history, '修改了历史');
    });
    await test('非法文件整体拒绝，不能确认或写入任何存储', async () => {
        const { page } = await backupFixture();
        const ui = controls(page);
        const writes = watchWrites(page);
        const bad = [
            ['截断的 JSON（{）', null],
            ['version=2', d => { d.version = 2; }],
            ['额外字段 ns_visited_posts', d => { d.ns_visited_posts = {}; }],
            ['额外字段 ns_reading_history', d => { d.ns_reading_history = []; }],
            ['缺少 keywords', d => { delete d.keywords; }],
            ['额外字段 ns_settings.token', d => { d.ns_settings.token = 'x'; }],
            ['sidebarScale="120"', d => { d.ns_settings.sidebarScale = '120'; }],
            ...[9, 301, 19.5, '60', null].map(value => [`autoPageInterval=${JSON.stringify(value)}`, d => { d.ns_settings.autoPageInterval = value; }]),
            ['keywords.exact=[null]', d => { d.keywords.exact = [null]; }],
            ['重复 UID 42', d => { d.user_marks.push(d.user_marks[0]); }],
            ['UID="0042"', d => { d.user_marks[0].uid = '0042'; }],
            ['UID 超出安全整数范围', d => { d.user_marks[0].uid = '9007199254740992'; }],
            ['额外字段 user_marks[0].extra', d => { d.user_marks[0].extra = true; }],
            ['模板正文为空白', d => { d.reply_templates[0].text = ' '; }],
            ['重复模板 ID t-1', d => { d.reply_templates.push(d.reply_templates[0]); }]
        ];
        for (const [label, mutate] of bad) {
            const data = sample();
            if (mutate) mutate(data);
            const diagnostic = () => `${label}；status=${JSON.stringify(ui.status.textContent)}；confirm.disabled=${ui.confirm.disabled}；` +
                `cancel.disabled=${ui.cancel.disabled}；files=${ui.file.files.length}；connected=${ui.file.isConnected}；GM 写入键=${JSON.stringify(writes)}`;
            let observer, timer;
            try {
                await new Promise((resolve, reject) => {
                    // 在派发 change 前开始观察。确认可用和拒绝都是终态，分别报告；只有仍在读取才等待。
                    observer = new page.MutationObserver(() => {
                        if (!ui.confirm.disabled || ui.cancel.disabled) resolve();
                    });
                    observer.observe(ui.status, { childList: true, characterData: true, subtree: true });
                    timer = setTimeout(() => reject(new Error(`等待导入结束超时：${diagnostic()}`)), 5000);
                    choose(page, ui, mutate ? data : '{');
                });
            } finally { observer?.disconnect(); clearTimeout(timer); }
            assert(ui.status.textContent.startsWith('导入失败') && ui.confirm.disabled, `非法文件未被拒绝：${diagnostic()}`);
            ui.confirm.click();
            assert(!writes.length, `拒绝后发生写入：${diagnostic()}`);
        }
    });
    await test('取消有效预览后确认失效且不写入', async () => {
        const { page } = await backupFixture();
        const ui = controls(page);
        const writes = watchWrites(page);
        choose(page, ui, sample());
        await until(() => !ui.confirm.disabled, '未就绪');
        ui.cancel.click();
        ui.confirm.click();
        assert(ui.confirm.disabled && !writes.length, '取消仍留下可应用的数据');
    });
    await test('中途存储失败回滚原有值和未初始化的关键词', async () => {
        const { page } = await backupFixture();
        const ui = controls(page);
        const before = page.GM_getValue('ns_settings');
        const write = page.GM_setValue;
        page.GM_setValue = (key, value) => {
            if (key === 'ns_reply_templates') throw new Error('fixture: write failed');
            assert(value !== undefined, '不得将 undefined 作为存储值写回');
            write(key, value);
        };
        choose(page, ui, sample());
        await until(() => !ui.confirm.disabled, '未就绪');
        ui.confirm.click();
        assert(ui.status.textContent.includes('失败'), '缺少回滚反馈');
        assert(JSON.stringify(page.GM_getValue('ns_settings')) === JSON.stringify(before), '未恢复原有设置');
        const keywords = page.GM_getValue('ns_keywords');
        assert(!keywords || keywords.exact.join() === 'VPS,CN2,GIA' && keywords.fuzzy.includes('优惠'), '未恢复默认关键词');
        assert(!page.GM_getValue('ns_user_marks'), '写入了本应未触及的项');
    });
};
