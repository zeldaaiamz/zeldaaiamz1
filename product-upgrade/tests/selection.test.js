'use strict';
const assert = require('assert');
const {
  normalizeAsin,
  visibleProducts,
  mergeProducts,
  autoTick,
  canSelect,
  addManual,
  sortPoints,
  filterPoints,
  estimateCost,
  catalogSummary,
  listedProducts,
} = require('../selection.js');

function p(asin, reviews, rating, extra) {
  return { asin, ratingCount: reviews, starRating: rating, title: asin, ...extra };
}

// A3 + A1 + A2
{
  const list = visibleProducts([
    p('B000000001', 49),
    p('B000000002', 50),
    p('B000000003', 51),
    p('B000000004', null),
    p('B000000005', undefined),
  ]);
  assert.deepStrictEqual(list.map((x) => x.asin), ['B000000002', 'B000000003']);
  assert.strictEqual(visibleProducts.hiddenCount([
    p('B000000001', 49), p('B000000002', 50), p('B000000004', null),
  ]), 2);
  console.log('A1-A3 hide <50 and missing ok');
}

// A4 auto-tick
{
  const vis = [
    p('LOWREV', 100, 3.0),
    p('HIGHREV', 5000, 4.8),
    p('MIDHI', 1000, 4.6),
    p('MIDLO', 1000, 3.2),
    p('A', 200, 4.0),
    p('B', 180, 4.1),
    p('C', 170, 4.2),
    p('D', 160, 2.0),
    p('E', 90, 1.0),
  ];
  const picked = autoTick(vis, 7);
  assert.strictEqual(picked.length, 7);
  // known rating ascending, then reviews desc; unknown ratings would be last
  assert.deepStrictEqual(picked, ['E', 'D', 'LOWREV', 'MIDLO', 'A', 'B', 'C']);
  console.log('A4 auto-tick order ok');
}

// A5 fewer than 7
{
  const vis = [p('X', 80, 4), p('Y', 60, 3)];
  assert.deepStrictEqual(autoTick(vis, 7), ['Y', 'X']);
  console.log('A5 short list ok');
}

// A6 max 7
{
  const selected = new Set(autoTick(Array.from({ length: 10 }, (_, i) => p('B00000000' + i, 100 + i, 4)), 7));
  assert.strictEqual(selected.size, 7);
  assert.strictEqual(canSelect(selected, 'B0NEW00001', 7), false);
  assert.strictEqual(canSelect(selected, [...selected][0], 7), true); // already selected can stay
  const next = new Set();
  assert.strictEqual(canSelect(next, 'B0NEW00001', 7), true);
  console.log('A6 max 7 ok');
}

// A7 A8 manual ASIN
{
  const products = [p('B0H2DKG7TG', 216, 3.6)];
  const selected = new Set(['B0H2DKG7TG']);
  const r1 = addManual(products, selected, 'b0h2dkg7tg', 7);
  assert.strictEqual(r1.ok, false);
  assert.match(r1.error, /已在/);
  const r2 = addManual(products, selected, 'bad', 7);
  assert.strictEqual(r2.ok, false);
  const r3 = addManual(products, selected, 'B0MANUAL01', 7);
  assert.strictEqual(r3.ok, true);
  assert.strictEqual(products[0].asin, 'B0MANUAL01');
  assert.strictEqual(products[0].manual, true);
  assert.ok(selected.has('B0MANUAL01'));
  assert.strictEqual(normalizeAsin(' B0MANUAL01 '), 'B0MANUAL01');
  assert.strictEqual(normalizeAsin('B0MANUAL0'), null);
  assert.strictEqual(normalizeAsin('B0manual01'), 'B0MANUAL01');
  console.log('A7-A8 manual ASIN ok');
}

// A9 A12 merge
{
  const lane = [p('B0LANE0001', 80, 4, { title: 'lane' }), p('B0BOTH0001', 90, 4, { title: 'lane-both' })];
  const cat = [p('B0BOTH0001', 200, 3.5, { title: 'catalog-both', imageUrl: 'https://m.media-amazon.com/x.jpg' }), p('B0CAT00001', 70, 4)];
  const merged = mergeProducts(lane, cat);
  const asins = merged.map((x) => x.asin);
  assert.strictEqual(asins.filter((a) => a === 'B0BOTH0001').length, 1);
  const both = merged.find((x) => x.asin === 'B0BOTH0001');
  assert.strictEqual(both.fromLane, true);
  assert.strictEqual(both.ratingCount, 200); // prefer richer catalog row
  assert.ok(merged.find((x) => x.asin === 'B0LANE0001').fromLane);
  assert.strictEqual(merged.find((x) => x.asin === 'B0CAT00001').fromLane, false);
  const ticks = autoTick(visibleProducts(merged), 7);
  assert.ok(ticks.includes('B0BOTH0001'));
  console.log('A9 A12 merge/fromLane ok');
}

