'use strict';
const assert = require('assert');
const Live = require('../live.js');

const F1_FAILED = {
  id: 'd19cb635-5513-4259-9e15-8b8cadc4317b',
  asins: 'B0GYS14N76+B0GYS3SRWS+B0GYS45FR3+B0H3TBR8G5+B0H3TCQ2N2+B0H3TPYH41+B0H56HW5K2',
  status: '失败', execution_phase: '标注', collected_count: 600, annotated_count: 99,
  reviews_per_asin: 100, review_scope: 'include_variants', report_path: null,
  failure_reason: '标注连续两次失败，等待核对：标签格式不符合维度约束：评论 99 / 产品使用对象，最多5个，每个2–8字',
  duplicate_of: null,
};
const wanted = F1_FAILED.asins.split('+');

assert.strictEqual(Live.isRecoverableFailedTask(F1_FAILED), true);
assert.strictEqual(Live.isRecoverableFailedTask({ ...F1_FAILED, failure_reason: '评论库未收录该产品' }), false);
assert.strictEqual(Live.isRecoverableFailedTask({ ...F1_FAILED, execution_phase: null }), false);
assert.strictEqual(Live.isRecoverableFailedTask({ ...F1_FAILED, status: '完成', report_path: 'x' }), false);

{
  const hit = Live.relabelFromTasks([F1_FAILED], wanted, { count: 100, scope: 'include_variants' });
  assert.ok(hit);
  assert.strictEqual(hit.taskId, F1_FAILED.id);
  assert.strictEqual(hit.collected, 600);
  assert.strictEqual(hit.annotated, 99);
  assert.strictEqual(Live.relabelFromTasks([F1_FAILED], wanted.slice(0, 3), { count: 100, scope: 'include_variants' }), null);
  assert.strictEqual(Live.relabelFromTasks([F1_FAILED], wanted, { count: 200, scope: 'include_variants' }), null);
  const cost = Live.relabelCostEstimate(hit);
  assert.strictEqual(cost.remainingReviews, 501);
  assert.strictEqual(cost.remainingBatches, 21);
  assert.ok(cost.low > 0 && cost.high >= cost.low);
  assert.ok(cost.high < 3.8, 'relabel must be cheaper than a full 7-ASIN recapture');
}

{
  const completed = { id: 'done', asins: F1_FAILED.asins, status: '完成', report_path: 'voc/x.html', reviews_per_asin: 100, review_scope: 'include_variants', collected_count: 600 };
  assert.strictEqual(Live.relabelFromTasks([completed], wanted, { count: 100, scope: 'include_variants' }), null);
}

async function submitWithMock(task) {
  const calls = [];
  const client = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (name === 'voc_submit_task') return { data: { ...task }, error: null };
      if (name === 'voc_manage_task') return { data: { ...task, status: '标注中', failure_reason: null, execution_phase: '标注' }, error: null };
      return { data: null, error: new Error('unexpected '+name) };
    },
  };
  const out = await Live.submitVoc(client, wanted, 'stain glass puzzle suncatcher');
  return { out, calls };
}

(async () => {
  const recovered = await submitWithMock(F1_FAILED);
  assert.ok(recovered.calls.some((c) => c.name === 'voc_submit_task'));
  assert.ok(recovered.calls.some((c) => c.name === 'voc_manage_task' && c.args.p_action === 'recover' && c.args.p_id === F1_FAILED.id));
  assert.strictEqual(recovered.out.status, '标注中');
  assert.strictEqual(recovered.out.id, F1_FAILED.id);

  const already = await submitWithMock({ ...F1_FAILED, status: '标注中', failure_reason: null });
  assert.ok(already.calls.every((c) => c.name !== 'voc_manage_task'));
  assert.strictEqual(already.out.status, '标注中');

  const fresh = await submitWithMock({ id: '11111111-1111-4111-8111-111111111111', status: '排队中', asins: wanted.join('+') });
  assert.ok(fresh.calls.every((c) => c.name !== 'voc_manage_task'));
  assert.strictEqual(fresh.out.status, '排队中');
  console.log('relabel.test.js passed');
})().catch((err) => { console.error(err); process.exit(1); });
