/* 赛道流量趋势：只读 /api/lane-volume-history 缓存，表格内每行一张迷你图；
   顶部「两条都满足的赛道」只读 /api/hot-lanes（每周定时任务算好的结果）。打开页面都不扣 SIF 点。 */
const $ = (id) => document.getElementById(id);
const TC = window.TrendChart || {};
const HL = window.HotLanes || null;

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
let translations = {};
let sortKey = "volume";
let sortDir = "desc";
let openKey = "";
let enrichCache = [];
let hotSet = new Set();
let hotOnly = false;
let hotLoaded = false;

function applySortButtons() {
  document.querySelectorAll(".trend-sort-btn").forEach((btn) => {
    const on = btn.getAttribute("data-sort") === sortKey;
    btn.classList.toggle("is-active", on);
    const arrow = sortDir === "asc" ? "↑" : "↓";
    const label = btn.getAttribute("data-sort") === "yoy" ? "同比" : "搜索量";
    btn.innerHTML = label + (on ? `<span class="dir">${arrow}</span>` : "");
  });
}

function filtered() {
  const q = (($("trendQ") && $("trendQ").value) || "").trim().toLowerCase();
  let rows = TC.sortLanes(enrichCache, { key: sortKey, dir: sortDir });
  if (hotOnly) rows = rows.filter((r) => hotSet.has(normKw(r.keyword)));
  if (!q) return rows;
  return rows.filter((r) => {
    const kw = String(r.keyword || "").toLowerCase();
    const tr = String(r.translation || "").toLowerCase();
    return kw.includes(q) || tr.includes(q);
  });
}

function normKw(s) {
  return String(s || "").trim().toLowerCase().split(/\s+/).filter(Boolean).join(" ");
}

function renderStats() {
  const lanes = enrichCache;
  const cached = lanes.filter((r) => r.cached && (r.series || []).length).length;
  const ends = [...new Set(lanes.map((r) => r.latest_date || r.latestDate).filter(Boolean))].sort();
  const end = ends.length ? ends[ends.length - 1] : "—";
  $("trendStatus").innerHTML = [
    `<div class="trend-stat"><b>${lanes.length}</b><span>赛道</span></div>`,
    `<div class="trend-stat"><b>${cached}</b><span>已有缓存</span></div>`,
    `<div class="trend-stat"><b>${esc(end)}</b><span>数据周</span></div>`,
  ].join("");
}

function sparkAria(row) {
  const vol = TC.formatVolume(row.latest);
  const yoy = TC.formatYoy(row.yoy);
  return `${row.keyword} 最新周搜索量 ${vol}，${yoy}`;
}

function renderTable() {
  const rows = filtered();
  const body = $("trendBody");
  const empty = $("trendEmpty");
  $("trendCount").textContent = `共 ${rows.length} 条` + (hotOnly ? "（只看两条都满足）" : "") + (sortKey === "yoy" ? "（按同比排序）" : "（按搜索量排序）");
  applySortButtons();
  if (!rows.length) {
    body.innerHTML = "";
    empty.textContent = hotOnly && hotLoaded ? "两条都满足的赛道在当前筛选下没有结果。" : "没有可展示的赛道。缓存里还没有这些词的搜索量历史。";
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  body.innerHTML = rows.map((row, i) => {
    const open = openKey === row.keyword;
    const tr = row.translation ? `<div class="trend-tr">${esc(row.translation)}</div>` : "";
    const spark = TC.renderSparkSvg(row, { label: sparkAria(row) });
    const expand = open ? `<tr class="trend-expand" data-expand="${esc(row.keyword)}">
      <td colspan="3"><div class="trend-expand-inner">
        <p class="trend-expand-title">全部历史 · ${esc(row.keyword)}${row.translation ? " / " + esc(row.translation) : ""}（${esc((row.series[0] && row.series[0].date) || "")} 至 ${esc(row.latestDate || "")}）</p>
        ${TC.renderFullHistorySvg(row.series, { label: row.keyword + " 全部历史周搜索量" })}
      </div></td>
    </tr>` : "";
    return `<tr class="trend-row${open ? " is-open" : ""}" data-keyword="${esc(row.keyword)}" tabindex="0">
      <td class="trend-idx">${i + 1}</td>
      <td><div class="trend-kw">${esc(row.keyword)}${hotSet.has(normKw(row.keyword)) ? '<span class="hot-badge" title="搜索量在涨 + 新链接在进自然流量前20">两条都满足</span>' : ""}</div>${tr}</td>
      <td>${spark}</td>
    </tr>${expand}`;
  }).join("");
}

function setSort(key) {
  if (sortKey === key) sortDir = sortDir === "desc" ? "asc" : "desc";
  else { sortKey = key; sortDir = "desc"; }
  renderTable();
}

function toggleOpen(keyword) {
  openKey = openKey === keyword ? "" : keyword;
  renderTable();
}

function setHotOnly(on) {
  hotOnly = !!on;
  const btn = $("hotOnly");
  if (btn) {
    btn.classList.toggle("is-active", hotOnly);
    btn.setAttribute("aria-pressed", hotOnly ? "true" : "false");
  }
}

function openFromPanel(keyword) {
  if (hotOnly && !hotSet.has(normKw(keyword))) setHotOnly(false);
  if ($("trendQ").value && !String(keyword).toLowerCase().includes($("trendQ").value.trim().toLowerCase())) $("trendQ").value = "";
  openKey = keyword;
  renderTable();
  const rows = Array.from(document.querySelectorAll("tr.trend-row"));
  const row = rows.find((r) => r.getAttribute("data-keyword") === keyword);
  if (row) {
    row.scrollIntoView({ behavior: "smooth", block: "center" });
    row.focus({ preventScroll: true });
  }
}

function bind() {
  $("trendQ").addEventListener("input", renderTable);
  const only = $("hotOnly");
  if (only) only.addEventListener("click", () => { setHotOnly(!hotOnly); renderTable(); });
  const panel = $("hotLanes");
  if (panel) panel.addEventListener("click", (e) => {
    const btn = e.target.closest(".hot-open");
    if (!btn) return;
    setHotOnly(false);
    openFromPanel(btn.getAttribute("data-keyword"));
  });
  $("sortVolume").addEventListener("click", () => setSort("volume"));
  $("sortYoy").addEventListener("click", () => setSort("yoy"));
  $("sortSpark").addEventListener("click", () => setSort(sortKey));
  const body = $("trendBody");
  const tip = $("trendTip");
  body.addEventListener("click", (e) => {
    if (e.target.closest(".trend-expand")) return;
    const row = e.target.closest("tr.trend-row");
    if (!row) return;
    toggleOpen(row.getAttribute("data-keyword"));
  });
  body.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const row = e.target.closest("tr.trend-row");
    if (!row) return;
    e.preventDefault();
    toggleOpen(row.getAttribute("data-keyword"));
  });
  body.addEventListener("mousemove", (e) => {
    const svg = e.target.closest(".trend-spark-svg");
    if (!svg) { hideTip(); return; }
    const tr = svg.closest("tr.trend-row");
    const kw = tr && tr.getAttribute("data-keyword");
    const row = enrichCache.find((r) => r.keyword === kw);
    if (!row) { hideTip(); return; }
    const i = TC.nearestSparkIndex(row, svg, e.clientX);
    const point = row.points && row.points[i];
    if (!point) { hideTip(); return; }
    const line = svg.querySelector(".spark-hover-x");
    if (line) {
      const n = Math.max(row.points.length, 2);
      const x = TC.SPARK.pad.l + ((TC.SPARK.w - TC.SPARK.pad.l - TC.SPARK.pad.r) * i) / (n - 1);
      line.setAttribute("x1", x.toFixed(1));
      line.setAttribute("x2", x.toFixed(1));
      line.setAttribute("opacity", "1");
    }
    tip.hidden = false;
    tip.textContent = TC.hoverText(point);
    const left = Math.min(e.clientX + 14, window.innerWidth - 24);
    const top = Math.max(e.clientY - 8, 24);
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  });
  body.addEventListener("mouseleave", hideTip);
  function hideTip() {
    tip.hidden = true;
    body.querySelectorAll(".spark-hover-x").forEach((el) => el.setAttribute("opacity", "0"));
  }
}