// A10 sort
{
  const pts = [
    { id: 'a', urgency: 'low', ease: 'easy', title: 'low-easy' },
    { id: 'b', urgency: 'high', ease: 'hard', title: 'high-hard', needType: 'feature_add' },
    { id: 'c', urgency: 'high', ease: 'easy', title: 'high-easy' },
    { id: 'd', urgency: 'mid', ease: 'mid', title: 'mid-mid' },
    { id: 'e', urgency: 'mid', ease: 'easy', title: 'mid-easy', needType: 'feature_add' },
  ];
  assert.deepStrictEqual(sortPoints(pts).map((x) => x.id), ['c', 'b', 'e', 'd', 'a']);
  console.log('A10 sort ok');
}

// A11 filters keep global rank
{
  const pts = sortPoints([
    { id: 'v1', source: 'voc', needType: 'improve', urgency: 'high', ease: 'easy' },
    { id: 'a1', source: 'ai', needType: 'feature_add', urgency: 'mid', ease: 'mid' },
    { id: 'v2', source: 'voc', needType: 'feature_add', urgency: 'low', ease: 'hard' },
  ]);
  const ranked = pts.map((p, i) => ({ ...p, rank: i + 1 }));
  const add = filterPoints(ranked, 'feature_add');
  assert.deepStrictEqual(add.map((x) => x.id), ['a1', 'v2']);
  assert.deepStrictEqual(add.map((x) => x.rank), [2, 3]);
  assert.strictEqual(filterPoints(ranked, 'voc').length, 2);
  assert.strictEqual(filterPoints(ranked, 'ai').length, 1);
  assert.strictEqual(filterPoints(ranked, 'all').length, 3);
  console.log('A11 filters ok');
}

// cost estimate
{
  const e = estimateCost({ selected: ['A', 'B', 'C'], reused: ['C'], reviewsPerAsin: 100, costPerNewAsin: [0.543, 0.586] });
  assert.strictEqual(e.fresh, 2);
  assert.strictEqual(e.reviews, 200);
  assert.ok(Math.abs(e.low - 1.086) < 1e-9);
  console.log('cost estimate ok');
}

// A4b unknown rating last, even with huge review counts
{
  const vis = [
    p('NORATE1', 5000, null),
    p('NORATE2', 8000, undefined),
    p('LOW', 217, 3.6),
    p('LOW2', 217, 3.6),
    p('MID', 80, 4.2),
    p('HIGH', 9000, 4.9),
  ];
  const picked = autoTick(vis, 7);
  assert.deepStrictEqual(picked.slice(0, 4), ['LOW', 'LOW2', 'MID', 'HIGH']);
  assert.deepStrictEqual(picked.slice(4), ['NORATE2', 'NORATE1']);
  assert.deepStrictEqual(autoTick(vis, 4), ['LOW', 'LOW2', 'MID', 'HIGH']);
  console.log('A4b unknown rating last ok');
}

// manual items bypass ≥50, not counted in visible catalog
{
  const catalog = [p('B000000002', 80, 4), p('B000000003', 20, 3)];
  const selected = new Set();
  const r = addManual(catalog, selected, 'B0H1C51SR2', 7);
  assert.strictEqual(r.ok, true);
  const added = catalog.find((x) => x.asin === 'B0H1C51SR2');
  added.ratingCount = 27;
  added.starRating = 4.0;
  assert.strictEqual(visibleProducts(catalog).length, 1);
  assert.ok(!visibleProducts(catalog).some((x) => x.asin === 'B0H1C51SR2'));
  const listed = listedProducts(catalog);
  assert.ok(listed.some((x) => x.asin === 'B0H1C51SR2' && x.manual));
  assert.strictEqual(listed.length, 2);
  const text = catalogSummary({ visibleCount: 1, hiddenBelow50: 1, topN: 48, topNFetched: 48, laneOutside: [], manualCount: 1 });
  assert.match(text, /前 48 个中评论≥50 的 1 个，隐藏 1 个/);
  assert.match(text, /另有 1 个手动添加/);
  assert.ok(!/评论≥50 的 2/.test(text));
  console.log('manual count separate ok');
}

{
  const text = catalogSummary({ visibleCount: 37, hiddenBelow50: 11, topN: 48, topNFetched: 48, laneOutside: ['B0OUT00001'], manualCount: 0 });
  assert.match(text, /前 48 个中评论≥50 的 37 个，隐藏 11 个/);
  assert.match(text, /赛道前10有 1 个不在这 48 名内，未展示/);
  console.log('catalog summary ok');
}

// reused cost is zero
{
  const e = estimateCost({ selected: ['B0H1C51SR2'], reused: ['B0H1C51SR2'], reviewsPerAsin: 100, costPerNewAsin: [0.543, 0.586] });
  assert.strictEqual(e.fresh, 0);
  assert.strictEqual(e.reused, 1);
  assert.strictEqual(e.low, 0);
  assert.strictEqual(e.high, 0);
  console.log('reused cost zero ok');
}

console.log('selection.test.js all passed');
