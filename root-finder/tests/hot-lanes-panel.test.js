// node root-finder/tests/hot-lanes-panel.test.js — 赛道流量趋势顶部「两条都满足的赛道」（预览未上线）
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const D = path.join(__dirname, '..');
let fails = 0;
const check = (n, ok, info = '') => { console.log((ok ? 'ok ' : 'FAIL ') + n, ok ? '' : info); if (!ok) fails++; };

const src = fs.readFileSync(path.join(D, 'hot-lanes.js'), 'utf8');
const ctx = { module: { exports: {} }, window: {} };
vm.runInNewContext(src, ctx, { filename: 'hot-lanes.js' });
const HL = ctx.module.exports;
const html = fs.readFileSync(path.join(D, 'trend.html'), 'utf8');
const js = fs.readFileSync(path.join(D, 'trend.js'), 'utf8');

const row = (kw, o = {}) => Object.assign({
  keyword: kw, last4_vs_prev4: 0.469, yoy: 5.53, yoy_mode: 'yoy', no_yoy: false, proxy_12v12: null,
  n180: 6, n180_4w_ago: 5, s180: 0.29, latest_volume: 4313.4,
  new_asins: [
    { asin: 'B0AAAAAAA1', organic_share: 0.01, first_available_day: '2026-10-01', age_days: 58 },
    { asin: 'B0AAAAAAA2', organic_share: 0.09, first_available_day: '2026-09-01', age_days: 88 },
  ],
}, o);
const data = {
  current_week_start: '2026-11-22', older_week_start: '2026-10-25', monitored: 73, listed_count: 2,
  stages: { monitored: 73, history_ok: 73, volume_pass: 21, listed: 2 },
  listed: [row('plantable calendar'), row('pretend notepads for kids', { no_yoy: true, yoy_mode: 'proxy_12v12', yoy: null, proxy_12v12: 0.0773 })],
  exclude_summary: { '近4周均值涨幅不足10%': 40, '同比未上涨': 11, '上架日缺失': 3 },
  last_run: { at: '2026-12-03 13:40:12', used_this_run: 84, current_week_start: '2026-11-22' }, week_spend: 129,
};
const out = HL.renderPanel(data, { 'plantable calendar': '可种植日历' });

check('pct 带正负号', HL.pct(0.469) === '+47%' && HL.pct(-0.05) === '-5.0%' && HL.pct(null) === '—');
check('卡片数 = 上榜数', (out.match(/class="hot-card"/g) || []).length === 2);
check('显示中文名', out.includes('可种植日历'));
check('近4周涨幅与同比', out.includes('+47%') && out.includes('+553%'));
check('无同比的词标「无同比」并显示 12 周对比', out.includes('无同比') && out.includes('+7.7%'));
check('N180 4周前→本周', /5 → <b>6<\/b>/.test(out) && out.includes('新链接数（4周前→本周）'));
check('漏斗计数 73 → 21 → 2', out.includes('监控 73 词 → 搜索量过线 21 → 两条都满足 2'));
check('数据周与对比周', out.includes('数据周 2026-11-22～11-28') && out.includes('2026-10-25'));
check('上次刷新与本周点数', out.includes('上次刷新 2026-12-03 13:40') && out.includes('本周已用 129 点'));
check('新链接按自然份额排序并链到亚马逊', out.indexOf('B0AAAAAAA2') < out.indexOf('B0AAAAAAA1') && out.includes('https://www.amazon.com/dp/B0AAAAAAA2'));
check('排除只给汇总、写明不进待人工', out.includes('其余 54 个直接排除') && out.includes('不进待人工') && !out.includes('待核实'));
check('最新周搜索量取整', out.includes('4,313'));

const xss = HL.renderPanel({ listed: [row('<img src=x onerror=alert(1)>', { new_asins: [{ asin: '"><script>', age_days: 1 }] })], last_run: { at: 'x' } }, {});
check('关键词与 ASIN 转义', !xss.includes('<img src=x') && !xss.includes('"><script>') && xss.includes('&lt;img'));
check('非法 ASIN 不生成链接', !/amazon\.com\/dp\/&quot;/.test(xss));

const many = HL.renderPanel({ listed: [row('a', { new_asins: Array.from({ length: 9 }, (_, i) => ({ asin: 'B0AAAAAAB' + i, organic_share: i / 100, age_days: i })) })], last_run: { at: 'x' } }, {});
check('新链接最多 6 个，其余 +N', (many.match(/class="hot-asin"/g) || []).length === 6 && many.includes('+3'));

const stopped = HL.renderPanel({ listed: [], last_run: { at: '2026-12-08 10:01', stopped: 'competition 达到扣点上限' }, stages: { monitored: 80, volume_pass: 30, competition_missing: 4 } }, {});
check('上限提前停止要明说，没查到的按缺数据排除', stopped.includes('上次刷新提前停止：competition 达到扣点上限') && stopped.includes('4 个搜索量过线的词还没查到竞争快照'));
check('正常时不显示警告', !out.includes('hot-warn'));
check('从未跑过：空态说明', HL.renderPanel({ listed: [], last_run: null, stages: { monitored: 73 } }, {}).includes('还没有跑过每周刷新'));
check('跑过但 0 个：明确空态，不编造', HL.renderPanel({ listed: [], last_run: { at: '2026-12-08 10:00' }, exclude_summary: { 'x': 3 } }, {}).includes('这一周没有两条都满足的赛道'));
check('读取失败不影响折线', HL.renderError('读取失败（401）').includes('下面的搜索量折线不受影响'));
check('listedSet 归一化大小写与空格', HL.listedSet({ listed: [{ keyword: ' Plantable  Calendar ' }] }).has('plantable calendar'));

check('trend.html 有面板、筛选开关并先加载 hot-lanes.js', html.includes('id="hotLanes"') && /<button[^>]*id="hotOnly"[^>]*aria-pressed/.test(html) && !/checkbox/.test(html) && html.indexOf('hot-lanes.js') < html.indexOf('trend.js?v='));
check('trend.js 只读 /api/hot-lanes，带登录 token，不含 SIF 密钥', js.includes('"/api/hot-lanes"') && js.includes('Authorization') && !/SIF_SECRET|secret-key|sif_key/i.test(js + src));
check('hot-lanes 读取失败不会挡住折线（独立 try）', /async function startHot[\s\S]*catch \(e\)[\s\S]*renderError/.test(js));
check('页面与脚本不出现「热门赛道」字样（沿用赛道流量趋势命名）', !html.includes('热门赛道') && !js.includes('热门赛道') && !src.includes('热门赛道'));
check('开关不复用排序按钮的类（排序会重写 .trend-sort-btn 的文字）', /<button[^>]*id="hotOnly"[^>]*>/.test(html) && !/<button[^>]*id="hotOnly"[^>]*trend-sort-btn/.test(html) && !/class="[^"]*trend-sort-btn[^"]*"[^>]*id="hotOnly"/.test(html));
check('缓存版本号已更新', html.includes('trend.js?v=hot-weekly-1') && html.includes('trend.css?v=hot-weekly-1'));

console.log(fails ? `\n${fails} failed` : '\nall passed');
process.exit(fails ? 1 : 0);
