/* E2E-only mock Supabase client. Never talks to a real project. Token is fake. */
(function () {
  window.__PU_POLL_MS = 350;
  const TOKEN = 'mock-access-token-e2e-not-real';
  const USER_ID = '11111111-1111-4111-8111-111111111111';
  const REUSE_TASK_ID = 'd193603b-reuse-0001';
  const MIXED_TASK_ID = 'task-mixed-e2e-0001';

  function loadDB() {
    try {
      return JSON.parse(localStorage.getItem('__PU_E2E_DB') || 'null') || seed();
    } catch (_) {
      return seed();
    }
  }
  function saveDB(db) {
    localStorage.setItem('__PU_E2E_DB', JSON.stringify(db));
  }
  function seed() {
    const db = {
      runs: {},
      points: {},
      plans: {},
      vocPoll: 0,
      rpcCalls: [],
      reuseTasks: [{
        id: REUSE_TASK_ID,
        asins: 'B0H1C51SR2',
        status: '完成',
        reviews_per_asin: 100,
        review_scope: 'include_variants',
        report_path: 'reports/d193603b-reuse-0001.html',
        collected_count: 30,
        duplicate_of: null,
      }],
      mixedTask: {
        id: MIXED_TASK_ID,
        asins: 'B0FRESH01AA+B0FAIL0001',
        status: '排队中',
        execution_phase: '排队中',
        collected_count: 0,
        annotated_count: 0,
        report_path: null,
        failed_asins: [],
      },
    };
    saveDB(db);
    return db;
  }

  function mixedSnapshot(db) {
    const n = db.vocPoll || 0;
    const t = Object.assign({}, db.mixedTask);
    if (n <= 0) {
      t.status = '排队中'; t.execution_phase = '排队中'; t.collected_count = 0; t.annotated_count = 0;
    } else if (n === 1) {
      t.status = '抓评论'; t.execution_phase = '采集'; t.collected_count = 20; t.annotated_count = 0;
    } else if (n === 2) {
      t.status = '标注中'; t.execution_phase = '标注'; t.collected_count = 80; t.annotated_count = 40;
    } else if (n === 3) {
      t.status = '生成报告'; t.execution_phase = '归集'; t.collected_count = 100; t.annotated_count = 90;
    } else {
      t.status = '完成';
      t.execution_phase = '完成';
      t.collected_count = 100;
      t.annotated_count = 100;
      t.report_path = 'reports/task-mixed-e2e-0001.html';
      t.failed_asins = [{ asin: 'B0FAIL0001', reason: '评论库未收录' }];
    }
    return t;
  }

  function uuid(prefix) {
    return (prefix || 'id') + '-' + Math.random().toString(16).slice(2) + Date.now().toString(16);
  }

  function from(table) {
    const state = { table: table, action: 'select', payload: null, filters: {}, single: false };
    const api = {
      select() { return api; },
      insert(row) { state.action = 'insert'; state.payload = row; return api; },
      update(row) { state.action = 'update'; state.payload = row; return api; },
      delete() { state.action = 'delete'; return api; },
      eq(k, v) { state.filters[k] = v; return api; },
      not() { return api; },
      order() { return api; },
      limit() { return api; },
      maybeSingle() { state.single = true; return Promise.resolve(run()); },
      single() { state.single = true; return Promise.resolve(run()); },
      then(res, rej) { return Promise.resolve(run()).then(res, rej); },
    };
    function run() {
      const db = loadDB();
      try {
        if (table === 'voc_tasks') {
          if (state.filters.id) {
            let row = null;
            if (db.tasks && db.tasks[state.filters.id]) {
              row = db.tasks[state.filters.id];
            } else if (state.filters.id === MIXED_TASK_ID || state.filters.id === (db.mixedTask && db.mixedTask.id)) {
              row = mixedSnapshot(db);
              db.vocPoll = (db.vocPoll || 0) + 1;
              saveDB(db);
            } else {
              row = (db.reuseTasks || []).find((t) => t.id === state.filters.id) || null;
            }
            return { data: row, error: null };
          }
          return { data: db.reuseTasks || [], error: null };
        }
        if (table === 'product_upgrade_runs') {
          if (state.action === 'insert') {
            const row = Object.assign({}, state.payload);
            row.id = row.id || uuid('run');
            db.runs[row.id] = row;
            saveDB(db);
            return { data: state.single ? { id: row.id } : [row], error: null };
          }
          if (state.action === 'update') {
            const id = state.filters.id;
            if (id && db.runs[id]) Object.assign(db.runs[id], state.payload);
            saveDB(db);
            return { data: db.runs[id] || null, error: null };
          }
          const id = state.filters.id;
          return { data: id ? (db.runs[id] || null) : Object.values(db.runs), error: null };
        }
        if (table === 'product_upgrade_points') {
          const runId = state.filters.run_id;
          db.points[runId] = db.points[runId] || [];
          if (state.action === 'delete') {
            const onlyGenerated = state.filters.is_user_added === false;
            db.points[runId] = db.points[runId].filter((p) => onlyGenerated ? p.is_user_added : false);
            saveDB(db);
            return { data: [], error: null };
          }
          if (state.action === 'insert') {
            const rows = Array.isArray(state.payload) ? state.payload : [state.payload];
            const saved = rows.map((r) => Object.assign({ id: r.id || uuid('pt') }, r));
            db.points[runId || saved[0].run_id] = (db.points[runId || saved[0].run_id] || []).concat(saved);
            saveDB(db);
            return { data: state.single ? saved[0] : saved, error: null };
          }
          return { data: db.points[runId] || [], error: null };
        }
        if (table === 'product_upgrade_plans') {
          const runId = state.filters.run_id;
          db.plans[runId] = db.plans[runId] || [];
          if (state.action === 'delete') {
            const onlyGenerated = state.filters.is_user_added === false;
            db.plans[runId] = db.plans[runId].filter((p) => onlyGenerated ? p.is_user_added : false);
            saveDB(db);
            return { data: [], error: null };
          }
          if (state.action === 'insert') {
            const rows = Array.isArray(state.payload) ? state.payload : [state.payload];
            const saved = rows.map((r) => Object.assign({ id: r.id || uuid('pl') }, r));
            db.plans[runId || saved[0].run_id] = (db.plans[runId || saved[0].run_id] || []).concat(saved);
            saveDB(db);
            return { data: state.single ? saved[0] : saved, error: null };
          }
          return { data: db.plans[runId] || [], error: null };
        }
        if (table === 'voc_report_versions') {
          const taskId = state.filters.task_id;
          const rows = db.reportVersions || [];
          const data = taskId ? rows.filter((v) => v.task_id === taskId) : rows;
          return { data: state.single ? (data[0] || null) : data, error: null };
        }
        return { data: state.single ? null : [], error: null };
      } catch (err) {
        return { data: null, error: { message: String(err) } };
      }
    }
    return api;
  }

  const reports = {
    'reports/d193603b-reuse-0001.html': '<html><script id="report-data" type="application/json">{"annotations":[{"未满足需求":["挂钩不稳","玻璃边角锋利"]}],"journey":{"productActions":[]}}</script></html>',
    'reports/task-mixed-e2e-0001.html': '<html><script id="report-data" type="application/json">{"annotations":[{"未满足需求":["挂钩不稳","吸盘掉落"]}],"journey":{"productActions":[]}}</script></html>',
    'reports/task-partial-e2e-0001.html': '<html><script id="report-data" type="application/json">{"annotations":[{"未满足需求":["挂钩不稳","边角锋利"]}],"journey":{"productActions":[]}}</script></html>',
  };

  window.open = function (url) {
    window.__lastOpenUrl = url;
    return { closed: false, close: function () {}, location: { href: url } };
  };

  window.supabase = {
    createClient: function () {
      return {
        auth: {
          getSession: async function () {
            return {
              data: {
                session: {
                  access_token: TOKEN,
                  token_type: 'bearer',
                  user: { id: USER_ID, email: 'e2e-mock@example.invalid' },
                },
              },
              error: null,
            };
          },
        },
        from: from,
        rpc: async function (name, args) {
          const db = loadDB();
          db.rpcCalls = db.rpcCalls || [];
          db.rpcCalls.push({ name: name, args: args });
          saveDB(db);
          if (name === 'voc_submit_task') {
            return { data: { id: MIXED_TASK_ID }, error: null };
          }
          return { data: null, error: { message: 'unexpected rpc ' + name } };
        },
        storage: {
          from: function () {
            return {
              download: async function (path) {
                const html = reports[path];
                if (!html) return { data: null, error: { message: 'missing report ' + path } };
                return { data: { text: async function () { return html; } }, error: null };
              },
            };
          },
        },
      };
    },
  };
})();
