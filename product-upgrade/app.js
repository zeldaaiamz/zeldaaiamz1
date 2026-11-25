'use strict';
(function () {
  const DATA = window.PRODUCT_UPGRADE_DEMO;
  const MAX = DATA.maxSelect;
  const STORAGE_POINTS = 'product-upgrade-demo-points';
  const STORAGE_PLANS = 'product-upgrade-demo-plans';
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);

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

  function isDemo() {
    // github.io 上即使带 ?demo=1 也不得跳过登录或假装已接通后台。
    return AuthMode.isAuthExempt(location.hostname, location.search);
  }

  function currentView() {
    const v = params.get('view');
    return v === 'voc' || v === 'results' ? v : 'pick';
  }

  function setView(view, replace) {
    const next = new URL(location.href);
    if (isDemo()) next.searchParams.set('demo', '1');
    if (AuthMode.isLocalLive && AuthMode.isLocalLive(location.hostname, location.search)) {
      next.searchParams.set('live', '1');
      next.searchParams.delete('demo');
    }
    next.searchParams.set('view', view);
    if (replace) history.replaceState({ view }, '', next);
    else history.pushState({ view }, '', next);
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

  const products = DATA.products.map((p) => ({ ...p }));
  const selected = new Set();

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
    return { n, reused, fresh, reviews, low, high };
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
    const cost = e.fresh
      ? `预计新采 ${e.reviews} 条，约 ¥${e.low.toFixed(1)}–${e.high.toFixed(1)}`
      : '所选商品均可复用历史报告，预计不新扣采集费用';
    const reuse = e.fresh && e.reused ? `，另有 ${e.reused} 个可复用` : (e.reused && !e.fresh ? '' : '');
    const ref = e.n === 7 && e.fresh !== 7 ? '。若 7 个全部新采，约 ¥3.8–4.1、共 700 条' : (e.n === 7 && e.fresh === 7 ? '（7 个全部新采）' : '');
    $('cost-detail').textContent = cost + reuse + ref;
    $('send-voc').disabled = false;
  }

  function renderGrid() {
    const atCap = selected.size >= MAX;
    $('product-grid').innerHTML = products.map((p) => {
      const img = safeImage(p.imageUrl);
      const checked = selected.has(p.asin);
      const lock = atCap && !checked;
      const badges = [
        p.fromLane ? '<span class="badge pass">赛道前10</span>' : '',
        p.reused ? `<span class="badge warn">${p.reuseNote ? esc(p.reuseNote) : '复用'}</span>` : '',
        p.manual ? '<span class="badge muted">手动添加</span>' : '',
      ].join('');
      const rating = p.starRating != null
        ? `${p.starRating.toFixed(1)} 分${p.exampleRating ? '（示例评分）' : ''}`
        : '暂无评分';
      return `<article class="card${p.fromLane ? ' from-lane' : ''}${checked ? ' selected' : ''}${lock ? ' disabled-pick' : ''}">
        <div class="card-top">
          <label class="pick"><input type="checkbox" data-asin="${esc(p.asin)}" ${checked ? 'checked' : ''} ${lock ? 'disabled' : ''}> 选择</label>
          <span>${badges}</span>
        </div>
        <a class="thumb" href="https://www.amazon.com/dp/${encodeURIComponent(p.asin)}" target="_blank" rel="noopener" aria-label="查看 ${esc(p.asin)}">
          ${img ? `<img src="${esc(img)}" alt="" width="160" height="160" loading="lazy">` : '<span>暂无图片</span>'}
        </a>
        <div class="price">${esc(money(p.price))}</div>
        <div class="facts">评价 ${esc(count(p.ratingCount))}<br>评分 ${esc(rating)}<br>上架 ${esc(p.firstAvailableDate || '暂无数据')}</div>
        <a class="asin-link" href="https://www.amazon.com/dp/${encodeURIComponent(p.asin)}" target="_blank" rel="noopener">${esc(p.asin)} ↗</a>
        <div class="title" title="${esc(p.title)}">${esc(p.title || '暂无标题')}</div>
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

  function renderVoc(done) {
    const task = DATA.vocTask;
    const list = demoSelectionForStages();
    const failedMap = Object.fromEntries((task.failed || []).map((f) => [f.asin, f.reason]));
    const flags = list.filter((p) => failedMap[p.asin]).map((p) => ({ ...p, reason: failedMap[p.asin] }));
    const ok = list.filter((p) => !failedMap[p.asin]);
    const failedWhole = (task.status === '失败') || (done && stageIsFail(task));
    const stage = failedWhole ? '失败' : (done ? '完成' : (task.status && task.status !== 'voc' ? task.status : task.stage));
    const stages = task.stages.includes('失败') ? task.stages : task.stages.concat(['失败']);
    $('task-name').textContent = (task.name || '产品升级任务') + (liveMode ? '' : ' · 示例');
    $('task-steps').innerHTML = stages.map((s) => {
      if (s === '失败' && !failedWhole) return '';
      const cls = s === '失败' && failedWhole ? 'current failed' : s === '完成' && !done ? '' : s === stage ? 'current' : stages.indexOf(s) < stages.indexOf(stage) || (done && s !== '失败') ? 'done' : '';
      return `<span class="step-pill ${cls}">${esc(s)}</span>`;
    }).join('');
    const pct = done || failedWhole ? 100 : 62;
    $('task-bar').style.width = pct + '%';
    $('task-progress-text').textContent = failedWhole
      ? (`任务失败：${esc(task.failure_reason || (task.failed && task.failed[0] && task.failed[0].reason) || '请查看失败原因后重试')}。`)
      : done
        ? (liveMode
          ? `已完成。成功 ${ok.length} 个商品` + (flags.length ? `，失败 ${flags.length} 个已跳过` : '') + '，可打开报告。'
          : `已完成。实际采集示例 ${ok.length * 100} 条（失败已跳过），可打开示例报告。`)
        : (liveMode
          ? `当前阶段：${stage}。已采集 ${task.collected || 0} 条，已标注 ${task.annotated || 0} 条。`
          : `当前阶段：${stage}。已采集 ${task.collected} / ${list.length * 100} 条，已标注 ${task.annotated} 条（示例数字）。`);
    $('task-asins').innerHTML = list.map((p) => {
      const fail = failedMap[p.asin];
      const reused = p.reused;
      const status = fail ? `<span class="badge fail">失败 · 已跳过</span>` : done ? `<span class="badge pass">已出报告</span>` : reused ? `<span class="badge warn">复用中</span>` : `<span class="badge muted">分析中</span>`;
      return `<li><span><strong>${esc(p.asin)}</strong> · ${esc((p.title || '').slice(0, 42))}${p.title && p.title.length > 42 ? '…' : ''}</span>${status}</li>`;
    }).join('');
    $('task-flags').innerHTML = flags.map((f) => `<li>${esc(f.asin)} · ${esc(f.reason)}</li>`).join('');
    const open = $('open-report-voc');
    open.hidden = !done;
  }

  function renderResultsTask() {
    const list = demoSelectionForStages();
    const failed = (DATA.vocTask.failed || []).filter((f) => list.some((p) => p.asin === f.asin));
    $('results-task').innerHTML = `
      <div class="steps"><span class="step-pill done">排队中</span><span class="step-pill done">抓评论</span><span class="step-pill done">标注中</span><span class="step-pill done">生成报告</span><span class="step-pill current">完成</span></div>
      <p>${liveMode ? '任务已完成' : '示例任务已完成'}。成功 ${list.length - failed.length} 个商品，失败 ${failed.length} 个已跳过。</p>
      ${failed.map((f) => `<p class="hint" style="color:var(--fail)">${esc(f.asin)} · ${esc(f.reason)}</p>`).join('')}`;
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
      return '依据（示例）：' + bits.join(' · ');
    }
    if (p.source === 'ai') return '依据（示例）：' + (p.urgencyNote || 'AI 判断');
    if (p.source === 'mine') return '依据：你标注的急需度与改进难度';
    return p.urgencyNote ? '依据（示例）：' + p.urgencyNote : '';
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
    $('point-form').onsubmit = (ev) => {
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
      saveExtra(STORAGE_POINTS, extraPoints);
      if (liveMode && liveRunId && session && Live) {
        Live.insertPoint(supabaseClient, {
          run_id: liveRunId, user_id: session.user.id, source: 'mine', need_type: item.needType,
          urgency: item.urgency, ease: item.ease, title: item.title, basis: item.basis || '',
          quotes: item.quotes || [], is_user_added: true,
        }).then((row) => { if (row && row.id) item.id = row.id; renderPoints(); renderPlans(); }).catch(() => {});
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
      saveExtra(STORAGE_PLANS, extraPlans);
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
      renderPoints();
      renderPlans();
    }
  }

  function bind() {
    const liveLocal = AuthMode.isLocalLive && AuthMode.isLocalLive(location.hostname, location.search);
    $('demo-banner').hidden = !AuthMode.showDemoBanner(location.hostname, location.search) && !liveLocal;
    if (liveLocal) {
      const label = document.querySelector('#demo-banner span');
      if (label) label.innerHTML = '<strong>本机真实模式</strong> · 已关闭示例数据，将使用登录会话调用真实目录、VOC 与汇总（可能消耗 SIF 点数或 VOC 费用）';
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
    if (!isDemo() && id) {
      window.open('../voc/report/?task=' + encodeURIComponent(id), '_blank', 'noopener,noreferrer');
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
    return reuseByAsin;
  }

  async function applyCatalogPayload(payload, laneHint) {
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
    selected.clear();
    (payload.suggestedAsins || []).forEach((a) => selected.add(a));
    if (!selected.size) autoTick();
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

  async function loadLiveCatalog(token) {
    const keyword = params.get('kw') || params.get('keyword') || DATA.lane.keyword;
    const market = params.get('market') || DATA.lane.market || 'US';
    const lane = params.get('lane') || '';
    if (!Live || !token) return false;
    const path = Live.catalogPath({ keyword, market, lane });
    const payload = await Live.request(path, { token, timeout: 60000 });
    liveMode = true;
    if (payload.hiddenBelow50 != null) products._hiddenBelow50 = payload.hiddenBelow50;
    await applyCatalogPayload(payload);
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
      const all = [...selected];
      const fresh = all.filter((a) => !reuseByAsin[a]);
      const reused = all.filter((a) => reuseByAsin[a]);
      const keyword = DATA.lane.keyword;
      const userId = session.user.id;
      const run = await Live.saveRun(supabaseClient, {
        user_id: userId, keyword, market: DATA.lane.market || 'US',
        lane_id: params.get('lane') || null, asins: all, status: 'voc',
      });
      liveRunId = run.id;
      let task = null;
      if (fresh.length) {
        task = await Live.submitVoc(supabaseClient, fresh, keyword);
        const taskId = task && (task.id || task);
        if (taskId) await Live.updateRun(supabaseClient, liveRunId, { voc_task_ids: [String(taskId)] });
      }
      setVocNotice(fresh.length ? '已提交，正在同步进度。' : '所选商品均可复用历史报告，未新提交 VOC。');
      setView('voc');
      if (task) pollVocTask(task.id || task);
      else if (!fresh.length) finishFromReuse(reused);
    } catch (err) {
      setVocNotice('提交失败：' + (err.message || err));
      $('send-voc').disabled = false;
    }
  }

  async function pollVocTask(taskId) {
    const phases = { '排队中': 0, '抓评论': 1, '标注中': 2, '生成报告': 3, '完成': 4, '失败': 4 };
    for (let i = 0; i < 180; i++) {
      try {
        const task = await Live.fetchTask(supabaseClient, taskId);
        if (task) {
          DATA.vocTask.status = task.status === '失败' ? '失败' : (task.execution_phase || task.status || '排队中');
          if (task.collected_count != null) DATA.vocTask.collected = task.collected_count;
          if (task.annotated_count != null) DATA.vocTask.annotated = task.annotated_count;
          if (task.failure_reason) {
            DATA.vocTask.failed = [{ asin: (selectedProducts()[0] || {}).asin || '', reason: task.failure_reason }];
          }
          if (task.report_path) DATA.vocTask.reportPath = task.report_path;
          if (task.id) DATA.vocTask.reportTaskId = task.id;
          if (currentView() === 'voc') renderVoc(DATA.vocTask.status === '完成' || DATA.vocTask.status === '失败');
          if (task.status === '完成' && task.report_path) {
            await aggregateFromReports([task]);
            return;
          }
          if (task.status === '失败') return;
        }
      } catch (_) {}
      await new Promise((r) => setTimeout(r, 4000));
    }
  }

  async function finishFromReuse(asins) {
    const tasks = [];
    const seen = new Set();
    for (const a of asins) {
      const info = reuseByAsin[a];
      if (info && !seen.has(info.taskId)) { seen.add(info.taskId); tasks.push({ id: info.taskId, report_path: info.report_path, status: '完成' }); }
    }
    await aggregateFromReports(tasks);
  }

  async function aggregateFromReports(tasks) {
    const bucket = window.APP_CONFIG && window.APP_CONFIG.reportBucket;
    const summaries = [];
    for (const task of tasks) {
      if (!task.report_path || !bucket) continue;
      try {
        const html = await Live.downloadReport(supabaseClient, bucket, task.report_path);
        summaries.push(Live.extractSummaries(html));
      } catch (err) {
        const n = $('voc-notice');
        if (n) n.textContent = '读取报告摘要失败：' + err.message;
      }
    }
    const merged = { unmetNeeds: [], groups: [], productActions: [] };
    for (const s of summaries) {
      merged.unmetNeeds.push(...(s.unmetNeeds || []));
      if (s.groups) merged.groups.push(s.groups);
      merged.productActions.push(...(s.productActions || []));
    }
    const token = session && session.access_token;
    const body = await Live.request('/api/product-upgrade/aggregate', {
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
    if (body.failedAsins) DATA.vocTask.failed = body.failedAsins;
    if (liveRunId && session) {
      try {
        await Live.updateRun(supabaseClient, liveRunId, { status: 'done', failed_asins: body.failedAsins || [] });
        await Live.replacePoints(supabaseClient, liveRunId, session.user.id, DATA.points);
        await Live.replacePlans(supabaseClient, liveRunId, session.user.id, DATA.plans);
      } catch (err) {
        const n = $('voc-notice');
        if (n) n.textContent = (n.textContent || '') + ' 结果已出，但保存到账号失败：' + (err.message || err);
      }
    }
    setView('results');
  }

  async function boot() {
    renderLane();
    autoTick();
    bind();
    if (isDemo()) {
      if (!params.get('view')) {
        const next = new URL(location.href);
        if (!next.searchParams.get('view')) next.searchParams.set('view', currentView());
        history.replaceState({ view: currentView() }, '', next);
      }
      renderAll(currentView());
      // 本机也可在已登录时拉真实目录（不跳过后面的会话检查以外的路径）
      return;
    }
    if (!window.supabase || !window.APP_CONFIG) {
      document.querySelector('.shell').insertAdjacentHTML('afterbegin', '<p class="msg">无法读取登录配置，请从总站进入或使用 ?demo=1 预览。</p>');
      renderAll('pick');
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
    renderAll(currentView());
    try { await loadLiveCatalog(session.access_token); } catch (err) {
      const host = document.querySelector('.shell');
      if (host) host.insertAdjacentHTML('afterbegin', '<p class="msg">载入商品目录失败：' + esc(err.message) + '</p>');
    }
  }

  boot();
})();
