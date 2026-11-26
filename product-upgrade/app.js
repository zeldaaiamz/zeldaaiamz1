'use strict';
(function () {
  function blankVocTask(name) {
    return {
      name: name || '',
      status: '排队中',
      stage: '排队中',
      stages: ['排队中', '抓评论', '标注中', '生成报告', '完成'],
      collected: 0,
      annotated: 0,
      failed: [],
      reportTaskId: null,
      reportPath: null,
    };
  }
  function blankData() {
    return {
      maxSelect: 7,
      reviewsPerAsin: 100,
      costPerNewAsin: [0.543, 0.586],
      hiddenBelow50: 0,
      topN: 48,
      topNFetched: null,
      laneOutsideTop48: [],
      lane: { id: '', keyword: '', translation: '', weeklySearchVolume: null, dataPeriod: '', market: 'US', tags: [] },
      products: [],
      points: [],
      plans: [],
      planAlternates: [],
      vocTask: blankVocTask(),
    };
  }
  const DATA = blankData();
  const MAX = 7;
  const STORAGE_POINTS = 'product-upgrade-demo-points';
  const STORAGE_PLANS = 'product-upgrade-demo-plans';
  const $ = (id) => document.getElementById(id);
  function searchParams() { return new URLSearchParams(location.search); }

  const AuthMode = window.ProductUpgradeAuth || {
    isLocalHost: (h) => h === 'localhost' || h === '127.0.0.1',
    isAuthExempt: (h, s) => (h === 'localhost' || h === '127.0.0.1') && !String(s || '').includes('live=1'),
    isLocalLive: (h, s) => (h === 'localhost' || h === '127.0.0.1') && String(s || '').includes('live=1'),
    showDemoBanner: (h, s) => (h === 'localhost' || h === '127.0.0.1') && !String(s || '').includes('live=1'),
  };
  const Sel = window.ProductUpgradeSelection;
  const Live = window.ProductUpgradeLive;
  let supabaseClient = null;
  let session = null;
  let liveMode = false;
  let liveRunId = null;
  let reuseByAsin = {};
  let relabelInfo = null;
  let relabelCandidates = [];

  function isDemo() {
    // github.io 上即使带 ?demo=1 也不得跳过登录或假装已接通后台。
    return AuthMode.isAuthExempt(location.hostname, location.search);
  }

  function currentView() {
    const v = searchParams().get('view');
    return v === 'voc' || v === 'results' ? v : 'pick';
  }

  function writeLiveUrl(view, replace) {
    const next = new URL(location.href);
    if (isDemo()) {
      next.searchParams.set('demo', '1');
      next.searchParams.set('view', view);
    } else if (Live && Live.restorableSearch) {
      next.search = '?' + Live.restorableSearch({
        live: true,
        runId: liveRunId,
        view,
        keyword: DATA.lane.keyword,
        market: DATA.lane.market,
        lane: DATA.lane.id || searchParams().get('lane'),
        currentSearch: location.search,
      });
    } else {
      if (liveMode || (AuthMode.isLocalLive && AuthMode.isLocalLive(location.hostname, location.search))) {
        next.searchParams.set('live', '1');
        next.searchParams.delete('demo');
      }
      if (liveRunId) next.searchParams.set('run', liveRunId);
      else next.searchParams.delete('run');
      next.searchParams.set('view', view);
    }
    if (replace) history.replaceState({ view }, '', next);
    else history.pushState({ view }, '', next);
    return next;
  }

  function setView(view, replace) {
    writeLiveUrl(view, replace);
    renderAll(view);
  }

  function money(n) {
    if (n == null || Number.isNaN(n)) return '暂无价格';
    return '$' + Number(n).toFixed(2).replace(/\.00$/, '');
  }
  function count(n) {
    if (n == null) return '暂无数据';
    return Number(n).toLocaleString('en-US');
  }
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function safeImage(url) {
    try {
      const u = new URL(url);
      if (u.protocol === 'https:' && (u.hostname === 'm.media-amazon.com' || u.hostname.endsWith('.ssl-images-amazon.com'))) return u.href;
    } catch (_) {}
    return '';
  }

  const products = DATA.products;
  const selected = new Set();
  let onlySelected = false;
  let aggregateDegraded = false;

  function hydrateDemo() {
    const src = window.PRODUCT_UPGRADE_DEMO;
    if (!src) return;
    const copy = JSON.parse(JSON.stringify(src));
    DATA.lane = copy.lane;
    DATA.hiddenBelow50 = copy.hiddenBelow50;
    DATA.topN = copy.topN || 48;
    DATA.points = copy.points || [];
    DATA.plans = copy.plans || [];
    DATA.planAlternates = copy.planAlternates || [];
    DATA.vocTask = copy.vocTask || blankVocTask(copy.lane && copy.lane.translation);
    const dlgTitle = $('report-dialog-title');
    if (dlgTitle) dlgTitle.textContent = copy.reportDialogTitle || dlgTitle.textContent;
    const dlgLead = $('report-dialog-lead');
    if (dlgLead) dlgLead.textContent = copy.reportDialogLead || dlgLead.textContent;
    const dlgMeta = $('report-dialog-meta');
    if (dlgMeta) dlgMeta.textContent = copy.reportDialogMeta || dlgMeta.textContent;
    DATA.reviewsPerAsin = copy.reviewsPerAsin || 100;
    DATA.costPerNewAsin = copy.costPerNewAsin || [0.543, 0.586];
    products.splice(0, products.length, ...(copy.products || []).map((p) => ({ ...p })));
  }

  function autoTick() {
    selected.clear();
    const vis = Sel ? Sel.visibleProducts(products) : products.filter((p) => p.ratingCount != null && p.ratingCount >= 50);
    const ticks = Sel ? Sel.autoTick(vis, MAX) : vis.slice().filter((p) => p.starRating != null).sort((a, b) => (a.starRating - b.starRating) || (b.ratingCount - a.ratingCount)).concat(vis.filter((p) => p.starRating == null)).slice(0, MAX).map((p) => p.asin);
    ticks.forEach((a) => selected.add(a));
  }

  function estimate() {
    const n = selected.size;
    const reused = [...selected].filter((a) => products.find((p) => p.asin === a)?.reused).length;
    const fresh = n - reused;
    const reviews = fresh * DATA.reviewsPerAsin;
    const low = fresh * DATA.costPerNewAsin[0];
    const high = fresh * DATA.costPerNewAsin[1];
    const freshAsins = [...selected].filter((a) => !(products.find((p) => p.asin === a) || {}).reused);
    const hit = (fresh && Live && Live.relabelFromTasks)
      ? Live.relabelFromTasks(relabelCandidates, freshAsins, { count: DATA.reviewsPerAsin || 100, scope: 'include_variants' })
      : null;
    relabelInfo = hit;
    const relabel = hit && Live.relabelCostEstimate ? Live.relabelCostEstimate(hit) : null;
    return { n, reused, fresh, reviews, low, high, relabel, relabelInfo: hit };
  }

  function renderLane() {
    const lane = DATA.lane;
    $('lane-title').innerHTML = `${esc(lane.keyword)} <span>${esc(lane.translation)}</span>`;
    const tags = lane.tags.map((t) => `<span class="badge pass">${esc(t.label)}</span>`).join('');
    $('lane-meta').innerHTML = `
      <span>🇺🇸 ${esc(lane.market)}</span>
      <span>周搜索量 ${count(lane.weeklySearchVolume)}</span>
      <span>数据周期 ${esc(lane.dataPeriod)}</span>
      ${tags}`;
  }

  function renderCost() {
    const e = estimate();
    $('cost-text').textContent = `已选 ${e.n} / ${MAX}`;
    if (!e.n) {
      $('cost-detail').textContent = '请至少勾选 1 个商品。';
      $('send-voc').disabled = true;
      return;
    }
    let cost, reuse = '', ref = '';
    if (e.relabel && e.relabelInfo) {
      const r = e.relabel;
      cost = `已有失败任务可恢复（已采集 ${r.collected} 条），不重新采集。已标注 ${r.annotated || 0} 条可从留底续用，其余约 ${r.remainingReviews} 条继续标注并出报告，预计新扣约 ¥${r.low.toFixed(1)}–${r.high.toFixed(1)}`;
      ref = e.n === 7 ? '。若改为全部新采，约 ¥3.8–4.1' : '';
    } else {
      cost = e.fresh
        ? `预计新采 ${e.reviews} 条，约 ¥${e.low.toFixed(1)}–${e.high.toFixed(1)}`
        : '所选商品均可复用历史报告，预计不新扣采集费用';
      reuse = e.fresh && e.reused ? `，另有 ${e.reused} 个可复用` : (e.reused && !e.fresh ? '' : '');
      ref = e.n === 7 && e.fresh !== 7 ? '。若 7 个全部新采，约 ¥3.8–4.1、共 700 条' : (e.n === 7 && e.fresh === 7 ? '（7 个全部新采）' : '');
    }
    $('cost-detail').textContent = cost + reuse + ref;
    $('send-voc').disabled = false;
  }

  function renderGrid() {
    const atCap = selected.size >= MAX;
    const shown = onlySelected ? products.filter((p) => selected.has(p.asin)) : products;
    $('product-grid').innerHTML = shown.map((p) => {
      const img = safeImage(p.imageUrl);
      const checked = selected.has(p.asin);
      const lock = atCap && !checked;
      const badges = [
        p.fromLane ? '<span class="badge pass">赛道前10</span>' : '',
        p.reused ? `<span class="badge warn">${p.reuseNote ? esc(p.reuseNote) : '复用'}</span>` : '',
        p.manual ? '<span class="badge muted">手动添加</span>' : '',
      ].join('');
      const rating = p.starRating != null
        ? `${p.starRating.toFixed(1)} 分${(!liveMode && p.exampleRating) ? '（示例评分）' : ''}`
        : '暂无评分';
      const amazon = `https://www.amazon.com/dp/${encodeURIComponent(p.asin)}`;
      const hasTitle = p.title && p.title !== p.asin;
      const picked = checked ? '<span class="badge pass">已选</span>' : '';
      return `<article class="card${p.fromLane ? ' from-lane' : ''}${checked ? ' selected' : ''}${lock ? ' disabled-pick' : ''}">
        <div class="card-top">
          <label class="pick"><input type="checkbox" data-asin="${esc(p.asin)}" ${checked ? 'checked' : ''} ${lock ? 'disabled' : ''}> 选择</label>
          <span>${picked}${badges}</span>
        </div>
        <a class="thumb" href="${amazon}" target="_blank" rel="noopener" aria-label="在 Amazon 查看 ${esc(p.asin)}">
          ${img ? `<img src="${esc(img)}" alt="" width="160" height="160" loading="lazy">` : `<span class="thumb-placeholder">暂无主图<br>${esc(p.asin)}</span>`}
        </a>
        <div class="price">${esc(money(p.price))}</div>
        <div class="facts">评价 ${esc(count(p.ratingCount))}<br>评分 ${esc(rating)}<br>上架 ${esc(p.firstAvailableDate || '暂无数据')}</div>
        <a class="asin-link" href="${amazon}" target="_blank" rel="noopener">${esc(p.asin)} ↗</a>
        <div class="title" title="${esc(hasTitle ? p.title : p.asin)}">${hasTitle ? esc(p.title) : `<span class="missing-title">暂无标题</span> · <a class="asin-link" href="${amazon}" target="_blank" rel="noopener">${esc(p.asin)}</a>`}</div>
      </article>`;
    }).join('');
    const manuals = products.filter((p) => p.manual);
    const catalogShown = products.filter((p) => !p.manual);
    const hidden = products._hiddenBelow50 != null ? products._hiddenBelow50 : DATA.hiddenBelow50;
    const topN = products._topN || DATA.topN || 48;
    const topNFetched = products._topNFetched != null ? products._topNFetched : (DATA.topNFetched || topN);
    const laneOut = products._laneOutsideTop48 || DATA.laneOutsideTop48 || [];
    if (Sel && Sel.catalogSummary && (liveMode || manuals.length)) {
      const text = Sel.catalogSummary({
        visibleCount: catalogShown.length,
        hiddenBelow50: hidden,
        topN,
        topNFetched,
        laneOutside: laneOut,
        manualCount: manuals.length,
      });
      $('picker-summary').textContent = text + (liveMode
        ? `默认勾选评分已知且偏低的最多 ${MAX} 个（无评分的排在后面）。`
        : `默认勾选评分已知且偏低的最多 ${MAX} 个。最多勾选 ${MAX} 个。`);
    } else if (liveMode) {
      $('picker-summary').textContent =
        `前 ${topNFetched} 个中评论≥50 的 ${catalogShown.length} 个，隐藏 ${hidden || 0} 个。` +
        (laneOut.length ? `赛道前10有 ${laneOut.length} 个不在这 ${topNFetched} 名内，未展示。` : '') +
        (manuals.length ? `另有 ${manuals.length} 个手动添加。` : '') +
        `默认勾选评分已知且偏低的最多 ${MAX} 个（无评分的排在后面）。`;
    } else {
      $('picker-summary').textContent =
        `示例名单展示评论 ≥50 的 ${catalogShown.length} 个商品（本词可见相关商品不足 48 个，未编造凑数）。另有 ${hidden} 个评论不足 50 的已隐藏。` +
        (manuals.length ? `另有 ${manuals.length} 个手动添加。` : '') +
        `默认勾选 7 个：评分已知且偏低的优先，无评分的排在后面。最多勾选 ${MAX} 个。`;
    }
    renderCost();
  }

  function selectedProducts() {
    return products.filter((p) => selected.has(p.asin));
  }

  function demoSelectionForStages() {
    // Keep a stable snapshot for voc/results even if user changes ticks after visiting those views.
    if (!demoSelectionForStages.cache) demoSelectionForStages.cache = selectedProducts();
    return demoSelectionForStages.cache.length ? demoSelectionForStages.cache : selectedProducts();
  }

  function setVocNotice(text) {
    ['voc-notice', 'voc-live-status'].forEach((id) => {
      const el = $(id);
      if (el) el.textContent = text || '';
    });
  }

  function stageIsFail(task) {
    return task && (task.status === '失败' || task.stage === '失败');
  }

  function asinTitle(p) {
    const title = (p && p.title) ? String(p.title).trim() : '';
    if (!title || title.toUpperCase() === String(p.asin || '').toUpperCase()) return `<strong>${esc(p.asin)}</strong>`;
    const short = title.slice(0, 42) + (title.length > 42 ? '…' : '');
    return `<strong>${esc(p.asin)}</strong> · ${esc(short)}`;
  }

  function currentOutcome() {
    const task = DATA.vocTask || {};
    const list = demoSelectionForStages();
    const live = task.live || {
      id: task.reportTaskId || task.id,
      asins: task.asins || list.map((p) => p.asin).join('+'),
      status: task.status,
      execution_phase: task.execution_phase || task.stage,
      collected_count: task.collected,
      annotated_count: task.annotated,
      report_path: task.reportPath || task.report_path,
      failed_asins: task.failed,
      failure_reason: task.failure_reason,
      sample_summary: task.sample_summary,
      reviews_per_asin: DATA.reviewsPerAsin || 100,
    };
    if (!liveMode || !Live || !Live.taskOutcome) {
      const failed = task.failed || [];
      const failSet = new Set(failed.map((f) => f.asin));
      return {
        stage: task.status === '失败' ? '失败' : (task.status && task.status !== 'voc' ? task.status : task.stage),
        terminal: task.status === '失败' || task.stage === '失败',
        aggregate: false,
        failed,
        okAsins: list.filter((p) => !failSet.has(p.asin)).map((p) => p.asin),
        reports: [],
        notice: '',
      };
    }
    return Live.taskOutcome(live, {
      selected: list.map((p) => p.asin),
      reusedTasks: task.reusedReports || reusedTasksForAggregate(live.id ? [live.id] : []),
      versions: task.reportVersions || [],
    });
  }

  function vocTaskIdOf(task) {
    return String((task && (task.reportTaskId || task.id || (task.live && task.live.id))) || '').trim();
  }

  function vocTaskHref(task) {
    const tid = vocTaskIdOf(task);
    if (!tid) return '';
    return (task.reportPath || task.report_path)
      ? '../voc/report/?task=' + encodeURIComponent(tid)
      : '../voc/?task=' + encodeURIComponent(tid);
  }

  function vocTaskIdHtml(task) {
    const tid = vocTaskIdOf(task);
    if (!tid) return '';
    return 'VOC 任务 <a href="' + vocTaskHref(task) + '" target="_blank" rel="noopener">' + esc(tid) + '</a>';
  }

  function failStatusBadge(reason) {
    if (reason && /0\s*条|接口不足一页/.test(reason)) return '<span class="badge fail">0 条</span>';
    return '<span class="badge fail">失败 · 已跳过</span>';
  }

  function passStatusBadge(task, asin) {
    const skipped = task && task.sample_summary && task.sample_summary.skipped && task.sample_summary.skipped.byAsin
      && task.sample_summary.skipped.byAsin[asin] && task.sample_summary.skipped.byAsin[asin].skipped;
    return '<span class="badge pass">已出报告' + (skipped ? ' · 跳过 ' + skipped + ' 条' : '') + '</span>';
  }

  function asinStatusListHtml(list, outcome, task, done) {
    const failedMap = Object.fromEntries((outcome.failed || []).map((f) => [f.asin, f.reason]));
    const okSet = new Set(outcome.okAsins || []);
    const terminal = !!outcome.terminal;
    const completed = !!(done && !terminal && (task.status === '完成' || okSet.size));
    const items = list.map((p) => {
      const fail = failedMap[p.asin];
      const hasReport = okSet.has(p.asin) && (completed || !!(task.reportPath || task.report_path));
      const status = fail
        ? failStatusBadge(fail)
        : (completed || hasReport)
          ? passStatusBadge(task, p.asin)
          : p.reused ? '<span class="badge warn">复用中</span>' : '<span class="badge muted">' + (terminal ? '未完成' : '分析中') + '</span>';
      return '<li><span>' + asinTitle(p) + '</span>' + status + '</li>';
    }).join('');
    const flags = list.filter((p) => failedMap[p.asin]).map((p) => '<li>' + esc(p.asin) + ' · ' + esc(failedMap[p.asin]) + '</li>').join('');
    return { items, flags, failedMap, okSet, terminal, completed };
  }

  function renderVoc(done) {
    const task = DATA.vocTask;
    const list = demoSelectionForStages();
    const outcome = currentOutcome();
    const failedMap = Object.fromEntries((outcome.failed || []).map((f) => [f.asin, f.reason]));
    const flags = list.filter((p) => failedMap[p.asin]).map((p) => ({ ...p, reason: failedMap[p.asin] }));
    const okSet = new Set(outcome.okAsins || []);
    const terminal = !!outcome.terminal;
    const completed = !!(done && !terminal && (task.status === '完成' || okSet.size));
    const stage = terminal ? '失败' : (completed ? '完成' : ((Live && Live.stagePill && (task.live || liveMode)) ? (outcome.stage || Live.stagePill(task.live || task)) : (task.status && task.status !== 'voc' ? task.status : task.stage)));
    const stages = task.stages.includes('失败') ? task.stages : task.stages.concat(['失败']);
    $('task-name').textContent = (task.name || '产品升级任务') + (liveMode ? '' : ' · 示例');
    const taskIdEl = $('voc-task-id');
    if (taskIdEl) {
      const html = vocTaskIdHtml(task);
      taskIdEl.innerHTML = html;
      taskIdEl.hidden = !html;
    }
    $('task-steps').innerHTML = stages.map((s) => {
      if (s === '失败' && !terminal) return '';
      const cls = s === '失败' && terminal ? 'current failed' : s === '完成' && !completed ? '' : s === stage ? 'current' : stages.indexOf(s) < stages.indexOf(stage) || (completed && s !== '失败') ? 'done' : '';
      return `<span class="step-pill ${cls}">${esc(s)}</span>`;
    }).join('');
    const pct = (completed || terminal)
      ? 100
      : ((Live && Live.progressPct)
        ? Live.progressPct(task.live || { status: stage, execution_phase: task.execution_phase, collected_count: task.collected, annotated_count: task.annotated, reviews_per_asin: DATA.reviewsPerAsin || 100, asins: task.asins || list.map((p) => p.asin).join('+') })
        : 62);
    $('task-bar').style.width = pct + '%';
    const reason = task.failure_reason || (outcome.failed && outcome.failed[0] && outcome.failed[0].reason) || '请查看失败原因后重试';
    $('task-progress-text').textContent = terminal
      ? (`任务失败：${reason}。`)
      : completed
        ? (liveMode
          ? `已完成。成功 ${okSet.size || (list.length - flags.length)} 个商品` + (flags.length ? `，失败 ${flags.length} 个已跳过` : '') + '，可打开报告。'
          : `已完成。实际采集示例 ${(okSet.size || list.length) * 100} 条（失败已跳过），可打开示例报告。`)
        : (liveMode
          ? `当前阶段：${stage}。已采集 ${task.collected || 0} 条，已标注 ${task.annotated || 0} 条。`
          : `当前阶段：${stage}。已采集 ${task.collected} / ${list.length * 100} 条，已标注 ${task.annotated} 条（示例数字）。`);
    if (outcome.notice && !terminal) {
      $('task-progress-text').textContent = outcome.notice + (completed ? '' : '。' + $('task-progress-text').textContent);
    }
    const status = asinStatusListHtml(list, outcome, task, done);
    $('task-asins').innerHTML = status.items;
    $('task-flags').innerHTML = status.flags;
    const open = $('open-report-voc');
    open.hidden = !(completed || (terminal && (task.reportPath || task.report_path)));
  }

  function renderResultsTask() {
    const task = DATA.vocTask || {};
    const list = demoSelectionForStages();
    const outcome = currentOutcome();
    const status = asinStatusListHtml(list, outcome, task, true);
    const failed = (outcome.failed || task.failed || []).filter((f) => list.some((p) => p.asin === f.asin));
    const okCount = (outcome.okAsins && outcome.okAsins.length) ? outcome.okAsins.length : Math.max(0, list.length - failed.length);
    const notice = outcome.notice ? `<p class="msg">${esc(outcome.notice)}</p>` : '';
    const idHtml = vocTaskIdHtml(task);
    $('results-task').innerHTML = `
      <div class="steps"><span class="step-pill done">排队中</span><span class="step-pill done">抓评论</span><span class="step-pill done">标注中</span><span class="step-pill done">生成报告</span><span class="step-pill current">完成</span></div>
      ${idHtml ? '<p class="hint" id="results-task-id">' + idHtml + '</p>' : ''}
      <p>${liveMode ? '任务已完成' : '示例任务已完成'}。成功 ${okCount} 个商品，失败 ${failed.length} 个已跳过。</p>
      ${notice}
      <details class="results-asins" open>
        <summary>商品状态（${okCount} 个已出报告${failed.length ? '，' + failed.length + ' 个未出报告' : ''}）</summary>
        <ul class="asin-status">${status.items}</ul>
        <ul class="flag-list">${status.flags}</ul>
      </details>`;
  }

  function loadExtra(key, fallback) {
    try {
      const raw = JSON.parse(localStorage.getItem(key) || 'null');
      return Array.isArray(raw) ? raw : fallback;
    } catch (_) {
      return fallback;
    }
  }
  function saveExtra(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {}
  }

  let extraPoints = loadExtra(STORAGE_POINTS, []);
  let extraPlans = loadExtra(STORAGE_PLANS, []);
  let planSet = 0;
  const checkedPoints = new Set(DATA.points.map((p) => p.id));
  let pointFilter = 'all';

  // 正式流水线：汇总提示词（aggregation prompt）需为每个改进点输出：
  //   urgency（高/中/低）、ease（易/中/难）、needType（feature_add | improve）。
  // VOC 点应附带 mentionShare / negativeShare 作为急需度依据；AI 点附判断理由。
  // VOC 需求全部返回、全部展示，不要截断为 3 条；前端按急需度降序、同档内改进难度升序排列。
  // feature_add（新增功能）在清单和方案标签上标红。本原型用示例字段，不调用模型。
  const URGENCY_RANK = { high: 3, mid: 2, low: 1 };
  const EASE_RANK = { easy: 1, mid: 2, hard: 3 };
  const URGENCY_LABEL = { high: '高', mid: '中', low: '低' };
  const EASE_LABEL = { easy: '易', mid: '中', hard: '难' };
  const TYPE_LABEL = { feature_add: '新增功能', improve: '改进现有' };

  function normalizePoint(p) {
    const urgency = URGENCY_RANK[p.urgency] ? p.urgency : 'mid';
    const ease = EASE_RANK[p.ease] ? p.ease : 'mid';
    const needType = p.needType === 'feature_add' ? 'feature_add' : 'improve';
    return { ...p, urgency, ease, needType, needTypeLabel: TYPE_LABEL[needType] };
  }

  function allPoints() {
    return DATA.points.concat(extraPoints).map(normalizePoint);
  }

  function sortedPoints() {
    return allPoints().slice().sort((a, b) => {
      const urgency = (URGENCY_RANK[b.urgency] || 0) - (URGENCY_RANK[a.urgency] || 0);
      if (urgency) return urgency;
      return (EASE_RANK[a.ease] || 9) - (EASE_RANK[b.ease] || 9);
    });
  }

  function urgencyEvidence(p) {
    if (p.source === 'voc' && (p.mentionShare != null || p.negativeShare != null)) {
      const bits = [];
      if (p.mentionShare != null) bits.push(`提及率 ${p.mentionShare}%`);
      if (p.negativeShare != null) bits.push(`差评中约 ${p.negativeShare}% 提到此问题`);
      return (liveMode ? '依据：' : '依据（示例）：') + bits.join(' · ');
    }
    if (p.source === 'ai') return (liveMode ? '依据：' : '依据（示例）：') + (p.urgencyNote || 'AI 判断');
    if (p.source === 'mine') return '依据：你标注的急需度与改进难度';
    return p.urgencyNote ? ((liveMode ? '依据：' : '依据（示例）：') + p.urgencyNote) : '';
  }
  function allPlans() {
    const base = planSet % 2 === 0 ? DATA.plans : DATA.planAlternates;
    return base.concat(extraPlans).slice().sort((a, b) => (a.costOrder || 9) - (b.costOrder || 9));
  }

  function pointById(id) {
    return allPoints().find((p) => p.id === id);
  }

  function pointMatchesFilter(p) {
    if (pointFilter === 'voc') return p.source === 'voc';
    if (pointFilter === 'ai') return p.source === 'ai';
    if (pointFilter === 'feature_add') return p.needType === 'feature_add';
    return true;
  }

  function renderPointFilters(all) {
    const el = $('point-filters');
    if (!el) return;
    const vocN = all.filter((p) => p.source === 'voc').length;
    const aiN = all.filter((p) => p.source === 'ai').length;
    const addN = all.filter((p) => p.needType === 'feature_add').length;
    const tabs = [
      { id: 'all', label: `全部 ${all.length}` },
      { id: 'voc', label: `VOC ${vocN}` },
      { id: 'ai', label: `AI ${aiN}` },
      { id: 'feature_add', label: `新增功能 ${addN}`, extra: 'filter-add' },
    ];
    el.innerHTML = tabs.map((t) => (
      `<button type="button" class="${t.extra || ''}" data-filter="${t.id}" aria-pressed="${String(pointFilter === t.id)}">${esc(t.label)}</button>`
    )).join('');
  }

  function renderPoints() {
    const all = sortedPoints();
    renderPointFilters(all);
    const list = all.filter(pointMatchesFilter);
    $('points').innerHTML = list.map((p) => {
      const quotes = (p.quotes || []).map((q) => `<li>“${esc(q)}”</li>`).join('');
      const sourceClass = p.source === 'ai' ? 'ai' : p.source === 'mine' ? 'warn' : 'pass';
      const evidence = urgencyEvidence(p);
      const rank = all.indexOf(p) + 1; // keep global priority number when filtering
      const isAdd = p.needType === 'feature_add';
      return `<article class="point${isAdd ? ' feature-add' : ''}">
        <div class="point-rank" aria-label="优先级 ${rank}">${rank}</div>
        <label><input type="checkbox" data-point="${esc(p.id)}" ${checkedPoints.has(p.id) ? 'checked' : ''} aria-label="选择改进点 ${esc(p.title)}"></label>
        <div>
          <div class="point-meta">
            <span class="badge ${isAdd ? 'feature-add' : 'improve'}">${esc(p.needTypeLabel)}</span>
            <span class="badge ${sourceClass}">${esc(p.sourceLabel)}</span>
            <span class="badge urgency-${esc(p.urgency)}">急需度 ${esc(URGENCY_LABEL[p.urgency])}</span>
            <span class="badge ease-${esc(p.ease)}">改进难度 ${esc(EASE_LABEL[p.ease])}</span>
          </div>
          <h3>${esc(p.title)}</h3>
          ${evidence ? `<p class="evidence">${esc(evidence)}</p>` : ''}
          <p class="basis"><strong>说明：</strong>${esc(p.basis)}</p>
          ${quotes ? `<ul class="quotes">${quotes}</ul>` : ''}
        </div>
      </article>`;
    }).join('') || '<p class="hint">当前筛选下没有改进点。</p>';
  }

  function renderPlans() {
    $('plans').innerHTML = allPlans().map((plan) => {
      const solves = (plan.solves || []).map((id) => {
        const p = pointById(id);
        const on = checkedPoints.has(id);
        const isAdd = p && p.needType === 'feature_add';
        const cls = isAdd ? `feature-add${on ? '' : ' off'}` : (on ? 'pass' : 'muted');
        return `<span class="badge ${cls}">${esc(p ? p.title : id)}</span>`;
      }).join('');
      const changes = (plan.changes || []).map((c) => `<li>${esc(c)}</li>`).join('');
      return `<article class="plan">
        <div class="tier">实现成本 · ${esc(plan.costTier)}</div>
        <h3>${esc(plan.title)}</h3>
        <p class="hint">${esc(plan.note || '')}</p>
        <div><strong style="font-size:12px">改什么</strong><ul>${changes}</ul></div>
        <div><strong style="font-size:12px">对应改进点</strong><div class="solves">${solves || '<span class="hint">未关联</span>'}</div></div>
      </article>`;
    }).join('');
  }

  function showPointForm() {
    $('point-form-slot').innerHTML = `
      <form class="inline-form" id="point-form">
        <div class="field"><label for="point-title">观察标题</label><input id="point-title" required maxlength="80" placeholder="例如：礼物盒里没有挂绳"></div>
        <div class="form-row triple">
          <div class="field"><label for="point-type">需求类型</label>
            <select id="point-type" required>
              <option value="improve" selected>改进现有</option>
              <option value="feature_add">新增功能</option>
            </select>
          </div>
          <div class="field"><label for="point-urgency">急需度</label>
            <select id="point-urgency" required>
              <option value="high">高</option>
              <option value="mid" selected>中</option>
              <option value="low">低</option>
            </select>
          </div>
          <div class="field"><label for="point-ease">改进难度</label>
            <select id="point-ease" required>
              <option value="easy">易</option>
              <option value="mid" selected>中</option>
              <option value="hard">难</option>
            </select>
          </div>
        </div>
        <div class="field"><label for="point-basis">依据</label><textarea id="point-basis" required maxlength="400" placeholder="你看到的现象，或和评论的关系"></textarea></div>
        <div class="field"><label for="point-quote">评论原话（可选）</label><input id="point-quote" maxlength="200" placeholder="英文或中文原话"></div>
        <div class="form-actions">
          <button class="primary" type="submit">${liveMode ? '保存' : '保存到本机'}</button>
          <button class="outline" type="button" id="cancel-point">取消</button>
        </div>
        <p class="hint">保存后会按急需度、再按改进难度插入到列表对应位置。${liveMode ? '登录后会写入你的账号。' : '仅存于本浏览器 localStorage，不会上传。'}</p>
      </form>`;
    $('cancel-point').onclick = () => { $('point-form-slot').innerHTML = ''; };
    $('point-form').onsubmit = async (ev) => {
      ev.preventDefault();
      const item = {
        id: 'mine-' + Date.now(),
        source: 'mine',
        sourceLabel: '我的观察',
        title: $('point-title').value.trim(),
        basis: $('point-basis').value.trim(),
        quotes: $('point-quote').value.trim() ? [$('point-quote').value.trim()] : [],
        urgency: $('point-urgency').value,
        ease: $('point-ease').value,
        needType: $('point-type').value,
        needTypeLabel: TYPE_LABEL[$('point-type').value] || '改进现有',
      };
      extraPoints.push(item);
      checkedPoints.add(item.id);
      if (!liveMode) saveExtra(STORAGE_POINTS, extraPoints);
      if (liveMode && liveRunId && session && Live) {
        try {
          const row = await Live.insertPoint(supabaseClient, {
            run_id: liveRunId, user_id: session.user.id, source: 'mine', need_type: item.needType,
            urgency: item.urgency, ease: item.ease, title: item.title, basis: item.basis || '',
            quotes: item.quotes || [], is_user_added: true,
          });
          if (row && row.id) {
            checkedPoints.delete(item.id);
            item.id = row.id;
            checkedPoints.add(item.id);
          }
        } catch (err) {
          $('point-form-slot').innerHTML = '<p class="msg">已加入列表，但保存到账号失败：' + esc(err.message || err) + '</p>';
          renderPoints();
          renderPlans();
          return;
        }
      }
      $('point-form-slot').innerHTML = '<p class="msg ok">已保存，并按优先级插入列表。</p>';
      renderPoints();
      renderPlans();
    };
  }

  function showPlanForm() {
    const opts = sortedPoints().map((p) => `<label style="display:block;font-size:13px"><input type="checkbox" name="solves" value="${esc(p.id)}"> ${esc(p.title)}</label>`).join('');
    $('plan-form-slot').innerHTML = `
      <form class="inline-form" id="plan-form">
        <div class="field"><label for="plan-title">方案名称</label><input id="plan-title" required maxlength="80"></div>
        <div class="field"><label for="plan-tier">实现成本</label>
          <select id="plan-tier">
            <option value="低">低</option>
            <option value="中">中</option>
            <option value="高">高</option>
          </select>
        </div>
        <div class="field"><label for="plan-changes">要改什么（一行一条）</label><textarea id="plan-changes" required placeholder="例如：更换挂钩&#10;增加礼盒"></textarea></div>
        <div class="field"><label>对应哪些改进点</label><div>${opts}</div></div>
        <div class="form-actions">
          <button class="primary" type="submit">保存到本机</button>
          <button class="outline" type="button" id="cancel-plan">取消</button>
        </div>
      </form>`;
    $('cancel-plan').onclick = () => { $('plan-form-slot').innerHTML = ''; };
    $('plan-form').onsubmit = (ev) => {
      ev.preventDefault();
      const tier = $('plan-tier').value;
      const item = {
        id: 'myplan-' + Date.now(),
        costTier: tier,
        costOrder: { '低': 1, '中': 2, '高': 3 }[tier],
        title: $('plan-title').value.trim(),
        changes: $('plan-changes').value.split('\n').map((s) => s.trim()).filter(Boolean),
        solves: [...document.querySelectorAll('#plan-form [name=solves]:checked')].map((i) => i.value),
        note: '我添加的方案（仅本机）',
      };
      extraPlans.push(item);
      if (!liveMode) saveExtra(STORAGE_PLANS, extraPlans);
      if (liveMode && liveRunId && session && Live && Live.insertPlan) {
        Live.insertPlan(supabaseClient, {
          run_id: liveRunId, user_id: session.user.id, cost_tier: item.costTier, cost_order: item.costOrder,
          title: item.title, note: item.note || '', changes: item.changes || [], solves: item.solves || [], is_user_added: true,
        }).then((row) => { if (row && row.id) item.id = row.id; renderPlans(); }).catch(() => {});
        item.note = '我添加的方案';
      }
      $('plan-form-slot').innerHTML = liveMode
        ? '<p class="msg ok">已保存，并按成本插入对应位置。</p>'
        : '<p class="msg ok">已保存到本机，并按成本插入对应位置。</p>';
      renderPlans();
    };
  }

  function renderAll(view) {
    view = view || currentView();
    document.querySelectorAll('[data-view-panel]').forEach((el) => {
      el.hidden = el.getAttribute('data-view-panel') !== view;
    });
    document.querySelectorAll('.demo-switch button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.view === view));
    });
    if (view === 'pick') renderGrid();
    if (view === 'voc') renderVoc(DATA.vocTask.status === '完成' || DATA.vocTask.status === '失败');
    if (view === 'results') {
      renderResultsTask();
      renderDegradedBanner();
      renderPoints();
      renderPlans();
    }
  }

  function bind() {
    const liveLocal = AuthMode.isLocalLive && AuthMode.isLocalLive(location.hostname, location.search);
    $('demo-banner').hidden = !AuthMode.showDemoBanner(location.hostname, location.search) && !liveLocal;
    if (liveLocal) {
      const label = document.querySelector('#demo-banner span');
      if (label) label.innerHTML = '<strong>本机真实模式</strong> · 使用登录会话调用真实目录、VOC 与汇总（可能消耗 SIF 点数或 VOC 费用）';
      document.querySelectorAll('.demo-switch').forEach((el) => { el.hidden = true; });
    }
    document.querySelector('.demo-switch').addEventListener('click', (e) => {
      const b = e.target.closest('[data-view]');
      if (b) setView(b.dataset.view);
    });
    $('product-grid').addEventListener('change', (e) => {
      const input = e.target.closest('input[data-asin]');
      if (!input) return;
      if (input.checked) {
        if (selected.size >= MAX) { input.checked = false; return; }
        selected.add(input.dataset.asin);
      } else selected.delete(input.dataset.asin);
      renderGrid();
    });
    const only = $('only-selected');
    if (only) only.addEventListener('change', () => { onlySelected = only.checked; renderGrid(); });
    $('add-asin').onclick = addManual;
    $('manual-asin').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addManual(); } });
    $('send-voc').onclick = () => { submitVocFlow(); };
    $('open-report-voc').onclick = openReport;
    $('open-report-done').onclick = openReport;
    $('point-filters').addEventListener('click', (e) => {
      const b = e.target.closest('[data-filter]');
      if (!b) return;
      pointFilter = b.dataset.filter;
      renderPoints();
    });
    $('add-point-btn').onclick = showPointForm;
    $('add-plan-btn').onclick = showPlanForm;
    $('regen-plans').onclick = () => { regeneratePlans(); };
    const reagg = $('reaggregate');
    if (reagg) reagg.onclick = () => { reaggregate(); };
    $('points').addEventListener('change', (e) => {
      const input = e.target.closest('input[data-point]');
      if (!input) return;
      if (input.checked) checkedPoints.add(input.dataset.point);
      else checkedPoints.delete(input.dataset.point);
      renderPlans();
    });
    window.addEventListener('popstate', () => renderAll(currentView()));
  }

  function pushManualProduct(p, note) {
    products.unshift(p);
    if (selected.size < MAX) selected.add(p.asin);
    $('manual-asin').value = '';
    $('manual-msg').textContent = note;
    renderGrid();
  }

  async function addManual() {
    const raw = $('manual-asin').value.trim().toUpperCase();
    const msg = $('manual-msg');
    if (!/^[A-Z0-9]{10}$/.test(raw)) {
      msg.textContent = '请输入 10 位 ASIN。';
      msg.className = 'hint';
      return;
    }
    if (products.some((p) => p.asin === raw)) {
      msg.textContent = '名单里已经有这个 ASIN。';
      if (selected.size < MAX) selected.add(raw);
      renderGrid();
      return;
    }
    if (liveMode && session && Live) {
      try {
        const data = await Live.request('/api/product-upgrade/asin?asin=' + encodeURIComponent(raw), { token: session.access_token });
        const src = data.product || {};
        const row = {
          asin: raw,
          title: src.title || raw,
          price: src.price ?? null,
          imageUrl: src.imageUrl || src.img || '',
          ratingCount: src.ratingCount != null ? src.ratingCount : null,
          starRating: src.starRating ?? src.rating ?? null,
          firstAvailableDate: src.firstAvailableDate || null,
          fromLane: false,
          reused: false,
          manual: true,
        };
        try { await refreshReuse([raw]); if (reuseByAsin[raw]) applyReuseInfo(row, reuseByAsin[raw]); } catch (_) {}
        const reuseMsg = row.reused ? (row.reuseNote === '复用' ? '可复用已有 VOC 报告，不新扣采集费用。' : row.reuseNote + '，不新扣采集费用。') : '';
        pushManualProduct(row, (data.placeholder ? '已加入名单。缓存里没有资料，先用占位，未消耗 SIF 点数。' : '已加入名单，并用本地缓存补全资料（未消耗 SIF 点数）。') + (reuseMsg ? ' ' + reuseMsg : ''));
        return;
      } catch (err) {
        msg.textContent = '读取资料失败，先加入占位：' + (err.message || err);
      }
    }
    const row = {
      asin: raw,
      title: liveMode ? raw : '手动添加的商品（示例，无抓取资料）',
      price: null,
      imageUrl: '',
      ratingCount: null,
      starRating: null,
      firstAvailableDate: null,
      fromLane: false,
      reused: false,
      manual: true,
    };
    if (liveMode && session && Live) {
      try { await refreshReuse([raw]); if (reuseByAsin[raw]) applyReuseInfo(row, reuseByAsin[raw]); } catch (_) {}
    }
    const reuseMsg = row.reused ? ' 可复用已有 VOC 报告，不新扣采集费用。' : '';
    pushManualProduct(row, (row.reused ? '已加入名单。' + reuseMsg : '已加入名单。没有评论数和主图，仅作占位。') );
  }


  function isDegradedOutput() {
    if (aggregateDegraded) return true;
    return (DATA.points || []).some((p) => (p.evidence && p.evidence.degraded) || /AI 汇总失败|模型输出无法校验|降级占位|非正式生成/.test(p.basis || ''));
  }

  function renderDegradedBanner() {
    const el = $('aggregate-degraded');
    if (!el) return;
    el.hidden = !(liveMode && isDegradedOutput());
  }

  async function reaggregate() {
    if (!liveMode || !session || !Live) return;
    const btn = $('reaggregate');
    if (btn) btn.disabled = true;
    const slot = $('aggregate-degraded');
    if (slot) slot.lastChild && (slot.querySelector('span.reagg-status') || slot.appendChild(Object.assign(document.createElement('span'), { className: 'reagg-status', textContent: ' 正在重新汇总…' })));
    try {
      const asins = (demoSelectionForStages() || selectedProducts()).map((p) => p.asin);
      const tasks = [];
      const seen = new Set();
      if (DATA.vocTask && (DATA.vocTask.reportPath || DATA.vocTask.report_path) && (DATA.vocTask.reportTaskId || DATA.vocTask.id)) {
        const id = String(DATA.vocTask.reportTaskId || DATA.vocTask.id);
        tasks.push({ id, report_path: DATA.vocTask.reportPath || DATA.vocTask.report_path, status: '完成' });
        seen.add(id);
      }
      for (const extra of reusedTasksForAggregate(seen)) tasks.push(extra);
      if (!tasks.length && asins.length) {
        await finishFromReuse(asins);
        return;
      }
      if (!tasks.length) throw new Error('没有可汇总的报告');
      await aggregateFromReports(tasks);
    } catch (err) {
      if (slot) {
        let s = slot.querySelector('span.reagg-status');
        if (!s) { s = document.createElement('span'); s.className = 'reagg-status'; slot.appendChild(s); }
        s.textContent = ' 重新汇总失败：' + (err.message || err);
      }
    } finally {
      if (btn) btn.disabled = false;
      renderDegradedBanner();
    }
  }

  async function regeneratePlans() {
    if (!liveMode || !session || !Live) {
      planSet += 1;
      renderPlans();
      return;
    }
    const btn = $('regen-plans');
    const ticked = sortedPoints().filter((p) => checkedPoints.has(p.id));
    if (!ticked.length) {
      $('plan-form-slot').innerHTML = '<p class="msg">请先勾选至少 1 个改进点，再重新生成方案。</p>';
      return;
    }
    try {
      if (btn) btn.disabled = true;
      const body = await Live.request('/api/product-upgrade/aggregate', {
        method: 'POST',
        token: session.access_token,
        body: {
          keyword: DATA.lane.keyword,
          asins: [...selected],
          failedAsins: DATA.vocTask.failed || [],
          selectedPoints: ticked,
        },
        timeout: 90000,
      });
      if (body.plans) DATA.plans = body.plans;
      if (liveRunId) {
        try { await Live.replacePlans(supabaseClient, liveRunId, session.user.id, DATA.plans); } catch (err) {
          $('plan-form-slot').innerHTML = '<p class="msg">方案已生成，但保存失败：' + esc(err.message) + '</p>';
        }
      }
      renderPlans();
    } catch (err) {
      $('plan-form-slot').innerHTML = '<p class="msg">重新生成失败：' + esc(err.message || err) + '</p>';
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function openReport() {
    const id = DATA.vocTask.reportTaskId;
    if (liveMode) {
      if (id) window.open('../voc/report/?task=' + encodeURIComponent(id), '_blank', 'noopener,noreferrer');
      return;
    }
    $('report-dialog').showModal();
  }

  function applyReuseInfo(p, info) {
    if (!info) return p;
    p.reused = true;
    p.reuseTaskId = info.taskId;
    p.reuseCollected = info.collected;
    p.reuseTarget = info.target;
    p.reuseNote = info.partial && info.collected != null ? ('复用（报告 ' + info.collected + ' 条）') : '复用';
    return p;
  }

  async function refreshReuse(asins) {
    if (!Live || !supabaseClient) return {};
    reuseByAsin = { ...reuseByAsin, ...(await Live.reuseMap(supabaseClient, asins)) };
    products.forEach((p) => { if (reuseByAsin[p.asin]) applyReuseInfo(p, reuseByAsin[p.asin]); });
    relabelCandidates = [];
    relabelInfo = null;
    if (Live.listRecoverableFailedTasks) {
      try { relabelCandidates = await Live.listRecoverableFailedTasks(supabaseClient); }
      catch (_) { relabelCandidates = []; }
    }
    return reuseByAsin;
  }

  async function applyCatalogPayload(payload, opts = {}) {
    if (!payload) return;
    if (payload.keyword || payload.translation) {
      DATA.lane.keyword = payload.keyword || DATA.lane.keyword;
      DATA.lane.translation = payload.translation || DATA.lane.translation;
      if (payload.weeklySearchVolume != null) DATA.lane.weeklySearchVolume = payload.weeklySearchVolume;
      if (payload.lane && payload.lane.tags) DATA.lane.tags = payload.lane.tags;
    }
    if (Array.isArray(payload.products)) {
      products.splice(0, products.length, ...payload.products.map((p) => ({ ...p })));
    }
    renderLane();
    if (!opts.preserveSelection) {
      selected.clear();
      (payload.suggestedAsins || []).forEach((a) => selected.add(a));
      if (!selected.size) autoTick();
    }
    renderGrid();
    products._hiddenBelow50 = payload.hiddenBelow50;
    products._topN = payload.topN || 48;
    products._topNFetched = payload.topNFetched;
    products._laneOutsideTop48 = payload.laneOutsideTop48 || [];
    DATA.hiddenBelow50 = payload.hiddenBelow50;
    DATA.topN = products._topN;
    DATA.topNFetched = products._topNFetched;
    DATA.laneOutsideTop48 = products._laneOutsideTop48;
    const cacheNote = payload.cacheHit ? '（目录缓存命中，未消耗 SIF 点数）' : payload.cacheHit === false ? '（已请求关键词竞争数据，消耗 2 点）' : '';
    if (Sel && Sel.catalogSummary) {
      $('picker-summary').textContent = Sel.catalogSummary({
        visibleCount: products.filter((p) => !p.manual).length,
        hiddenBelow50: payload.hiddenBelow50,
        topN: products._topN,
        topNFetched: products._topNFetched,
        laneOutside: products._laneOutsideTop48,
        manualCount: products.filter((p) => p.manual).length,
      }) + `默认勾选评分已知且偏低的最多 ${MAX} 个（无评分的排在后面）。` + cacheNote;
    }
  }

  async function loadLiveCatalog(token, opts = {}) {
    const q = searchParams();
    const keyword = opts.keyword || q.get('kw') || q.get('keyword') || DATA.lane.keyword;
    const market = opts.market || q.get('market') || DATA.lane.market || 'US';
    const lane = opts.lane || q.get('lane') || DATA.lane.id || '';
    if (!Live || !token) return false;
    const path = Live.catalogPath({ keyword, market, lane });
    const payload = await Live.request(path, { token, timeout: 60000 });
    liveMode = true;
    if (payload.hiddenBelow50 != null) products._hiddenBelow50 = payload.hiddenBelow50;
    await applyCatalogPayload(payload, opts);
    try {
      await refreshReuse(products.map((p) => p.asin));
      renderGrid();
    } catch (_) { /* 复用查询失败不阻断选品 */ }
    return true;
  }

  async function submitVocFlow() {
    if (!selected.size) return;
    const notice = $('voc-notice');
    setVocNotice('');
    demoSelectionForStages.cache = selectedProducts();
    if (!liveMode || isDemo()) {
      setVocNotice('本机预览不会向 VOC 提交任务，也不会产生费用。下面用演示进度看布局。');
      setView('voc');
      return;
    }
    try {
      $('send-voc').disabled = true;
      setVocNotice('正在提交 VOC 任务（不会重复送已标「复用」且可跳过的商品）…');
      const picked = selectedProducts();
      const all = picked.map((p) => p.asin);
      const fresh = all.filter((a) => !reuseByAsin[a]);
      const reused = all.filter((a) => reuseByAsin[a]);
      const keyword = DATA.lane.keyword;
      const userId = session.user.id;
      const reusedIds = [...new Set(reused.map((a) => reuseByAsin[a] && (reuseByAsin[a].taskId || reuseByAsin[a].task_id)).filter(Boolean).map(String))];
      const snapshot = Live.runSnapshot ? Live.runSnapshot(DATA.lane, picked, all) : null;
      const run = await Live.saveRun(supabaseClient, {
        user_id: userId, keyword, market: DATA.lane.market || 'US',
        lane_id: searchParams().get('lane') || DATA.lane.id || null, asins: all, status: fresh.length ? 'voc' : 'aggregating',
        voc_task_ids: reusedIds,
        snapshot: snapshot,
        failed_asins: [],
      });
      liveRunId = run.id;
      DATA.vocTask = blankVocTask('产品升级·' + keyword);
      DATA.vocTask.status = fresh.length ? '排队中' : '生成报告';
      DATA.vocTask.stage = DATA.vocTask.status;
      let task = null;
      if (fresh.length) {
        task = await Live.submitVoc(supabaseClient, fresh, keyword);
        const taskId = task && (task.id || task);
        if (taskId) {
          await Live.updateRun(supabaseClient, liveRunId, { voc_task_ids: reusedIds.concat([String(taskId)]) });
          DATA.vocTask.reportTaskId = String(taskId);
        }
      }
      const submittedId = (task && (task.id || task)) ? String(task.id || task) : (DATA.vocTask.reportTaskId || '');
      setVocNotice(fresh.length
        ? ('已提交，正在同步进度。' + (submittedId ? ' VOC 任务 ' + submittedId + (task && task.status === '标注中' && relabelInfo ? '（已恢复失败任务，不重新采集）' : '') : ''))
        : '所选商品均可复用历史报告，未新提交 VOC。正在根据已有报告汇总…');
      setView('voc');
      if (task) await pollVocTask(task.id || task);
      else if (!fresh.length) await finishFromReuse(reused);
    } catch (err) {
      setVocNotice('提交失败：' + (err.message || err));
      $('send-voc').disabled = false;
    }
  }

  function reusedTasksForAggregate(excludeIds) {
    const skip = new Set((excludeIds || []).map(String));
    const tasks = [];
    for (const a of (demoSelectionForStages() || selectedProducts()).map((p) => p.asin)) {
      const info = reuseByAsin[a];
      if (info && info.report_path && info.taskId && !skip.has(String(info.taskId))) {
        skip.add(String(info.taskId));
        tasks.push({ id: info.taskId, report_path: info.report_path, status: '完成' });
      }
    }
    return tasks;
  }

  function applyVocTask(task) {
    if (!task) return;
    DATA.vocTask.live = task;
    DATA.vocTask.execution_phase = task.execution_phase;
    DATA.vocTask.failure_reason = task.failure_reason || DATA.vocTask.failure_reason;
    DATA.vocTask.sample_summary = task.sample_summary || DATA.vocTask.sample_summary;
    DATA.vocTask.asins = task.asins || DATA.vocTask.asins;
    if (task.collected_count != null) DATA.vocTask.collected = task.collected_count;
    if (task.annotated_count != null) DATA.vocTask.annotated = task.annotated_count;
    if (task.report_path) DATA.vocTask.reportPath = task.report_path;
    if (task.id) DATA.vocTask.reportTaskId = task.id;
    const mapped = (Live && Live.stagePill) ? Live.stagePill(task) : (task.status || task.execution_phase || '排队中');
    DATA.vocTask.status = mapped;
    DATA.vocTask.stage = mapped;
  }

  async function resolveVocOutcome(task) {
    applyVocTask(task);
    if (task && (task.status === '失败' || task.status === '完成') && Live.fetchReportVersions && supabaseClient) {
      try {
        DATA.vocTask.reportVersions = await Live.fetchReportVersions(supabaseClient, task.id);
      } catch (_) {
        DATA.vocTask.reportVersions = DATA.vocTask.reportVersions || [];
      }
    }
    const outcome = currentOutcome();
    DATA.vocTask.failed = outcome.failed || [];
    return outcome;
  }

  async function finishVocOutcome(outcome, task) {
    if (outcome.aggregate && outcome.reports && outcome.reports.length) {
      if (outcome.notice) setVocNotice(outcome.notice);
      if (liveRunId) {
        try { await Live.updateRun(supabaseClient, liveRunId, { status: 'aggregating', failed_asins: outcome.failed || [] }); } catch (_) {}
      }
      const extras = task ? reusedTasksForAggregate([task.id]) : [];
      const seen = new Set(outcome.reports.map((r) => r.report_path || r.reportPath));
      const merged = outcome.reports.slice();
      for (const t of extras) {
        const path = t.report_path || t.reportPath;
        if (path && !seen.has(path)) { seen.add(path); merged.push(t); }
      }
      await aggregateFromReports(merged);
      return true;
    }
    if (outcome.terminal) {
      if (liveRunId) {
        try { await Live.updateRun(supabaseClient, liveRunId, { status: 'failed', failed_asins: outcome.failed || [] }); } catch (_) {}
      }
      return true;
    }
    return false;
  }

  async function pollVocTask(taskId) {
    const interval = Number(window.__PU_POLL_MS) > 0 ? Number(window.__PU_POLL_MS) : 4000;
    for (let i = 0; i < 180; i++) {
      try {
        const task = await Live.fetchTask(supabaseClient, taskId);
        if (task) {
          const outcome = await resolveVocOutcome(task);
          if (currentView() === 'voc') renderVoc(outcome.terminal || task.status === '完成' || task.status === '失败');
          if (await finishVocOutcome(outcome, task)) return;
        }
      } catch (_) {}
      await new Promise((r) => setTimeout(r, interval));
    }
  }

  async function finishFromReuse(asins) {
    DATA.vocTask.status = '生成报告';
    DATA.vocTask.stage = '生成报告';
    if (currentView() === 'voc') renderVoc(false);
    const tasks = [];
    const seen = new Set();
    for (const a of asins) {
      const info = reuseByAsin[a];
      if (info && !seen.has(info.taskId)) {
        seen.add(info.taskId);
        tasks.push({ id: info.taskId, report_path: info.report_path, status: '完成' });
      }
    }
    if (!tasks.length) {
      setVocNotice('没有找到可复用的报告路径，无法汇总。');
      if (liveRunId) try { await Live.updateRun(supabaseClient, liveRunId, { status: 'failed' }); } catch (_) {}
      return;
    }
    if (liveRunId) {
      try { await Live.updateRun(supabaseClient, liveRunId, { status: 'aggregating', voc_task_ids: tasks.map((x) => String(x.id)) }); } catch (_) {}
    }
    await aggregateFromReports(tasks);
  }

  async function aggregateFromReports(tasks) {
    setVocNotice(( $('voc-live-status') && $('voc-live-status').textContent) || '正在根据报告摘要汇总改进点…');
    DATA.vocTask.status = '生成报告';
    DATA.vocTask.stage = '生成报告';
    if (currentView() === 'voc') renderVoc(false);
    const bucket = window.APP_CONFIG && window.APP_CONFIG.reportBucket;
    const summaries = [];
    for (const task of tasks) {
      const path = task.report_path || task.reportPath;
      if (!path || !bucket) continue;
      try {
        const html = await Live.downloadReport(supabaseClient, bucket, path);
        summaries.push(Live.extractSummaries(html));
      } catch (err) {
        setVocNotice('读取报告摘要失败：' + err.message);
      }
    }
    const merged = { unmetNeeds: [], groups: [], productActions: [] };
    for (const s of summaries) {
      merged.unmetNeeds.push(...(s.unmetNeeds || []));
      if (s.groups) merged.groups.push(s.groups);
      merged.productActions.push(...(s.productActions || []));
    }
    const token = session && session.access_token;
    let body;
    try {
    body = await Live.request('/api/product-upgrade/aggregate', {
      method: 'POST', token, body: {
        keyword: DATA.lane.keyword,
        asins: [...selected],
        failedAsins: DATA.vocTask.failed || [],
        summaries: merged,
      }, timeout: 90000,
    });
    if (body.points) {
      DATA.points = body.points;
      body.points.forEach((p) => checkedPoints.add(p.id));
    }
    if (body.plans) DATA.plans = body.plans;
    aggregateDegraded = !!body.degraded;
    if (Array.isArray(body.failedAsins) && body.failedAsins.length) DATA.vocTask.failed = body.failedAsins;
    if (liveRunId && session) {
      try {
        await Live.updateRun(supabaseClient, liveRunId, { status: 'done', failed_asins: body.failedAsins || [] });
        await Live.replacePoints(supabaseClient, liveRunId, session.user.id, DATA.points);
        await Live.replacePlans(supabaseClient, liveRunId, session.user.id, DATA.plans);
      } catch (err) {
        setVocNotice((($('voc-live-status') && $('voc-live-status').textContent) || '') + ' 结果已出，但保存到账号失败：' + (err.message || err));
      }
    }
    if (tasks[0] && (tasks[0].id || tasks[0].taskId)) DATA.vocTask.reportTaskId = String(tasks[0].id || tasks[0].taskId);
    DATA.vocTask.status = '完成';
    DATA.vocTask.stage = '完成';
    setView('results');
    } catch (err) {
      setVocNotice('汇总失败：' + (err.message || err));
      if (liveRunId) try { await Live.updateRun(supabaseClient, liveRunId, { status: 'failed' }); } catch (_) {}
    }
  }

  function applyLivePageCopy() {
    const set = (id, text) => { const el = $(id); if (el) el.textContent = text; };
    set('cost-detail', '送 VOC 后将按每 ASIN 最多 100 条评论采集。可复用历史报告的商品不产生新费用。');
    set('voc-intro', '一个任务打包本次勾选的商品。失败或评论库未收录的会跳过并标明。');
    set('results-intro', '改进点和方案根据本次报告摘要生成。');
    set('points-sort-note', '排序规则：越急需改进的越靠前；急需度相同时，越容易改进的越靠前。VOC 的急需度依据提及率与差评占比，AI 点依据模型判断。「新增功能」表示现有产品不具备的能力。');
    set('plans-intro', '按实现成本从低到高排列。可按当前勾选的改进点重新生成方案。');
    set('footer-note', '从赛道未满足需求到产品方案');
    const ov = $('open-report-voc'); if (ov) ov.textContent = '打开报告';
    const od = $('open-report-done'); if (od) od.textContent = '打开报告';
    set('report-dialog-title', 'VOC 报告');
    set('report-dialog-lead', '将打开已生成的用户洞察报告。');
    set('report-dialog-meta', '');
    const demoBanner = $('demo-banner');
    const bannerLabel = demoBanner && demoBanner.querySelector('span');
    if (bannerLabel && demoBanner.hidden) bannerLabel.textContent = '';
  }

  function markLiveReady() {
    document.documentElement.dataset.preview = 'live';
    document.body.classList.add('live-ready');
    const loading = $('live-loading');
    if (loading) loading.hidden = true;
  }

  function applyDbRecords(packed) {
    const split = (Live && Live.splitRunRecords)
      ? Live.splitRunRecords(packed)
      : { points: packed.points || [], extraPoints: [], plans: packed.plans || [], extraPlans: [] };
    DATA.points = split.points;
    extraPoints = split.extraPoints;
    DATA.plans = split.plans;
    extraPlans = split.extraPlans;
    checkedPoints.clear();
    DATA.points.concat(extraPoints).forEach((p) => checkedPoints.add(p.id));
    aggregateDegraded = DATA.points.concat(extraPoints).some((p) => p.evidence && p.evidence.degraded);
  }

  async function restoreRun(runId, packedAlready) {
    const loading = $('live-loading');
    if (loading) loading.textContent = '正在恢复上次运行…';
    const packed = packedAlready || await Live.loadRun(supabaseClient, runId);
    if (!packed || !packed.run) {
      markLiveReady();
      renderAll('pick');
      setVocNotice('找不到这次运行，已回到选品。');
      return;
    }
    const run = packed.run;
    liveRunId = run.id;
    const snap = (Live && Live.fromSnapshot) ? Live.fromSnapshot(run.snapshot) : (run.snapshot || null);
    if (snap && snap.lane) {
      DATA.lane = Object.assign({}, DATA.lane, snap.lane);
    }
    if (run.keyword) DATA.lane.keyword = run.keyword;
    if (run.market) DATA.lane.market = run.market;
    if (run.lane_id) DATA.lane.id = run.lane_id;
    if (!Array.isArray(DATA.lane.tags)) DATA.lane.tags = [];
    const snapProducts = (snap && Array.isArray(snap.products)) ? snap.products : [];
    const asins = (snapProducts.length ? snapProducts.map((p) => p.asin) : (run.asins || [])).map((a) => String(a).toUpperCase());
    const byAsin = {};
    for (const p of products) byAsin[String(p.asin).toUpperCase()] = p;
    for (const p of snapProducts) {
      const cur = byAsin[p.asin] || {};
      byAsin[p.asin] = Object.assign({}, cur, p, { title: p.title || cur.title || '', imageUrl: p.imageUrl || cur.imageUrl || '' });
    }
    const ordered = [];
    const seen = new Set();
    for (const a of asins) {
      if (seen.has(a)) continue;
      seen.add(a);
      ordered.push(byAsin[a] || {
        asin: a, title: '', price: null, imageUrl: '', ratingCount: null, starRating: null,
        firstAvailableDate: null, fromLane: false, reused: false, manual: true,
      });
    }
    products.splice(0, products.length, ...ordered);
    selected.clear();
    for (const a of asins) selected.add(a);
    renderLane();
    try { await refreshReuse(asins); } catch (_) {}
    DATA.vocTask = blankVocTask('产品升级·' + (run.keyword || DATA.lane.keyword || ''));
    DATA.vocTask.failed = run.failed_asins || [];
    const ids = (run.voc_task_ids || []).map(String);
    if (ids.length) DATA.vocTask.reportTaskId = ids[ids.length - 1];
    const tasks = [];
    for (const id of ids) {
      try {
        const task = await Live.fetchTask(supabaseClient, id);
        if (task) {
          tasks.push(task);
          applyVocTask(task);
        }
      } catch (_) {}
    }
    demoSelectionForStages.cache = selectedProducts();
    const plan = (Live && Live.planLiveBoot)
      ? Live.planLiveBoot({ search: location.search, run })
      : { view: run.status === 'done' ? 'results' : (run.status === 'pick' || run.status === 'failed' ? 'pick' : 'voc') };

    function commitRestore(view) {
      writeLiveUrl(view, true);
      markLiveReady();
      renderAll(view);
    }

    if (run.status === 'done') {
      applyDbRecords(packed);
      DATA.vocTask.status = '完成';
      DATA.vocTask.stage = '完成';
      commitRestore('results');
      return;
    }

    if (run.status === 'aggregating' || (run.status === 'voc' && !ids.length)) {
      DATA.vocTask.status = '生成报告';
      DATA.vocTask.stage = '生成报告';
      commitRestore('voc');
      setVocNotice('正在根据已有报告汇总…');
      const ready = tasks.filter((t) => t.report_path || t.reportPath);
      if (ready.length) await aggregateFromReports(ready);
      else await finishFromReuse(asins);
      return;
    }

    if (run.status === 'voc' || run.status === 'failed') {
      const latestTask = tasks[tasks.length - 1] || null;
      let outcome = { inFlight: true, aggregate: false, terminal: false };
      if (latestTask) {
        outcome = await resolveVocOutcome(latestTask);
      } else if (ids.length) {
        try {
          const task = await Live.fetchTask(supabaseClient, ids[ids.length - 1]);
          if (task) outcome = await resolveVocOutcome(task);
        } catch (_) {}
      }
      if (outcome.aggregate) {
        DATA.vocTask.status = '生成报告';
        DATA.vocTask.stage = '生成报告';
        commitRestore('voc');
        if (outcome.notice) setVocNotice(outcome.notice);
        else setVocNotice('正在根据已有报告汇总…');
        await finishVocOutcome(outcome, latestTask);
        return;
      }
      if (outcome.terminal || run.status === 'failed') {
        DATA.vocTask.status = '失败';
        DATA.vocTask.stage = '失败';
        commitRestore('voc');
        renderVoc(true);
        if (liveRunId && run.status !== 'failed') {
          try { await Live.updateRun(supabaseClient, liveRunId, { status: 'failed', failed_asins: outcome.failed || [] }); } catch (_) {}
        }
        return;
      }
      // In-progress: show the live VOC stage immediately, never a stale 排队中.
      commitRestore('voc');
      const latest = (latestTask && latestTask.id) || ids[ids.length - 1];
      if (latest) await pollVocTask(latest);
      return;
    }

    commitRestore(plan.view || 'pick');
  }

  async function boot() {
    bind();
    if (isDemo()) {
      document.documentElement.dataset.preview = 'demo';
      hydrateDemo();
      checkedPoints.clear();
      DATA.points.forEach((p) => checkedPoints.add(p.id));
      renderLane();
      autoTick();
      if (!searchParams().get('view')) {
        const next = new URL(location.href);
        next.searchParams.set('view', currentView());
        history.replaceState({ view: currentView() }, '', next);
      }
      renderAll(currentView());
      return;
    }
    document.documentElement.dataset.preview = 'live';
    applyLivePageCopy();
    extraPoints = [];
    extraPlans = [];
    checkedPoints.clear();
    const loading = $('live-loading');
    if (loading) { loading.hidden = false; loading.textContent = '正在载入真实目录…'; }
    if (!window.supabase || !window.APP_CONFIG) {
      if (loading) loading.textContent = '无法读取登录配置，请从总站进入。';
      return;
    }
    const client = window.supabase.createClient(window.APP_CONFIG.supabaseUrl, window.APP_CONFIG.supabaseAnonKey);
    const { data, error } = await client.auth.getSession();
    if (error || !data.session) {
      const home = new URL('../', location.href);
      const returnTo = location.pathname + location.search;
      home.searchParams.set('returnTo', returnTo);
      location.replace(home.href);
      return;
    }
    supabaseClient = client;
    session = data.session;
    liveMode = true;
    const runId = searchParams().get('run');
    try {
      if (runId) {
        if (loading) loading.textContent = '正在恢复上次运行…';
        const packed = await Live.loadRun(supabaseClient, runId);
        const plan = Live.planLiveBoot({ search: location.search, run: packed && packed.run });
        if (!packed || !packed.run) {
          setVocNotice('找不到这次运行，已回到选品。');
          const kw = searchParams().get('kw') || searchParams().get('keyword');
          if (kw) await loadLiveCatalog(session.access_token);
          markLiveReady();
          renderAll('pick');
          return;
        }
        if (packed.run.keyword) DATA.lane.keyword = packed.run.keyword;
        if (packed.run.market) DATA.lane.market = packed.run.market;
        if (packed.run.lane_id) DATA.lane.id = packed.run.lane_id;
        if (!plan.skipCatalog) {
          try {
            await loadLiveCatalog(session.access_token, Object.assign({ preserveSelection: true }, plan.catalog || {}));
          } catch (err) {
            const host = document.querySelector('.shell');
            if (host) host.insertAdjacentHTML('afterbegin', '<p class="msg">载入商品目录失败：' + esc(err.message) + '</p>');
          }
        }
        await restoreRun(runId, packed);
      } else {
        await loadLiveCatalog(session.access_token);
        const view = searchParams().get('view');
        if (view === 'voc' || view === 'results') setView('pick', true);
        else renderAll('pick');
        markLiveReady();
      }
    } catch (err) {
      if (loading) loading.textContent = '载入失败：' + (err.message || err);
      const host = document.querySelector('.shell');
      if (host) host.insertAdjacentHTML('afterbegin', '<p class="msg">载入失败：' + esc(err.message) + '</p>');
      markLiveReady();
      renderAll(searchParams().get('run') ? (searchParams().get('view') || 'pick') : 'pick');
    }
  }

  boot();
})();
