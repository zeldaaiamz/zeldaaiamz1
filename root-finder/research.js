/* 市场调研：提交关键词即自动拉取 + 自动分析；预估在每次预算（5 元）内不用审批，超预算先出批准按钮。本机预览走夹具。密钥不进本文件。 */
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
    return `<span class="rs-nature ${natureClass(n)}">${esc(n)}</span>`;
  }

  function showEvidence(ev) {
    const pane = $("evidencePane");
    $("evidenceBody").innerHTML = `
      <p><strong>${esc(ev.source || "")}</strong>${ev.nature ? " " + natureBadge(ev.nature) : ""}</p>
      <p>${esc(ev.quote || "")}</p>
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

  function money(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n.toFixed(2) : "—";
  }

  function renderKpis(data) {
    const c = data.counts || {};
    const spend = data.spend || {};
    const cost = data.cost || {};
    const tag = data.fixture ? "夹具" : "实时";
    const rows = [
      ["SIF 可见竞品数", c.sif_visible, tag],
      ["过滤后同类（主表）", c.main_table, tag],
      ["附表（非同类）", c.appendix, tag],
      ["数据周", (data.market && data.market.week) || "—", tag],
      ["本页点数", `SIF ${spend.sif} · Sorftime ${spend.sorftime}`, ""],
    ];
    if (!data.fixture) {
      rows.splice(3, 0, ["因缺数据排除", c.excluded ?? 0, tag]);
      rows.push(["本次花费", `${money(cost.rmb_total)} 元 / 预算 ${cost.budget_rmb ?? 5} 元`, ""]);
    }
    $("kpis").innerHTML = rows.map(([l, v, t]) => `<div class="rs-kpi"><span>${esc(l)}${t ? "（" + t + "）" : ""}</span><b>${esc(v)}</b></div>`).join("");
  }

  function renderDist(data) {
    const d = data.distribution || {};
    const block = (title, pack, unit) => {
      if (!pack) return "";
      const items = (pack.items || []).slice(0, 8).map((it) =>
        `<li>${esc(it.name)}：${it.count} 个链接（${((it.share || 0) * 100).toFixed(1)}%）</li>`
      ).join("");
      const leader = pack.leader || {};
      return `<article>
        <h3>${esc(title)}${natureBadge(pack.nature)}</h3>
        <p>最多：<strong>${esc(leader.name || "—")}</strong>　${leader.count || 0} 个${unit}，占主表 ${((leader.share || 0) * 100).toFixed(1)}%</p>
        <ol>${items}</ol>
        <p class="muted">${esc(pack["口径"] || "")}</p>
      </article>`;
    };
    $("distribution").innerHTML = block("主题谁最多", d.themes, "链接") + block("配件谁最多", d.accessories, "链接");
  }

  function rowHtml(r) {
    const themes = (r.items || []).map((it) => `${it.index}. ${it.theme}`).join(" · ") ||
      (r.table === "附表" ? "非同类，不拆主题" : (r.theme_confidence === "未拆解" ? "未拆解（原因见备注）" : "原文未写主题"));
    const acc = (r.accessories || []).map((a) => a.name).join("、") || (r.theme_confidence === "未拆解" ? "未拆解" : "无配件");
    const by = r.breakdown_by ? `依据：${r.breakdown_by}` : "";
    return `<tr>
        <td class="col-brand">${esc(r.brand)}<div class="muted">${esc(r.asin)}</div><div class="muted">${esc(r.title)}</div></td>
        <td class="col-theme">${esc(themes)}<div class="muted">置信度：${esc(r.theme_confidence || "—")}${by ? " · " + esc(by) : ""}</div></td>
        <td class="col-acc">${esc(acc)}</td>
        <td class="col-date">${esc(r.listed_on || "—")}</td>
        <td class="col-reviews">${esc(r.reviews ?? "—")}${r.reviews_analyzed ? `<div class="muted">已分析 ${esc(r.reviews_analyzed)} 条</div>` : ""}${r.parent_note ? `<div class="muted">${esc(r.parent_note)}</div>` : ""}</td>
      </tr>
      <tr class="notes-row"><td colspan="5"><span class="notes-label">备注（组合拆解）</span>${esc(r.notes_detailed || "—")}</td></tr>`;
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
    const an = r.analysis;
    if (an) {
      body = REVIEW_TYPES.map(([k, label]) => {
        const list = an[k] || [];
        if (!list.length) return `<article class="rs-card"><h3>${esc(label)}</h3><p class="muted">本轮评论里没有归纳出这一类。</p></article>`;
        return `<article class="rs-card"><h3>${esc(label)} ${natureBadge("推断")}</h3><ol class="rs-codes">${list.slice(0, 8).map((g) =>
          `<li><strong>${esc(g.name)}</strong>：${g.count} 条，涉及 ${g.asin_n} 个竞品
             ${(g.quotes || []).slice(0, 2).map((q) => `<blockquote>${natureBadge("事实")} ${esc(q.asin)} ★${esc(q.star)}：“${esc(q.quote)}”</blockquote>`).join("")}</li>`
        ).join("")}</ol></article>`;
      }).join("");
    } else {
      body = (r.highlights || []).map((h) =>
        `<article class="rs-card"><h3>${esc(h.kind)} · ${esc(h.code)} ${natureBadge(h.nature)}</h3>
         <p>${esc(h.text)}</p>
         <p>证据：${(h.evidence || []).map(evButton).join(" ")}</p></article>`
      ).join("");
    }
    const n = data.fixture ? r.captured_reviews || 0 : r.analyzed_reviews || 0;
    $("panel-reviews").innerHTML = `
      <p><strong>${esc(r.label || "夹具评论")}</strong>　${data.fixture ? `默认分析 ${r.default_target_n || 0} 个竞品；本快照合计 ${n} 条。` : `合计分析 ${n} 条。条数是 DeepSeek 编码后的推断，摘录是评论原文（事实）。`}</p>
      ${r.error ? `<p class="rs-error">${esc(r.error)}</p>` : ""}
      ${body}
      <details class="rs-card" ${data.fixture ? "open" : ""}><summary>每个竞品抓到多少条</summary><ol>${targets}</ol></details>
      <p class="muted">来源：${esc(r.source || "")}。${data.fixture ? "不是本次实时采集。" : "Sorftime 每个 ASIN 1 页、最多 100 条近一年评论；不足 50 条的已全部分析。"}</p>`;
    bindEvidence($("panel-reviews"));
  }

  function renderGaps(data) {
    const gaps = data.unmet_demand || [];
    $("unmetList").innerHTML = `<p>还没有被满足、但是有需求的产品内容如下。每条都带可点回的证据，并标明事实、推断或意见；没有证据的条目已直接排除。</p>` +
      gaps.map((g) => `
        <article class="rs-card" id="${esc(g.id)}">
          <h3>${esc(g.title)} ${natureBadge(g.nature)}</h3>
          <p>${esc(g.detail)}</p>
          <p>证据：${(g.evidence || []).map(evButton).join(" ")}</p>
        </article>`).join("");
    bindEvidence($("unmetList"));
  }

  function renderDraft(data) {
    const d = data.draft || {};
    $("panel-draft").innerHTML = `<p>产品初稿框架 ${natureBadge(d.nature)}　来源：${esc(d.source || "")}${data.fixture ? "（夹具）" : ""}</p>` +
      (d.sections || []).map((s, i) => `<article class="rs-card"><h3>${i + 1}. ${esc(s.title)}</h3><p>${esc(s.body)}</p></article>`).join("");
  }

  function renderTrace(data) {
    $("panel-trace").innerHTML = (data.trace || []).map((s) =>
      `<article class="rs-card"><h3>${esc(s.step)} · ${esc(s.title)} ${s.nature ? natureBadge(s.nature) : ""}</h3>
       <p>${esc(s.outputs || "")}</p>
       <p class="muted">路径：${esc(s.path || "")}</p></article>`
    ).join("");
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
    const rmb = cost.rmb || {};
    const tk = cost.llm_tokens || {};
    const moneyCard = data.fixture ? "" : `
      <table class="rs-roi rs-money"><thead><tr><th>项目</th><th>用量</th><th>人民币</th></tr></thead><tbody>
        <tr><td>西柚 SIF</td><td>${esc(cost.sif_points ?? spend.sif)} 点</td><td>${money(rmb.sif)}</td></tr>
        <tr><td>Sorftime</td><td>${esc(cost.sorftime_points ?? spend.sorftime)} 点</td><td>${money(rmb.sorftime)}</td></tr>
        <tr><td>DeepSeek</td><td>${esc((tk.deepseek || {}).calls || 0)} 次，入 ${esc((tk.deepseek || {}).prompt || 0)} / 出 ${esc((tk.deepseek || {}).completion || 0)} tokens</td><td>${money(rmb.deepseek)}</td></tr>
        <tr><td>豆包看图</td><td>${esc((tk.doubao || {}).calls || 0)} 次，入 ${esc((tk.doubao || {}).prompt || 0)} / 出 ${esc((tk.doubao || {}).completion || 0)} tokens</td><td>${money(rmb.doubao)}</td></tr>
        <tr><td><strong>合计</strong></td><td>预算 ${esc(cost.budget_rmb ?? 5)} 元</td><td><strong>${money(cost.rmb_total)}</strong></td></tr>
      </tbody></table>
      <ul class="muted">${(cost.assumptions || []).map((a) => `<li>${esc(a.item)}：${esc(a.rate)} ${natureBadge(a.nature)} ${esc(a.why)}</li>`).join("")}</ul>`;
    $("panel-cost").innerHTML = `
      <article class="rs-card">
        <h3>本轮调研成本（事实）</h3>
        <p>SIF <strong>${spend.sif}</strong> 点，Sorftime <strong>${spend.sorftime}</strong> 点${data.fixture ? "" : `，合计约 <strong>${money(cost.rmb_total)} 元</strong>`}。${data.fixture ? "本预览只读夹具，未调用扣点接口。" : (data.from_saved ? "这是已存的报告，这次打开没有扣点；以上是当时那次调研的实际记账。" : "以上是本轮的实际记账；未发出的调用未计入。")}</p>
        ${moneyCard}
        ${data.fixture ? `<p class="muted">${esc(hist.note || "")} 原快照 SIF 记账 ${esc(hist.sif_booked_from_raw_quota || "—")}，推断含销量列表 ${esc(hist.sif_inferred_with_sales_list || "—")}；Sorftime ${hist.sorftime ?? "—"} 点。${natureBadge(hist.nature || "推断")}</p>` : ""}
      </article>
      <article class="rs-card">
        <h3>产品 ROI（须大于 2）</h3>
        <p>${esc(roi.formula || "")}</p>
        <p>${esc(roi.assumption_note || "")} ${roi.assumptions_labeled ? natureBadge("事实") : ""} 假设项须当作假设。</p>
        <p>主情景：成本 12 元（假设）、广告 15%、旺季小号标准 FBA $4.13。</p>
        ${table}
      </article>`;
  }

  function showBoard(data) {
    board = data;
    $("researchEmpty").hidden = true;
    $("researchBoard").hidden = false;
    $("researchBanner").hidden = false;
    $("researchBanner").textContent = (data.from_saved && data.message ? data.message + " " : "") + (data.banner || "夹具数据，不是实时结果。");
    if (data.from_saved && !data.fixture) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "rs-mini"; b.id = "researchRefresh"; b.textContent = "重新调研（会再扣点，预算内不用批）";
      b.addEventListener("click", () => run({ refresh: true }));
      $("researchBanner").append(" ", b);
    }
    $("researchApprove").hidden = true;
    $("researchError").hidden = true;
    renderKpis(data);
    renderDist(data);
    renderTable(data);
    renderReviews(data);
    renderGaps(data);
    renderDraft(data);
    renderTrace(data);
    renderCost(data);
    selectTab("overview");
  }

  function selectTab(name) {
    function showApproval(data) {
    const est = data.estimate || {};
    const box = $("researchApprove");
    $("researchEmpty").hidden = true;
    $("researchBanner").hidden = true;
    box.hidden = false;
    box.innerHTML = `<p><strong>这次预估约 ${money(est.rmb_total)} 元，超过每次 ${esc(est.budget_rmb ?? 5)} 元的预算。</strong>没批准前一个付费接口都没调用。</p>
      <p class="muted">SIF 约 ${esc(est.sif)} 点、Sorftime 约 ${esc(est.sorftime)} 点、模型费约 ${money(((est.rmb || {}).deepseek || 0) + ((est.rmb || {}).doubao || 0))} 元。单价里有假设，见「成本估算」。</p>
      <button type="button" class="rs-run" id="researchApproveBtn">批准这一次并开始</button>`;
    $("researchApproveBtn").addEventListener("click", () => { box.hidden = true; run({ approve: true }); });
  }

  document.querySelectorAll(".rs-tabs [role=tab]").forEach((btn) => {
      const on = btn.getAttribute("data-panel") === name;
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });
    ["overview", "reviews", "gaps", "draft", "trace", "cost"].forEach((id) => {
      const el = $("panel-" + id);
      if (el) el.hidden = id !== name;
    });
  }

  async function loadKeywords() {
    const data = await window.RootFinderFetch.request(apiBase(), "/api/market-research/keywords", undefined, tokenFn);
    const box = $("researchSide");
    const list = data.keywords || [];
    box.innerHTML = list.length
      ? list.map((k) =>
        `<button type="button" data-kw="${esc(k.keyword)}" aria-current="false">${esc(k.keyword)} <span class="muted">${esc(k.label || "夹具")}</span></button>`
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
    const first = box.querySelector("button[data-kw]");
    if (first) first.click();
    else refreshEstimate();
  }

  async function openSaved(keyword) {
    // 只读已存报告，不扣点
    try {
      const rep = await window.RootFinderFetch.request(apiBase(), "/api/market-research/report?keyword=" + encodeURIComponent(keyword), undefined, tokenFn);
      if (rep && rep.ok) showBoard(rep);
    } catch (err) {
      $("researchError").hidden = false;
      window.RootFinderFetch.showError($("researchError"), "打开已存报告失败（未扣点）：", err, () => openSaved(keyword));
    }
  }

  let estimateTimer = 0;
  async function refreshEstimate() {
    const keyword = ($("researchQ").value || "").trim();
    const el = $("researchEstimate");
    if (!keyword) {
      el.textContent = "输入关键词后显示预估花费。按回车或点「开始调研」即自动拉取、自动分析；打开本页、刷新或只改词都不会扣点。";
      return;
    }
    try {
      const q = "/api/market-research/estimate?keyword=" + encodeURIComponent(keyword) + "&country=US";
      const est = await window.RootFinderFetch.request(apiBase(), q, undefined, tokenFn);
      const sif = est.sif ?? 0;
      const sf = est.sorftime ?? 0;
      el.textContent = (est.note || ("预估扣点：SIF " + sif + "、Sorftime " + sf + "。")) +
        (est.enough_sif === false ? " 当前记录的 SIF 余额可能不够典型路径，开始前会再检查；不够则不会扣点。" : "");
    } catch (err) {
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
      $("researchBanner").hidden = false;
      $("researchBanner").textContent = (st.message || "正在自动拉取并分析，请稍候。") + (st.elapsed_s != null ? `（已用 ${st.elapsed_s} 秒）` : "") + " 重复点也不会重复扣点。";
      await new Promise((r) => setTimeout(r, 1500));
    }
    throw new Error("等了 15 分钟还没出结果。稍后再提交同一个词：任务还在跑会接着等，跑完了会直接打开当天的报告，不会重复扣点。");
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
      return;
    }
    inFlight = true;
    $("researchRun").disabled = true;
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
        $("researchBanner").hidden = false;
        $("researchBanner").textContent = data.message || "已开始按需拉取，完成后显示结果。";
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
      $("researchRun").disabled = false;
    }
  }

  function showApproval(data) {
    const est = data.estimate || {};
    const box = $("researchApprove");
    $("researchEmpty").hidden = true;
    $("researchBanner").hidden = true;
    box.hidden = false;
    box.innerHTML = `<p><strong>这次预估约 ${money(est.rmb_total)} 元，超过每次 ${esc(est.budget_rmb ?? 5)} 元的预算。</strong>没批准前一个付费接口都没调用。</p>
      <p class="muted">SIF 约 ${esc(est.sif)} 点、Sorftime 约 ${esc(est.sorftime)} 点、模型费约 ${money(((est.rmb || {}).deepseek || 0) + ((est.rmb || {}).doubao || 0))} 元。单价里有假设，见「成本估算」。</p>
      <button type="button" class="rs-run" id="researchApproveBtn">批准这一次并开始</button>`;
    $("researchApproveBtn").addEventListener("click", () => { box.hidden = true; run({ approve: true }); });
  }

  document.querySelectorAll(".rs-tabs [role=tab]").forEach((btn) => {
    btn.addEventListener("click", () => selectTab(btn.getAttribute("data-panel")));
  });
  $("researchRun").addEventListener("click", () => run());
  $("researchQ").addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
  $("researchQ").addEventListener("input", scheduleEstimate);
  $("evidenceClose").addEventListener("click", () => { $("evidencePane").hidden = true; });

  loadKeywords().catch((err) => {
    $("researchError").hidden = false;
    window.RootFinderFetch.showError($("researchError"), "无法读取关键词列表：", err, loadKeywords);
  });
})();
