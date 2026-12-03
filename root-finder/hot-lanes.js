/* 赛道流量趋势 · 两条都满足的赛道（搜索量在涨 + 新链接在进自然流量前 20）。
   只读 /api/hot-lanes：每周定时任务算好的结果，打开页面不会扣 SIF 点，也不带任何密钥。 */
(function (root) {
  "use strict";

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function norm(s) {
    return String(s || "").trim().toLowerCase().split(/\s+/).filter(Boolean).join(" ");
  }

  function pct(x, digits) {
    if (x == null || !isFinite(x)) return "—";
    const v = x * 100;
    const d = digits == null ? (Math.abs(v) >= 10 ? 0 : 1) : digits;
    return (v > 0 ? "+" : "") + v.toFixed(d) + "%";
  }

  function share(x) {
    if (x == null || !isFinite(x)) return "—";
    return Math.round(x * 100) + "%";
  }

  function num(x) {
    if (x == null || !isFinite(x)) return "—";
    return Math.round(x).toLocaleString("en-US");
  }

  function addDays(day, n) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(day || ""));
    if (!m) return "";
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
    return d.toISOString().slice(0, 10);
  }

  function listedSet(data) {
    const set = new Set();
    ((data && data.listed) || []).forEach((r) => set.add(norm(r.keyword)));
    return set;
  }

  function yoyCell(row) {
    if (row.no_yoy || row.yoy_mode === "proxy_12v12") {
      return { label: "无同比 · 近12周比前12周", value: pct(row.proxy_12v12) };
    }
    return { label: "同比（近4周对去年同期）", value: pct(row.yoy) };
  }

  function newAsinChips(row, limit) {
    const list = (row.new_asins || []).slice().sort((a, b) => (b.organic_share || 0) - (a.organic_share || 0));
    const max = limit || 6;
    const chips = list.slice(0, max).map((a) => {
      const asin = String(a.asin || "");
      const ok = /^[A-Z0-9]{10}$/.test(asin);
      const title = `${asin} · 上架 ${a.first_available_day || "?"}（${a.age_days ?? "?"} 天）· 自然份额 ${share(a.organic_share)}`;
      const inner = `${esc(asin)}<i>${esc(a.age_days ?? "?")}天</i>`;
      return ok
        ? `<a class="hot-asin" href="https://www.amazon.com/dp/${esc(asin)}" target="_blank" rel="noopener" title="${esc(title)}">${inner}</a>`
        : `<span class="hot-asin" title="${esc(title)}">${inner}</span>`;
    });
    if (list.length > max) chips.push(`<span class="hot-asin more">+${list.length - max}</span>`);
    return chips.join("");
  }

  function renderCard(row, translations) {
    const tr = (translations || {})[norm(row.keyword)] || (translations || {})[row.keyword] || "";
    const y = yoyCell(row);
    const delta = (row.n180 ?? 0) - (row.n180_4w_ago ?? 0);
    const deltaTxt = delta > 0 ? `（+${delta}）` : "（持平）";
    return `<article class="hot-card" data-keyword="${esc(row.keyword)}">
      <header class="hot-card-head">
        <div><b class="hot-kw">${esc(row.keyword)}</b>${tr ? `<span class="hot-tr">${esc(tr)}</span>` : ""}</div>
        ${row.no_yoy ? '<span class="hot-tag warn" title="数据不满一年，用近 12 周对比再前 12 周代替同比">无同比</span>' : ""}
      </header>
      <dl class="hot-metrics">
        <div><dt>近4周比前4周</dt><dd class="up">${esc(pct(row.last4_vs_prev4))}</dd></div>
        <div><dt>${esc(y.label)}</dt><dd class="up">${esc(y.value)}</dd></div>
        <div><dt>新链接数（4周前→本周）</dt><dd>${esc(row.n180_4w_ago ?? "—")} → <b>${esc(row.n180 ?? "—")}</b><small>${esc(deltaTxt)}</small></dd></div>
        <div><dt>新链接拿走的自然份额</dt><dd>${esc(share(row.s180))}</dd></div>
        <div><dt>最新周搜索量</dt><dd>${esc(num(row.latest_volume))}</dd></div>
      </dl>
      <div class="hot-new"><span class="hot-new-label" title="自然流量份额前20里、上架≤180天的 ASIN；数字是上架天数">前20里的新链接</span>${newAsinChips(row)}</div>
      <button type="button" class="hot-open" data-keyword="${esc(row.keyword)}">看搜索量折线 ↓</button>
    </article>`;
  }

  function metaLine(data) {
    const st = data.stages || {};
    const run = data.last_run || null;
    const wk = data.current_week_start;
    const bits = [];
    if (wk) bits.push(`数据周 ${esc(wk)}～${esc(addDays(wk, 6).slice(5))}，对比 4 周前 ${esc(data.older_week_start || addDays(wk, -28))}`);
    bits.push(`监控 ${esc(st.monitored ?? data.monitored ?? 0)} 词 → 搜索量过线 ${esc(st.volume_pass ?? "—")} → 两条都满足 ${esc(data.listed_count ?? 0)}`);
    if (run && run.at) bits.push(`上次刷新 ${esc(String(run.at).slice(0, 16))}（北京时间）`);
    if (data.week_spend != null) bits.push(`本周已用 ${esc(data.week_spend)} 点`);
    let line = bits.join(" · ");
    const warn = [];
    if (run && run.stopped) warn.push(`上次刷新提前停止：${esc(run.stopped)}`);
    if (st.competition_missing) warn.push(`${esc(st.competition_missing)} 个搜索量过线的词还没查到竞争快照，按缺数据排除`);
    if (warn.length) line += `<span class="hot-warn">${warn.join("；")}</span>`;
    return line;
  }

  function renderExcluded(data) {
    const sum = data.exclude_summary || {};
    const keys = Object.keys(sum).sort((a, b) => sum[b] - sum[a]);
    if (!keys.length) return "";
    const total = keys.reduce((n, k) => n + sum[k], 0);
    return `<details class="hot-excl"><summary>其余 ${esc(total)} 个直接排除（缺数据也排除，不进待人工）</summary>
      <ul>${keys.map((k) => `<li><span>${esc(k)}</span><b>${esc(sum[k])}</b></li>`).join("")}</ul></details>`;
  }

  function renderPanel(data, translations) {
    data = data || {};
    const listed = data.listed || [];
    const head = `<div class="hot-head">
        <div><p class="eyebrow">每周二自动刷新 · 只读结果，打开页面不扣点</p>
        <h2>两条都满足的赛道 <span class="hot-count">${esc(listed.length)}</span></h2>
        <p class="hot-rule">搜索量在涨（近4周比前4周 ≥ +10%，且同比为正；不满一年用近12周比前12周）＋ 新链接在进自然流量前20（上架≤180天的至少3个，且不少于4周前）。</p></div>
      </div>
      <p class="hot-meta" id="hotMeta">${metaLine(data)}</p>`;
    if (!data.last_run && !listed.length) {
      return head + `<div class="hot-empty">还没有跑过每周刷新，暂无结果。</div>`;
    }
    if (!listed.length) {
      return head + `<div class="hot-empty">这一周没有两条都满足的赛道。</div>` + renderExcluded(data);
    }
    return head + `<div class="hot-grid">${listed.map((r) => renderCard(r, translations)).join("")}</div>` + renderExcluded(data);
  }

  function renderError(message) {
    return `<div class="hot-error">两条都满足的名单暂时读不到：${esc(message || "未知错误")}。下面的搜索量折线不受影响。</div>`;
  }

  const api = { esc, norm, pct, share, num, addDays, listedSet, yoyCell, renderCard, renderPanel, renderError, metaLine };
  root.HotLanes = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
