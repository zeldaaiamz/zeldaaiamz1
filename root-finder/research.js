/* 市场调研：本机预览走夹具；生产点「开始调研」才按需拉取。密钥不进本文件。 */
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

  function renderKpis(data) {
    const c = data.counts || {};
    const spend = data.spend || {};
    $("kpis").innerHTML = [
      ["SIF 可见竞品数", c.sif_visible, data.fixture ? "夹具" : "实时"],
      ["过滤后同类（主表）", c.main_table, data.fixture ? "夹具" : "实时"],
      ["附表", c.appendix, data.fixture ? "夹具" : "实时"],
      ["数据周", (data.market && data.market.week) || "—", data.fixture ? "夹具" : "实时"],
      ["本页点数", `SIF ${spend.sif} · Sorftime ${spend.sorftime}`, ""],
    ].map(([l, v, tag]) => `<div class="rs-kpi"><span>${esc(l)}${tag ? "（" + tag + "）" : ""}</span><b>${esc(v)}</b></div>`).join("");
  }

  function renderDist(data) {
    const d = data.distribution || {};
    const block = (title, pack) => {
      if (!pack) return "";
      const items = (pack.items || []).slice(0, 5).map((it) =>
        `<li>${esc(it.name)}：${it.count}（${((it.share || 0) * 100).toFixed(1)}%）</li>`
      ).join("");
      const leader = pack.leader || {};
      return `<article>
        <h3>${esc(title)}${natureBadge(pack.nature)}</h3>
        <p>最多：<strong>${esc(leader.name || "—")}</strong>　${leader.count || 0} 次，占比 ${((leader.share || 0) * 100).toFixed(1)}%</p>
        <ol>${items}</ol>
        <p class="muted">${esc(pack["口径"] || "")}</p>
      </article>`;
    };
    $("distribution").innerHTML = block("主题谁最多", d.themes) + block("配件谁最多", d.accessories);
  }

  function renderTable(data) {
    const rows = (data.competitors || []).filter((r) => r.table === "主表");
    $("compTable").innerHTML = rows.map((r) => {
      const themes = (r.items || []).map((it) => `${it.index}. ${it.theme}`).join(" · ") || "缺";
      const acc = (r.accessories || []).map((a) => a.name).join("、") || "无 / 缺";
      return `<tr>
        <td class="col-brand">${esc(r.brand)}<div class="muted">${esc(r.asin)}</div><div class="muted">${esc(r.title)}</div></td>
        <td class="col-theme">${esc(themes)}<div class="muted">置信度：${esc(r.theme_confidence || "缺")}</div></td>
        <td class="col-acc">${esc(acc)}</td>
        <td class="col-date">${esc(r.listed_on || "缺")}</td>
        <td class="col-reviews">${esc(r.reviews || "缺")}${r.parent_note ? `<div class="muted">${esc(r.parent_note)}</div>` : ""}</td>
      </tr>
      <tr class="notes-row"><td colspan="5"><span class="notes-label">备注（组合拆解）</span>${esc(r.notes_detailed || "缺")}</td></tr>`;
    }).join("");
  }

  function renderReviews(data) {
    const r = data.reviews || {};
    const targets = (r.targets || []).map((t) =>
      `<li>${esc(t.brand)} ${esc(t.asin)}：抓到 ${t.captured} / 前台 ${t.listed_reviews}${t.note ? " · " + esc(t.note) : ""}</li>`
    ).join("");
    const highs = (r.highlights || []).map((h) =>
      `<article class="rs-card"><h3>${esc(h.kind)} · ${esc(h.code)} ${natureBadge(h.nature)}</h3>
       <p>${esc(h.text)}</p>
       <p>证据：${(h.evidence || []).map(evButton).join(" ")}</p></article>`
    ).join("");
    $("panel-reviews").innerHTML = `
      <p><strong>${esc(r.label || "夹具评论")}</strong>　默认分析 ${r.default_target_n || 0} 个竞品；本快照合计 ${r.captured_reviews || 0} 条。</p>
      <ol>${targets}</ol>
      ${highs}
      <p class="muted">来源标记为 ${esc(r.source || "")}。${data.fixture ? "不是本次实时采集。" : "本轮实时采集，默认每 ASIN 仅第 1 页。"}</p>`;
    bindEvidence($("panel-reviews"));
  }

  function renderGaps(data) {
    const gaps = data.unmet_demand || [];
    $("unmetList").innerHTML = `<p>还没有被满足、但是有需求的产品内容如下。每条都带可点回的证据，并标明事实、推断或意见。</p>` +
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
    const main = (roi.scenarios || []).find((s) => s.cost_rmb === 12 && s.ads === 0.15 && s.fba_usd === 4.13);
    const table = main ? `<table class="rs-roi"><thead><tr><th>售价</th><th>ROI</th><th>是否大于 2</th></tr></thead><tbody>${
      main.prices.map((p) => `<tr><td>$${p.price}</td><td>${p.roi}</td><td class="${p.passes ? "rs-pass" : "rs-fail"}">${p.passes ? "是" : "否"}</td></tr>`).join("")
    }</tbody></table>` : "";
    $("panel-cost").innerHTML = `
      <article class="rs-card">
        <h3>本轮调研成本（事实）</h3>
        <p>SIF <strong>${spend.sif}</strong> 点，Sorftime <strong>${spend.sorftime}</strong> 点。${data.fixture ? "本预览只读夹具，未调用扣点接口。" : "以上是本轮点「开始调研」后的实际记账；未发出的调用未计入。"}</p>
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
    $("researchBanner").textContent = data.banner || "夹具数据，不是实时结果。";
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
      });
    });
    const first = box.querySelector("button[data-kw]");
    if (first) first.click();
    else refreshEstimate();
  }

  let estimateTimer = 0;
  async function refreshEstimate() {
    const keyword = ($("researchQ").value || "").trim();
    const el = $("researchEstimate");
    if (!keyword) {
      el.textContent = "输入关键词后将显示预估扣点。打开本页、刷新或只改词都不会扣点。";
      return;
    }
    try {
      const q = "/api/market-research/estimate?keyword=" + encodeURIComponent(keyword) + "&country=US";
      const est = await window.RootFinderFetch.request(apiBase(), q, undefined, tokenFn);
      const sif = est.sif ?? 0;
      const sf = est.sorftime ?? 0;
      el.textContent = (est.note || ("预估扣点：SIF " + sif + "、Sorftime " + sf + "。点「开始调研」后才会扣点。")) +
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
    while (Date.now() - started < 300000) {
      const st = await window.RootFinderFetch.request(apiBase(), "/api/market-research/status?id=" + encodeURIComponent(runId), undefined, tokenFn);
      if (st.report) return st.report;
      if (st.status === "failed") {
        const err = new Error(st.message || "调研失败");
        throw err;
      }
      $("researchBanner").hidden = false;
      $("researchBanner").textContent = st.message || "正在按需拉取，请稍候。未完成前请勿重复点击。";
      await new Promise((r) => setTimeout(r, 1500));
    }
    throw new Error("等待结果超时。请到成本/路径 Tab 或稍后重试；不要立即连点以免重复拉取。");
  }

  async function run() {
    if (inFlight) return;
    const keyword = ($("researchQ").value || "").trim();
    $("evidencePane").hidden = true;
    $("researchError").hidden = true;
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
        { keyword, country: "US", confirm: true, confirmEstimate: true },
        tokenFn
      );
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

  document.querySelectorAll(".rs-tabs [role=tab]").forEach((btn) => {
    btn.addEventListener("click", () => selectTab(btn.getAttribute("data-panel")));
  });
  $("researchRun").addEventListener("click", run);
  $("researchQ").addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
  $("researchQ").addEventListener("input", scheduleEstimate);
  $("evidenceClose").addEventListener("click", () => { $("evidencePane").hidden = true; });

  loadKeywords().catch((err) => {
    $("researchError").hidden = false;
    window.RootFinderFetch.showError($("researchError"), "无法读取关键词列表：", err, loadKeywords);
  });
})();
