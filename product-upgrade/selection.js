'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ProductUpgradeSelection = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const MAX = 7;
  const URGENCY_RANK = { high: 3, mid: 2, low: 1 };
  const EASE_RANK = { easy: 1, mid: 2, hard: 3 };

  function normalizeAsin(raw) {
    const s = String(raw || '').trim().toUpperCase();
    return /^[A-Z0-9]{10}$/.test(s) ? s : null;
  }

  function hasKnownRating(p) {
    return p && p.starRating != null && Number.isFinite(Number(p.starRating));
  }

  function visibleProducts(products) {
    return (products || []).filter((p) => p && !p.manual && p.ratingCount != null && Number(p.ratingCount) >= 50);
  }

  visibleProducts.hiddenCount = function (products) {
    return (products || []).filter((p) => p && !p.manual).length - visibleProducts(products).length;
  };

  function listedProducts(products) {
    const catalog = visibleProducts(products);
    const manuals = (products || []).filter((p) => p && p.manual);
    const seen = new Set(catalog.map((p) => p.asin));
    return catalog.concat(manuals.filter((p) => !seen.has(p.asin)));
  }

  function mergeProducts(laneProducts, catalogProducts) {
    const map = new Map();
    const put = (p, fromLane) => {
      if (!p || !p.asin) return;
      const asin = String(p.asin);
      const prev = map.get(asin);
      if (!prev) {
        map.set(asin, { ...p, fromLane: !!fromLane });
        return;
      }
      const richer = (p.ratingCount || 0) > (prev.ratingCount || 0) || (p.imageUrl && !prev.imageUrl) ? p : prev;
      map.set(asin, { ...prev, ...richer, fromLane: prev.fromLane || !!fromLane });
    };
    (laneProducts || []).forEach((p) => put(p, true));
    (catalogProducts || []).forEach((p) => put(p, false));
    return [...map.values()];
  }

  function autoTick(visible, max) {
    const cap = max == null ? MAX : max;
    const known = [];
    const unknown = [];
    for (const p of visible || []) {
      if (p.ratingCount == null) continue;
      (hasKnownRating(p) ? known : unknown).push(p);
    }
    known.sort((a, b) => (Number(a.starRating) - Number(b.starRating)) || (Number(b.ratingCount) - Number(a.ratingCount)));
    unknown.sort((a, b) => Number(b.ratingCount) - Number(a.ratingCount));
    return known.concat(unknown).slice(0, cap).map((p) => p.asin);
  }

  function canSelect(selected, asin, max) {
    const cap = max == null ? MAX : max;
    if (selected.has(asin)) return true;
    return selected.size < cap;
  }

  function addManual(products, selected, raw, max) {
    const cap = max == null ? MAX : max;
    const asin = normalizeAsin(raw);
    if (!asin) return { ok: false, error: '请输入 10 位 ASIN。' };
    if (products.some((p) => p.asin === asin)) return { ok: false, error: '该 ASIN 已在名单中。' };
    products.unshift({ asin, title: asin, ratingCount: null, starRating: null, imageUrl: '', firstAvailableDate: null, price: null, fromLane: false, reused: false, manual: true });
    if (selected.size < cap) selected.add(asin);
    return { ok: true, asin };
  }

  function sortPoints(points) {
    return (points || []).slice().sort((a, b) => {
      const urgency = (URGENCY_RANK[b.urgency] || 0) - (URGENCY_RANK[a.urgency] || 0);
      if (urgency) return urgency;
      return (EASE_RANK[a.ease] || 9) - (EASE_RANK[b.ease] || 9);
    });
  }

  function filterPoints(points, filter) {
    const list = points || [];
    if (filter === 'voc') return list.filter((p) => p.source === 'voc');
    if (filter === 'ai') return list.filter((p) => p.source === 'ai');
    if (filter === 'feature_add') return list.filter((p) => p.needType === 'feature_add');
    return list.slice();
  }

  function estimateCost({ selected, reused, reviewsPerAsin, costPerNewAsin }) {
    const n = selected.length;
    const reuseSet = new Set(reused || []);
    const fresh = selected.filter((a) => !reuseSet.has(a)).length;
    const reviews = fresh * (reviewsPerAsin || 100);
    const low = fresh * (costPerNewAsin ? costPerNewAsin[0] : 0);
    const high = fresh * (costPerNewAsin ? costPerNewAsin[1] : 0);
    return { n, reused: n - fresh, fresh, reviews, low, high };
  }

  function catalogSummary({ visibleCount, hiddenBelow50, topN, topNFetched, laneOutside, manualCount }) {
    const n = topNFetched != null ? topNFetched : (topN || 48);
    const cap = topN || 48;
    const shown = visibleCount || 0;
    const hidden = hiddenBelow50 || 0;
    let text = `前 ${n} 个中评论≥50 的 ${shown} 个，隐藏 ${hidden} 个`;
    if (n < cap) text = `关键词返回 ${n} 个（不足 ${cap}），其中评论≥50 的 ${shown} 个，隐藏 ${hidden} 个`;
    const out = (laneOutside || []).length;
    if (out) text += `；赛道前10有 ${out} 个不在这 ${n} 名内，未展示`;
    if (manualCount) text += `；另有 ${manualCount} 个手动添加`;
    return text + '。';
  }

  return {
    MAX, URGENCY_RANK, EASE_RANK,
    normalizeAsin, visibleProducts, listedProducts, mergeProducts, autoTick, canSelect, addManual,
    sortPoints, filterPoints, estimateCost, catalogSummary, hasKnownRating,
  };
});
