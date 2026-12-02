/* 赛道流量趋势：每行一张近 52 周迷你图。纯函数 + 内联 SVG，不引入图表库。 */
(function (root) {
  const SPARK = { w: 330, h: 130, pad: { l: 6, t: 10, r: 118, b: 26 } };
  const FULL = { w: 760, h: 200, pad: { l: 44, t: 16, r: 16, b: 28 } };
  const GREEN = "#1a9a58";
  const ORANGE = "#e0861a";
  const MUTED = "#718078";
  const UP = "#1a9a58";
  const DOWN = "#c43c2c";
  const WEEKS = 52;

  function escapeAttr(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function parseDay(s) {
    const p = String(s || "").slice(0, 10).split("-").map(Number);
    if (p.length < 3 || !p[0]) return null;
    return new Date(p[0], p[1] - 1, p[2]);
  }

  function formatDay(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function addWeeks(dateStr, n) {
    const d = parseDay(dateStr);
    if (!d) return null;
    d.setDate(d.getDate() + n * 7);
    return formatDay(d);
  }

  function formatVolume(v) {
    if (v == null || v === "" || Number.isNaN(Number(v))) return "—";
    const n = Number(v);
    const rounded = Math.abs(n) >= 100 ? Math.round(n) : n;
    return rounded.toLocaleString("en-US", { maximumFractionDigits: 0 });
  }

  function formatYoy(yoy) {
    if (yoy == null || !Number.isFinite(yoy)) return "—";
    const pct = Math.round(yoy * 100);
    if (pct > 0) return "同比+" + pct + "%↑";
    if (pct < 0) return "同比" + pct + "%↓";
    return "同比0%";
  }

  function yoyTone(yoy) {
    if (yoy == null || !Number.isFinite(yoy)) return "flat";
    if (yoy > 0) return "up";
    if (yoy < 0) return "down";
    return "flat";
  }

  function seriesMap(series) {
    const m = new Map();
    (series || []).forEach((p) => {
      if (!p || p.date == null) return;
      m.set(String(p.date).slice(0, 10), p.volume);
    });
    return m;
  }

  function buildSpark(series) {
    const pts = (series || []).filter((p) => p && p.date);
    if (!pts.length) {
      return {
        points: [], latest: null, latestDate: null,
        priorLatest: null, priorLatestDate: null, yoy: null,
      };
    }
    const latestDate = String(pts[pts.length - 1].date).slice(0, 10);
    const map = seriesMap(pts);
    const latest = map.has(latestDate) ? map.get(latestDate) : pts[pts.length - 1].volume;
    const priorLatestDate = addWeeks(latestDate, -(WEEKS));
    const priorLatest = map.has(priorLatestDate) ? map.get(priorLatestDate) : null;
    const points = [];
    for (let i = WEEKS - 1; i >= 0; i--) {
      const date = addWeeks(latestDate, -i);
      const priorDate = addWeeks(date, -WEEKS);
      points.push({
        date,
        volume: map.has(date) ? map.get(date) : null,
        priorDate,
        priorVolume: map.has(priorDate) ? map.get(priorDate) : null,
      });
    }
    let yoy = null;
    if (priorLatest != null && Number(priorLatest) !== 0 && latest != null) {
      yoy = (Number(latest) - Number(priorLatest)) / Number(priorLatest);
    }
    return { points, latest, latestDate, priorLatest, priorLatestDate, yoy };
  }

  function sortLanes(lanes, opts) {
    const key = (opts && opts.key) || "volume";
    const dir = (opts && opts.dir) === "asc" ? 1 : -1;
    const rows = (lanes || []).slice();
    rows.sort((a, b) => {
      if (key === "yoy") {
        const ay = a.yoy, by = b.yoy;
        const am = ay == null || !Number.isFinite(ay);
        const bm = by == null || !Number.isFinite(by);
        if (am && bm) return String(a.keyword || "").localeCompare(String(b.keyword || ""));
        if (am) return 1;
        if (bm) return -1;
        if (ay !== by) return ay < by ? -dir : dir;
      } else {
        const av = a.latest_volume, bv = b.latest_volume;
        const am = av == null, bm = bv == null;
        if (am && bm) return String(a.keyword || "").localeCompare(String(b.keyword || ""));
        if (am) return 1;
        if (bm) return -1;
        if (av !== bv) return av < bv ? -dir : dir;
      }
      return String(a.keyword || "").localeCompare(String(b.keyword || ""));
    });
    return rows;
  }

  function enrichLane(row, translations) {
    const spark = buildSpark(row.series);
    const translation = (row.translation || (translations && (translations[row.keyword] || translations[String(row.keyword || "").toLowerCase()])) || "").trim();
    return Object.assign({}, row, spark, {
      translation: translation || "",
      yoyText: formatYoy(spark.yoy),
      yoyTone: yoyTone(spark.yoy),
    });
  }

  function layout(kind) {
    return kind === "full" ? FULL : SPARK;
  }

  function scaleY(values, top, height) {
    const nums = values.filter((v) => v != null && !Number.isNaN(Number(v))).map(Number);
    const max = nums.length ? Math.max.apply(null, nums) : 0;
    const hi = max > 0 ? max : 1;
    return {
      max: hi,
      yOf(v) {
        if (v == null || Number.isNaN(Number(v))) return null;
        const t = Number(v) / hi;
        return top + height * (1 - t);
      },
    };
  }

  function xOfIndex(i, n, left, width) {
    if (n <= 1) return left + width;
    return left + (width * i) / (n - 1);
  }

  function polylineFrom(coords) {
    const chunks = [];
    let cur = [];
    coords.forEach((c) => {
      if (!c) {
        if (cur.length) { chunks.push(cur); cur = []; }
        return;
      }
      cur.push(c);
    });
    if (cur.length) chunks.push(cur);
    return chunks
      .filter((c) => c.length >= 2)
      .map((c) => c.map((p) => p.x.toFixed(1) + "," + p.y.toFixed(1)).join(" "));
  }

  function renderSparkSvg(spark, opts) {
    const cfg = SPARK;
    const w = (opts && opts.w) || cfg.w;
    const h = (opts && opts.h) || cfg.h;
    const pad = cfg.pad;
    const points = (spark && spark.points) || [];
    const innerW = w - pad.l - pad.r;
    const innerH = h - pad.t - pad.b;
    const vals = [];
    points.forEach((p) => { vals.push(p.volume, p.priorVolume); });
    const sy = scaleY(vals, pad.t, innerH);
    const n = Math.max(points.length, 2);
    const xOf = (i) => xOfIndex(i, n, pad.l, innerW);
    const curCoords = points.map((p, i) => {
      const y = sy.yOf(p.volume);
      return y == null ? null : { x: xOf(i), y };
    });
    const priorCoords = points.map((p, i) => {
      const y = sy.yOf(p.priorVolume);
      return y == null ? null : { x: xOf(i), y };
    });
    const curLines = polylineFrom(curCoords).map((pts) =>
      `<polyline fill="none" stroke="${GREEN}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" points="${pts}"></polyline>`
    ).join("");
    const priorLines = polylineFrom(priorCoords).map((pts) =>
      `<polyline fill="none" stroke="${ORANGE}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" points="${pts}"></polyline>`
    ).join("");

    let endMarks = "";
    const lastCur = [...curCoords].reverse().find(Boolean);
    const lastPrior = [...priorCoords].reverse().find(Boolean);
    if (lastCur) {
      const tailX = Math.min(lastCur.x + 14, w - pad.r + 8);
      endMarks += `<line x1="${lastCur.x.toFixed(1)}" y1="${lastCur.y.toFixed(1)}" x2="${tailX.toFixed(1)}" y2="${lastCur.y.toFixed(1)}" stroke="${GREEN}" stroke-width="1.4" stroke-dasharray="3 2"></line>`;
      endMarks += `<circle cx="${lastCur.x.toFixed(1)}" cy="${lastCur.y.toFixed(1)}" r="2.6" fill="${GREEN}"></circle>`;
      const tone = yoyTone(spark && spark.yoy);
      const yoyColor = tone === "down" ? DOWN : (tone === "up" ? UP : MUTED);
      const vol = formatVolume(spark && spark.latest);
      const yoy = formatYoy(spark && spark.yoy);
      let labelY = lastCur.y - 10;
      if (labelY < 12) labelY = 12;
      if (labelY > h - 36) labelY = h - 36;
      const lx = tailX + 4;
      endMarks += `<text x="${lx.toFixed(1)}" y="${labelY.toFixed(1)}" fill="${GREEN}" font-size="10.5" font-weight="700">${escapeAttr(vol)}</text>`;
      endMarks += `<text x="${lx.toFixed(1)}" y="${(labelY + 12).toFixed(1)}" fill="${yoyColor}" font-size="10">${escapeAttr(yoy)}</text>`;
    }
    if (lastPrior) {
      const baseY = h - 8;
      endMarks += `<circle cx="${lastPrior.x.toFixed(1)}" cy="${lastPrior.y.toFixed(1)}" r="2.4" fill="${ORANGE}"></circle>`;
      endMarks += `<line x1="${lastPrior.x.toFixed(1)}" y1="${lastPrior.y.toFixed(1)}" x2="${lastPrior.x.toFixed(1)}" y2="${baseY}" stroke="${ORANGE}" stroke-width="1" stroke-dasharray="2 2"></line>`;
      endMarks += `<text x="${(lastPrior.x + 5).toFixed(1)}" y="${baseY}" fill="${ORANGE}" font-size="10" font-weight="650">${escapeAttr(formatVolume(spark && spark.priorLatest))}</text>`;
    }

    const hover = `<line class="spark-hover-x" x1="0" x2="0" y1="${pad.t}" y2="${pad.t + innerH}" stroke="#94a197" stroke-width="1" stroke-dasharray="2 2" opacity="0"></line>`;
    const label = escapeAttr((opts && opts.label) || "近 52 周搜索量");
    return `<svg class="trend-spark-svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${label}" data-weeks="${points.length}">
      ${priorLines}${curLines}${endMarks}${hover}
    </svg>`;
  }

  function weekTicks(start, end, n) {
    const a = parseDay(start), b = parseDay(end);
    if (!a || !b || b <= a) return [end];
    const ticks = [];
    const span = b.getTime() - a.getTime();
    const count = Math.max(2, n || 6);
    for (let i = 0; i < count; i++) {
      ticks.push(formatDay(new Date(a.getTime() + (span * i) / (count - 1))));
    }
    return ticks;
  }

  function yTicks(max, n) {
    const count = n || 4;
    const out = [];
    for (let i = 0; i < count; i++) out.push((max * i) / (count - 1));
    return out;
  }

  function renderFullHistorySvg(series, opts) {
    const cfg = FULL;
    const w = (opts && opts.w) || cfg.w;
    const h = (opts && opts.h) || cfg.h;
    const pad = cfg.pad;
    const pts = (series || []).filter((p) => p && p.date && p.volume != null);
    if (!pts.length) {
      return `<svg class="trend-full-svg" viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-label="暂无历史"><text x="${w / 2}" y="${h / 2}" text-anchor="middle" fill="${MUTED}" font-size="12">暂无全部历史</text></svg>`;
    }
    const innerW = w - pad.l - pad.r;
    const innerH = h - pad.t - pad.b;
    const sy = scaleY(pts.map((p) => p.volume), pad.t, innerH);
    const t0 = parseDay(pts[0].date).getTime();
    const t1 = parseDay(pts[pts.length - 1].date).getTime();
    const xOfDate = (d) => {
      const t = parseDay(d).getTime();
      if (t1 === t0) return pad.l;
      return pad.l + innerW * ((t - t0) / (t1 - t0));
    };
    const coords = pts.map((p) => {
      const y = sy.yOf(p.volume);
      return y == null ? null : { x: xOfDate(p.date), y };
    });
    const lines = polylineFrom(coords).map((s) =>
      `<polyline fill="none" stroke="${GREEN}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" points="${s}"></polyline>`
    ).join("");
    const grid = yTicks(sy.max, 4).map((v) => {
      const y = sy.yOf(v);
      return `<line x1="${pad.l}" x2="${w - pad.r}" y1="${y}" y2="${y}" stroke="#e5e9e4"></line>
        <text x="${pad.l - 6}" y="${y + 3}" text-anchor="end" fill="${MUTED}" font-size="10">${escapeAttr(formatVolume(v))}</text>`;
    }).join("");
    const xt = weekTicks(pts[0].date, pts[pts.length - 1].date, 6).map((d) => {
      const x = xOfDate(d);
      return `<text x="${x.toFixed(1)}" y="${h - 10}" text-anchor="middle" fill="${MUTED}" font-size="10">${d.slice(0, 7)}</text>`;
    }).join("");
    return `<svg class="trend-full-svg" viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-label="${escapeAttr((opts && opts.label) || "全部历史周搜索量")}">
      <rect x="${pad.l}" y="${pad.t}" width="${innerW}" height="${innerH}" fill="#fff"></rect>
      ${grid}${lines}
      <line x1="${pad.l}" x2="${pad.l}" y1="${pad.t}" y2="${h - pad.b}" stroke="#c5cec6"></line>
      <line x1="${pad.l}" x2="${w - pad.r}" y1="${h - pad.b}" y2="${h - pad.b}" stroke="#c5cec6"></line>
      ${xt}
    </svg>`;
  }

  function nearestSparkIndex(spark, svg, clientX) {
    const points = (spark && spark.points) || [];
    if (!points.length || !svg || !svg.getBoundingClientRect) return -1;
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return -1;
    const viewX = ((clientX - rect.left) / rect.width) * SPARK.w;
    const innerW = SPARK.w - SPARK.pad.l - SPARK.pad.r;
    const n = Math.max(points.length, 2);
    let i = Math.round(((viewX - SPARK.pad.l) / innerW) * (n - 1));
    if (i < 0) i = 0;
    if (i > points.length - 1) i = points.length - 1;
    return i;
  }

  function hoverText(point) {
    if (!point) return "";
    const cur = point.volume == null ? "—" : formatVolume(point.volume);
    const prior = point.priorVolume == null ? "—" : formatVolume(point.priorVolume);
    return `${point.date}　本年 ${cur}　去年同期 ${prior}`;
  }

  const api = {
    SPARK, FULL, GREEN, ORANGE, WEEKS,
    parseDay, addWeeks, formatVolume, formatYoy, yoyTone,
    buildSpark, enrichLane, sortLanes,
    renderSparkSvg, renderFullHistorySvg,
    nearestSparkIndex, hoverText, seriesMap,
  };
  root.TrendChart = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
