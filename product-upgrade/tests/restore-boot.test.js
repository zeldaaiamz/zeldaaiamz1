'use strict';
const assert = require('assert');
const Live = require('../live.js');

const DONE_RUN = {
  id: '5ad1fe35-2534-48ec-8785-d1fcfa607564',
  keyword: 'stain glass puzzle suncatcher',
  market: 'US',
  lane_id: '2e14d6a36a08021128a6f819110444ed',
  asins: ['B0H1C51SR2'],
  voc_task_ids: ['d193603b-f3d0-4605-9a4f-430ba30285f6'],
  status: 'done',
};

assert.ok(typeof Live.planLiveBoot === 'function', 'planLiveBoot should be exported');

{
  const plan = Live.planLiveBoot({
    search: '?live=1&run=5ad1fe35-2534-48ec-8785-d1fcfa607564&view=results',
    run: DONE_RUN,
  });
  assert.strictEqual(plan.skipCatalog, true, 'done run with run-only URL must not call catalog');
  assert.strictEqual(plan.view, 'results');
  assert.strictEqual(plan.runId, DONE_RUN.id);
  assert.strictEqual(plan.catalog.keyword, 'stain glass puzzle suncatcher');
  assert.strictEqual(plan.catalog.market, 'US');
  assert.strictEqual(plan.catalog.lane, DONE_RUN.lane_id);
}

{
  const plan = Live.planLiveBoot({
    search: '?live=1&run=5ad1fe35-2534-48ec-8785-d1fcfa607564&view=results',
    run: null,
  });
  assert.strictEqual(plan.loadRun, true);
  assert.strictEqual(plan.skipCatalog, true, 'must load the run before any catalog call');
}

{
  const plan = Live.planLiveBoot({
    search: '?live=1&run=abc&view=voc',
    run: { id: 'abc', status: 'voc', keyword: 'k', market: 'US', voc_task_ids: ['t1'], asins: ['B0AAAAAAAA'] },
  });
  assert.strictEqual(plan.view, 'voc');
  assert.strictEqual(plan.skipCatalog, true);
}

{
  const plan = Live.planLiveBoot({
    search: '?live=1&run=abc',
    run: { id: 'abc', status: 'aggregating', keyword: 'k', market: 'US', voc_task_ids: [], asins: ['B0AAAAAAAA'] },
  });
  assert.strictEqual(plan.view, 'voc');
  assert.strictEqual(plan.skipCatalog, true);
}

{
  const plan = Live.planLiveBoot({
    search: '?live=1&run=abc',
    run: { id: 'abc', status: 'pick', keyword: 'stain glass puzzle suncatcher', market: 'US', lane_id: 'lane-1', asins: ['B0AAAAAAAA'] },
  });
  assert.strictEqual(plan.view, 'pick');
  assert.strictEqual(plan.skipCatalog, false);
  assert.strictEqual(plan.catalog.keyword, 'stain glass puzzle suncatcher');
  assert.strictEqual(plan.catalog.lane, 'lane-1');
}

{
  const plan = Live.planLiveBoot({
    search: '?live=1&kw=from-url&market=UK&lane=L1',
    run: null,
  });
  assert.strictEqual(plan.loadRun, false);
  assert.strictEqual(plan.skipCatalog, false);
  assert.strictEqual(plan.view, 'pick');
  assert.strictEqual(plan.catalog.keyword, 'from-url');
  assert.strictEqual(plan.catalog.market, 'UK');
}

{
  assert.ok(typeof Live.restorableSearch === 'function', 'restorableSearch should be exported');
  const qs = Live.restorableSearch({
    live: true,
    runId: DONE_RUN.id,
    view: 'results',
    keyword: DONE_RUN.keyword,
    market: DONE_RUN.market,
    lane: DONE_RUN.lane_id,
    currentSearch: '',
  });
  assert.match(qs, /run=5ad1fe35-2534-48ec-8785-d1fcfa607564/);
  assert.match(qs, /live=1/);
  assert.match(qs, /view=results/);
  // A written URL must still restore if someone opens it with only run + live
  const stripped = 'live=1&run=' + DONE_RUN.id + '&view=results';
  const plan = Live.planLiveBoot({ search: '?' + stripped, run: DONE_RUN });
  assert.strictEqual(plan.skipCatalog, true);
  assert.strictEqual(plan.view, 'results');
  // even the full written URL is restorable
  const planFull = Live.planLiveBoot({ search: '?' + qs, run: DONE_RUN });
  assert.strictEqual(planFull.view, 'results');
  assert.strictEqual(planFull.skipCatalog, true);
}

{
  const packed = {
    run: DONE_RUN,
    points: [
      { id: 'voc-1', source: 'voc', need_type: 'improve', urgency: 'high', ease: 'easy', title: '挂钩不稳', is_user_added: false },
      { id: 'mine-9', source: 'mine', need_type: 'improve', urgency: 'mid', ease: 'mid', title: '窗框容易刮花', is_user_added: true },
    ],
    plans: [
      { id: 'plan-1', cost_tier: '低', cost_order: 1, title: '加强挂钩', is_user_added: false },
      { id: 'plan-r1', cost_tier: '低', cost_order: 1, title: '重新生成：加固挂钩方案', is_user_added: false },
      { id: 'plan-u1', cost_tier: '中', cost_order: 2, title: '我添加的方案', is_user_added: true },
    ],
  };
  const split = Live.splitRunRecords(packed);
  assert.deepStrictEqual(split.points.map((p) => p.id), ['voc-1']);
  assert.deepStrictEqual(split.extraPoints.map((p) => p.id), ['mine-9']);
  assert.ok(split.plans.some((p) => p.title.includes('重新生成') || p.title === '加强挂钩'));
  assert.deepStrictEqual(split.extraPlans.map((p) => p.title), ['我添加的方案']);
  assert.ok(split.extraPoints[0].source === 'mine');
}

console.log('restore-boot.test.js passed');
