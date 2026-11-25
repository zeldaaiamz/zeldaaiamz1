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
    return String(task.asins).split('+').map((s) => s.trim().toUpperCase()).filter(Boolean);
  }

  async function reuseMap(client, wanted) {
    const need = new Set((wanted || []).map((a) => String(a).toUpperCase()));
    const { data, error } = await client.from('voc_tasks').select('id,asins,status,reviews_per_asin,review_scope,report_path,duplicate_of')
      .eq('status', '完成').eq('reviews_per_asin', 100).eq('review_scope', 'include_variants').order('created_at', { ascending: false }).limit(80);
    if (error) throw error;
    const map = {};
    for (const task of data || []) {
      const mainId = task.duplicate_of || task.id;
      for (const asin of asinsOf(task)) {
        if (need.has(asin) && !map[asin]) map[asin] = { taskId: mainId, report_path: task.report_path };
      }
    }
    return map;
  }

  async function submitVoc(client, asins, keyword) {
    const id = crypto.randomUUID();
    const payloadAsins = asins.join('+');
    const name = '产品升级·' + keyword;
    const { data, error } = await client.rpc('voc_submit_task', {
      p_id: id, p_asins: payloadAsins, p_count: 100, p_scope: 'include_variants', p_name: name,
    });
    if (error) throw error;
    return data;
  }

  async function fetchTask(client, id) {
    const { data, error } = await client.from('voc_tasks').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return data;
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

  root.ProductUpgradeLive = {
    apiBase, request, catalogPath, extractSummaries, asinsOf, reuseMap,
    submitVoc, fetchTask, downloadReport, saveRun, updateRun, replacePoints, insertPoint, replacePlans, insertPlan, loadRun,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);

if (typeof module === 'object' && module.exports) {
  module.exports = globalThis.ProductUpgradeLive;
}
