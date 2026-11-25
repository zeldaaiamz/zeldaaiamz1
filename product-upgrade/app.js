'use strict';
(function () {
  const DATA = window.PRODUCT_UPGRADE_DEMO;
  const MAX = DATA.maxSelect;
  const STORAGE_POINTS = 'product-upgrade-demo-points';
  const STORAGE_PLANS = 'product-upgrade-demo-plans';
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);

  function isDemo() {
    if (params.get('demo') === '1') return true;
    return ['localhost', '127.0.0.1'].includes(location.hostname);
  }

  function currentView() {
    const v = params.get('view');
    return v === 'voc' || v === 'results' ? v : 'pick';
  }

  function setView(view, replace) {
    const next = new URL(location.href);
    if (isDemo()) next.searchParams.set('demo', '1');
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
    const ranked = products
      .filter((p) => p.ratingCount != null)
      .slice()
      .sort((a, b) => (b.ratingCount - a.ratingCount) || ((a.starRating ?? 99) - (b.starRating ?? 99)));
    ranked.slice(0, MAX).forEach((p) => selected.add(p.asin));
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
    const reuse = e.reused ? `，另有 ${e.reused} 个可复用` : '';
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
        p.reused ? '<span class="badge warn">复用</span>' : '',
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
    const shown = products.length;
    $('picker-summary').textContent =
      `示例名单展示评论 ≥50 的 ${shown} 个商品（本词可见相关商品不足 48 个，未编造凑数）。另有 ${DATA.hiddenBelow50} 个评论不足 50 的已隐藏。默认勾选 7 个：先看评论数、同样多时优先评分偏低。最多勾选 ${MAX} 个。`;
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

  function renderVoc(done) {
    const task = DATA.vocTask;
    const list = demoSelectionForStages();
    const failedMap = Object.fromEntries((task.failed || []).map((f) => [f.asin, f.reason]));
    const flags = list.filter((p) => failedMap[p.asin]).map((p) => ({ ...p, reason: failedMap[p.asin] }));
    const ok = list.filter((p) => !failedMap[p.asin]);
    const stage = done ? '完成' : task.stage;
    const stages = task.stages;
    $('task-name').textContent = task.name + ' · 示例';
    $('task-steps').innerHTML = stages.map((s) => {
      const cls = s === '完成' && !done ? '' : s === stage ? 'current' : stages.indexOf(s) < stages.indexOf(stage) || done ? 'done' : '';
      return `<span class="step-pill ${cls}">${esc(s)}</span>`;
    }).join('');
    const pct = done ? 100 : 62;
    $('task-bar').style.width = pct + '%';
    $('task-progress-text').textContent = done
      ? `已完成。实际采集示例 ${ok.length * 100} 条（失败已跳过），可打开示例报告。`
      : `当前阶段：${stage}。已采集 ${task.collected} / ${list.length * 100} 条，已标注 ${task.annotated} 条（示例数字）。`;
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
      <p>示例任务已完成。成功 ${list.length - failed.length} 个商品，失败 ${failed.length} 个已跳过。</p>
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
          <button class="primary" type="submit">保存到本机</button>
          <button class="outline" type="button" id="cancel-point">取消</button>
        </div>
        <p class="hint">保存后会按急需度、再按改进难度插入到列表对应位置。仅存于本浏览器 localStorage，不会上传。</p>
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
      $('point-form-slot').innerHTML = '<p class="msg ok">已保存到本机，并按优先级插入列表。</p>';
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
      $('plan-form-slot').innerHTML = '<p class="msg ok">已保存到本机，并按成本插入对应位置。</p>';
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
    if (view === 'voc') renderVoc(false);
    if (view === 'results') {
      renderResultsTask();
      renderPoints();
      renderPlans();
    }
  }

  function bind() {
    $('demo-banner').hidden = !isDemo();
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
    $('send-voc').onclick = () => {
      if (!selected.size) return;
      demoSelectionForStages.cache = selectedProducts();
      setView('voc');
    };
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
    $('regen-plans').onclick = () => {
      planSet += 1;
      renderPlans();
    };
    $('points').addEventListener('change', (e) => {
      const input = e.target.closest('input[data-point]');
      if (!input) return;
      if (input.checked) checkedPoints.add(input.dataset.point);
      else checkedPoints.delete(input.dataset.point);
      renderPlans();
    });
    window.addEventListener('popstate', () => renderAll(currentView()));
  }

  function addManual() {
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
    products.unshift({
      asin: raw,
      title: '手动添加的商品（示例，无抓取资料）',
      price: null,
      imageUrl: '',
      ratingCount: 50,
      starRating: null,
      firstAvailableDate: null,
      fromLane: false,
      reused: false,
      manual: true,
    });
    if (selected.size < MAX) selected.add(raw);
    $('manual-asin').value = '';
    msg.textContent = '已加入名单。没有评论数和主图，仅作占位。';
    renderGrid();
  }

  function openReport() {
    $('report-dialog').showModal();
  }

  async function boot() {
    renderLane();
    autoTick();
    bind();
    if (isDemo()) {
      // Ensure demo=1 is visible in the URL for screenshots / sharing.
      if (params.get('demo') !== '1' || !params.get('view')) {
        const next = new URL(location.href);
        next.searchParams.set('demo', '1');
        if (!next.searchParams.get('view')) next.searchParams.set('view', currentView());
        history.replaceState({ view: currentView() }, '', next);
      }
      renderAll(currentView());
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
      home.searchParams.set('returnTo', location.pathname + location.search);
      location.replace(home.href);
      return;
    }
    renderAll(currentView());
  }

  boot();
})();
