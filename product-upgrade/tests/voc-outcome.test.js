'use strict';
const assert = require('assert');
const Live = require('../live.js');

// Real F1 task shape (d19cb635): failed while labeling, no report, sample_summary per ASIN.
const F1 = {
  id: 'd19cb635-5513-4259-9e15-8b8cadc4317b',
  asins: 'B0GYS14N76+B0GYS3SRWS+B0GYS45FR3+B0H3TBR8G5+B0H3TCQ2N2+B0H3TPYH41+B0H56HW5K2',
  status: '失败', execution_phase: '标注', collected_count: 600, annotated_count: 99, report_path: null,
  failure_reason: '标注连续两次失败，等待核对：标签格式不符合维度约束：评论 99 / 产品使用对象，最多5个，每个2–8字',
  sample_summary: { total: 600, perAsin: [
    { requestedAsin: 'B0GYS14N76', count: 100, reviewIndices: Array.from({ length: 100 }, (_, i) => i + 1) },
    { requestedAsin: 'B0GYS3SRWS', count: 100, reviewIndices: Array.from({ length: 100 }, (_, i) => i + 101) },
    { requestedAsin: 'B0GYS45FR3', count: 100 }, { requestedAsin: 'B0H3TBR8G5', count: 100 },
    { requestedAsin: 'B0H3TCQ2N2', count: 100 }, { requestedAsin: 'B0H3TPYH41', count: 100 },
    { requestedAsin: 'B0H56HW5K2', count: 0, stopReason: '接口不足一页' },
  ] },
};

// 1. stage pill mapping
const pill = Live.stagePill;
assert.strictEqual(pill({ status: '抓评论', execution_phase: '采集' }), '抓评论');
assert.strictEqual(pill({ status: '标注中', execution_phase: '标注' }), '标注中');
assert.strictEqual(pill({ status: '生成报告', execution_phase: '归集' }), '生成报告');
assert.strictEqual(pill({ status: '生成报告', execution_phase: '生成旅程' }), '生成报告');
assert.strictEqual(pill({ status: '完成', execution_phase: '报告已生成' }), '完成');
assert.strictEqual(pill({ status: '排队中', execution_phase: null }), '排队中');
assert.strictEqual(pill({ status: '失败', execution_phase: '标注' }), '失败');

// progress reflects stage + counts
const pct = Live.progressPct;
assert.ok(pct({ status: '排队中' }) < pct({ status: '抓评论', execution_phase: '采集', collected_count: 0 }));
const labelHalf = pct({ status: '标注中', execution_phase: '标注', collected_count: 600, annotated_count: 300 });
const labelStart = pct({ status: '标注中', execution_phase: '标注', collected_count: 600, annotated_count: 0 });
assert.ok(labelHalf > labelStart, 'labeling progress grows with annotated count');
assert.strictEqual(pct({ status: '完成', report_path: 'x' }), 100);

// 2. outcome: failed whole task without report → 0 succeeded, terminal, correct blame
{
  const o = Live.taskOutcome(F1, { selected: F1.asins.split('+') });
  assert.strictEqual(o.terminal, true);
  assert.strictEqual(o.aggregate, false);
  assert.deepStrictEqual(o.okAsins, []);
  const byAsin = Object.fromEntries(o.failed.map((f) => [f.asin, f.reason]));
  assert.ok(/评论 99/.test(byAsin.B0GYS14N76), 'review 99 belongs to B0GYS14N76');
  assert.ok(/0 条/.test(byAsin.B0H56HW5K2), 'zero-review ASIN flagged');
  assert.ok(!/评论 99/.test(byAsin.B0GYS3SRWS || ''), 'must not blame first selected ASIN');
  assert.strictEqual(o.failed.length, 7, 'no report → every ASIN in the task is unfinished');
}

