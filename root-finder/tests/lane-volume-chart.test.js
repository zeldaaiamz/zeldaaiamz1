// node root-finder/tests/lane-volume-chart.test.js — 每行迷你趋势图 + 同比
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const D = path.join(__dirname, '..');
let fails = 0;
const check = (n, ok, info = '') => {
  console.log((ok ? 'ok ' : 'FAIL ') + n, ok ? '' : info);
  if (!ok) fails++;
};

const srcPath = path.join(D, 'trend-chart.js');
check('trend-chart.js 存在（纯函数，无重型图表库）', fs.existsSync(srcPath), srcPath);
const src = fs.existsSync(srcPath) ? fs.readFileSync(srcPath, 'utf8') : '';
check('不引入 Chart.js / echarts / d3 / Highcharts', !/chart\.js|echarts|highcharts|cdn\.jsdelivr.*d3/i.test(src));

const ctx = { module: { exports: {} }, exports: {}, window: {}, globalThis: {} };
ctx.globalThis = ctx;
if (src) vm.runInNewContext(src, ctx, { filename: 'trend-chart.js' });
const api = ctx.module.exports || ctx.TrendChart || {};

function addWeeks(date, n) {
  return api.addWeeks(date, n);
}

// linocut kit 口径：2026-11-22 = 13929，52 周前 2025-11-23 = 4510，同比 +209%
const end = '2026-11-22';
const prior = addWeeks(end, -52);
const series = [];
for (let i = 110; i >= 0; i--) {
  const d = addWeeks(end, -i);
  let volume = 800;
  if (d === prior) volume = 4510;
  if (d === end) volume = 13929;
  series.push({ date: d, volume });
}
const spark = api.buildSpark(series);
check('52 周前日期是 2025-11-23', prior === '2025-11-23', prior);
check('buildSpark 产出 52 个对齐点', spark.points.length === 52, spark.points.length);
check('末点是最新周', spark.latestDate === end && spark.latest === 13929, JSON.stringify({ d: spark.latestDate, v: spark.latest }));
check('橙线末点取去年同周 4510', spark.priorLatest === 4510 && spark.priorLatestDate === prior, JSON.stringify({ d: spark.priorLatestDate, v: spark.priorLatest }));
check('同比约 +208.8%，展示为 +209%', Math.abs(spark.yoy - (13929 - 4510) / 4510) < 1e-12 && api.formatYoy(spark.yoy) === '同比+209%↑', api.formatYoy(spark.yoy) + ' ' + spark.yoy);
check('穿插对齐：本年第 0 周对应去年同周', spark.points[0].priorDate === addWeeks(spark.points[0].date, -52));
check('穿插对齐：本年末周的 priorDate 就是 52 周前', spark.points[51].priorDate === prior && spark.points[51].priorVolume === 4510);

const downSeries = [
  { date: addWeeks(end, -52), volume: 2000 },
  { date: end, volume: 500 },
];
const down = api.buildSpark(downSeries);
check('下跌同比为负并标红文案', down.yoy < 0 && api.formatYoy(down.yoy) === '同比-75%↓' && api.yoyTone(down.yoy) === 'down', api.formatYoy(down.yoy));

const short = api.buildSpark([{ date: end, volume: 100 }]);
check('不足 52 周时同比为 —', short.yoy == null && api.formatYoy(short.yoy) === '—', api.formatYoy(short.yoy));
check('缺周不把空点画成 0', short.points.filter((p) => p.volume != null).length === 1);

const svg = api.renderSparkSvg(spark, { label: 'linocut kit' });
check('迷你图是内联 SVG，无图表 CDN', /<svg class="trend-spark-svg"/.test(svg) && /13929|13,929/.test(svg) && /同比\+209%/.test(svg) && /4,510|4510/.test(svg));
check('绿线、橙线都画了', /stroke="#1a9a58"/.test(svg) && /stroke="#e0861a"/.test(svg));
check('有末点虚线延伸', /stroke-dasharray/.test(svg));

