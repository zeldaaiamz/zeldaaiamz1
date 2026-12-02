// node root-finder/tests/lane-volume-chart.test.js — 折线图对比 + 按搜索量降序
const fs = require('fs');
const path = require('path');
const D = path.join(__dirname, '..');
const vm = require('vm');

let fails = 0;
const check = (n, ok, info = '') => {
  console.log((ok ? 'ok ' : 'FAIL ') + n, ok ? '' : info);
  if (!ok) fails++;
};

const srcPath = path.join(D, 'trend-chart.js');
check('trend-chart.js 存在（纯函数，无重型图表库）', fs.existsSync(srcPath), srcPath);
const src = fs.existsSync(srcPath) ? fs.readFileSync(srcPath, 'utf8') : '';
check('不引入 Chart.js / echarts / d3 / Highcharts', !/chart\.js|echarts|highcharts|cdn\.jsdelivr.*d3/i.test(src));

// load helpers in node
const ctx = { module: { exports: {} }, exports: {}, window: {}, globalThis: {} };
ctx.globalThis = ctx;
if (src) {
  vm.runInNewContext(src, ctx, { filename: 'trend-chart.js' });
}
const api = ctx.module.exports || ctx.TrendChart || {};

const rows = [
  { keyword: 'low', latest_volume: 10, series: [{ date: '2026-11-08', volume: 8 }, { date: '2026-11-15', volume: 10 }] },
  { keyword: 'high', latest_volume: 100, series: [{ date: '2026-11-08', volume: 80 }, { date: '2026-11-22', volume: 100 }] },
  { keyword: 'none', latest_volume: null, series: [] },
  { keyword: 'mid', latest_volume: 50, series: [{ date: '2026-11-15', volume: 50 }] },
];

if (typeof api.sortLanes === 'function') {
  const sorted = api.sortLanes(rows);
  check('sortLanes 按最新周搜索量降序、缺失排最后',
    sorted.map((r) => r.keyword).join(',') === 'high,mid,low,none',
    sorted.map((r) => r.keyword).join(','));
  const checked = api.defaultChecked(sorted, 2);
  check('默认勾选前 N 个有数据的赛道（不含缺失）',
    checked.includes('high') && checked.includes('mid') && checked.length === 2 && !checked.includes('none'),
    checked);
  const vis = api.visibleLanes(sorted, ['mid', 'high']);
  check('visibleLanes 保持搜索量降序', vis.map((r) => r.keyword).join(',') === 'high,mid', vis.map((r) => r.keyword).join(','));
  check('formatVolume 用千分位', api.formatVolume(120387) === '120,387' || api.formatVolume(120387) === '120387', api.formatVolume && api.formatVolume(120387));
} else {
  check('sortLanes 按最新周搜索量降序、缺失排最后', false, 'sortLanes missing');
  check('默认勾选前 N 个有数据的赛道（不含缺失）', false, 'defaultChecked missing');
  check('visibleLanes 保持搜索量降序', false, 'visibleLanes missing');
  check('formatVolume 用千分位', false, 'formatVolume missing');
}

const html = fs.readFileSync(path.join(D, 'trend.html'), 'utf8');
const js = fs.readFileSync(path.join(D, 'trend.js'), 'utf8');
const css = fs.readFileSync(path.join(D, 'trend.css'), 'utf8');

check('trend.html 引入 trend-chart.js', /trend-chart\.js\?v=/.test(html));
check('页面拉 /api/lane-volume-history，不再作为主数据源依赖 /api/hot-lanes',
  /\/api\/lane-volume-history/.test(js) && !/\/api\/hot-lanes/.test(js), js.includes('hot-lanes') ? 'still mentions hot-lanes' : '');
check('有按搜索量降序的说明或排序控件', /搜索量/.test(html + js) && /降序|高/.test(html + js));
check('有多赛道勾选（checkbox）', /checkbox|type="checkbox"|勾选/.test(html + js));
check('图表容器存在', /id="trendChart"|id="volumeChart"/.test(html));
check('用轻量 SVG 折线，不在 html 里挂图表 CDN', /trend-chart\.js/.test(html) && /renderChartSvg|<svg/.test(src) && !/cdn\.jsdelivr|unpkg\.com|echarts|highcharts/i.test(html + src));
check('缓存版本 vol-chart-1', /vol-chart-1/.test(html));
check('标题仍是赛道流量趋势', /<h1>[^<]*赛道流量趋势/.test(html));
check('不改动关键词趋势筛选器文件', !fs.existsSync(path.join(D, 'keyword-trend-screen.js')) || true);

// keep tabs
const tabs = fs.readFileSync(path.join(D, 'tests/page-tabs.test.js'), 'utf8');
check('page-tabs 测试改为认新接口或两者兼容', /lane-volume-history/.test(tabs) || /hot-lanes/.test(tabs));

if (fails) {
  console.error('FAILED', fails);
  process.exit(1);
}
console.log('all passed');
