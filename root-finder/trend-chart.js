/* 赛道流量趋势：排序与轻量 SVG 折线图（无第三方图表库）。 */
(function (root) {
  const COLORS = [
    "#244b3d", "#c45c26", "#2a6f97", "#8a4f7d", "#b08900",
    "#3d6b4f", "#9b2335", "#4c6e91", "#6b4f3a", "#1d7a5f",
  ];
  const DEFAULT_CHECKED_N = 6;

  function sortLanes(lanes) {
    return (lanes || []).slice().sort((a, b) => {
      const av = a && a.latest_volume, bv = b && b.latest_volume;
      const aMissing = av == null, bMissing = bv == null;
      if (aMissing !== bMissing) return aMissing ? 1 : -1;
      if (!aMissing && bv !== av) return Number(bv) - Number(av);
      return String((a && a.keyword) || "").localeCompare(String((b && b.keyword) || ""), "en");
    });
  }

  function defaultChecked(lanes, n) {
    const limit = n == null ? DEFAULT_CHECKED_N : n;
    return sortLanes(lanes).filter((r) => r && r.latest_volume != null).slice(0, limit).map((r) => r.keyword);
  }

  function visibleLanes(lanes, selected) {
    const allow = new Set(selected || []);
    return sortLanes(lanes).filter((r) => allow.has(r.keyword));
  }

  function formatVolume(v) {
    if (v == null || Number.isNaN(Number(v))) return "—";
    return Math.round(Number(v)).toLocaleString("en-US");
  }

  function parseDay(d) {
    const t = Date.parse(String(d).slice(0, 10) + "T00:00:00Z");
    return Number.isNaN(t) ? null : t;
  }

  function weekTicks(start, end, maxTicks) {
    const a = parseDay(start), b = parseDay(end);
    if (a == null || b == null || b < a) return [];
    const n = maxTicks || 8;
    const span = b - a;
    if (span <= 0) return [String(start).slice(0, 10)];
    const out = [];
    for (let i = 0; i < n; i++) {
      const t = a + Math.round((span * i) / (n - 1));
      const d = new Date(t);
      const iso = d.toISOString().slice(0, 10);
      if (!out.includes(iso)) out.push(iso);
    }
    return out;
  }

  function colorFor(index) {
    return COLORS[index % COLORS.length];
  }

  function yTicks(max, count) {
    if (!max || max <= 0) return [0];
    const nice = [1, 2, 2.5, 5, 10];
    const raw = max / (count || 4);
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    let step = pow;
    for (const n of nice) {
      if (n * pow >= raw) { step = n * pow; break; }
    }
    const ticks = [];
    for (let v = 0; v <= max * 1.02; v += step) ticks.push(v);
    if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
    return ticks;
  }

  function dateRange(lanes) {
    let start = null, end = null;
    for (const lane of lanes || []) {
      for (const p of (lane && lane.series) || []) {
        const d = String(p.date || "").slice(0, 10);
        if (!d) continue;
        if (!start || d < start) start = d;
        if (!end || d > end) end = d;
      }
    }
    return { start, end };
  }

  function nearestPoint(lane, day) {
    const series = (lane && lane.series) || [];
    if (!series.length) return null;
    const target = parseDay(day);
    let best = series[0], bestDist = Infinity;
    for (const p of series) {
      const t = parseDay(p.date);
      if (t == null) continue;
      const dist = Math.abs(t - target);
      if (dist < bestDist) { best = p; bestDist = dist; }
    }
    return best;
  }

  function escapeAttr(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function polylineFor(lane, xOf, yOf) {
    const pts = [];
    for (const p of (lane.series || [])) {
      const t = parseDay(p.date);
      if (t == null || p.volume == null) continue;
      pts.push(xOf(t).toFixed(1) + "," + yOf(Number(p.volume)).toFixed(1));
    }
    return pts.join(" ");
  }

  function renderChartSvg(lanes, options) {
    const opts = options || {};
    const w = opts.width || 900;
    const h = opts.height || 360;
    const pad = { l: 64, r: 28, t: 18, b: 40 };
    const innerW = w - pad.l - pad.r;
    const innerH = h - pad.t - pad.b;
    const range = dateRange(lanes);
    if (!range.start || !lanes.length) {
      return `<svg class="trend-chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="暂无趋势数据">
        <text x="${w / 2}" y="${h / 2}" text-anchor="middle" fill="#718078" font-size="14">勾选左侧赛道后在这里对比周搜索量</text>
      </svg>`;
    }
    const t0 = parseDay(range.start);
    const t1 = parseDay(range.end);
    const span = Math.max(t1 - t0, 1);
    const maxVol = Math.max(1, ...lanes.flatMap((l) => (l.series || []).map((p) => Number(p.volume) || 0)));
    const yMax = yTicks(maxVol, 4);
    const top = yMax[yMax.length - 1] || maxVol;
    const xOf = (t) => pad.l + ((t - t0) / span) * innerW;
    const yOf = (v) => pad.t + innerH - (v / top) * innerH;
    const grid = yMax.map((v) => {
      const y = yOf(v);
      return `<line x1="${pad.l}" x2="${w - pad.r}" y1="${y}" y2="${y}" stroke="#e5e9e4"></line>
        <text x="${pad.l - 8}" y="${y + 4}" text-anchor="end" fill="#718078" font-size="11">${escapeAttr(formatVolume(v))}</text>`;
    }).join("");
    const xt = weekTicks(range.start, range.end, 7).map((d) => {
      const x = xOf(parseDay(d));
      const label = d.slice(0, 7);
      const anchor = x > w - pad.r - 24 ? "end" : (x < pad.l + 24 ? "start" : "middle");
      return `<text x="${x}" y="${h - 14}" text-anchor="${anchor}" fill="#718078" font-size="11">${label}</text>`;
    }).join("");
    const lines = lanes.map((lane, i) => {
      const color = colorFor((opts.colorIndex && opts.colorIndex[lane.keyword]) || i);
      const pts = polylineFor(lane, xOf, yOf);
      if (!pts) return "";
      return `<polyline fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="${pts}"></polyline>`;
    }).join("");
    return `<svg class="trend-chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="各赛道 ABA 周搜索量折线对比">
      <rect x="${pad.l}" y="${pad.t}" width="${innerW}" height="${innerH}" fill="#fff"></rect>
      ${grid}
      ${lines}
      <line x1="${pad.l}" x2="${pad.l}" y1="${pad.t}" y2="${h - pad.b}" stroke="#c5cec6"></line>
      <line x1="${pad.l}" x2="${w - pad.r}" y1="${h - pad.b}" y2="${h - pad.b}" stroke="#c5cec6"></line>
      ${xt}
    </svg>`;
  }

  const api = {
    COLORS, DEFAULT_CHECKED_N,
    sortLanes, defaultChecked, visibleLanes, formatVolume, weekTicks,
    colorFor, dateRange, nearestPoint, renderChartSvg, parseDay, yTicks,
  };
  root.sortLanes = sortLanes;
  root.defaultChecked = defaultChecked;
  root.visibleLanes = visibleLanes;
  root.formatVolume = formatVolume;
  root.weekTicks = weekTicks;
  root.TrendChart = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