async function loadTranslations() {
  try {
    const res = await fetch("lane-translations.json?v=vol-spark-1", { cache: "no-store" });
    if (!res.ok) return {};
    const data = await res.json();
    return data && typeof data === "object" ? data : {};
  } catch (e) {
    return {};
  }
}

// 线上接口需要登录：与其它页面一样带上总网站的 Bearer token（只放登录 token，不放 SIF 密钥）。
async function authHeaders() {
  const headers = {};
  if (!isLocal() && window.RootFinderSession) {
    const token = await window.RootFinderSession.getAccessToken();
    if (token) headers.Authorization = "Bearer " + token;
  }
  return headers;
}

async function loadHot() {
  const url = (isLocal() ? "" : apiBase()) + "/api/hot-lanes";
  const res = await fetch(url, { cache: "no-store", headers: await authHeaders() });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch (e) { data = {}; }
  if (!res.ok) throw new Error((data && data.error) || ("读取失败（" + res.status + "）"));
  return data;
}

async function startHot(translationsReady) {
  const panel = $("hotLanes");
  if (!panel || !HL) return;
  try {
    const pack = await Promise.all([loadHot(), translationsReady]);
    const data = pack[0] || {};
    hotSet = HL.listedSet(data);
    hotLoaded = true;
    panel.innerHTML = HL.renderPanel(data, pack[1] || {});
    const only = $("hotOnly");
    if (only) {
      only.hidden = !hotSet.size;
      $("hotOnlyCount").textContent = String(hotSet.size);
    }
    renderTable();
  } catch (e) {
    panel.innerHTML = HL.renderError(e.message || String(e));
  }
}

async function loadBoard() {
  const url = (isLocal() ? "" : apiBase()) + "/api/lane-volume-history";
  // 线上接口需要登录：与其它页面一样带上总网站的 Bearer token。
  const res = await fetch(url, { cache: "no-store", headers: await authHeaders() });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch (e) { data = {}; }
  if (!res.ok) throw new Error((data && data.error) || ("读取搜索量缓存失败（" + res.status + "）"));
  return data;
}

async function start() {
  bind();
  const translationsReady = loadTranslations();
  startHot(translationsReady);
  try {
    const pack = await Promise.all([loadBoard(), translationsReady]);
    board = pack[0] || { lanes: [] };
    translations = pack[1] || {};
    enrichCache = (board.lanes || []).map((row) => TC.enrichLane(row, translations));
    renderStats();
    renderTable();
  } catch (e) {
    $("trendError").hidden = false;
    $("trendError").textContent = e.message || String(e);
    $("trendStatus").textContent = "未能读取搜索量缓存";
  }
}

start();
