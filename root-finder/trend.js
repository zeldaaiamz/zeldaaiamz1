/* 赛道流量趋势：只读 /api/hot-lanes 快照，不在浏览器打 SIF。 */
const $ = (id) => document.getElementById(id);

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

function pct(v) {
  if (v == null || Number.isNaN(v)) return "—";
  return (v * 100).toFixed(1).replace(/\.0$/, "") + "%";
}

function num(v) {
  if (v == null) return "—";
  return Math.round(v).toLocaleString("en-US");
}

function liftText(v) {
  const text = pct(v);
  if (text === "—") return text;
  return v >= 0 ? "+" + text : text;
}

function spark(points) {
  if (!points || points.length < 2) return "";
  const vals = points.map((p) => Number(p.volume) || 0);
  const max = Math.max(...vals);
  const min = Math.min(...vals);
  const span = Math.max(max - min, 1);
  const w = 640, h = 120, pad = 8;
  const coords = vals.map((v, i) => {
    const x = pad + (i * (w - pad * 2)) / (vals.length - 1);
    const y = h - pad - ((v - min) / span) * (h - pad * 2);
    return [x, y];
  });
  const d = coords.map(([x, y]) => x.toFixed(1) + "," + y.toFixed(1)).join(" ");
  const last = coords[coords.length - 1];
  const firstDate = points[0].date;
  const lastDate = points[points.length - 1].date;
  return `<svg class="trend-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="周搜索量趋势">
    <polyline points="${d}"></polyline>
    <circle cx="${last[0]}" cy="${last[1]}" r="3.5"></circle>
  </svg><div class="trend-axis"><span>${firstDate}</span><span>${lastDate}</span></div>`;
}

function asins(rows) {
  if (!rows || !rows.length) return "<p class='trend-meta'>没有上架不超过 180 天的前 20 链接。</p>";
  const items = rows.map((row) => {
    const asin = esc(row.asin || "");
    return `<li>
      <a href="https://www.amazon.com/dp/${asin}" target="_blank" rel="noopener">${asin}</a>
      <div>上架 ${esc(row.first_available_day || "—")} · ${row.age_days} 天 · 自然份额 ${pct(row.organic_share)}</div>
    </li>`;
  }).join("");
  return `<ul class="trend-asins">${items}</ul>`;
}

function card(row) {
  const tags = [];
  if (row.no_yoy) tags.push('<span class="trend-tag warn">无同比</span>');
  else tags.push('<span class="trend-tag">同比 ' + pct(row.yoy) + "</span>");
  tags.push('<span class="trend-tag">N180 ' + row.n180 + "</span>");
  return `<article class="trend-lane" data-keyword="${esc(row.keyword)}">
    <div>
      <h2>${esc(row.keyword)}</h2>
      <div class="trend-tags">${tags.join("")}</div>
    </div>
    <div class="trend-metrics">
      <div class="trend-metric">最新周搜索量<b>${num(row.latest_volume)}</b></div>
      <div class="trend-metric">近4周 vs 前4周<b>${liftText(row.last4_vs_prev4)}</b></div>
      <div class="trend-metric">新链接（≤180天）<b>${row.n180}（4周前 ${row.n180_4w_ago}）</b></div>
      <div class="trend-metric">新品自然份额<b>${pct(row.s180)}</b></div>
    </div>
    <details>
      <summary>搜索量趋势与进入前 20 的新链接</summary>
      ${spark(row.volume_points)}
      ${asins(row.new_asins)}
    </details>
  </article>`;
}

let board = { listed: [] };

function render() {
  const q = ($("trendQ").value || "").trim().toLowerCase();
  const rows = (board.listed || []).filter((r) => !q || (r.keyword || "").toLowerCase().includes(q));
  $("trendList").innerHTML = rows.map(card).join("");
  $("trendEmpty").hidden = rows.length > 0;
  $("trendCount").textContent = q ? `显示 ${rows.length} / ${board.listed_count || 0}` : "";
}

async function boot() {
  try {
    const tokenFn = (!isLocal() && window.RootFinderSession)
      ? () => window.RootFinderSession.getAccessToken()
      : null;
    if (window.RootFinderFetch) {
      board = await window.RootFinderFetch.request(apiBase(), "/api/hot-lanes", undefined, tokenFn);
    } else {
      const headers = {};
      if (tokenFn) headers.Authorization = "Bearer " + await tokenFn();
      const res = await fetch(apiBase() + "/api/hot-lanes", { cache: "no-store", headers });
      if (!res.ok) throw new Error("接口 " + res.status);
      board = await res.json();
    }
    const week = board.current_week_start || "—";
    $("trendStatus").innerHTML = [
      ["上榜", board.listed_count ?? 0],
      ["监控", board.monitored ?? 0],
      ["数据周", week],
    ].map(([k, v]) => `<div class="trend-stat"><b>${v}</b><span>${k}</span></div>`).join("");
    if (board.exclude_summary && Object.keys(board.exclude_summary).length) {
      const bits = Object.entries(board.exclude_summary).map(([k, n]) => `${k} ${n}`).join(" · ");
      $("trendStatus").insertAdjacentHTML("beforeend", `<div class="trend-stat"><b>${board.excluded_count}</b><span>未上榜（${bits}）</span></div>`);
    }
    render();
  } catch (err) {
    $("trendError").hidden = false;
    $("trendError").textContent = "读取失败：" + err.message;
  }
}

$("trendQ").addEventListener("input", render);
boot();
