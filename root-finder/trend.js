/* 赛道流量趋势：只读 /api/lane-volume-history 缓存，不在浏览器打 SIF。 */
const $ = (id) => document.getElementById(id);
const TC = window.TrendChart || {};

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function apiBase() {
  return (window.ROOT_FINDER_API_BASE || "").replace(/\/$/, "");
}

function isLocal() {
  return ["localhost", "127.0.0.1"].includes(location.hostname);
}

let board = { lanes: [] };
let selected = new Set();
let colorIndex = {};

function assignColors(lanes) {
  colorIndex = {};
  (TC.sortLanes || ((x) => x))(lanes).forEach((row, i) => {
    colorIndex[row.keyword] = i;
  });
}

function filteredLanes() {
  const q = (($("trendQ") && $("trendQ").value) || "").trim().toLowerCase();
  const rows = (TC.sortLanes || ((x) => x))(board.lanes || []);
  if (!q) return rows;
  return rows.filter((r) => (r.keyword || "").toLowerCase().includes(q));
}

function renderList() {
  const rows = filteredLanes();
  const fmt = TC.formatVolume || String;
  $("trendList").innerHTML = rows.map((row) => {
    const checked = selected.has(row.keyword) ? "checked" : "";
    const color = (TC.colorFor && TC.colorFor(colorIndex[row.keyword] || 0)) || "#244b3d";
    const muted = row.latest_volume == null ? " is-empty" : "";
    const vol = fmt(row.latest_volume);
    const date = row.latest_date ? ` · ${esc(row.latest_date)}` : "";
    return `<label class="trend-item${muted}">
      <input type="checkbox" data-keyword="${esc(row.keyword)}" ${checked} ${row.latest_volume == null ? "disabled" : ""}>
      <span class="trend-swatch" style="background:${color}"></span>
      <span class="trend-item-text">
        <span class="trend-item-kw">${esc(row.keyword)}</span>
        <span class="trend-item-vol">${vol}${date}</span>
      </span>
    </label>`;
  }).join("");
  const all = board.lanes || [];
  const q = (($("trendQ") && $("trendQ").value) || "").trim();
  $("trendCount").textContent = q
    ? `显示 ${rows.length} / ${all.length}，已勾选 ${selected.size}`
    : `共 ${all.length} 条，已勾选 ${selected.size}（按搜索量降序）`;
  $("trendEmpty").hidden = all.length > 0;
}

function renderChart() {
  const vis = (TC.visibleLanes || ((lanes, sel) => lanes.filter((r) => sel.includes(r.keyword))))(filteredLanes(), [...selected]);
  const html = TC.renderChartSvg
    ? TC.renderChartSvg(vis, { colorIndex })
    : "";
  $("trendChart").innerHTML = html;
  const range = (board.date_range || {});
  const start = range.start || (TC.dateRange && TC.dateRange(vis).start);
  const end = range.end || (TC.dateRange && TC.dateRange(vis).end);
  $("trendAxisMeta").textContent = vis.length && start && end
    ? `横轴：周（${start} 至 ${end}） · 纵轴：ABA 搜索量 · ${vis.length} 条赛道`
    : "勾选赛道后显示折线对比";
  bindChartHover(vis);
}

function bindChartHover(vis) {
  const svg = $("trendChart").querySelector("svg");
  const tip = $("trendTip");
  if (!svg || !tip || !vis.length || !TC.parseDay) {
    tip.hidden = true;
    return;
  }
  const range = TC.dateRange(vis);
  if (!range.start) return;
  const t0 = TC.parseDay(range.start);
  const t1 = TC.parseDay(range.end);
  const pad = { l: 64, r: 16, t: 18, b: 40 };
  const fmt = TC.formatVolume || String;
  svg.onmousemove = (ev) => {
    const box = svg.getBoundingClientRect();
    const x = ev.clientX - box.left;
    const w = box.width;
    const innerW = w * (900 - pad.l - pad.r) / 900;
    const left = w * pad.l / 900;
    const rel = Math.min(1, Math.max(0, (x - left) / innerW));
    const t = t0 + rel * Math.max(t1 - t0, 1);
    const day = new Date(t).toISOString().slice(0, 10);
    const rows = vis.map((lane) => {
      const p = TC.nearestPoint(lane, day);
      return { keyword: lane.keyword, date: p && p.date, volume: p && p.volume, color: TC.colorFor(colorIndex[lane.keyword] || 0) };
    });
    const when = rows.find((r) => r.date)?.date || day;
    tip.hidden = false;
    tip.innerHTML = `<strong>${esc(when)}</strong>` + rows.map((r) =>
      `<span><i style="background:${r.color}"></i>${esc(r.keyword)} ${fmt(r.volume)}</span>`
    ).join("");
  };
  svg.onmouseleave = () => { tip.hidden = true; };
}

function render() {
  renderList();
  renderChart();
}

function checkKeywords(keywords) {
  selected = new Set(keywords);
  render();
}

function bootEvents() {
  $("trendQ").addEventListener("input", render);
  $("trendList").addEventListener("change", (ev) => {
    const el = ev.target;
    if (!el || el.type !== "checkbox") return;
    const kw = el.getAttribute("data-keyword");
    if (el.checked) selected.add(kw);
    else selected.delete(kw);
    render();
  });
  $("trendCheckTop").addEventListener("click", () => {
    checkKeywords((TC.defaultChecked || (() => []))(filteredLanes(), TC.DEFAULT_CHECKED_N || 6));
  });
  $("trendCheckAll").addEventListener("click", () => {
    checkKeywords(filteredLanes().filter((r) => r.latest_volume != null).map((r) => r.keyword));
  });
  $("trendCheckNone").addEventListener("click", () => checkKeywords([]));
}

async function boot() {
  bootEvents();
  try {
    const tokenFn = (!isLocal() && window.RootFinderSession)
      ? () => window.RootFinderSession.getAccessToken()
      : null;
    if (window.RootFinderFetch) {
      board = await window.RootFinderFetch.request(apiBase(), "/api/lane-volume-history", undefined, tokenFn);
    } else {
      const headers = {};
      if (tokenFn) headers.Authorization = "Bearer " + await tokenFn();
      const res = await fetch(apiBase() + "/api/lane-volume-history", { cache: "no-store", headers });
      if (!res.ok) throw new Error("接口 " + res.status);
      board = await res.json();
    }
    board.lanes = (TC.sortLanes || ((x) => x))(board.lanes || []);
    assignColors(board.lanes);
    selected = new Set((TC.defaultChecked || (() => []))(board.lanes, TC.DEFAULT_CHECKED_N || 6));
    const range = board.date_range || {};
    $("trendStatus").innerHTML = [
      ["赛道", board.lanes.length],
      ["已有缓存", board.cached_count ?? board.lanes.filter((r) => r.cached).length],
      ["数据周", range.end || "—"],
    ].map(([k, v]) => `<div class="trend-stat"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join("");
    render();
  } catch (err) {
    $("trendError").hidden = false;
    $("trendError").textContent = "读取失败：" + err.message;
  }
}

boot();