// failed fresh task but reused reports exist → aggregate with reused ones, notice
{
  const reused = [{ id: 'r1', asins: 'B0AAAAAAAA', status: '完成', report_path: 'voc/r1-abcdefgh.html' }];
  const o = Live.taskOutcome(F1, { selected: F1.asins.split('+').concat(['B0AAAAAAAA']), reusedTasks: reused });
  assert.strictEqual(o.aggregate, true);
  assert.deepStrictEqual(o.okAsins, ['B0AAAAAAAA']);
  assert.strictEqual(o.reports.length, 1);
  assert.ok(/7 个商品.*已跳过，用其余 1 个汇总/.test(o.notice), o.notice);
}

// completed task with failed_asins → aggregate, notice
{
  const t = { id: 't', asins: 'B0AAAAAAAA+B0BBBBBBBB', status: '完成', report_path: 'voc/t-abcdefgh.html', failed_asins: [{ asin: 'B0BBBBBBBB', reason: '评论库未收录' }] };
  const o = Live.taskOutcome(t, { selected: ['B0AAAAAAAA', 'B0BBBBBBBB'] });
  assert.strictEqual(o.aggregate, true);
  assert.deepStrictEqual(o.okAsins, ['B0AAAAAAAA']);
  assert.ok(/1 个商品.*已跳过，用其余 1 个汇总/.test(o.notice));
}

// failed task whose report (or report version) exists → partial aggregate
{
  const asins = ['B0AAAAAAA1','B0AAAAAAA2','B0AAAAAAA3','B0AAAAAAA4','B0AAAAAAA5','B0AAAAAAA6','B0FAIL0001'];
  const t = {
    id: 'partial-1', asins: asins.join('+'), status: '失败', execution_phase: '标注',
    report_path: 'voc/partial-1-abcdefgh.html',
    failure_reason: '标注连续两次失败：标签格式不符合维度约束',
    failed_asins: [{ asin: 'B0FAIL0001', reason: '标注连续两次失败：标签格式不符合维度约束' }],
  };
  const o = Live.taskOutcome(t, { selected: asins });
  assert.strictEqual(o.aggregate, true);
  assert.strictEqual(o.okAsins.length, 6);
  assert.deepStrictEqual(o.failed.map((f) => f.asin), ['B0FAIL0001']);
  assert.ok(/1 个商品标注失败已跳过，用其余 6 个汇总/.test(o.notice), o.notice);
}
{
  const asins = ['B0AAAAAAA1','B0FAIL0001'];
  const t = { id: 'v1', asins: asins.join('+'), status: '失败', execution_phase: '标注', report_path: null, failure_reason: '标注失败', failed_asins: [{ asin: 'B0FAIL0001', reason: '标注失败' }] };
  const o = Live.taskOutcome(t, { selected: asins, versions: [{ report_path: 'voc/v1-abcdefgh.html' }] });
  assert.strictEqual(o.aggregate, true);
  assert.deepStrictEqual(o.okAsins, ['B0AAAAAAA1']);
}

// 3. snapshot round-trip keeps order and titles
{
  const lane = { id: 'L', keyword: 'stain glass puzzle suncatcher', translation: '彩色玻璃拼图阳光捕捉器', weeklySearchVolume: 1520, dataPeriod: '2026-11', market: 'US', tags: [{ label: '新兴赛道' }, { label: '流量达标' }, { label: '黑马' }] };
  const products = [{ asin: 'B0H3TCQ2N2', title: 'Two', imageUrl: 'i2', price: 9 }, { asin: 'B0H56HW5K2', title: 'One', imageUrl: '', price: null }];
  const snap = Live.runSnapshot(lane, products, ['B0H3TCQ2N2', 'B0H56HW5K2']);
  const back = Live.fromSnapshot(snap);
  assert.strictEqual(back.lane.translation, '彩色玻璃拼图阳光捕捉器');
  assert.strictEqual(back.lane.weeklySearchVolume, 1520);
  assert.deepStrictEqual(back.lane.tags.map((t) => t.label), ['新兴赛道', '流量达标', '黑马']);
  assert.deepStrictEqual(back.products.map((p) => p.asin), ['B0H3TCQ2N2', 'B0H56HW5K2']);
  assert.strictEqual(back.products[0].title, 'Two');
  assert.strictEqual(Live.fromSnapshot(null), null);
}

