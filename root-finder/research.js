/* 市场调研：提交关键词即自动拉取 + 自动分析；预估在每次预算（5 元）内不用审批，超预算先出批准按钮。本机预览走夹具。密钥不进本文件。
   本文件只管展示：结论前置、证据默认折叠、Tab 吸顶带数量、备注折叠、窄屏卡片。分析逻辑、数据和扣点规则都在后端。 */
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
  function apiBase() {
    return (window.ROOT_FINDER_API_BASE || "").replace(/\/$/, "");
  }
  function tokenFn() {
    if (["localhost", "127.0.0.1"].includes(location.hostname)) return "";
    return window.RootFinderSession ? window.RootFinderSession.getAccessToken() : "";
  }

  let board = null;

  function natureClass(n) {
    if (n === "事实") return "is-fact";
    if (n === "推断") return "is-infer";
    return "is-op";
  }
  function natureBadge(n) {
    if (!n) return "";
    return `<span class="rs-nature ${natureClass(n)}" title="${esc(NATURE_TIP[n] || "")}">${esc(n)}</span>`;
  }
  const NATURE_TIP = { "事实": "原始数据或评论原文", "推断": "由模型或计算归纳，可能有偏差", "意见": "建议，供决策参考" };
  function legend() {
    return `<span class="rs-legend">${natureBadge("事实")}原始数据　${natureBadge("推断")}模型/计算归纳　${natureBadge("意见")}建议</span>`;
  }
  function pct(v) { return ((Number(v) || 0) * 100).toFixed(1) + "%"; }
  function money(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n.toFixed(2) : "—";
  }

  function showEvidence(ev) {
    const pane = $("evidencePane");
    $("evidenceBody").innerHTML = `
      <p><strong>${esc(ev.source || "")}</strong>${ev.nature ? " " + natureBadge(ev.nature) : ""}</p>
      <blockquote class="rs-quote">${esc(ev.quote || "")}</blockquote>
      <p class="muted">路径：${esc(ev.path || "")}</p>
      <p class="muted">证据编号：${esc(ev.id || "")}</p>
      <p class="muted">${board && board.fixture === false ? "本轮实时拉取中的依据。" : "夹具快照中的依据，不是本次实时抓取。"}</p>`;
    pane.hidden = false;
  }

  const EV = {};
  function bindEvidence(root) {
    root.querySelectorAll("[data-ev-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ev = EV[btn.getAttribute("data-ev-id")];
        if (ev) showEvidence(ev);
      });
    });
  }

  function evButton(ev) {
    if (ev && ev.id) EV[ev.id] = ev;
    const label = (ev && (ev.source || ev.id)) || "证据";
    return `<button type="button" class="rs-ev" data-ev-id="${esc(ev.id || "")}">${esc(label)}</button>`;
  }

  // 证据默认折叠：来源按钮一直可见（点开侧栏看路径与编号），原文摘录收在折叠里
  function evidenceFold(list) {
    list = list || [];
    if (!list.length) return `<p class="muted">没有附证据。</p>`;
    const quotes = list.filter((ev) => ev.quote);
    return `<div class="rs-ev-row"><span class="muted">证据 ${list.length} 条：</span>${list.map(evButton).join("")}</div>` +
      (quotes.length ? `<details class="rs-fold"><summary>看原文摘录 ${quotes.length} 条</summary>${quotes.map((ev) =>
        `<div class="rs-ev-item">${natureBadge(ev.nature)} <span class="muted">${esc(ev.source || ev.id || "")}</span><blockquote class="rs-quote">${esc(ev.quote)}</blockquote></div>`
      ).join("")}</details>` : "");
  }

  function lead(title, items, nature) {
    const li = items.filter(Boolean).map((t) => `<li>${t}</li>`).join("");
    return `<div class="rs-lead-card"><h3>${esc(title)} ${natureBadge(nature)}</h3><ul>${li}</ul></div>`;
  }

  function setCount(name, text) {
    const el = document.querySelector(`.rs-count[data-count="${name}"]`);
    if (el) el.textContent = text == null || text === "" ? "" : String(text);
  }

  function renderSummary(data) {
    const cost = data.cost || {};
    const spend = data.spend || {};
    const live = !data.fixture;
    const budget = cost.budget_rmb ?? 5;
    const spent = live
      ? `<span class="rs-chip is-money">本次花费 ${money(cost.rmb_total)} 元 / 预算 ${esc(budget)} 元</span>`
      : `<span class="rs-chip">SIF ${esc(spend.sif)} · Sorftime ${esc(spend.sorftime)}</span>`;
    $("researchSummary").innerHTML = `
      <div class="rs-summary-main">
        <h2>${esc(data.keyword || "")}</h2>
        <span class="rs-chip">${esc(data.snapshot_date || "")}</span>
        <span class="rs-chip ${live ? "is-live" : "is-fixture"}">${live ? "实时拉取" : "夹具数据"}</span>
        ${data.from_saved ? `<span class="rs-chip is-saved">已存报告 · 打开未扣点</span>` : ""}
        ${spent}
      </div>
      <div class="rs-summary-side" id="researchSummaryActions"></div>`;
  }

  function renderKpis(data) {
    const c = data.counts || {};
    const spend = data.spend || {};
    const tag = data.fixture ? "夹具" : "实时";
    const rows = [
      ["SIF 可见竞品数", c.sif_visible, tag],
      ["过滤后同类（主表）", c.main_table, tag],
      ["附表（非同类）", c.appendix, tag],
      ["数据周", (data.market && data.market.week) || "—", tag],
    ];
    if (!data.fixture) rows.splice(3, 0, ["因缺数据排除", c.excluded ?? 0, tag]);
    $("kpis").innerHTML = rows.map(([l, v, t]) => `<div class="rs-kpi"><span>${esc(l)}${t ? "（" + t + "）" : ""}</span><b>${esc(v)}</b></div>`).join("");
  }

  function renderOverviewLead(data) {
    const c = data.counts || {};
    const d = data.distribution || {};
    const th = (d.themes || {}).leader || {};
    const ac = (d.accessories || {}).leader || {};
    const items = [
      `同类竞品（主表）<strong>${esc(c.main_table ?? "—")}</strong> 个，SIF 可见 ${esc(c.sif_visible ?? "—")} 个${c.appendix ? `，另有非同类 ${esc(c.appendix)} 个放在附表` : ""}。`,
      th.name ? `主题最多：<strong>${esc(th.name)}</strong>，${esc(th.count)} 个链接，占主表 ${pct(th.share)}。` : "",
      ac.name ? `配件最多：<strong>${esc(ac.name)}</strong>，${esc(ac.count)} 个链接，占主表 ${pct(ac.share)}。` : "",
    ];
    $("overviewLead").innerHTML = lead("结论", items, (d.themes || {}).nature || "事实");
  }

  function renderDist(data) {
    const d = data.distribution || {};
    const block = (title, pack) => {
      if (!pack) return "";
      const items = (pack.items || []).slice(0, 8);
      const max = Math.max(1, ...items.map((it) => Number(it.share) || 0));
      const bars = items.map((it) =>
        `<li><span class="rs-bar-name">${esc(it.name)}</span><span class="rs-bar"><i style="width:${(((Number(it.share) || 0) / max) * 100).toFixed(1)}%"></i></span><span class="rs-bar-num">${esc(it.count)} 个链接（${pct(it.share)}）</span></li>`
      ).join("");
      const leader = pack.leader || {};
      return `<article>
        <h3>${esc(title)}${natureBadge(pack.nature)}</h3>
        <p>最多：<strong>${esc(leader.name || "—")}</strong>　${leader.count || 0} 个链接，占主表 ${pct(leader.share)}</p>
        <ol class="rs-bars">${bars}</ol>
        <details class="rs-fold"><summary>统计口径</summary><p class="muted">${esc(pack["口径"] || "")}</p></details>
      </article>`;
    };
    $("distribution").innerHTML = block("主题谁最多", d.themes) + block("配件谁最多", d.accessories);
  }

  function numPrice(v) { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; }
  // 亚马逊列表页的「过去一个月购买」标签，如 "3,000+"、"<50"：取下限做排序，显示原文
  function ordersNum(v) {
    const s = String(v ?? "").replace(/,/g, "");
    if (/^<\s*\d+/.test(s)) return 0;
    const m = /(\d+(?:\.\d+)?)\s*([kK万])?/.exec(s);
    if (!m) return null;
    return Number(m[1]) * (m[2] === "万" ? 10000 : (m[2] ? 1000 : 1));
  }
  const COLS = 7;
  function rowHtml(r) {
    const themes = (r.items || []).map((it) => `${it.index}. ${it.theme}`).join(" · ") ||
      (r.table === "附表" ? "非同类，不拆主题" : (r.theme_confidence === "未拆解" ? "未拆解（原因见备注）" : "原文未写主题"));
    const acc = (r.accessories || []).map((a) => a.name).join("、") || (r.theme_confidence === "未拆解" ? "未拆解" : "无配件");
    const by = r.breakdown_by ? `依据：${r.breakdown_by}` : "";
    const price = numPrice(r.price);
    const asinLink = /^[A-Z0-9]{10}$/.test(String(r.asin || "")) ? `<a class="rs-asin" href="https://www.amazon.com/dp/${esc(r.asin)}" target="_blank" rel="noopener noreferrer" title="在亚马逊打开（新窗口）">${esc(r.asin)} ↗</a>` : `<span class="muted">${esc(r.asin)}</span>`;
    const img = r.img && /^https:\/\//.test(r.img) ? `<img class="rs-thumb" src="${esc(r.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : "";
    return `<tr class="rs-row" data-key="${esc(r.asin)}">
        <td class="col-brand" data-label="品牌 / ASIN"><div class="rs-brand">${img}<div><strong>${esc(r.brand || "—")}</strong><div>${asinLink}</div></div></div><div class="muted rs-title" title="${esc(r.title)}">${esc(r.title)}</div></td>
        <td class="col-theme" data-label="主题">${esc(themes)}<div class="muted">置信度：${esc(r.theme_confidence || "—")}${by ? " · " + esc(by) : ""}</div></td>
        <td class="col-acc" data-label="配件">${esc(acc)}</td>
        <td class="col-price" data-label="价格">${price != null ? "$" + price.toFixed(2) : "—"}</td>
        <td class="col-orders" data-label="近一月购买" title="亚马逊列表页「过去一个月购买」标签">${esc(r.monthly_orders || "—")}</td>
        <td class="col-date" data-label="上架日">${esc(r.listed_on || "—")}</td>
        <td class="col-reviews" data-label="评论数">${esc(r.reviews ?? "—")}${r.reviews_analyzed ? `<div class="muted">已分析 ${esc(r.reviews_analyzed)} 条</div>` : ""}${r.parent_note ? `<div class="muted">${esc(r.parent_note)}</div>` : ""}</td>
      </tr>
      <tr class="notes-row is-collapsed" data-key="${esc(r.asin)}"><td colspan="7"><div class="rs-notes-line"><span class="notes-label">备注</span><div class="rs-notes-body">${esc(r.notes_detailed || "—")}</div><button type="button" class="rs-link rs-notes-btn" aria-expanded="false">展开</button></div></td></tr>`;
  }

  function setNotes(tr, open) {
    tr.classList.toggle("is-collapsed", !open);
    const b = tr.querySelector(".rs-notes-btn");
    if (b) { b.textContent = open ? "收起" : "展开"; b.setAttribute("aria-expanded", open ? "true" : "false"); }
  }

  const SORTS = {
    default: null,
    reviews: (r) => -(Number(r.reviews) || 0),
    orders: (r) => -(ordersNum(r.monthly_orders) ?? -1),
    price_asc: (r) => numPrice(r.price) ?? 1e9,
    price_desc: (r) => -(numPrice(r.price) ?? -1),
    newest: (r) => -(Date.parse(r.listed_on) || 0),
  };
  const tableState = { sort: "default", q: "" };
  function renderTable(data) {
    const all = data.competitors || [];
    const q = tableState.q.trim().toLowerCase();
    const match = (r) => !q || [r.brand, r.asin, r.title, r.notes_detailed, (r.items || []).map((i) => i.theme).join(" "), (r.accessories || []).map((x) => x.name).join(" ")]
      .join(" ").toLowerCase().includes(q);
    const key = SORTS[tableState.sort];
    const order = (list) => key ? list.slice().sort((x, y) => key(x) - key(y)) : list;
    const main = order(all.filter((r) => r.table === "主表" && match(r)));
    const app = order(all.filter((r) => r.table === "附表" && match(r)));
    let html = main.map(rowHtml).join("");
    if (app.length) {
      html += `<tr class="rs-sub"><td colspan="${COLS}"><strong>附表：非同类竞品 ${app.length} 个</strong>（DeepSeek 判断与搜索词不是同一种产品，不计入主题统计，不抓评论）</td></tr>` + app.map(rowHtml).join("");
    }
    const ex = data.excluded || [];
    if (ex.length && !q) {
      html += `<tr class="rs-sub"><td colspan="${COLS}"><strong>因缺数据排除 ${ex.length} 个</strong>（规则：缺数据直接排除）：${ex.map((x) => esc(x.asin + "：" + x.reason)).join("；")}</td></tr>`;
    }
    if (!main.length && !app.length) html = `<tr class="rs-sub"><td colspan="${COLS}">没有匹配「${esc(tableState.q)}」的竞品。<button type="button" class="rs-link" id="tableClearQ">清空筛选</button></td></tr>`;
    $("compTable").innerHTML = html;
    const total = all.filter((r) => r.table === "主表" || r.table === "附表").length;
    $("tableCount").textContent = q ? `筛出 ${main.length + app.length} / ${total} 个` : `共 ${total} 个（主表 ${all.filter((r) => r.table === "主表").length}）`;
    const clr = $("tableClearQ");
    if (clr) clr.addEventListener("click", () => { tableState.q = ""; $("tableQ").value = ""; renderTable(board); });
    $("compTable").querySelectorAll("tr.notes-row").forEach((tr) => {
      tr.querySelector(".rs-notes-btn").addEventListener("click", () => setNotes(tr, tr.classList.contains("is-collapsed")));
    });
    const all_btn = $("notesToggleAll");
    all_btn.setAttribute("aria-pressed", "false");
    all_btn.textContent = "展开全部备注";
  }

  const REVIEW_TYPES = [["complaints", "痛点（抱怨什么）"], ["unmet", "想要但没被满足"], ["likes", "买点（喜欢什么）"], ["scenes", "使用场景"], ["buyers", "谁在买 / 买给谁"]];

  function renderReviews(data) {
    const r = data.reviews || {};
    const targets = (r.targets || []).map((t) => {
      const cs = t.customers_say ? `<div class="muted">亚马逊 Customers say ${natureBadge("事实")}：${esc(t.customers_say.summary)}${(t.customers_say.topics || []).length ? "（" + t.customers_say.topics.map((x) => esc(`${x.keyword} 提及 ${x.mention}、负面 ${x.negative}`)).join("；") + "）" : ""}</div>` : "";
      const head = data.fixture ? `抓到 ${t.captured} / 前台 ${t.listed_reviews}` : `抓到 ${t.captured}、分析 ${t.analyzed ?? 0} / 前台 ${t.listed_reviews}`;
      return `<li>${esc(t.brand)} ${esc(t.asin)}：${head}${t.note ? " · " + esc(t.note) : ""}${cs}</li>`;
    }).join("");
    let body = "";
    let leadHtml = "";
    const an = r.analysis;
    const n = data.fixture ? r.captured_reviews || 0 : r.analyzed_reviews || 0;
    if (an) {
      const top = (k) => (an[k] || [])[0];
      const lines = [["complaints", "最常见痛点"], ["unmet", "最常见的没被满足"], ["likes", "最常见买点"]].map(([k, label]) => {
        const g = top(k);
        return g ? `${label}：<strong>${esc(g.name)}</strong>（${esc(g.count)} 条，涉及 ${esc(g.asin_n)} 个竞品）` : "";
      });
      lines.unshift(`合计分析 <strong>${esc(n)}</strong> 条评论。条数是 DeepSeek 编码后的推断，摘录是评论原文（事实）。`);
      leadHtml = lead("结论", lines, "推断");
      body = `<div class="rs-review-grid">` + REVIEW_TYPES.map(([k, label]) => {
        const list = an[k] || [];
        if (!list.length) return `<article class="rs-card"><h3>${esc(label)}</h3><p class="muted">本轮评论里没有归纳出这一类。</p></article>`;
        return `<article class="rs-card"><h3>${esc(label)} ${natureBadge("推断")}<span class="rs-card-count">${list.length} 类</span></h3><ol class="rs-codes">${list.slice(0, 8).map((g) => {
          const quotes = (g.quotes || []).slice(0, 2);
          return `<li><div class="rs-code-head"><strong>${esc(g.name)}</strong><span class="muted">${esc(g.count)} 条 · ${esc(g.asin_n)} 个竞品</span></div>${quotes.length ? `<details class="rs-fold"><summary>原文 ${quotes.length} 条</summary>${quotes.map((q) => `<blockquote>${natureBadge("事实")} ${esc(q.asin)} ★${esc(q.star)}：“${esc(q.quote)}”</blockquote>`).join("")}</details>` : ""}</li>`;
        }).join("")}</ol></article>`;
      }).join("") + `</div>`;
    } else {
      leadHtml = lead("结论", [`${esc(r.label || "夹具评论")}：默认分析 ${esc(r.default_target_n || 0)} 个竞品；本快照合计 ${esc(n)} 条。`], "事实");
      body = (r.highlights || []).map((h) =>
        `<article class="rs-card"><h3>${esc(h.kind)} · ${esc(h.code)} ${natureBadge(h.nature)}</h3>
         <p>${esc(h.text)}</p>
         ${evidenceFold(h.evidence)}</article>`
      ).join("");
    }
    setCount("reviews", n ? n + " 条" : "");
    $("panel-reviews").innerHTML = `
      ${leadHtml}
      ${r.error ? `<p class="rs-error">${esc(r.error)}</p>` : ""}
      ${body}
      <details class="rs-card rs-fold-card"><summary>每个竞品抓到多少条</summary><ol>${targets}</ol></details>
      <p class="muted">来源：${esc(r.source || "")}。${data.fixture ? "不是本次实时采集。" : "Sorftime 每个 ASIN 1 页、最多 100 条近一年评论；不足 50 条的已全部分析。"}</p>`;
    bindEvidence($("panel-reviews"));
  }

  function renderGaps(data) {
    const gaps = data.unmet_demand || [];
    setCount("gaps", gaps.length);
    const jump = gaps.map((g) => `<li><a href="#${esc(g.id)}" data-jump="${esc(g.id)}">${esc(g.title)}</a> ${natureBadge(g.nature)}</li>`).join("");
    $("unmetList").innerHTML = `<div class="rs-lead-card"><h3>结论：还没有被满足、但有需求的 ${gaps.length} 条</h3><ol class="rs-jump">${jump}</ol>
        <p class="muted">每条都带可点回的证据（默认折叠），并标明事实、推断或意见；没有证据的条目已直接排除。</p></div>` +
      gaps.map((g, i) => `
        <article class="rs-card" id="${esc(g.id)}">
          <h3><span class="rs-num">${i + 1}</span>${esc(g.title)} ${natureBadge(g.nature)}</h3>
          <p>${esc(g.detail)}</p>
          ${evidenceFold(g.evidence)}
        </article>`).join("");
    $("unmetList").querySelectorAll("[data-jump]").forEach((a) => a.addEventListener("click", (e) => {
      e.preventDefault();
      const el = $(a.getAttribute("data-jump"));
      if (el) { el.scrollIntoView({ behavior: "smooth", block: "start" }); const f = el.querySelector("details"); if (f) f.open = true; }
    }));
    bindEvidence($("unmetList"));
  }

  function renderDraft(data) {
    const d = data.draft || {};
    const secs = d.sections || [];
    setCount("draft", secs.length ? secs.length + " 节" : "");
    const first = secs[0];
    $("panel-draft").innerHTML =
      (first ? `<div class="rs-lead-card"><h3>结论：${esc(first.title)} ${natureBadge(d.nature)}</h3><p>${esc(first.body)}</p></div>` : "") +
      `<p class="muted">产品初稿框架　来源：${esc(d.source || "")}${data.fixture ? "（夹具）" : ""}</p>` +
      `<div class="rs-draft-grid">` + secs.slice(first ? 1 : 0).map((s, i) => `<article class="rs-card"><h3><span class="rs-num">${i + (first ? 2 : 1)}</span>${esc(s.title)}</h3><p>${esc(s.body)}</p></article>`).join("") + `</div>`;
  }

  function renderTrace(data) {
    const tr = data.trace || [];
    setCount("trace", tr.length ? tr.length + " 步" : "");
    const failed = tr.filter((s) => /失败/.test(s.outputs || ""));
    const pts = tr.reduce((sum, s) => { const m = /记账\s*(\d+)\s*点/.exec(s.outputs || ""); return sum + (m ? Number(m[1]) : 0); }, 0);
    const kinds = {};
    tr.forEach((s) => { const k = String(s.title || "").split("·")[0].trim() || "其他"; kinds[k] = (kinds[k] || 0) + 1; });
    const kindText = Object.entries(kinds).map(([k, v]) => `${esc(k)} ${v} 步`).join("、");
    const row = (s) => `<li class="${/失败/.test(s.outputs || "") ? "is-fail" : ""}"><span class="rs-step">${esc(s.step)}</span><div><strong>${esc(s.title)}</strong> ${s.nature ? natureBadge(s.nature) : ""}<div>${esc(s.outputs || "")}</div><div class="muted">路径：${esc(s.path || "")}</div></div></li>`;
    $("panel-trace").innerHTML =
      lead("结论", [
        `共 <strong>${tr.length}</strong> 步：${kindText || "—"}。`,
        `失败 <strong>${failed.length}</strong> 步${failed.length ? "（下方已列出）" : ""}；步骤里记账的点数合计 ${pts} 点。`,
        `模型调用：DeepSeek ${tr.filter((s) => /DeepSeek/.test(s.title || "")).length} 次、豆包 ${tr.filter((s) => /豆包/.test(s.title || "")).length} 次。`,
      ], "事实") +
      (failed.length ? `<div class="rs-card is-warn"><h3>失败的步骤</h3><ol class="rs-steps">${failed.map(row).join("")}</ol></div>` : "") +
      `<details class="rs-card rs-fold-card"><summary>全部 ${tr.length} 步明细</summary><ol class="rs-steps">${tr.map(row).join("")}</ol></details>`;
  }

  function renderCost(data) {
    const spend = data.spend || {};
    const hist = data.historical_spend_of_snapshot || {};
    const roi = data.roi || {};
    const cost = data.cost || {};
    const main = (roi.scenarios || []).find((s) => s.cost_rmb === 12 && s.ads === 0.15 && s.fba_usd === 4.13);
    const table = main ? `<table class="rs-roi"><thead><tr><th>售价</th><th>ROI</th><th>是否大于 2</th></tr></thead><tbody>${
      main.prices.map((p) => `<tr><td>$${p.price}</td><td>${p.roi}</td><td class="${p.passes ? "rs-pass" : "rs-fail"}">${p.passes ? "是" : "否"}</td></tr>`).join("")
    }</tbody></table>` : "";
    const firstPass = main ? main.prices.find((p) => p.passes) : null;
    const rmb = cost.rmb || {};
    const tk = cost.llm_tokens || {};
    const budget = Number(cost.budget_rmb ?? 5);
    setCount("cost", data.fixture ? `${spend.sif ?? 0} 点` : money(cost.rmb_total) + " 元");
    const within = Number(cost.rmb_total) <= budget;
    const meter = data.fixture ? "" : `<p class="rs-cost-line"><strong>${money(cost.rmb_total)} 元</strong>（单次预算 ${esc(budget)} 元）<span class="rs-chip ${within ? "is-ok" : "is-over"}">${within ? "在预算内" : "超出预算（已批准）"}</span></p>`;
    const moneyCard = data.fixture ? "" : `
      <table class="rs-roi rs-money"><thead><tr><th>项目</th><th>用量</th><th>人民币</th></tr></thead><tbody>
        <tr><td>西柚 SIF</td><td>${esc(cost.sif_points ?? spend.sif)} 点</td><td>${money(rmb.sif)}</td></tr>
        <tr><td>Sorftime</td><td>${esc(cost.sorftime_points ?? spend.sorftime)} 点</td><td>${money(rmb.sorftime)}</td></tr>
        <tr><td>DeepSeek</td><td>${esc((tk.deepseek || {}).calls || 0)} 次，入 ${esc((tk.deepseek || {}).prompt || 0)} / 出 ${esc((tk.deepseek || {}).completion || 0)} tokens</td><td>${money(rmb.deepseek)}</td></tr>
        <tr><td>豆包看图</td><td>${esc((tk.doubao || {}).calls || 0)} 次，入 ${esc((tk.doubao || {}).prompt || 0)} / 出 ${esc((tk.doubao || {}).completion || 0)} tokens</td><td>${money(rmb.doubao)}</td></tr>
        <tr><td><strong>合计</strong></td><td>预算 ${esc(cost.budget_rmb ?? 5)} 元</td><td><strong>${money(cost.rmb_total)}</strong></td></tr>
      </tbody></table>
      <details class="rs-fold"><summary>单价与假设 ${(cost.assumptions || []).length} 条</summary><ul class="muted">${(cost.assumptions || []).map((a) => `<li>${esc(a.item)}：${esc(a.rate)} ${natureBadge(a.nature)} ${esc(a.why)}</li>`).join("")}</ul></details>`;
    $("panel-cost").innerHTML =
      lead("结论", [
        data.fixture ? `本预览 SIF ${esc(spend.sif)} 点、Sorftime ${esc(spend.sorftime)} 点。` : `本次调研花费 <strong>${money(cost.rmb_total)} 元</strong>（预算 ${esc(budget)} 元）：SIF ${esc(spend.sif)} 点、Sorftime ${esc(spend.sorftime)} 点。`,
        main ? (firstPass ? `主情景下售价 <strong>$${esc(firstPass.price)}</strong> 起 ROI 大于 2（ROI ${esc(firstPass.roi)}）。` : `主情景下表中售价都达不到 ROI 大于 2。`) : "",
      ], "事实") + `
      <article class="rs-card">
        <h3>本轮调研成本（事实）</h3>
        ${meter}
        <p>SIF <strong>${spend.sif}</strong> 点，Sorftime <strong>${spend.sorftime}</strong> 点${data.fixture ? "" : `，合计约 <strong>${money(cost.rmb_total)} 元</strong>`}。${data.fixture ? "本预览只读夹具，未调用扣点接口。" : (data.from_saved ? "这是已存的报告，这次打开没有扣点；以上是当时那次调研的实际记账。" : "以上是本轮的实际记账；未发出的调用未计入。")}</p>
        ${moneyCard}
        ${data.fixture ? `<p class="muted">${esc(hist.note || "")} 原快照 SIF 记账 ${esc(hist.sif_booked_from_raw_quota || "—")}，推断含销量列表 ${esc(hist.sif_inferred_with_sales_list || "—")}；Sorftime ${hist.sorftime ?? "—"} 点。${natureBadge(hist.nature || "推断")}</p>` : ""}
      </article>
      <article class="rs-card">
        <h3>产品 ROI（须大于 2）</h3>
        <p>主情景：成本 12 元（假设）、广告 15%、旺季小号标准 FBA $4.13。</p>
        ${table}
        <details class="rs-fold"><summary>公式与假设</summary><p>${esc(roi.formula || "")}</p><p>${esc(roi.assumption_note || "")} ${roi.assumptions_labeled ? natureBadge("事实") : ""} 假设项须当作假设。</p></details>
      </article>`;
  }
  // ================= 选品速览：把报告里已有的数字合成一屏决策要点（只算不编，事实/推断/意见分开标） =================
  function median(arr) {
    const a = arr.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
    if (!a.length) return null;
    const m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  function briefFacts(data) {
    const main = (data.competitors || []).filter((r) => r.table === "主表");
    const prices = main.map((r) => numPrice(r.price)).filter((x) => x != null);
    const reviews = main.map((r) => Number(r.reviews)).filter((x) => Number.isFinite(x));
    const snap = Date.parse(data.snapshot_date) || Date.now();
    const dated = main.filter((r) => Date.parse(r.listed_on));
    const fresh = dated.filter((r) => snap - Date.parse(r.listed_on) <= 365 * 864e5);
    const ordersList = main.map((r) => ({ r, n: ordersNum(r.monthly_orders) })).filter((x) => x.n != null);
    const topSeller = ordersList.slice().sort((x, y) => y.n - x.n)[0];
    const d = data.distribution || {};
    const th = (d.themes || {}).leader || {};
    const an = (data.reviews || {}).analysis || {};
    const roi = data.roi || {};
    const scen = (roi.scenarios || []).find((s) => s.cost_rmb === 12 && s.ads === 0.15 && s.fba_usd === 4.13);
    const firstPass = scen ? scen.prices.find((p) => p.passes) : null;
    const medPrice = median(prices);
    let roiAtMed = null;
    if (scen && medPrice != null) {
      const below = scen.prices.filter((p) => p.price <= medPrice + 1e-9);
      roiAtMed = below.length ? below[below.length - 1] : null;
    }
    return {
      main, prices, medPrice, minPrice: prices.length ? Math.min(...prices) : null, maxPrice: prices.length ? Math.max(...prices) : null,
      medReviews: median(reviews), lowReviewN: reviews.filter((x) => x < 100).length, reviewN: reviews.length,
      fresh: fresh.length, dated: dated.length, topSeller, th, d,
      complaint: (an.complaints || [])[0], unmet: (an.unmet || [])[0], like: (an.likes || [])[0],
      gaps: data.unmet_demand || [], firstPass, roiAtMed, scen,
    };
  }

  function completeness(data) {
    const out = [];
    const r = data.reviews || {};
    if (data.stop_reason) out.push(`调研中途停止：${data.stop_reason}。后面的步骤没跑，相关结论不完整。`);
    else if (data.partial) out.push("这份报告是部分结果，有步骤没有跑完。");
    if ((data.excluded || []).length) out.push(`${data.excluded.length} 个竞品因缺数据被排除，不计入统计（明细在竞品表末尾）。`);
    if (r.error) out.push(`评论分析：${r.error}。`);
    else if (!data.fixture && (r.analyzed_reviews || 0) < 50) out.push(`只分析到 ${r.analyzed_reviews || 0} 条评论，痛点和缺口的条数参考性有限。`);
    const failed = (data.trace || []).filter((s) => /失败/.test(s.outputs || ""));
    if (failed.length) out.push(`调研路径里有 ${failed.length} 步失败（见「调研路径追溯」）。`);
    return out;
  }

  function renderBrief(data) {
    const f = briefFacts(data);
    const n = f.main.length;
    const usd = (v) => v == null ? "—" : "$" + v.toFixed(2);
    const tiles = [
      ["同类竞品", n ? `${n} 个` : "—", `SIF 可见 ${esc((data.counts || {}).sif_visible ?? "—")} 个`, "事实"],
      ["价格带", f.medPrice != null ? `中位 ${usd(f.medPrice)}` : "—", f.prices.length ? `${usd(f.minPrice)} – ${usd(f.maxPrice)}` : "没有价格数据", "事实"],
      ["评论门槛", f.medReviews != null ? `中位 ${Math.round(f.medReviews)} 条` : "—", f.reviewN ? `${f.lowReviewN}/${f.reviewN} 个少于 100 条` : "", "事实"],
      ["近 12 个月新上架", f.dated ? `${f.fresh}/${f.dated} 个` : "—", f.dated ? `占 ${Math.round((f.fresh / f.dated) * 100)}%` : "没有上架日", "事实"],
      ["头部近一月购买", f.topSeller ? esc(f.topSeller.r.monthly_orders) : "—", f.topSeller ? esc(f.topSeller.r.brand || f.topSeller.r.asin) : "亚马逊标签", "事实"],
      ["ROI 过 2 的起步价", f.firstPass ? usd(f.firstPass.price) : (f.scen ? "表内都不过" : "—"), "主情景：成本 12 元、广告 15%", "推断"],
    ];
    const pts = [];
    if (f.th.name) pts.push([`主题最集中：<strong>${esc(f.th.name)}</strong>，占主表 ${pct(f.th.share)}。`, "推断"]);
    if (f.complaint) pts.push([`头号痛点：<strong>${esc(f.complaint.name)}</strong>（${esc(f.complaint.count)} 条评论、${esc(f.complaint.asin_n)} 个竞品）。`, "推断"]);
    if (f.unmet) pts.push([`最常见没被满足：<strong>${esc(f.unmet.name)}</strong>（${esc(f.unmet.count)} 条）。`, "推断"]);
    if (f.gaps.length) pts.push([`需求缺口 ${f.gaps.length} 条：${f.gaps.slice(0, 3).map((g) => `<a href="#${esc(g.id)}" data-gap="${esc(g.id)}">${esc(g.title)}</a>`).join("、")}${f.gaps.length > 3 ? " 等" : ""}。`, "推断"]);
    // 建议：只用上面的数字按固定规则给方向，标为「意见」
    const tips = [];
    if (f.medReviews != null && f.dated) {
      const freshShare = f.fresh / f.dated;
      if (f.medReviews < 300 && freshShare >= 0.3) tips.push(`评论门槛不高（中位 ${Math.round(f.medReviews)} 条），近 12 个月新上架占 ${Math.round(freshShare * 100)}%：新品有进场空间。`);
      else if (f.medReviews >= 1000) tips.push(`评论门槛高（中位 ${Math.round(f.medReviews)} 条）：新品要有明显差异点才值得做。`);
      else tips.push(`评论门槛中等（中位 ${Math.round(f.medReviews)} 条），近 12 个月新上架占 ${Math.round(freshShare * 100)}%。`);
    }
    if (f.th.share >= 0.6 && f.gaps.length) tips.push(`主题扎堆在「${esc(f.th.name)}」，差异化可以从需求缺口切入。`);
    if (f.firstPass && f.medPrice != null) {
      tips.push(f.medPrice >= f.firstPass.price
        ? `竞品中位价 ${usd(f.medPrice)} 高于 ROI 过 2 的起步价 ${usd(f.firstPass.price)}：按主情景成本，跟随中位价定价能过 ROI 线。`
        : `竞品中位价 ${usd(f.medPrice)} 低于 ROI 过 2 所需的 ${usd(f.firstPass.price)}：要么把成本压下去，要么做高价差异款。`);
    } else if (f.scen && !f.firstPass) tips.push("主情景下表内售价都达不到 ROI 大于 2：先核成本再决定。");
    const warn = completeness(data);
    $("researchBrief").innerHTML = `
      <div class="rs-brief-head"><h3>选品速览</h3>${legend()}
        <div class="rs-brief-actions">
          <button type="button" class="rs-mini" data-act="copy" title="复制成文字，可直接粘贴到微信、飞书或文档">复制摘要</button>
          <button type="button" class="rs-mini" data-act="csv" title="Excel 可直接打开">下载竞品表</button>
          <button type="button" class="rs-mini" data-act="print" title="打印或在打印窗口里存成 PDF，包含全部分页">打印 / 存 PDF</button>
        </div></div>
      ${warn.length ? `<div class="rs-warn" role="note"><strong>数据不完整，结论要打折看：</strong><ul>${warn.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>` : ""}
      <div class="rs-tiles">${tiles.map(([l, v, sub, nat]) => `<div class="rs-tile"><span>${esc(l)}${natureBadge(nat)}</span><b>${v}</b><small>${sub}</small></div>`).join("")}</div>
      <div class="rs-brief-cols">
        <div><h4>市场在说什么</h4><ul>${pts.map(([t, nat]) => `<li>${t} ${natureBadge(nat)}</li>`).join("") || "<li class='muted'>这份报告没有可归纳的要点。</li>"}</ul></div>
        <div><h4>怎么看 ${natureBadge("意见")}</h4><ul>${tips.map((t) => `<li>${t}</li>`).join("") || "<li class='muted'>数据不足，暂不给建议。</li>"}</ul>
          <p class="muted">按上面的数字套固定规则给出的方向，不是结论；拍板前看各分页的证据。</p></div>
      </div>`;
    $("researchBrief").querySelectorAll("[data-gap]").forEach((a) => a.addEventListener("click", (e) => {
      e.preventDefault(); selectTab("gaps");
      const el = $(a.getAttribute("data-gap"));
      if (el) { el.scrollIntoView({ behavior: "smooth", block: "start" }); const fd = el.querySelector("details"); if (fd) fd.open = true; }
    }));
    $("researchBrief").querySelector('[data-act="copy"]').addEventListener("click", (e) => copySummary(e.currentTarget));
    $("researchBrief").querySelector('[data-act="csv"]').addEventListener("click", downloadCsv);
    $("researchBrief").querySelector('[data-act="print"]').addEventListener("click", () => window.print());
  }

  // ================= 导出 =================
  function summaryText(data) {
    const f = briefFacts(data);
    const c = data.cost || {};
    const L = [];
    const usd = (v) => v == null ? "—" : "$" + v.toFixed(2);
    L.push(`【市场调研】${data.keyword}（美国站，${data.snapshot_date}）`);
    if (!data.fixture) L.push(`调研花费 ${money(c.rmb_total)} 元：SIF ${(data.spend || {}).sif} 点、Sorftime ${(data.spend || {}).sorftime} 点`);
    L.push(`同类竞品 ${f.main.length} 个；价格中位 ${usd(f.medPrice)}（${usd(f.minPrice)}–${usd(f.maxPrice)}）；评论中位 ${f.medReviews != null ? Math.round(f.medReviews) : "—"} 条；近 12 个月新上架 ${f.fresh}/${f.dated}`);
    if (f.th.name) L.push(`主题最多：${f.th.name}（占 ${pct(f.th.share)}）`);
    if (f.complaint) L.push(`头号痛点：${f.complaint.name}（${f.complaint.count} 条）`);
    if (f.unmet) L.push(`最常见没被满足：${f.unmet.name}（${f.unmet.count} 条）`);
    if (f.gaps.length) { L.push("需求缺口："); f.gaps.forEach((g, i) => L.push(`  ${i + 1}. ${g.title}（${g.nature}）`)); }
    if (f.firstPass) L.push(`ROI 过 2 的起步价（主情景，成本为假设）：${usd(f.firstPass.price)}`);
    const warn = completeness(data);
    if (warn.length) L.push("数据提醒：" + warn.join(" "));
    L.push("条数与缺口为模型归纳（推断），建议为规则推导（意见）。");
    L.push(location.origin + location.pathname + "?kw=" + encodeURIComponent(data.keyword || ""));
    return L.join("\n");
  }
  async function copySummary(btn) {
    const text = summaryText(board);
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
      const ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.append(ta); ta.select();
      try { ok = document.execCommand("copy"); } catch (e2) { ok = false; }
      ta.remove();
    }
    if (ok) toast("摘要已复制，可以直接粘贴。");
    else { toast("浏览器不让自动复制，已在下面弹出文字，手动全选复制即可。"); window.prompt("复制下面的摘要：", text); }
    if (btn) { btn.textContent = ok ? "已复制 ✓" : "复制摘要"; setTimeout(() => { btn.textContent = "复制摘要"; }, 1800); }
  }
  function downloadCsv() {
    const rows = [["表", "品牌", "ASIN", "标题", "主题", "配件", "价格(USD)", "近一月购买", "上架日", "评论数", "已分析评论", "备注", "链接"]];
    (board.competitors || []).forEach((r) => rows.push([r.table, r.brand, r.asin, r.title, (r.items || []).map((i) => i.theme).join(" / "),
      (r.accessories || []).map((a) => a.name).join(" / "), r.price ?? "", r.monthly_orders ?? "", r.listed_on ?? "", r.reviews ?? "",
      r.reviews_analyzed ?? "", r.notes_detailed ?? "", r.asin ? "https://www.amazon.com/dp/" + r.asin : ""]));
    const csv = "\ufeff" + rows.map((r) => r.map((v) => {
      let s = String(v ?? "");
      if (/^[=+\-@]/.test(s)) s = "'" + s; // 防止被 Excel 当公式
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `市场调研_${(board.keyword || "kw").replace(/[^\w\u4e00-\u9fa5-]+/g, "_")}_${board.snapshot_date || ""}.csv`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("竞品表已下载（CSV，Excel 可直接打开）。");
  }
  // 打印时展开所有分页
  window.addEventListener("beforeprint", () => document.body.classList.add("is-printing"));
  window.addEventListener("afterprint", () => document.body.classList.remove("is-printing"));

  // ================= 提示条（右下角） =================
  function toast(text, opts) {
    opts = opts || {};
    const host = $("researchToasts");
    const el = document.createElement("div");
    el.className = "rs-toast" + (opts.kind ? " is-" + opts.kind : "");
    el.setAttribute("role", "status");
    el.innerHTML = `<span>${esc(text)}</span>`;
    if (opts.action) {
      const b = document.createElement("button"); b.type = "button"; b.textContent = opts.action;
      b.addEventListener("click", () => { el.remove(); opts.onAction(); });
      el.append(b);
    }
    const x = document.createElement("button"); x.type = "button"; x.className = "rs-toast-x"; x.textContent = "×"; x.setAttribute("aria-label", "关闭");
    x.addEventListener("click", () => el.remove());
    el.append(x);
    host.append(el);
    if (!opts.sticky) setTimeout(() => el.remove(), opts.ms || 6000);
  }

  // ================= 页面状态：看哪份报告 / 哪个任务 =================
  const LS_JOBS = "mr.jobs.v1", LS_LAST = "mr.last.v1", LS_DISMISS = "mr.dismiss.v1";
  const normKw = (k) => String(k || "").trim().toLowerCase().split(/\s+/).filter(Boolean).join(" ");
  function lsGet(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 隐私模式 */ } }
  function fmtDur(s) { s = Math.max(0, Math.round(Number(s) || 0)); const m = Math.floor(s / 60); return m ? `${m} 分 ${String(s % 60).padStart(2, "0")} 秒` : `${s} 秒`; }
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

  let view = { kind: "empty", key: "" };
  let list = { live: false, keywords: [], message: "" };
  const jobs = new Map(); // key → {runId, keyword, status: running|failed|lost, step, steps, stage, stage_detail, elapsed_s, syncedAt, message, spend, refresh, estimate_rmb}
  const reportCache = new Map();

  function saveJobs() {
    const keep = {};
    jobs.forEach((j, k) => { if (j.status === "running") keep[k] = { runId: j.runId, keyword: j.keyword, refresh: !!j.refresh, startedAt: j.startedAt || Date.now(), estimate_rmb: j.estimate_rmb }; });
    lsSet(LS_JOBS, keep);
  }
  function hideAllMain() {
    ["researchEmpty", "researchBoard", "researchBanner", "researchError", "researchApprove", "researchJob"].forEach((id) => { $(id).hidden = true; });
    $("evidencePane").hidden = true;
  }
  function setUrl(keyword) {
    const u = new URL(location.href);
    if (keyword) u.searchParams.set("kw", keyword); else u.searchParams.delete("kw");
    history.replaceState(null, "", u.pathname + u.search + u.hash);
  }

  function setBanner(text, opts) {
    opts = opts || {};
    const el = $("researchBanner");
    el.hidden = false;
    el.className = "rs-banner" + (opts.details != null ? " is-done" : "");
    if (opts.details != null) {
      el.innerHTML = `<p>${esc(text)}</p>${opts.details ? `<details class="rs-fold"><summary>数据说明</summary><p class="muted">${esc(opts.details)}</p></details>` : ""}`;
    } else {
      el.textContent = text;
    }
  }

  function showBoard(data, opts) {
    opts = opts || {};
    board = data;
    const key = normKw(data.keyword);
    reportCache.set(key, data);
    view = { kind: "report", key };
    lsSet(LS_LAST, data.keyword);
    setUrl(data.keyword);
    hideAllMain();
    $("researchBoard").hidden = false;
    const text = data.banner || "夹具数据，不是实时结果。";
    const m = /^([\s\S]*?)\s*（([^（]*)）\s*$/.exec(text);
    const msg = opts.fresh ? "刚刚调研完成。" : (data.from_saved && data.message ? data.message + " " : "");
    setBanner(msg + (m ? m[1] : text), { details: m ? m[2] : "" });
    renderSummary(data);
    if (!data.fixture) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "rs-mini"; b.id = "researchRefresh";
      b.textContent = "重新调研（会再扣点）";
      b.title = `重新拉取并分析：约 ${money(data.cost && data.cost.rmb_total)} 元，预算 5 元内不用批准`;
      b.addEventListener("click", () => {
        if (!window.confirm(`重新调研「${data.keyword}」会再花一次钱（上次 ${money((data.cost || {}).rmb_total)} 元）。确定吗？`)) return;
        run({ keyword: data.keyword, refresh: true });
      });
      $("researchSummaryActions").append(b);
    }
    tableState.q = ""; tableState.sort = "default";
    $("tableQ").value = ""; $("tableSort").value = "default";
    renderBrief(data);
    renderKpis(data);
    renderOverviewLead(data);
    renderDist(data);
    renderTable(data);
    setCount("overview", (data.counts || {}).main_table ?? "");
    renderReviews(data);
    renderGaps(data);
    renderDraft(data);
    renderTrace(data);
    renderCost(data);
    selectTab("overview", { scroll: false });
    syncTabsHeight();
    renderSide();
  }

  // 表头吸在 Tab 栏正下方：按 Tab 栏实际高度设变量（字体、换行不同高度会变）
  function syncTabsHeight() {
    const tabs = document.querySelector(".rs-tabs");
    if (!tabs || !tabs.offsetHeight) return;
    const narrow = window.matchMedia("(max-width:700px)").matches;
    document.documentElement.style.setProperty("--rs-tabs-h", narrow ? "0px" : tabs.offsetHeight + "px");
  }
  window.addEventListener("resize", syncTabsHeight);

  function selectTab(name, opts) {
    opts = opts || {};
    document.querySelectorAll(".rs-tabs [role=tab]").forEach((btn) => {
      const on = btn.getAttribute("data-panel") === name;
      btn.setAttribute("aria-selected", on ? "true" : "false");
      btn.tabIndex = on ? 0 : -1;
    });
    ["overview", "reviews", "gaps", "draft", "trace", "cost"].forEach((id) => {
      const el = $("panel-" + id);
      if (el) el.hidden = id !== name;
    });
    const tabs = document.querySelector(".rs-tabs");
    if (opts.scroll !== false && tabs && tabs.getBoundingClientRect().top < 0) {
      window.scrollTo({ top: window.scrollY + tabs.getBoundingClientRect().top - 4 });
    }
  }

  // ================= 左栏：进行中 / 需处理 / 调研过的词 =================
  let sideQ = "";
  function renderSide() {
    const box = $("researchSide");
    const running = [...jobs.entries()].filter(([, j]) => j.status === "running");
    const broken = [...jobs.entries()].filter(([, j]) => j.status !== "running");
    const kws = list.keywords || [];
    const q = sideQ.trim().toLowerCase();
    const shown = q ? kws.filter((k) => String(k.keyword).toLowerCase().includes(q)) : kws;
    const cur = (k, kind) => (view.key === k && (kind ? view.kind === kind : true)) ? "true" : "false";
    let html = "";
    if (running.length) {
      html += `<h2>进行中 ${running.length}</h2>` + running.map(([k, j]) =>
        `<button type="button" data-job="${esc(k)}" aria-current="${cur(k, "job")}" class="is-job"><span class="rs-kw"><span class="rs-spin is-sm" aria-hidden="true"></span>${esc(j.keyword)}</span><span class="muted">${j.steps ? `第 ${esc(j.step)}/${esc(j.steps)} 步 · ` : ""}${fmtDur(liveElapsed(j))}</span></button>`).join("");
    }
    if (broken.length) {
      html += `<h2 class="is-bad">需要处理 ${broken.length}</h2>` + broken.map(([k, j]) =>
        `<button type="button" data-job="${esc(k)}" aria-current="${cur(k, "job")}" class="is-failed"><span class="rs-kw">${esc(j.keyword)}</span><span class="muted">${j.status === "lost" ? "中断（服务器重启）" : "失败"} · 点开重试</span></button>`).join("");
    }
    html += `<h2>调研过的词${kws.length ? " " + kws.length : ""}</h2>`;
    if (kws.length > 6) html += `<input id="sideQ" class="rs-side-q" type="search" placeholder="筛选关键词" aria-label="筛选调研过的词" value="${esc(sideQ)}">`;
    if (!list.live && !kws.length) html += `<p class="muted">${esc(list.message || "还没有调研过的词。")}</p>`;
    else if (!kws.length) html += `<p class="muted">还没有调研过的词。在上面输入关键词按回车就开始。</p>`;
    else if (!shown.length) html += `<p class="muted">没有匹配「${esc(sideQ)}」的词。</p>`;
    html += `<div class="rs-side-list">` + shown.map((k) => {
      const key = normKw(k.keyword);
      const meta = k.date ? [k.today ? "今天" : k.date, k.rmb != null ? money(k.rmb) + " 元" : "", k.main_table != null ? k.main_table + " 个竞品" : ""].filter(Boolean).join(" · ") : (k.label || "夹具");
      return `<button type="button" data-kw="${esc(k.keyword)}" aria-current="${cur(key, "report")}"><span class="rs-kw">${esc(k.keyword)}${k.partial ? ' <span class="rs-dot" title="部分结果">部分</span>' : ""}</span><span class="muted">${esc(meta)}</span></button>`;
    }).join("") + `</div>`;
    const hadFocus = document.activeElement && document.activeElement.id === "sideQ";
    const caret = hadFocus ? document.activeElement.selectionStart : 0;
    box.innerHTML = html;
    const sq = $("sideQ");
    if (sq) {
      sq.addEventListener("input", () => { sideQ = sq.value; renderSide(); });
      if (hadFocus) { sq.focus(); sq.setSelectionRange(caret, caret); }
    }
    box.querySelectorAll("button[data-kw]").forEach((btn) => btn.addEventListener("click", () => openSaved(btn.getAttribute("data-kw"))));
    box.querySelectorAll("button[data-job]").forEach((btn) => btn.addEventListener("click", () => showJob(btn.getAttribute("data-job"))));
    const n = running.length;
    document.title = (n ? `(${n} 个调研中) ` : "") + (titleFlag ? "✓ 调研完成 · " : "") + "市场调研 · Root Finder";
  }
  let titleFlag = false;
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) { titleFlag = false; renderSide(); pollNow(); }
  });

  async function refreshList() {
    const data = await window.RootFinderFetch.request(apiBase(), "/api/market-research/keywords", undefined, tokenFn);
    // 旧后端只给 label「2026-12-04 · 2.38 元」：拆出日期/金额，页面照样能判断「今天已调研」
    const kws = (data.keywords || []).map((k) => {
      if (k.date || !k.label) return k;
      const m = /^(\d{4}-\d{2}-\d{2})\s*·\s*([\d.]+)\s*元/.exec(k.label);
      return m ? Object.assign({}, k, { date: m[1], rmb: Number(m[2]), today: m[1] === today() }) : k;
    });
    list = { live: !!data.live, keywords: kws, message: data.message || "" };
    // 新后端会带服务器上的任务：换浏览器/换设备也能看到进行中和失败的
    const dismissed = lsGet(LS_DISMISS, []);
    (data.runs || []).forEach((r) => {
      const k = normKw(r.keyword);
      const j = jobs.get(k);
      if (r.status === "running") {
        if (!j || j.runId !== r.runId) jobs.set(k, Object.assign({ startedAt: Date.now() - (r.elapsed_s || 0) * 1000 }, r, { syncedAt: Date.now() }));
      } else if (r.status === "failed" && !j && !dismissed.includes(r.runId)) {
        const newer = (list.keywords || []).find((x) => normKw(x.keyword) === k && x.today);
        if (!newer) jobs.set(k, Object.assign({}, r, { syncedAt: Date.now() }));
      }
    });
    saveJobs();
    renderSide();
    return data;
  }

  async function openSaved(keyword) {
    const key = normKw(keyword);
    if (jobs.has(key) && jobs.get(key).status === "running") { showJob(key); return; }
    view = { kind: "report", key };
    renderSide();
    const cached = reportCache.get(key);
    if (cached) { showBoard(cached); return; }
    if ($("researchBoard").hidden) { hideAllMain(); setBanner("正在打开已存报告（不扣点）…"); }
    try {
      const rep = await window.RootFinderFetch.request(apiBase(), "/api/market-research/report?keyword=" + encodeURIComponent(keyword), undefined, tokenFn);
      if (view.key !== key) return; // 用户已点了别的
      if (rep && rep.ok) showBoard(rep);
      else {
        hideAllMain(); $("researchEmpty").hidden = false; $("researchError").hidden = false;
        $("researchError").textContent = `还没有「${keyword}」的报告（未扣点）。已填进上面的输入框，按回车即开始调研。`;
        $("researchQ").value = keyword; refreshEstimate(); view = { kind: "empty", key: "" }; setUrl(""); renderSide();
      }
    } catch (err) {
      if (view.key !== key) return;
      if ($("researchBoard").hidden) { $("researchBanner").hidden = true; }
      $("researchError").hidden = false;
      window.RootFinderFetch.showError($("researchError"), "打开已存报告失败（未扣点）：", err, () => openSaved(keyword));
    }
  }

  // ================= 预估（不是进度） =================
  function renderBudget(est, keyword) {
    const wrap = $("researchBudget");
    if (!est || est.rmb_total == null) { wrap.hidden = true; return; }
    const total = Number(est.rmb_total) || 0;
    const budget = Number(est.budget_rmb ?? 5) || 5;
    const within = est.within_budget !== false && total <= budget;
    const key = normKw(keyword);
    const job = jobs.get(key);
    const saved = (list.keywords || []).find((k) => normKw(k.keyword) === key);
    let chip, cls, note = "";
    if (job && job.status === "running") { chip = "这个词正在调研 · 回车看进度"; cls = "is-run"; }
    else if (saved && saved.today) { chip = "今天已调研 · 回车直接打开，不扣点"; cls = "is-ok"; }
    else if (within) { chip = "预算内 · 回车直接开始，不用审批"; cls = "is-ok"; }
    else { chip = "超出预算 · 提交后先请你批准"; cls = "is-over"; }
    if (saved && !saved.today && !(job && job.status === "running")) note = `<span class="muted">（${esc(saved.date || "之前")} 调研过，左栏可免费打开旧报告）</span>`;
    wrap.hidden = false;
    wrap.classList.toggle("is-over", !within);
    $("researchBudgetLabel").innerHTML = `<span class="rs-coin" aria-hidden="true">¥</span>预计花费 <strong>约 ${money(total)} 元</strong><span class="muted">／单次预算 ${esc(budget)} 元</span> ${note}`;
    $("researchBudgetChip").textContent = chip;
    $("researchBudgetChip").className = "rs-chip " + cls;
  }

  let estimateTimer = 0;
  let estimateSeq = 0;
  async function refreshEstimate() {
    const keyword = ($("researchQ").value || "").trim();
    const el = $("researchEstimate");
    const seq = ++estimateSeq;
    if (!keyword) {
      renderBudget(null);
      el.textContent = "输入关键词后显示预计花费。按回车或点「开始调研」才会开始；打开本页、刷新、改词都不扣点。";
      return;
    }
    try {
      const q = "/api/market-research/estimate?keyword=" + encodeURIComponent(keyword) + "&country=US";
      const est = await window.RootFinderFetch.request(apiBase(), q, undefined, tokenFn);
      if (seq !== estimateSeq) return; // 只显示最后一次输入的预估
      const sif = est.sif ?? 0;
      const sf = est.sorftime ?? 0;
      const note = (est.note || ("预估扣点：SIF " + sif + "、Sorftime " + sf + "。")) +
        (est.enough_sif === false ? " 当前记录的 SIF 余额可能不够典型路径，开始前会再检查；不够则不会扣点。" : "");
      renderBudget(est, keyword);
      if (est.rmb_total != null) {
        el.innerHTML = `<details class="rs-fold"><summary>怎么估的（SIF ${esc(sif)} 点、Sorftime 最多 ${esc(sf)} 点 + 模型费）· 这是花费预估，不是进度</summary><span>${esc(note)}</span></details>`;
      } else {
        el.textContent = note;
      }
    } catch (err) {
      if (seq !== estimateSeq) return;
      renderBudget(null);
      el.textContent = "暂时读不到预估（未扣点）。可以稍后再试；直接提交也会先在服务器上检查预算。";
    }
  }
  function scheduleEstimate() {
    clearTimeout(estimateTimer);
    estimateTimer = setTimeout(refreshEstimate, 350);
  }

  // ================= 任务：提交、后台轮询、切页回来接上 =================
  const STAGE_NAMES = ["SIF 市场数据", "SIF 竞品画像与销量", "DeepSeek 拆主题/配件", "Sorftime 抓评论", "DeepSeek 评论编码", "缺口、初稿与汇总"];
  function liveElapsed(j) {
    return (Number(j.elapsed_s) || 0) + (j.syncedAt ? (Date.now() - j.syncedAt) / 1000 : 0);
  }
  function stepper(j) {
    const steps = Number(j.steps) || 0;
    if (!steps) return `<p class="muted">服务器在依次拉 SIF 市场数据 → 竞品画像 → DeepSeek 拆解 → Sorftime 评论 → 评论编码 → 缺口与初稿。</p>`;
    const names = steps === STAGE_NAMES.length ? STAGE_NAMES : Array.from({ length: steps }, (_, i) => `第 ${i + 1} 步`);
    return `<ol class="rs-stepper" aria-label="调研进度：第 ${esc(j.step)}/${esc(steps)} 步">${names.map((nm, i) => {
      const n = i + 1;
      const st = n < j.step ? "is-done" : (n === Number(j.step) ? "is-now" : "");
      const label = n === Number(j.step) && j.stage && steps !== STAGE_NAMES.length ? j.stage : nm;
      return `<li class="${st}"><span class="rs-step-dot">${n < j.step ? "✓" : n}</span><span class="rs-step-name">${esc(label)}${n === Number(j.step) && j.stage_detail ? `<small>${esc(j.stage_detail)}</small>` : ""}</span></li>`;
    }).join("")}</ol>`;
  }
  function showJob(key) {
    view = { kind: "job", key };
    setUrl("");
    renderJobView();
    renderSide();
  }
  function renderJobView() {
    const j = jobs.get(view.key);
    if (!j) return;
    hideAllMain();
    const el = $("researchJob");
    el.hidden = false;
    if (j.status === "running") {
      el.className = "rs-job is-running";
      el.innerHTML = `
        <div class="rs-job-head"><span class="rs-spin" aria-hidden="true"></span><h2>正在调研「${esc(j.keyword)}」</h2>
          <span class="rs-job-time" id="jobTime">已用 ${fmtDur(liveElapsed(j))}</span></div>
        ${stepper(j)}
        <p class="rs-job-meta">${j.estimate_rmb != null ? `预计花费约 ${money(j.estimate_rmb)} 元（每步付费前都会核预算，超了就停）· ` : ""}一般 1–4 分钟${liveElapsed(j) > 900 ? " · 已超过 15 分钟，可能卡住了：可以先去做别的，稍后回来看（不会重复扣点）" : (liveElapsed(j) > 300 ? " · 这次比平时慢，仍在等服务器返回" : "")}${j.netErr ? ` · <span class="rs-warn-text">暂时连不上服务器（${esc(j.netMsg || "")}），会自动重试</span>` : ""}</p>
        <div class="rs-job-tip">任务在服务器上跑，<strong>可以切到别的页面、看别的报告，回来会自动接上</strong>；跑完这里会自动打开报告，在别处也会弹提示。只有服务器重启会打断它。</div>`;
    } else {
      const lost = j.status === "lost";
      const sp = j.spend || {};
      el.className = "rs-job is-failed";
      el.innerHTML = `
        <div class="rs-job-head"><span class="rs-x" aria-hidden="true">!</span><h2>「${esc(j.keyword)}」${lost ? "调研中断了" : "调研失败"}</h2></div>
        <p>${esc(lost ? "服务器在调研途中重启了，这次任务没跑完，也没有生成报告。" : (j.message || "调研失败。"))}</p>
        <p class="muted">${lost ? "中断前已调用的接口可能已扣点（通常只是前面几步）。" : ((Number(sp.sif) || 0) + (Number(sp.sorftime) || 0) > 0 ? `这次已扣：SIF ${esc(sp.sif)} 点、Sorftime ${esc(sp.sorftime)} 点；没跑的步骤没有扣。` : "服务器没记到这次的扣点（中途出错时前面几步可能已扣少量，以 SIF 余额为准）。")}没有编造任何数据。</p>
        <div class="rs-approve-actions"><button type="button" class="rs-run" id="jobRetry">重试（预算内自动跑）</button><button type="button" class="rs-mini" id="jobDismiss">忽略这条</button></div>`;
      $("jobRetry").addEventListener("click", () => { dropJob(view.key); run({ keyword: j.keyword, refresh: !!j.refresh }); });
      $("jobDismiss").addEventListener("click", () => {
        const d = lsGet(LS_DISMISS, []); if (j.runId) d.push(j.runId); lsSet(LS_DISMISS, d.slice(-50));
        dropJob(view.key); openDefault();
      });
    }
  }
  function dropJob(key) { jobs.delete(key); saveJobs(); renderSide(); }
  // 计时器：只更新数字，不重绘
  setInterval(() => {
    if (view.kind === "job") {
      const j = jobs.get(view.key); const t = $("jobTime");
      if (j && t && j.status === "running") t.textContent = "已用 " + fmtDur(liveElapsed(j));
    }
    if ([...jobs.values()].some((j) => j.status === "running")) {
      $("researchSide").querySelectorAll("button.is-job .muted").forEach((m, i) => {
        const j = [...jobs.values()].filter((x) => x.status === "running")[i];
        if (j) m.textContent = (j.steps ? `第 ${j.step}/${j.steps} 步 · ` : "") + fmtDur(liveElapsed(j));
      });
    }
  }, 1000);

  let pollTimer = 0, polling = false;
  function pollNow() { clearTimeout(pollTimer); pollJobs(); }
  async function pollJobs() {
    if (polling) return;
    const running = [...jobs.entries()].filter(([, j]) => j.status === "running");
    if (!running.length) return;
    polling = true;
    try { await Promise.all(running.map(([k, j]) => pollOne(k, j))); } finally { polling = false; }
    saveJobs();
    renderSide();
    if (view.kind === "job" && jobs.has(view.key)) renderJobView();
    if ([...jobs.values()].some((j) => j.status === "running")) pollTimer = setTimeout(pollJobs, document.hidden ? 10000 : 2000);
  }
  async function pollOne(key, j) {
    let st;
    try {
      st = await window.RootFinderFetch.request(apiBase(), "/api/market-research/status?id=" + encodeURIComponent(j.runId), undefined, tokenFn);
    } catch (err) { j.netErr = (j.netErr || 0) + 1; j.netMsg = err.message; return; }
    j.netErr = 0;
    if (st.report && st.report.ok && st.status !== "failed") return finishJob(key, j, st.report);
    if (st.status === "failed" || (st.report && !st.report.ok)) {
      j.status = "failed"; j.message = st.message || (st.report && st.report.message) || "调研失败"; j.spend = st.spend || (st.report && st.report.spend);
      if (view.key !== key || view.kind !== "job") toast(`「${j.keyword}」调研失败：${j.message}`, { kind: "bad", sticky: true, action: "查看", onAction: () => showJob(key) });
      return;
    }
    if (st.status === "lost" || (st.ok === false && !st.status)) return lostJob(key, j);
    Object.assign(j, { elapsed_s: st.elapsed_s, step: st.step || 0, steps: st.steps || 0, stage: st.stage, stage_detail: st.stage_detail, syncedAt: Date.now() });
    if (st.estimate_rmb != null) j.estimate_rmb = st.estimate_rmb;
  }
  async function lostJob(key, j) {
    // 非「重新调研」的任务只有当天没有报告时才会开跑；此时若已有当天报告，就是它刚存下的
    if (!j.refresh) {
      try {
        const rep = await window.RootFinderFetch.request(apiBase(), "/api/market-research/report?keyword=" + encodeURIComponent(j.keyword), undefined, tokenFn);
        if (rep && rep.ok && rep.snapshot_date === today()) return finishJob(key, j, rep);
      } catch (e) { /* 读不到就按中断处理 */ }
    }
    j.status = "lost";
    if (view.key !== key || view.kind !== "job") toast(`「${j.keyword}」调研中断（服务器重启）`, { kind: "bad", sticky: true, action: "查看", onAction: () => showJob(key) });
  }
  async function finishJob(key, j, report) {
    jobs.delete(key);
    reportCache.set(key, report);
    saveJobs();
    refreshList().catch(() => {});
    if (view.kind === "job" && view.key === key) showBoard(report, { fresh: true });
    else toast(`「${j.keyword}」调研完成`, { kind: "ok", sticky: true, action: "打开报告", onAction: () => showBoard(report, { fresh: true }) });
    if (document.hidden) titleFlag = true;
  }

  function setRunning(on) {
    const b = $("researchRun");
    b.disabled = on;
    b.classList.toggle("is-busy", on);
    b.textContent = on ? "提交中…" : "开始调研";
  }

  let submitting = false;
  async function run(opts) {
    opts = opts && opts.type ? {} : (opts || {});
    if (submitting) return;
    const keyword = (opts.keyword || $("researchQ").value || "").trim().split(/\s+/).join(" ");
    $("evidencePane").hidden = true;
    $("researchApprove").hidden = true;
    if (!keyword) {
      $("researchError").hidden = false;
      $("researchError").textContent = "请先输入关键词。空白词不会编造数据，也不会扣点。";
      $("researchQ").focus();
      return;
    }
    const key = normKw(keyword);
    const existing = jobs.get(key);
    if (existing && existing.status === "running" && !opts.approve) { showJob(key); return; }
    $("researchError").hidden = true;
    submitting = true;
    setRunning(true);
    try {
      const data = await window.RootFinderFetch.request(
        apiBase(),
        "/api/market-research/run",
        Object.assign({ keyword, country: "US" }, opts.approve ? { approveOverBudget: true } : {}, opts.refresh ? { refresh: true } : {}),
        tokenFn
      );
      if (data && data.needs_approval) { showApproval(data, keyword, opts); return; }
      if (data && data.started && data.runId && !data.competitors) {
        const est = data.estimate || {};
        jobs.set(key, { runId: data.runId, keyword, status: "running", refresh: !!opts.refresh, startedAt: Date.now(), elapsed_s: 0, syncedAt: Date.now(), step: 0, steps: 0, estimate_rmb: est.rmb_total });
        saveJobs();
        if ($("researchQ").value.trim() && normKw($("researchQ").value) === key) { $("researchQ").value = ""; refreshEstimate(); }
        showJob(key);
        clearTimeout(pollTimer); pollTimer = setTimeout(pollJobs, 1200);
        return;
      }
      if (!data || !data.ok) {
        hideAllMain();
        $("researchError").hidden = false;
        $("researchError").textContent = (data && data.message) || "没有可用结果。未编造数据。若未开始拉取则未扣点。";
        return;
      }
      showBoard(data); // 当天已调研过：直接打开已存报告，不扣点
      if (normKw($("researchQ").value) === key) { $("researchQ").value = ""; refreshEstimate(); }
      refreshList().catch(() => {});
    } catch (err) {
      $("researchError").hidden = false;
      window.RootFinderFetch.showError($("researchError"), "提交失败（没有开始，未扣点）：", err, () => run(opts));
    } finally {
      submitting = false;
      setRunning(false);
    }
  }

  function showApproval(data, keyword, opts) {
    const est = data.estimate || {};
    const box = $("researchApprove");
    hideAllMain();
    box.hidden = false;
    box.innerHTML = `<p><strong>「${esc(keyword)}」预估约 ${money(est.rmb_total)} 元，超过每次 ${esc(est.budget_rmb ?? 5)} 元的预算。</strong>没批准前一个付费接口都没调用。</p>
      <p class="muted">SIF 约 ${esc(est.sif)} 点、Sorftime 约 ${esc(est.sorftime)} 点、模型费约 ${money(((est.rmb || {}).deepseek || 0) + ((est.rmb || {}).doubao || 0))} 元。单价里有假设，见报告的「成本估算」。</p>
      <div class="rs-approve-actions"><button type="button" class="rs-run" id="researchApproveBtn">批准这一次并开始</button><button type="button" class="rs-mini" id="researchApproveCancel">先不跑</button></div>`;
    $("researchApproveBtn").addEventListener("click", () => { box.hidden = true; run(Object.assign({}, opts, { keyword, approve: true })); });
    $("researchApproveCancel").addEventListener("click", () => { box.hidden = true; openDefault(); });
  }

  function openDefault() {
    if (board && reportCache.has(normKw(board.keyword))) { showBoard(board); return; }
    const first = (list.keywords || [])[0];
    if (first && list.live) openSaved(first.keyword);
    else { hideAllMain(); $("researchEmpty").hidden = false; view = { kind: "empty", key: "" }; renderSide(); }
  }

  document.querySelectorAll(".rs-tabs [role=tab]").forEach((btn) => {
    btn.addEventListener("click", () => selectTab(btn.getAttribute("data-panel")));
    btn.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      const tabs = [...document.querySelectorAll(".rs-tabs [role=tab]")];
      const i = tabs.indexOf(btn) + (e.key === "ArrowRight" ? 1 : -1);
      const next = tabs[(i + tabs.length) % tabs.length];
      next.focus(); selectTab(next.getAttribute("data-panel"));
    });
  });
  $("notesToggleAll").addEventListener("click", () => {
    const b = $("notesToggleAll");
    const open = b.getAttribute("aria-pressed") !== "true";
    $("compTable").querySelectorAll("tr.notes-row").forEach((tr) => setNotes(tr, open));
    b.setAttribute("aria-pressed", open ? "true" : "false");
    b.textContent = open ? "收起全部备注" : "展开全部备注";
  });
  let tableTimer = 0;
  $("tableQ").addEventListener("input", () => { clearTimeout(tableTimer); tableTimer = setTimeout(() => { tableState.q = $("tableQ").value; if (board) renderTable(board); }, 150); });
  $("tableSort").addEventListener("change", () => { tableState.sort = $("tableSort").value; if (board) renderTable(board); });
  $("researchRun").addEventListener("click", () => run());
  $("researchQ").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) run(); });
  $("researchQ").addEventListener("input", scheduleEstimate);
  $("evidenceClose").addEventListener("click", () => { $("evidencePane").hidden = true; });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") $("evidencePane").hidden = true;
    if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || "")) { e.preventDefault(); $("researchQ").focus(); }
  });

  // ================= 启动：先恢复本机记住的任务，再读列表，决定打开什么 =================
  async function boot() {
    Object.entries(lsGet(LS_JOBS, {})).forEach(([k, j]) => {
      if (j && j.runId) jobs.set(k, { runId: j.runId, keyword: j.keyword, refresh: !!j.refresh, status: "running", startedAt: j.startedAt,
        elapsed_s: Math.max(0, (Date.now() - (j.startedAt || Date.now())) / 1000), syncedAt: Date.now(), step: 0, steps: 0, estimate_rmb: j.estimate_rmb });
    });
    renderSide();
    const want = new URLSearchParams(location.search).get("kw");
    const runningNow = () => [...jobs.entries()].filter(([, j]) => j.status === "running").sort((a, b) => (b[1].startedAt || 0) - (a[1].startedAt || 0));
    if (!want && runningNow().length) showJob(runningNow()[0][0]); // 切页回来：先接上进行中的任务
    try {
      await refreshList();
    } catch (err) {
      hideAllMain();
      $("researchEmpty").hidden = false;
      $("researchError").hidden = false;
      window.RootFinderFetch.showError($("researchError"), "无法读取调研列表（未扣点）：", err, () => boot());
      pollJobs();
      return;
    }
    pollJobs();
    if (want) {
      const k = normKw(want);
      if (jobs.has(k)) showJob(k); else openSaved(want);
    } else if (view.kind !== "job") {
      const r = runningNow();
      if (r.length) showJob(r[0][0]);
      else {
        const last = lsGet(LS_LAST, "");
        const hit = last && (list.keywords || []).find((k) => normKw(k.keyword) === normKw(last));
        if (hit && list.live) openSaved(hit.keyword); else openDefault();
      }
    }
    refreshEstimate();
  }
  boot();
})();
