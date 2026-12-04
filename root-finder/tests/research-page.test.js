// node root-finder/tests/research-page.test.js — 市场调研 Tab（预览，夹具，未上线）
const fs = require('fs');
const path = require('path');
const D = path.join(__dirname, '..');
const research = fs.readFileSync(path.join(D, 'research.html'), 'utf8');
const js = fs.readFileSync(path.join(D, 'research.js'), 'utf8');
const css = fs.readFileSync(path.join(D, 'research.css'), 'utf8');

let fails = 0;
const check = (n, ok, info = '') => {
  console.log((ok ? 'ok ' : 'FAIL ') + n, ok ? '' : info);
  if (!ok) fails++;
};

check('title is 市场调研', /<title>[^<]*市场调研/.test(research));
check('h1 is 市场调研', /<h1>[^<]*市场调研/.test(research));
check('current tab is 市场调研', /<a[^>]*aria-current="page"[^>]*>\s*市场调研/.test(research));
check('has all four tabs', ['选赛道','赛道库','赛道流量趋势','市场调研'].every(x => research.includes(x)));
check('search + start button', /id="researchQ"/.test(research) && /id="researchRun"/.test(research) && /开始调研/.test(research));
check('sidebar keywords', /id="researchSide"/.test(research));
const tabs = ['竞品概览','评论分析','需求缺口','产品初稿','调研路径追溯','成本估算'];
check('main tabs present', tabs.every(t => research.includes(t)), tabs.filter(t => !research.includes(t)).join(','));
check('default panel is 竞品概览', /data-panel="overview"[^>]*aria-selected="true"|aria-selected="true"[^>]*data-panel="overview"/.test(research) || /id="tab-overview"[^>]*aria-selected="true"/.test(research));
check('fixture banner hook', /id="researchBanner"/.test(research));
check('notes column / distribution / unmet hooks', /id="compTable"/.test(research) && /id="distribution"/.test(research) && /id="unmetList"/.test(research) && /id="evidencePane"/.test(research));
check('js uses fixture API only', /\/api\/market-research/.test(js) && !/market_get_keyword/.test(js) && !/ProductReviews/.test(js));
check('js labels fixture and zero spend', /夹具/.test(js) && /spend/.test(js));
check('js renders detailed notes and theme leader', /notes_detailed/.test(js) && /distribution/.test(js) && /unmet_demand/.test(js));
check('no 待人工', !research.includes('待人工') && !js.includes('待人工'));
check('local preview skips paid paths', /127\.0\.0\.1|localhost/.test(js) || /ROOT_FINDER_API_BASE/.test(js));
check('css allows wrapping notes', /pre-wrap|pre-line/.test(css) && /white-space:\s*normal/.test(css));


check('estimate hook says opening the page does not spend', /researchEstimate/.test(research) && /打开本页不扣点/.test(research));
check('notes rendered as full-width row, not a sixth header column', /notes-row/.test(js) && /colspan="5"/.test(js) && !/<th>备注（组合拆解）<\/th>/.test(research));
check('run() closes evidence and ignores empty keyword and double submit', /evidencePane/.test(js) && /请先输入或点选/.test(js) && /inFlight/.test(js));
check('run auto-starts without confirm and can poll status', !/confirm:\s*true/.test(js) && /market-research\/estimate/.test(js) && /market-research\/status/.test(js));
check('over-budget shows approval prompt and sends approveOverBudget', /needs_approval/.test(js) && /approveOverBudget:\s*true/.test(js) && /id="researchApprove"/.test(research));
check('reviews tab renders coded analysis with verbatim quotes', /REVIEW_TYPES/.test(js) && /blockquote/.test(js) && /analyzed_reviews/.test(js));
check('cost tab shows RMB and assumptions', /rmb_total/.test(js) && /assumptions/.test(js) && /元/.test(js));
check('appendix and excluded rows rendered', /附表/.test(js) && /因缺数据排除/.test(js));
check('saved report opens without spending', /market-research\/report/.test(js) && /不扣点/.test(js));
check('hero no longer says fixture-only on live page', !/夹具预览 · 不扣点/.test(research) && /5 元/.test(research));
check('table never shows bare 缺 for theme/accessory', !/\|\| "缺";/.test(js) && !/\|\| "无 \/ 缺"/.test(js));
check('js does not auto-run on load', !/loadKeywords\(\)[\s\S]*\/run/.test(js.split('async function run')[0]));

if (fails) { console.error('FAILED', fails); process.exit(1); }
console.log('all passed');