// mixed submit: one reused + one fresh + one failed, report on the fresh task (e2e ASIN may be 10+ chars)
{
  const mixed = { id: 'task-mixed', asins: 'B0FRESH01AA+B0FAIL0001', status: '完成', report_path: 'reports/mixed.html', failed_asins: [{ asin: 'B0FAIL0001', reason: '评论库未收录' }] };
  const reused = [{ id: 'reuse-1', asins: 'B0H1C51SR2', status: '完成', report_path: 'reports/reuse.html' }];
  const o = Live.taskOutcome(mixed, { selected: ['B0H1C51SR2', 'B0FRESH01AA', 'B0FAIL0001'], reusedTasks: reused });
  assert.strictEqual(o.aggregate, true, 'mixed complete with report must aggregate');
  assert.ok(o.okAsins.includes('B0FRESH01AA'), o.okAsins);
  assert.ok(o.okAsins.includes('B0H1C51SR2'), o.okAsins);
  assert.deepStrictEqual(o.failed.map((f) => f.asin), ['B0FAIL0001']);
}

// completed report with partial skipped reviews (new voc-worker 0.8.9 shape)
{
  const t = {
    id: 'skip-1', asins: 'B0GYS14N76+B0GYS3SRWS', status: '完成', report_path: 'voc/skip-1-abcdefgh.html',
    failed_asins: [],
    sample_summary: {
      total: 200,
      perAsin: [
        { requestedAsin: 'B0GYS14N76', count: 100, reviewIndices: Array.from({ length: 100 }, (_, i) => i + 1) },
        { requestedAsin: 'B0GYS3SRWS', count: 100, reviewIndices: Array.from({ length: 100 }, (_, i) => i + 101) },
      ],
      skipped: { count: 1, reviews: [{ id: 99, asin: 'B0GYS14N76', reason: '产品使用对象格式不合规' }], byAsin: { B0GYS14N76: { skipped: 1, total: 100 }, B0GYS3SRWS: { skipped: 0, total: 100 } } },
      failed_asins: [],
    },
  };
  const o = Live.taskOutcome(t, { selected: t.asins.split('+') });
  assert.strictEqual(o.aggregate, true);
  assert.strictEqual(o.terminal, false);
  assert.deepStrictEqual(o.okAsins, ['B0GYS14N76', 'B0GYS3SRWS']);
  assert.deepStrictEqual(o.failed, []);
  assert.strictEqual(o.skippedCount, 1);
  assert.ok(/标注跳过 1 条/.test(o.notice), o.notice);
}

// entirely unusable ASIN via string failed_asins + sample_summary.skipped
{
  const t = {
    id: 'skip-all', asins: 'B0GOOD0001+B0SKIP0001', status: '完成', report_path: 'voc/skip-all-abcdefgh.html',
    failed_asins: ['B0SKIP0001'],
    sample_summary: {
      total: 20,
      perAsin: [
        { requestedAsin: 'B0GOOD0001', count: 10, reviewIndices: [1,2] },
        { requestedAsin: 'B0SKIP0001', count: 10, reviewIndices: [3,4] },
      ],
      skipped: { count: 10, reviews: [{ id: 3, asin: 'B0SKIP0001', reason: '无法标注' }], byAsin: { B0GOOD0001: { skipped: 0, total: 10 }, B0SKIP0001: { skipped: 10, total: 10 } } },
      failed_asins: ['B0SKIP0001'],
    },
  };
  const o = Live.taskOutcome(t, { selected: t.asins.split('+') });
  assert.strictEqual(o.aggregate, true);
  assert.deepStrictEqual(o.okAsins, ['B0GOOD0001']);
  assert.deepStrictEqual(o.failed.map((f) => f.asin), ['B0SKIP0001']);
  assert.ok(/1 个商品/.test(o.notice) && /标注跳过 10 条/.test(o.notice), o.notice);
}

console.log('voc-outcome tests passed');

