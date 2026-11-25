'use strict';
const assert = require('assert');
const { extractSummaries } = require('../live.js');
const data = {
  reviews: [{ '序号': 1, text: 'RAW_SECRET_REVIEW' }],
  annotations: [
    { id: '1', '未满足需求': ['吸盘不牢', '掉块'] },
    { id: '2', '未满足需求': ['吸盘不牢'] },
  ],
  groups: { foo: 1 },
  journey: { productActions: [{ level: 'P0', text: '换挂钩' }] },
};
const html = `<html><script id="report-data" type="application/json">${JSON.stringify(data)}</script></html>`;
const s = extractSummaries(html);
assert.deepStrictEqual(s.unmetNeeds[0], { tag: '吸盘不牢', count: 2 });
assert.strictEqual(s.productActions[0].text, '换挂钩');
assert.ok(!JSON.stringify(s).includes('RAW_SECRET_REVIEW'));
assert.ok(!('reviews' in s));
assert.ok(!('annotations' in s));
console.log('extract-summaries.test.js passed');
