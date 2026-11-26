'use strict';
const assert = require('assert');
const { asinsOf, isReusableTask, reuseFromTasks } = require('../live.js');

assert.deepStrictEqual(asinsOf({ asins: 'B0H1C51SR2' }), ['B0H1C51SR2']);
assert.deepStrictEqual(asinsOf({ asins: 'b0h1c51sr2+B0ABCDEF01' }), ['B0H1C51SR2', 'B0ABCDEF01']);
assert.strictEqual(isReusableTask({ status: '完成', report_path: 'u/x.html' }), true);
assert.strictEqual(isReusableTask({ status: '完成' }), false);
assert.strictEqual(isReusableTask({ status: '标注中', report_path: 'u/x.html' }), false);
assert.strictEqual(isReusableTask({ status: '失败', collected_count: 600, report_path: null }), false);

{
  const tasks = [
    { id: 'd193603b', asins: 'B0H1C51SR2', status: '完成', reviews_per_asin: 100, review_scope: 'include_variants', report_path: 'user/d193603b.html', collected_count: 30 },
    { id: 'other', asins: 'B0H1C51SR2', status: '完成', reviews_per_asin: 100, review_scope: 'asin_only', report_path: 'user/other.html', collected_count: 100 },
  ];
  const map = reuseFromTasks(tasks, ['b0h1c51sr2']);
  assert.ok(map.B0H1C51SR2);
  assert.strictEqual(map.B0H1C51SR2.taskId, 'd193603b'); // prefer include_variants even if fewer reviews
  assert.strictEqual(map.B0H1C51SR2.partial, true);
  assert.strictEqual(map.B0H1C51SR2.collected, 30);
  assert.strictEqual(map.B0H1C51SR2.target, 100);
  console.log('single-ASIN partial report reusable ok');
}

{
  const map = reuseFromTasks([
    { id: 'no-report', asins: 'B0H1C51SR2', status: '完成', reviews_per_asin: 100, review_scope: 'include_variants', report_path: null, collected_count: 30 },
  ], ['B0H1C51SR2']);
  assert.strictEqual(map.B0H1C51SR2, undefined);
  console.log('no report not reused ok');
}

console.log('reuse.test.js passed');