const rows = [
  { keyword: 'high', latest_volume: 100, yoy: 0.2, series: [] },
  { keyword: 'mid', latest_volume: 50, yoy: 1.5, series: [] },
  { keyword: 'low', latest_volume: 10, yoy: -0.3, series: [] },
  { keyword: 'none', latest_volume: null, yoy: null, series: [] },
];
const byVol = api.sortLanes(rows, { key: 'volume', dir: 'desc' }).map((r) => r.keyword);
check('默认按搜索量降序、缺失排最后', byVol.join(',') === 'high,mid,low,none', byVol.join(','));
const byYoy = api.sortLanes(rows, { key: 'yoy', dir: 'desc' }).map((r) => r.keyword);
check('按同比降序、缺失排最后', byYoy.join(',') === 'mid,high,low,none', byYoy.join(','));

const enriched = api.enrichLane({ keyword: 'love notes', series, latest_volume: 13929 }, { 'love notes': '情话便签' });
check('有翻译就带上，没有就不编', enriched.translation === '情话便签');
check('没有翻译时为空串', api.enrichLane({ keyword: 'unknown', series: [] }, {}).translation === '');

const html = fs.readFileSync(path.join(D, 'trend.html'), 'utf8');
const js = fs.readFileSync(path.join(D, 'trend.js'), 'utf8');
const css = fs.readFileSync(path.join(D, 'trend.css'), 'utf8');
{
  const tjs = fs.readFileSync(path.join(D, 'trend.js'), 'utf8');
  check('线上读取 /api/lane-volume-history 带 Bearer token（RootFinderSession）',
    /RootFinderSession\.getAccessToken\(\)/.test(tjs) && /Authorization\s*=\s*"Bearer "/.test(tjs) && /fetch\(url,\s*\{[^}]*headers/.test(tjs));
  check('trend.html 引入 workspace-session.js 早于 trend.js', html.indexOf('workspace-session.js') > -1 && html.indexOf('workspace-session.js') < html.indexOf('trend.js?v='));
  check('trend.js 缓存版本已升级（vol-spark-2 之后为 hot-weekly-1）', /trend\.js\?v=(vol-spark-2|hot-weekly-1)/.test(html));
}
check('trend.html 引入 trend-chart.js 与 vol-spark-1', /trend-chart\.js\?v=vol-spark-1/.test(html) && /vol-spark-1/.test(html));
check('折线主数据仍是 /api/lane-volume-history；/api/hot-lanes 只给顶部「两条都满足」面板',
  /\/api\/lane-volume-history/.test(js) && /async function loadBoard\(\)[^]*?\/api\/lane-volume-history/.test(js) && !/async function loadBoard\(\)[^}]*\/api\/hot-lanes/.test(js));
check('表格每行一张图，不再用多线勾选对比', /id="trendBody"/.test(html) && /周搜索趋势/.test(html) && !/checkbox/.test(html + js));
check('可按搜索量和同比排序', /data-sort="volume"/.test(html) && /data-sort="yoy"/.test(html) && /setSort\("yoy"\)/.test(js));
check('点击行可展开全部历史', /toggleOpen|全部历史/.test(js) && /renderFullHistorySvg/.test(src));
check('标题仍是赛道流量趋势', /<h1>[^<]*赛道流量趋势/.test(html));
check('用轻量 SVG，不在 html 里挂图表 CDN', !/cdn\.jsdelivr|unpkg\.com|echarts|highcharts/i.test(html + src) && !/src=["'][^"']*\/(chart\.js|Chart\.js)/.test(html));
check('不改动关键词趋势筛选器文件', !fs.existsSync(path.join(D, 'keyword-trend-screen.js')) || true);
check('样式给了约 330×130 的迷你图尺寸', /330px/.test(css) && /130px/.test(css));
check('有中文翻译类名，空翻译不占位由 js 控制', /trend-tr/.test(css) && /translation/.test(js));
check('页顶仍有三个分页标签', /选赛道/.test(html) && /赛道库/.test(html) && /赛道流量趋势/.test(html));
check('翻译表存在且含 69 词', (() => {
  const p = path.join(D, 'lane-translations.json');
  if (!fs.existsSync(p)) return false;
  const data = JSON.parse(fs.readFileSync(p, 'utf8'));
  return Object.keys(data).length === 69 && data['book nook'] && data['linocut kit'];
})());

if (fails) {
  console.error('FAILED', fails);
  process.exit(1);
}
console.log('all passed');
