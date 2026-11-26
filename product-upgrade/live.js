'use strict';
(function (root) {
  const API_BASE = 'https://47.98.137.124';
  const TABLES = { runs: 'product_upgrade_runs', points: 'product_upgrade_points', plans: 'product_upgrade_plans' };

  function apiBase() { return API_BASE; }

  async function request(path, { method, token, body, timeout } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout || 20000);
    try {
      const r = await fetch(API_BASE + path, {
        method: method || (body ? 'POST' : 'GET'),
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        const e = new Error(data.error || (r.status === 401 ? '登录已失效，请重新登录总网站' : '服务返回错误 ' + r.status));
        e.status = r.status;
        throw e;
      }
      return data;
    } catch (err) {
      if (err.status) throw err;
      if (err.name === 'AbortError') throw new Error('服务器超时，请稍后重试');
      throw new Error('无法连接产品升级服务，请检查网络后重试');
    } finally {
      clearTimeout(timer);
    }
  }

  function catalogPath({ keyword, market, lane }) {
    const q = new URLSearchParams();
    if (keyword) q.set('keyword', keyword);
    if (market) q.set('market', market);
    if (lane) q.set('lane', lane);
    return '/api/product-upgrade/catalog?' + q.toString();
  }

  function extractSummaries(html) {
    if (!html || typeof html !== 'string') throw new Error('报告内容为空');
    const m = html.match(/<script id="report-data"[^>]*>([\s\S]*?)<\/script>/i);
    if (!m) throw new Error('报告里没有摘要数据');
    const data = JSON.parse(m[1]);
    const unmet = {};
    for (const a of data.annotations || []) {
      for (const t of a['未满足需求'] || []) {
        if (typeof t === 'string' && t.trim()) unmet[t.trim()] = (unmet[t.trim()] || 0) + 1;
      }
    }
    const actions = (data.journey && data.journey.productActions) || data.productActions || data.groups?.productActions || [];
    return {
      unmetNeeds: Object.entries(unmet).sort((a, b) => b[1] - a[1]).map(([tag, count]) => ({ tag, count })),
      groups: data.groups || null,
      productActions: Array.isArray(actions) ? actions : [],
      presentation: data.presentation || null,
    };
  }

  function asinsOf(task) {
    if (!task || !task.asins) return [];
    return String(task.asins).split(/[+\s,;]+/).map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z0-9]{10}$/.test(s));
  }

  function listedAsins(task) {
    if (!task || !task.asins) return [];
    if (Array.isArray(task.asins)) return task.asins.map((s) => String(s).trim().toUpperCase()).filter(Boolean);
    return String(task.asins).split(/[+\s,;]+/).map((s) => s.trim().toUpperCase()).filter(Boolean);
  }

  function isReusableTask(task) {
    if (!task) return false;
    if (task.status !== '完成') return false;
    return !!(task.report_path || task.reportPath);
  }

  function isRecoverableFailedTask(task) {
    if (!task || task.status !== '失败' || task.duplicate_of) return false;
    const phase = task.execution_phase;
    if (!['采集', '标注', '归集', '生成旅程', '生成报告'].includes(phase)) return false;
    if (/评论库未收录/.test(task.failure_reason || '')) return false;
    if (phase !== '采集' && !(Number(task.collected_count) > 0)) return false;
    return true;
  }

  function canonicalAsins(taskOrList) {
    const list = Array.isArray(taskOrList) ? taskOrList : asinsOf(taskOrList);
    return [...new Set(list.map((a) => String(a).toUpperCase()).filter(Boolean))].sort();
  }

  function relabelFromTasks(tasks, wanted, opts) {
    opts = opts || {};
    const need = canonicalAsins(wanted);
    if (!need.length) return null;
    const key = need.join('+');
    const count = opts.count != null ? Number(opts.count) : null;
    const scope = opts.scope || null;
    const hits = (tasks || []).filter((task) => {
      if (!isRecoverableFailedTask(task)) return false;
      if (count != null && Number(task.reviews_per_asin) !== count) return false;
      if (scope && task.review_scope && task.review_scope !== scope) return false;
      return canonicalAsins(task).join('+') === key;
    }).sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id).localeCompare(String(b.id)));
    if (!hits.length) return null;
    const task = hits[0];
    return {
      taskId: task.id,
      collected: task.collected_count != null ? Number(task.collected_count) : null,
      annotated: task.annotated_count != null ? Number(task.annotated_count) : null,
      execution_phase: task.execution_phase || '',
      failure_reason: task.failure_reason || '',
      _task: task,
    };
  }

  function relabelCostEstimate(info) {
    const collected = Number((info && info.collected) || 0);
    const annotated = Number((info && info.annotated) || 0);
    const remainingReviews = Math.max(0, collected - annotated);
    const remainingBatches = remainingReviews ? Math.ceil(remainingReviews / 25) : 0;
    const low = +(remainingBatches * 0.025 + 0.2).toFixed(2);
    const high = +(remainingBatches * 0.05 + 0.5).toFixed(2);
    return { collected, annotated, remainingReviews, remainingBatches, low, high };
  }

  async function listRecoverableFailedTasks(client) {
    const { data, error } = await client.from('voc_tasks')
      .select('id,asins,status,reviews_per_asin,review_scope,report_path,duplicate_of,collected_count,annotated_count,execution_phase,failure_reason,created_at')
      .eq('status', '失败')
      .is('duplicate_of', null)
      .order('created_at', { ascending: true })
      .limit(200);
    if (error) throw error;
    return (data || []).filter(isRecoverableFailedTask);
  }

  async function findRelabelTask(client, wanted, opts) {
    const need = canonicalAsins(wanted);
    if (!need.length) return null;
    const data = await listRecoverableFailedTasks(client);
    const hit = relabelFromTasks(data, need, opts);
    if (!hit) return null;
    const { _task, ...rest } = hit;
    return rest;
  }

  function reuseRank(task) {
    const scope = task.review_scope === 'include_variants' ? 0 : 1;
    const collected = Number(task.collected_count);
    const volume = Number.isFinite(collected) ? -collected : 0;
    return [scope, volume];
  }

  function reuseFromTasks(tasks, wanted) {
    const need = new Set((wanted || []).map((a) => String(a).toUpperCase()));
    const candidates = {};
    for (const task of tasks || []) {
      if (!isReusableTask(task)) continue;
      const mainId = task.duplicate_of || task.id;
      const target = Number(task.reviews_per_asin);
      const collected = task.collected_count != null ? Number(task.collected_count) : null;
      const info = {
        taskId: mainId,
        report_path: task.report_path || task.reportPath,
        collected,
        target: Number.isFinite(target) ? target : null,
        scope: task.review_scope || '',
        partial: collected != null && Number.isFinite(target) && collected < target,
      };
      for (const asin of asinsOf(task)) {
        if (!need.has(asin)) continue;
        const prev = candidates[asin];
        const ra = reuseRank(task);
        const rb = prev ? reuseRank(prev._task) : null;
        const better = !rb || ra[0] < rb[0] || (ra[0] === rb[0] && ra[1] < rb[1]);
        if (better) candidates[asin] = { ...info, _task: task };
      }
    }
    const map = {};
    for (const [asin, info] of Object.entries(candidates)) {
      const { _task, ...rest } = info;
      map[asin] = rest;
    }
    return map;
  }

  async function reuseMap(client, wanted) {
    const need = [...new Set((wanted || []).map((a) => String(a).toUpperCase()).filter(Boolean))];
    if (!need.length) return {};
    let query = client.from('voc_tasks')
      .select('id,asins,status,reviews_per_asin,review_scope,report_path,duplicate_of,collected_count')
      .eq('status', '完成')
      .not('report_path', 'is', null)
      .order('created_at', { ascending: false })
      .limit(200);
    const { data, error } = await query;
    if (error) throw error;
    return reuseFromTasks(data || [], need);
  }

  async function submitVoc(client, asins, keyword) {
    const id = crypto.randomUUID();
    const payloadAsins = asins.join('+');
    const name = '产品升级·' + keyword;
    const { data, error } = await client.rpc('voc_submit_task', {
      p_id: id, p_asins: payloadAsins, p_count: 100, p_scope: 'include_variants', p_name: name,
    });
    if (error) throw error;
    let task = data;
    if (task && typeof task === 'object' && isRecoverableFailedTask(task)) {
      const rec = await client.rpc('voc_manage_task', { p_id: task.id, p_action: 'recover' });
      if (rec.error) throw rec.error;
      task = rec.data;
    }
    return task;
  }

  async function fetchTask(client, id) {
    const { data, error } = await client.from('voc_tasks').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return data;
  }

  async function fetchReportVersions(client, taskId) {
    const { data, error } = await client.from('voc_report_versions').select('*').eq('task_id', taskId).order('generated_at', { ascending: false });
    if (error) throw error;
    return data || [];
  }

  async function downloadReport(client, bucket, reportPath) {
    const { data, error } = await client.storage.from(bucket).download(reportPath);
    if (error) throw error;
    return data.text();
  }

  async function saveRun(client, row) {
    const { data, error } = await client.from(TABLES.runs).insert(row).select('id').single();
    if (error) throw error;
    return data;
  }

  async function updateRun(client, id, patch) {
    const { error } = await client.from(TABLES.runs).update(patch).eq('id', id);
    if (error) throw error;
  }

  async function replacePoints(client, runId, userId, points) {
    const { error: delErr } = await client.from(TABLES.points).delete().eq('run_id', runId).eq('is_user_added', false);
    if (delErr) throw delErr;
    if (!points.length) return;
    const rows = points.map((p, i) => ({
      id: p.id && String(p.id).match(/^[0-9a-f-]{36}$/i) ? p.id : undefined,
      run_id: runId, user_id: userId, source: p.source, need_type: p.needType, urgency: p.urgency, ease: p.ease,
      title: p.title, basis: p.basis || '', quotes: p.quotes || [], evidence: p.evidence || {},
      sort_rank: i + 1, is_user_added: !!p.is_user_added,
    }));
    const { data, error } = await client.from(TABLES.points).insert(rows).select();
    if (error) throw error;
    return data;
  }

  async function insertPoint(client, row) {
    const { data, error } = await client.from(TABLES.points).insert(row).select().single();
    if (error) throw error;
    return data;
  }

  async function replacePlans(client, runId, userId, plans) {
    const { error: delErr } = await client.from(TABLES.plans).delete().eq('run_id', runId).eq('is_user_added', false);
    if (delErr) throw delErr;
    if (!plans.length) return;
    const rows = plans.map((p) => ({
      run_id: runId, user_id: userId, cost_tier: p.costTier, cost_order: p.costOrder,
      title: p.title, note: p.note || '', changes: p.changes || [], solves: p.solves || [], is_user_added: false,
    }));
    const { error } = await client.from(TABLES.plans).insert(rows);
    if (error) throw error;
  }

  async function insertPlan(client, row) {
    const { data, error } = await client.from(TABLES.plans).insert(row).select().single();
    if (error) throw error;
    return data;
  }

  async function loadRun(client, id) {
    const run = await client.from(TABLES.runs).select('*').eq('id', id).maybeSingle();
    if (run.error) throw run.error;
    if (!run.data) return null;
    const points = await client.from(TABLES.points).select('*').eq('run_id', id).order('sort_rank', { ascending: true });
    const plans = await client.from(TABLES.plans).select('*').eq('run_id', id).order('cost_order', { ascending: true });
    if (points.error) throw points.error;
    if (plans.error) throw plans.error;
    return { run: run.data, points: points.data || [], plans: plans.data || [] };
  }

  const TYPE_LABEL = { feature_add: '新增功能', improve: '改进现有' };
  const SOURCE_LABEL = { voc: '来自 VOC', ai: 'AI 潜在需求', mine: '我的观察' };

  function mapPoint(row) {
    if (!row) return null;
    const source = row.source || 'voc';
    const needType = row.need_type || row.needType || 'improve';
    const evidence = row.evidence || {};
    return {
      id: row.id,
      source,
      sourceLabel: row.sourceLabel || SOURCE_LABEL[source] || '来自 VOC',
      needType,
      needTypeLabel: row.needTypeLabel || TYPE_LABEL[needType] || '改进现有',
      urgency: row.urgency,
      ease: row.ease,
      title: row.title,
      basis: row.basis || '',
      quotes: row.quotes || [],
      mentionShare: evidence.mentionShare ?? row.mentionShare,
      negativeShare: evidence.negativeShare ?? row.negativeShare,
      urgencyNote: row.urgencyNote || evidence.urgencyNote,
      is_user_added: !!row.is_user_added,
      evidence,
    };
  }

  function mapPlan(row) {
    if (!row) return null;
    return {
      id: row.id,
      costTier: row.cost_tier || row.costTier,
      costOrder: row.cost_order != null ? row.cost_order : row.costOrder,
      title: row.title,
      note: row.note || '',
      changes: row.changes || [],
      solves: row.solves || [],
      is_user_added: !!row.is_user_added,
    };
  }


  function queryOf(search) {
    const q = String(search || '');
    return new URLSearchParams(q.startsWith('?') ? q.slice(1) : q);
  }

  function planLiveBoot({ search, run } = {}) {
    const q = queryOf(search);
    const runId = q.get('run');
    const fromUrl = {
      keyword: q.get('kw') || q.get('keyword') || '',
      market: q.get('market') || '',
      lane: q.get('lane') || '',
    };
    if (!runId) {
      return {
        loadRun: false,
        skipCatalog: false,
        runId: null,
        view: 'pick',
        catalog: {
          keyword: fromUrl.keyword,
          market: fromUrl.market || 'US',
          lane: fromUrl.lane,
        },
      };
    }
    if (!run) {
      return { loadRun: true, skipCatalog: true, runId, view: null, catalog: null };
    }
    const catalog = {
      keyword: fromUrl.keyword || run.keyword || '',
      market: fromUrl.market || run.market || 'US',
      lane: fromUrl.lane || run.lane_id || '',
    };
    const ids = run.voc_task_ids || [];
    if (run.status === 'done') {
      return { loadRun: true, skipCatalog: true, runId, view: 'results', catalog };
    }
    if (run.status === 'aggregating' || run.status === 'voc') {
      return { loadRun: true, skipCatalog: true, runId, view: 'voc', catalog };
    }
    return { loadRun: true, skipCatalog: false, runId, view: 'pick', catalog };
  }

  function restorableSearch({ live, runId, view, keyword, market, lane, currentSearch } = {}) {
    const next = queryOf(currentSearch);
    if (live) {
      next.set('live', '1');
      next.delete('demo');
    }
    if (runId) next.set('run', String(runId));
    else next.delete('run');
    if (view) next.set('view', view);
    if (keyword) next.set('kw', keyword);
    if (market) next.set('market', market);
    if (lane) next.set('lane', lane);
    return next.toString();
  }

  function splitRunRecords(packed) {
    const points = ((packed && packed.points) || []).map(mapPoint).filter(Boolean);
    const plans = ((packed && packed.plans) || []).map(mapPlan).filter(Boolean);
    return {
      points: points.filter((p) => !p.is_user_added),
      extraPoints: points.filter((p) => p.is_user_added || p.source === 'mine'),
      plans: plans.filter((p) => !p.is_user_added),
      extraPlans: plans.filter((p) => p.is_user_added),
    };
  }


  const STAGE_PILL = {
    '排队中': '排队中',
    '采集': '抓评论',
    '抓评论': '抓评论',
    '标注': '标注中',
    '标注中': '标注中',
    '归集': '生成报告',
    '生成旅程': '生成报告',
    '生成报告': '生成报告',
    '报告已生成': '完成',
    '完成': '完成',
    '失败': '失败',
  };

  function stagePill(task) {
    if (!task) return '排队中';
    if (task.status === '失败') return '失败';
    if (task.status === '完成') return '完成';
    const raw = task.execution_phase || task.status || task.stage || '排队中';
    return STAGE_PILL[raw] || raw;
  }

  function targetReviews(task) {
    const asins = asinsOf(task);
    const per = Number(task && task.reviews_per_asin);
    const fromAsins = asins.length && Number.isFinite(per) ? asins.length * per : 0;
    const collected = Number(task && (task.collected_count != null ? task.collected_count : task.collected));
    return fromAsins || (Number.isFinite(collected) ? collected : 0);
  }

  function progressPct(task) {
    const stage = stagePill(task);
    if (stage === '完成' || stage === '失败') return 100;
    if (stage === '排队中') return 8;
    if (stage === '抓评论') {
      const target = targetReviews(task) || 1;
      const c = Number(task && (task.collected_count != null ? task.collected_count : task.collected)) || 0;
      return Math.round(10 + 30 * Math.min(1, Math.max(0, c / target)));
    }
    if (stage === '标注中') {
      const collected = Number(task && (task.collected_count != null ? task.collected_count : task.collected)) || 0;
      const denom = collected || targetReviews(task) || 1;
      const a = Number(task && (task.annotated_count != null ? task.annotated_count : task.annotated)) || 0;
      return Math.round(45 + 35 * Math.min(1, Math.max(0, a / denom)));
    }
    if (stage === '生成报告') return 90;
    return 20;
  }

  function reportPathOf(task, versions) {
    if (task && (task.report_path || task.reportPath)) return task.report_path || task.reportPath;
    const list = versions || [];
    const hit = list.find((v) => v && (v.report_path || v.reportPath));
    return hit ? (hit.report_path || hit.reportPath) : null;
  }

  function asinForReview(task, n) {
    const rows = (task && task.sample_summary && task.sample_summary.perAsin) || [];
    for (const row of rows) {
      const idxs = row.reviewIndices || row.review_indices || [];
      for (const x of idxs) {
        if (Number(x) === Number(n)) return String(row.requestedAsin || row.asin || '').toUpperCase();
      }
    }
    return '';
  }

  function collectFailed(task, selected) {
    const failed = [];
    const seen = new Set();
    function add(asin, reason) {
      const a = String(asin || '').toUpperCase();
      if (!a || seen.has(a)) return;
      seen.add(a);
      failed.push({ asin: a, reason: reason || '失败' });
    }
    const summary = (task && task.sample_summary) || {};
    const listed = [].concat(task && task.failed_asins || [], summary.failed_asins || []);
    for (const f of listed) {
      if (typeof f === 'string') add(f, '该商品评论全部无法标注，已跳过');
      else if (f && (f.asin || f.requestedAsin)) add(f.asin || f.requestedAsin, f.reason);
    }
    const byAsin = (summary.skipped && summary.skipped.byAsin) || {};
    for (const [asin, info] of Object.entries(byAsin)) {
      if (info && Number(info.total) > 0 && Number(info.skipped) >= Number(info.total)) {
        add(asin, '标注全部跳过（' + info.skipped + ' 条）');
      }
    }
    const rows = summary.perAsin || [];
    for (const row of rows) {
      const asin = row.requestedAsin || row.asin;
      const count = Number(row.count);
      if (asin && count === 0) {
        const stop = row.stopReason || row.stop_reason || '未采集到评论';
        add(asin, stop + '（0 条）');
      }
    }
    const reason = task && task.failure_reason;
    if (reason) {
      const m = String(reason).match(/评论\s*(\d+)/);
      if (m) {
        const asin = asinForReview(task, Number(m[1]));
        if (asin) add(asin, reason);
      }
    }
    return failed;
  }

  function taskOutcome(task, opts) {
    opts = opts || {};
    const selected = (opts.selected && opts.selected.length ? opts.selected : asinsOf(task)).map((a) => String(a).toUpperCase()).filter(Boolean);
    const reused = opts.reusedTasks || [];
    const versions = opts.versions || [];
    const failed = collectFailed(task || {}, selected);
    const failedSet = new Set(failed.map((f) => f.asin));
    const reports = [];
    const ok = [];
    const path = reportPathOf(task, versions);
    if (path && task) {
      reports.push({ id: task.id, report_path: path, status: '完成' });
      const mine = new Set(listedAsins(task));
      for (const a of selected) {
        if (!failedSet.has(a) && mine.has(a)) ok.push(a);
      }
    }
    const seenReport = new Set(reports.map((r) => String(r.id || '') + '|' + r.report_path));
    for (const t of reused) {
      const p = t && (t.report_path || t.reportPath);
      if (!p) continue;
      const key = String(t.id || '') + '|' + p;
      if (!seenReport.has(key)) {
        seenReport.add(key);
        reports.push({ id: t.id, report_path: p, status: '完成' });
      }
      for (const a of asinsOf(t)) {
        if (selected.includes(a) && !failedSet.has(a) && !ok.includes(a)) ok.push(a);
      }
    }
    const status = task && task.status;
    const inFlight = !!(status && status !== '完成' && status !== '失败');
    if (!inFlight) {
      for (const a of selected) {
        if (!ok.includes(a) && !failedSet.has(a)) {
          failed.push({ asin: a, reason: '任务未完成，没有可用报告' });
          failedSet.add(a);
        }
      }
    }
    const aggregate = reports.length > 0 && ok.length > 0;
    const terminal = !inFlight && !aggregate;
    const skippedCount = Number((task && task.sample_summary && task.sample_summary.skipped && task.sample_summary.skipped.count) || 0);
    let notice = '';
    if (aggregate && failed.length) {
      const labeled = /标注/.test((task && task.failure_reason) || '') || failed.some((f) => /标注/.test(f.reason || ''));
      notice = failed.length + ' 个商品' + (labeled ? '标注失败' : '失败') + '已跳过，用其余 ' + ok.length + ' 个汇总';
    }
    if (aggregate && skippedCount) {
      notice = (notice ? notice + '。' : '') + '标注跳过 ' + skippedCount + ' 条评论，报告已按其余评论生成';
    }
    return {
      stage: stagePill(task),
      terminal,
      aggregate,
      inFlight: !!inFlight,
      reports,
      okAsins: ok,
      failed,
      skippedCount,
      notice,
    };
  }

  function runSnapshot(lane, products, asins) {
    lane = lane || {};
    const want = (asins && asins.length ? asins : (products || []).map((p) => p.asin)).map((a) => String(a).toUpperCase());
    const byAsin = {};
    for (const p of products || []) byAsin[String(p.asin).toUpperCase()] = p;
    return {
      lane: {
        id: lane.id || '',
        keyword: lane.keyword || '',
        translation: lane.translation || '',
        weeklySearchVolume: lane.weeklySearchVolume != null ? lane.weeklySearchVolume : null,
        dataPeriod: lane.dataPeriod || '',
        market: lane.market || 'US',
        tags: (lane.tags || []).map((t) => (typeof t === 'string' ? { label: t } : { label: (t && t.label) || '' })),
      },
      products: want.map((asin) => {
        const p = byAsin[asin] || { asin };
        return {
          asin,
          title: p.title || '',
          imageUrl: p.imageUrl || p.img || '',
          price: p.price != null ? p.price : null,
          ratingCount: p.ratingCount != null ? p.ratingCount : null,
          starRating: p.starRating != null ? p.starRating : null,
          firstAvailableDate: p.firstAvailableDate || null,
          fromLane: !!p.fromLane,
          manual: !!p.manual,
        };
      }),
    };
  }

  function fromSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return null;
    const lane = snap.lane || {};
    const products = Array.isArray(snap.products) ? snap.products : [];
    return {
      lane: {
        id: lane.id || '',
        keyword: lane.keyword || '',
        translation: lane.translation || '',
        weeklySearchVolume: lane.weeklySearchVolume != null ? lane.weeklySearchVolume : null,
        dataPeriod: lane.dataPeriod || '',
        market: lane.market || 'US',
        tags: Array.isArray(lane.tags) ? lane.tags.map((t) => (typeof t === 'string' ? { label: t } : { label: (t && t.label) || '' })) : [],
      },
      products: products.map((p) => ({
        asin: String((p && p.asin) || '').toUpperCase(),
        title: (p && p.title) || '',
        imageUrl: (p && (p.imageUrl || p.img)) || '',
        price: p && p.price != null ? p.price : null,
        ratingCount: p && p.ratingCount != null ? p.ratingCount : null,
        starRating: p && p.starRating != null ? p.starRating : null,
        firstAvailableDate: (p && p.firstAvailableDate) || null,
        fromLane: !!(p && p.fromLane),
        manual: !!(p && p.manual),
        reused: false,
      })).filter((p) => p.asin),
    };
  }

  root.ProductUpgradeLive = {
    apiBase, request, catalogPath, extractSummaries, asinsOf, isReusableTask, isRecoverableFailedTask, relabelFromTasks, relabelCostEstimate, listRecoverableFailedTasks, findRelabelTask, reuseFromTasks, reuseMap,
    submitVoc, fetchTask, fetchReportVersions, downloadReport, saveRun, updateRun, replacePoints, insertPoint, replacePlans, insertPlan, loadRun,
    mapPoint, mapPlan, planLiveBoot, restorableSearch, splitRunRecords,
    stagePill, progressPct, taskOutcome, runSnapshot, fromSnapshot,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);

if (typeof module === 'object' && module.exports) {
  module.exports = globalThis.ProductUpgradeLive;
}
