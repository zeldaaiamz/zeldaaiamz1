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
    return `<div class="rs-lead-card"><h3>${esc(title)} ${natureBadge(nature)}${legend()}</h3><ul>${li}</ul></div>`;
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
      ["本页点数", `SIF ${spend.sif} · Sorftime ${spend.sorftime}`, ""],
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

  function rowHtml(r) {
    const themes = (r.items || []).map((it) => `${it.index}. ${it.theme}`).join(" · ") ||
      (r.table === "附表" ? "非同类，不拆主题" : (r.theme_confidence === "未拆解" ? "未拆解（原因见备注）" : "原文未写主题"));
    const acc = (r.accessories || []).map((a) => a.name).join("、") || (r.theme_confidence === "未拆解" ? "未拆解" : "无配件");
    const by = r.breakdown_by ? `依据：${r.breakdown_by}` : "";
    return `<tr class="rs-row">
        <td class="col-brand" data-label="品牌 / ASIN"><strong>${esc(r.brand)}</strong><div class="muted">${esc(r.asin)}</div><div class="muted rs-title">${esc(r.title)}</div></td>
        <td class="col-theme" data-label="主题">${esc(themes)}<div class="muted">置信度：${esc(r.theme_confidence || "—")}${by ? " · " + esc(by) : ""}</div></td>
        <td class="col-acc" data-label="配件">${esc(acc)}</td>
        <td class="col-date" data-label="上架日">${esc(r.listed_on || "—")}</td>
        <td class="col-reviews" data-label="评论数">${esc(r.reviews ?? "—")}${r.reviews_analyzed ? `<div class="muted">已分析 ${esc(r.reviews_analyzed)} 条</div>` : ""}${r.parent_note ? `<div class="muted">${esc(r.parent_note)}</div>` : ""}</td>
      </tr>
      <tr class="notes-row is-collapsed"><td colspan="5"><div class="rs-notes-line"><span class="notes-label">备注</span><div class="rs-notes-body">${esc(r.notes_detailed || "—")}</div><button type="button" class="rs-link rs-notes-btn" aria-expanded="false">展开</button></div></td></tr>`;
  }

  function setNotes(tr, open) {
    tr.classList.toggle("is-collapsed", !open);
    const b = tr.querySelector(".rs-notes-btn");
    if (b) { b.textContent = open ? "收起" : "展开"; b.setAttribute("aria-expanded", open ? "true" : "false"); }
  }

  function renderTable(data) {
    const all = data.competitors || [];
    const main = all.filter((r) => r.table === "主表");
    const app = all.filter((r) => r.table === "附表");
    let html = main.map(rowHtml).join("");
    if (app.length) {
      html += `<tr class="rs-sub"><td colspan="5"><strong>附表：非同类竞品 ${app.length} 个</strong>（DeepSeek 判断与搜索词不是同一种产品，不计入主题统计，不抓评论）</td></tr>` + app.map(rowHtml).join("");
    }
    const ex = data.excluded || [];
    if (ex.length) {
      html += `<tr class="rs-sub"><td colspan="5"><strong>因缺数据排除 ${ex.length} 个</strong>（规则：缺数据直接排除）：${ex.map((x) => esc(x.asin + "：" + x.reason)).join("；")}</td></tr>`;
    }
    $("compTable").innerHTML = html;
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
    $("unmetList").innerHTML = `<div class="rs-lead-card"><h3>结论：还没有被满足、但有需求的 ${gaps.length} 条${legend()}</h3><ol class="rs-jump">${jump}</ol>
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
      (first ? `<div class="rs-lead-card"><h3>结论：${esc(first.title)} ${natureBadge(d.nature)}${legend()}</h3><p>${esc(first.body)}</p></div>` : "") +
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
    const meter = data.fixture ? "" : `<div class="rs-budget is-static"><div class="rs-budget-head"><span><strong>${money(cost.rmb_total)} 元</strong> / 预算 ${esc(budget)} 元</span><span class="rs-chip ${Number(cost.rmb_total) <= budget ? "is-ok" : "is-over"}">${Number(cost.rmb_total) <= budget ? "在预算内" : "超出预算（已批准）"}</span></div><div class="rs-meter"><i style="width:${Math.min(100, (Number(cost.rmb_total) || 0) / (budget || 1) * 100).toFixed(1)}%"></i></div></div>`;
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

  function setBanner(text, opts) {
    opts = opts || {};
    const el = $("researchBanner");
    el.hidden = false;
    el.className = "rs-banner" + (opts.running ? " is-running" : (opts.details != null ? " is-done" : ""));
    if (opts.running) {
      el.innerHTML = `<div class="rs-progress-head"><span class="rs-spin" aria-hidden="true"></span><strong>正在调研</strong><span class="muted">${opts.elapsed != null ? `已用 ${esc(opts.elapsed)} 秒` : ""}</span></div>
        <p>${esc(text)}</p><div class="rs-meter is-indeterminate" aria-hidden="true"><i></i></div>
        <p class="muted">一般 1–4 分钟。重复点不会重复扣点；可以离开本页，稍后再提交同一个词会接着等。</p>`;
    } else if (opts.details != null) {
      el.innerHTML = `<p>${esc(text)}</p>${opts.details ? `<details class="rs-fold"><summary>数据说明</summary><p class="muted">${esc(opts.details)}</p></details>` : ""}`;
    } else {
      el.textContent = text;
    }
  }

  function showBoard(data) {
    board = data;
    $("researchEmpty").hidden = true;
    $("researchBoard").hidden = false;
    // 横幅只留一句话结论；末尾括号里的预览说明收进「数据说明」
    const text = data.banner || "夹具数据，不是实时结果。";
    const m = /^([\s\S]*?)\s*（([^（]*)）\s*$/.exec(text);
    const head = (data.from_saved && data.message ? data.message + " " : "") + (m ? m[1] : text);
    setBanner(head, { details: m ? m[2] : "" });
    $("researchApprove").hidden = true;
    $("researchError").hidden = true;
    renderSummary(data);
    if (data.from_saved && !data.fixture) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "rs-mini"; b.id = "researchRefresh"; b.textContent = "重新调研（会再扣点）"; b.title = "重新拉取并分析：会再扣点，预算 5 元内不用批准";
      b.addEventListener("click", () => run({ refresh: true }));
      $("researchSummaryActions").append(b);
    }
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
    // 吸顶 Tab 已滚过时，切换后回到 Tab 栏，避免停在新内容中间
    const tabs = document.querySelector(".rs-tabs");
    if (opts.scroll !== false && tabs && tabs.getBoundingClientRect().top < 0) {
      window.scrollTo({ top: window.scrollY + tabs.getBoundingClientRect().top - 4 });
    }
  }

  async function loadKeywords() {
    const data = await window.RootFinderFetch.request(apiBase(), "/api/market-research/keywords", undefined, tokenFn);
    const box = $("researchSide");
    const list = data.keywords || [];
    box.innerHTML = list.length
      ? list.map((k) =>
        `<button type="button" data-kw="${esc(k.keyword)}" aria-current="false"><span class="rs-kw">${esc(k.keyword)}</span><span class="muted">${esc(k.label || "夹具")}</span></button>`
      ).join("")
      : `<p class="muted">${esc(data.message || "输入关键词，先看预估再点开始调研。打开本页不会扣点。")}</p>`;
    box.querySelectorAll("button[data-kw]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $("researchQ").value = btn.getAttribute("data-kw");
        box.querySelectorAll("button").forEach((b) => b.setAttribute("aria-current", b === btn ? "true" : "false"));
        refreshEstimate();
        if (data.live) openSaved(btn.getAttribute("data-kw"));
      });
    });
    // 空态只在确实没有可打开的报告时出现（页面初始隐藏，避免刷新时闪一下）
    if (!(data.live && list.length) && $("researchBoard").hidden) $("researchEmpty").hidden = false;
    const first = box.querySelector("button[data-kw]");
    if (first) first.click();
    else refreshEstimate();
  }

  async function openSaved(keyword) {
    // 只读已存报告，不扣点。加载期间不闪「空态」
    if ($("researchBoard").hidden) {
      $("researchEmpty").hidden = true;
      setBanner("正在打开已存报告（不扣点）…");
    }
    try {
      const rep = await window.RootFinderFetch.request(apiBase(), "/api/market-research/report?keyword=" + encodeURIComponent(keyword), undefined, tokenFn);
      if (rep && rep.ok) showBoard(rep);
    } catch (err) {
      if ($("researchBoard").hidden) { $("researchBanner").hidden = true; $("researchEmpty").hidden = false; }
      $("researchError").hidden = false;
      window.RootFinderFetch.showError($("researchError"), "打开已存报告失败（未扣点）：", err, () => openSaved(keyword));
    }
  }

  function renderBudget(est) {
    const wrap = $("researchBudget");
    if (!est || est.rmb_total == null) { wrap.hidden = true; return; }
    const total = Number(est.rmb_total) || 0;
    const budget = Number(est.budget_rmb ?? 5) || 5;
    const within = est.within_budget !== false && total <= budget;
    wrap.hidden = false;
    wrap.classList.toggle("is-over", !within);
    $("researchBudgetLabel").innerHTML = `预估 <strong>${money(total)} 元</strong> / 每次预算 ${esc(budget)} 元`;
    $("researchBudgetChip").textContent = within ? "预算内 · 回车即开跑" : "超预算 · 需要你批准";
    $("researchBudgetChip").className = "rs-chip " + (within ? "is-ok" : "is-over");
    $("researchBudgetFill").style.width = Math.min(100, (total / budget) * 100).toFixed(1) + "%";
  }

  let estimateTimer = 0;
  let estimateSeq = 0;
  async function refreshEstimate() {
    const keyword = ($("researchQ").value || "").trim();
    const el = $("researchEstimate");
    const seq = ++estimateSeq;
    if (!keyword) {
      renderBudget(null);
      el.textContent = "输入关键词后显示预估花费。按回车或点「开始调研」即自动拉取、自动分析；打开本页、刷新或只改词都不会扣点。";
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
      renderBudget(est);
      // 有预算条时一句话就够，明细折叠；没有人民币预估（夹具）时直接显示原文
      if (est.rmb_total != null) {
        el.innerHTML = `<details class="rs-fold"><summary>怎么估的（SIF ${esc(sif)} 点、Sorftime ${esc(sf)} 点 + 模型费）</summary><span>${esc(note)}</span></details>`;
      } else {
        el.textContent = note;
      }
    } catch (err) {
      if (seq !== estimateSeq) return;
      renderBudget(null);
      el.textContent = "暂时无法读取预估（未扣点）。仍可稍后重试。";
    }
  }
  function scheduleEstimate() {
    clearTimeout(estimateTimer);
    estimateTimer = setTimeout(refreshEstimate, 400);
  }

  let inFlight = false;
  async function pollReport(runId) {
    const started = Date.now();
    while (Date.now() - started < 900000) {
      const st = await window.RootFinderFetch.request(apiBase(), "/api/market-research/status?id=" + encodeURIComponent(runId), undefined, tokenFn);
      if (st.report) return st.report;
      if (st.status === "failed") {
        const err = new Error(st.message || "调研失败");
        throw err;
      }
      setBanner(st.message || "正在自动拉取并分析，请稍候。", { running: true, elapsed: st.elapsed_s });
      await new Promise((r) => setTimeout(r, 1500));
    }
    throw new Error("等了 15 分钟还没出结果。稍后再提交同一个词：任务还在跑会接着等，跑完了会直接打开当天的报告，不会重复扣点。");
  }

  function setRunning(on) {
    const b = $("researchRun");
    b.disabled = on;
    b.classList.toggle("is-busy", on);
    b.textContent = on ? "调研中…" : "开始调研";
  }

  async function run(opts) {
    opts = opts && opts.type ? {} : (opts || {});
    if (inFlight) return;
    const keyword = ($("researchQ").value || "").trim();
    $("evidencePane").hidden = true;
    $("researchError").hidden = true;
    $("researchApprove").hidden = true;
    if (!keyword) {
      $("researchBoard").hidden = true;
      $("researchBanner").hidden = true;
      $("researchEmpty").hidden = false;
      $("researchError").hidden = false;
      $("researchError").textContent = "请先输入或点选关键词。空白词不会编造数据，也不会扣点。";
      $("researchQ").focus();
      return;
    }
    inFlight = true;
    setRunning(true);
    try {
      const data = await window.RootFinderFetch.request(
        apiBase(),
        "/api/market-research/run",
        Object.assign({ keyword, country: "US" }, opts.approve ? { approveOverBudget: true } : {}, opts.refresh ? { refresh: true } : {}),
        tokenFn
      );
      if (data && data.needs_approval) {
        showApproval(data);
        return;
      }
      let report = data;
      if (data && data.started && data.runId && !data.competitors) {
        $("researchEmpty").hidden = true;
        $("researchBoard").hidden = true;
        setBanner(data.message || "已开始按需拉取，完成后显示结果。", { running: true, elapsed: 0 });
        report = await pollReport(data.runId);
      }
      if (!report.ok) {
        $("researchBoard").hidden = true;
        $("researchEmpty").hidden = true;
        $("researchBanner").hidden = true;
        $("researchError").hidden = false;
        $("researchError").textContent = report.message || "没有可用结果。未编造数据。若未开始拉取则未扣点。";
        return;
      }
      showBoard(report);
    } catch (err) {
      $("researchBoard").hidden = true;
      $("researchBanner").hidden = true;
      $("researchError").hidden = false;
      window.RootFinderFetch.showError($("researchError"), "调研失败：", err, run);
    } finally {
      inFlight = false;
      setRunning(false);
    }
  }

  function showApproval(data) {
    const est = data.estimate || {};
    const box = $("researchApprove");
    $("researchEmpty").hidden = true;
    $("researchBanner").hidden = true;
    // 批准卡是给新词的：下面若还挂着别的词的报告，先收起，免得看错
    const kw = ($("researchQ").value || "").trim();
    if (board && board.keyword !== kw) $("researchBoard").hidden = true;
    box.hidden = false;
    box.innerHTML = `<p><strong>这次预估约 ${money(est.rmb_total)} 元，超过每次 ${esc(est.budget_rmb ?? 5)} 元的预算。</strong>没批准前一个付费接口都没调用。</p>
      <p class="muted">SIF 约 ${esc(est.sif)} 点、Sorftime 约 ${esc(est.sorftime)} 点、模型费约 ${money(((est.rmb || {}).deepseek || 0) + ((est.rmb || {}).doubao || 0))} 元。单价里有假设，见「成本估算」。</p>
      <div class="rs-approve-actions"><button type="button" class="rs-run" id="researchApproveBtn">批准这一次并开始</button><button type="button" class="rs-mini" id="researchApproveCancel">先不跑</button></div>`;
    $("researchApproveBtn").addEventListener("click", () => { box.hidden = true; run({ approve: true }); });
    $("researchApproveCancel").addEventListener("click", () => {
      box.hidden = true;
      if (board && $("researchBoard").hidden) { $("researchBoard").hidden = false; $("researchBanner").hidden = false; }
      else if (!board) $("researchEmpty").hidden = false;
    });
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
  $("researchRun").addEventListener("click", () => run());
  $("researchQ").addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
  $("researchQ").addEventListener("input", scheduleEstimate);
  $("evidenceClose").addEventListener("click", () => { $("evidencePane").hidden = true; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("evidencePane").hidden = true; });

  loadKeywords().catch((err) => {
    $("researchEmpty").hidden = false;
    $("researchError").hidden = false;
    window.RootFinderFetch.showError($("researchError"), "无法读取关键词列表：", err, loadKeywords);
  });
})();
