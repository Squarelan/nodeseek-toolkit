import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const source = readFileSync(new URL('../nodeseek-enhance-helper.user.js', import.meta.url), 'utf8');
const moduleStart = source.indexOf('    const SigninStats = (() => {');
const start = source.indexOf('const COPY_STYLES =', moduleStart);
const end = source.indexOf('// ===== End pure helpers =====', start);
assert.ok(moduleStart >= 0 && start > moduleStart && end > start, '找不到签到统计模块的纯函数');
const { parseCreditRow, computeStats, formatCopy, computeFunStats, detectFixedFiveDays } = vm.runInNewContext(
    source.slice(start, end) + '\n;({ parseCreditRow, computeStats, formatCopy, computeFunStats, detectFixedFiveDays })'
);

test('连续 8 次领取 5 才自动排除，手工标记优先，累计不变', () => {
    const records = ledger(5, 5, 5, 5, 5, 5, 5, 5, 10, 5, 5).list;
    assert.equal(detectFixedFiveDays(records).size, 8);
    assert.equal(detectFixedFiveDays(ledger(5, 5, 5, 5, 5, 5, 5).list).size, 0);
    records.at(-1).manualFixed = false;
    records[0].manualFixed = true;
    const fixed = detectFixedFiveDays(records);
    assert.equal(fixed.has(records.at(-1).day), false);
    assert.equal(fixed.has(records[0].day), true);
    const fun = computeFunStats(records);
    assert.equal(fun.randomDays, 3);
    assert.equal(fun.randomMean, 20 / 3);
    assert.equal(fun.histogram[5], 2);
    assert.equal(computeStats(records).actualTotal, 60);
});

test('爆率分布及近期收益只计算随机记录，连签按自然日统计', () => {
    const rows = ledger(2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 3, 4, 6, 7, 8, 5).list;
    rows[0].manualFixed = true;
    const stats = computeFunStats(rows);
    assert.equal(stats.histogram['11+'], 2);
    assert.equal(stats.histogram['5'], 0);
    assert.equal(stats.last7, (11 + 12 + 3 + 4 + 6 + 7 + 8) / 7);
    assert.equal(stats.recent.length, 14);
    assert.equal(stats.recent.at(-1).day, rows[0].day);
    assert.equal(stats.longest, 16);
    assert.equal(stats.longestWins, 7);
    rows.splice(4, 1);
    assert.equal(computeFunStats(rows).longest, 11);
    assert.equal(computeFunStats([]).last7, null);
    assert.equal(computeFunStats(ledger(...Array(8).fill(5)).list).randomMean, null);
});

test('账簿兼容数组与对象，按北京时间跨年切日，奖励和余额分开计算', () => {
    const before = parseCreditRow(['7', 120, ' 每日签到 ', '2026-12-31T15:59:59Z']);
    const after = parseCreditRow({ change: 3, total: 123, description: '签到奖励', createdAt: '2026-12-31T16:00:00Z' });
    assert.equal(before.day, '2026-12-31');
    assert.equal(before.time, '2026-12-31 23:59:59');
    assert.equal(before.gain, 7);
    assert.equal(after.day, '2027-01-01');
    assert.equal(after.time, '2027-01-01 00:00:00');
    assert.equal(after.gain, 3);
    assert.equal(after.balance, 123);
});

test('排除非签到流水、撤销、扣罚、非正数和无效时间', () => {
    const time = '2026-03-01T00:00:00Z';
    for (const reason of ['发帖奖励', '取消签到', '签到扣罚', '签到退回']) {
        assert.equal(parseCreditRow([5, 100, reason, time]), null, reason);
    }
    for (const amount of [0, -5, '未知']) {
        assert.equal(parseCreditRow({ amount, reason: '签到', time }), null);
    }
    assert.equal(parseCreditRow([5, 100, '签到', 'not-a-date']), null);
    assert.equal(parseCreditRow(null), null);
});

function ledger(...gains) {
    const rows = gains.map((gain, i) => parseCreditRow([gain, 100, '签到', Date.UTC(2026, 2, i + 1)]));
    return computeStats(Object.fromEntries(rows.map(row => [row.day, row])));
}

test('累计以每天 5 鸡腿为基准，持平计入不亏率，明细按日期倒序', () => {
    const stats = ledger(9, 5, 3);
    assert.equal(stats.days, 3);
    assert.equal(stats.actualTotal, 17);
    assert.equal(stats.fixedTotal, 15);
    assert.equal(stats.diff, 2);
    assert.equal(stats.avg, '5.67');
    assert.equal(stats.winRate, '66.7%');
    assert.deepEqual([stats.luckyDays, stats.equalDays, stats.unluckyDays], [1, 1, 1]);
    assert.deepEqual([stats.maxGain, stats.minGain], [9, 3]);
    assert.deepEqual(Array.from(stats.list, row => row.day), ['2026-03-03', '2026-03-02', '2026-03-01']);
});

test('空账簿不产生无效平均值或虚假收益', () => {
    const empty = ledger();
    assert.equal(empty.days, 0);
    assert.equal(empty.diff, 0);
    assert.equal(empty.avg, '0.00');
    assert.equal(empty.winRate, '0.0%');
    assert.match(formatCopy('C', empty, null).summaryHtml, /暂未|暂无/);
});

test('四种预设文案区分今日已签和未入账，累计数据保持一致', () => {
    const stats = ledger(3, 8);
    for (const style of ['A', 'B', 'C', 'D']) {
        const signed = formatCopy(style, stats, stats.list[0]);
        const pending = formatCopy(style, stats, null);
        assert.match(signed.summaryHtml, /\+8/);
        assert.match(signed.summaryHtml, /11/);
        assert.match(pending.summaryHtml, /未入账/);
        assert.equal(pending.conclusionText, signed.conclusionText);
    }
});

test('自定义模板按盈亏选择文案，转义摘要并保留未知变量', () => {
    const templates = {
        summarySigned: '<b>{site} & {today} ({todayDiff})</b> {unknown}',
        summaryUnsigned: '{days} 天，实得 {actual}，固定 {fixed}',
        conclusionWin: '赚 {signedDiff}',
        conclusionLose: '亏 {absDiff}',
        conclusionTie: '持平 {diff}',
    };
    const win = ledger(8);
    const signed = formatCopy('CUSTOM', win, win.list[0], templates, 'NodeSeek');
    assert.equal(signed.summaryHtml, '&lt;b&gt;NodeSeek &amp; 8 (+3)&lt;/b&gt; {unknown}');
    assert.equal(signed.conclusionText, '赚 +3');
    const lose = formatCopy('CUSTOM', ledger(2, 6), null, templates);
    assert.equal(lose.summaryHtml, '2 天，实得 8，固定 10');
    assert.equal(lose.conclusionText, '亏 2');
    assert.equal(formatCopy('CUSTOM', ledger(4, 6), null, templates).conclusionText, '持平 0');
});
