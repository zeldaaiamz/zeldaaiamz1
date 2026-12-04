// node root-finder/tests/page-tabs.test.js — 赛道流量趋势 Tab（Hongyan 改名；预览未上线）
const fs = require('fs');
const path = require('path');
const D = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(D, 'index.html'), 'utf8');
const library = fs.readFileSync(path.join(D, 'library.html'), 'utf8');
const trend = fs.readFileSync(path.join(D, 'trend.html'), 'utf8');
const trendJs = fs.readFileSync(path.join(D, 'trend.js'), 'utf8');
const research = fs.readFileSync(path.join(D, 'research.html'), 'utf8');
const tabsCss = fs.readFileSync(path.join(D, 'page-tabs.css'), 'utf8');

let fails = 0;
const check = (n, ok, info = '') => {
  console.log((ok ? 'ok ' : 'FAIL ') + n, ok ? '' : info);
  if (!ok) fails++;
};

const TAB_RE = /class="page-tabs"/;
const NAMES = ['选赛道', '赛道库', '赛道流量趋势', '市场调研'];

function tabLinks(html) {
  const m = html.match(/<nav class="page-tabs"[^>]*>[\s\S]*?<\/nav>/);
  return m ? m[0] : '';
}

for (const [name, html] of [['index', index], ['library', library], ['trend', trend], ['research', research]]) {
  const nav = tabLinks(html);
  check(name + ' has page-tabs nav', TAB_RE.test(html) && nav.length > 0, nav.slice(0, 80));
  for (const label of NAMES) {
    check(name + ' tab label: ' + label, nav.includes(label) && new RegExp('href="(?:\\.\\/|library\\.html|trend\\.html|research\\.html)"[^>]*>\\s*' + label).test(nav) || nav.includes('>' + label + '<') || nav.includes('>' + label + '</a>'), nav);
  }
  check(name + ' does not say 热门赛道', !html.includes('热门赛道') && (name !== 'trend' || !trendJs.includes('热门赛道')));
  check(name + ' links page-tabs.css', /page-tabs\.css/.test(html));
}

check('index current tab is 选赛道', /aria-current="page"[^>]*>\s*选赛道|选赛道[^<]*aria-current="page"/.test(tabLinks(index)) || /<a[^>]*aria-current="page"[^>]*>\s*选赛道/.test(tabLinks(index)));
check('library current tab is 赛道库', /<a[^>]*aria-current="page"[^>]*>\s*赛道库/.test(tabLinks(library)));
check('trend current tab is 赛道流量趋势', /<a[^>]*aria-current="page"[^>]*>\s*赛道流量趋势/.test(tabLinks(trend)));

check('trend page title uses 赛道流量趋势', /<title>[^<]*赛道流量趋势/.test(trend));
check('trend hero heading uses 赛道流量趋势', /<h1>[^<]*赛道流量趋势/.test(trend));
check('index still has search + results + app.js', /id="results"/.test(index) && /id="methodTabs"/.test(index) && /app\.js\?v=(?:dedupe-1|del50-res-1|near-dup-1|signal-seen-1|loadperf-1|manual-1)/.test(index));
check('library still has score sort + library.js', /id="scoreSort"/.test(library) && /library\.js\?v=(?:score-v0-2|product-upgrade-\d+|ideas-\d+|manual-\d+)/.test(library) && /id="topics"/.test(library));
check('index keeps 潜力单品', /favorites\.html/.test(index) && /潜力单品/.test(index));
check('trend.js reads /api/lane-volume-history via ROOT_FINDER_API_BASE', /ROOT_FINDER_API_BASE/.test(trendJs) && /\/api\/lane-volume-history/.test(trendJs));
check('trend page is a per-lane sparkline table', /trendBody|周搜索趋势/.test(trend) && /迷你|同比|52 周/.test(trend + trendJs) && !/checkbox/.test(trend + trendJs));
check('page-tabs.css rows, not column (avoid library nav clash)', /nav\.page-tabs/.test(tabsCss) && /flex-direction:\s*row/.test(tabsCss));
check('no 待人工 on trend page', !trend.includes('待人工'));
check('research current tab is 市场调研', /<a[^>]*aria-current="page"[^>]*>\s*市场调研/.test(tabLinks(research)));
check('research page title uses 市场调研', /<title>[^<]*市场调研/.test(research));
check('all four pages link to research.html', [index, library, trend, research].every(h => /research\.html/.test(tabLinks(h))));


if (fails) {
  console.error('FAILED', fails);
  process.exit(1);
}
console.log('all passed');
