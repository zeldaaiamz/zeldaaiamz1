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
check('notes rendered as full-width row, not a sixth header column', /notes-row/.test(js) && /colspan="7"/.test(js) && !/<th>备注（组合拆解）<\/th>/.test(research));
check('run() closes evidence and ignores empty keyword and double submit', /evidencePane/.test(js) && /请先输入关键词/.test(js) && /if \(submitting\) return/.test(js));
check('run auto-starts without confirm and can poll status', !/confirm:\s*true/.test(js) && /market-research\/estimate/.test(js) && /market-research\/status/.test(js));
check('over-budget shows approval prompt and sends approveOverBudget', /needs_approval/.test(js) && /approveOverBudget:\s*true/.test(js) && /id="researchApprove"/.test(research));
check('reviews tab renders coded analysis with verbatim quotes', /REVIEW_TYPES/.test(js) && /blockquote/.test(js) && /analyzed_reviews/.test(js));
check('cost tab shows RMB and assumptions', /rmb_total/.test(js) && /assumptions/.test(js) && /元/.test(js));
check('appendix and excluded rows rendered', /附表/.test(js) && /因缺数据排除/.test(js));
check('saved report opens without spending', /market-research\/report/.test(js) && /不扣点/.test(js));
check('hero no longer says fixture-only on live page', !/夹具预览 · 不扣点/.test(research) && /5 元/.test(research));
check('table never shows bare 缺 for theme/accessory', !/\|\| "缺";/.test(js) && !/\|\| "无 \/ 缺"/.test(js));
check('js does not auto-run on load', !/loadKeywords\(\)[\s\S]*\/run/.test(js.split('async function run')[0]));

// UI 优化（mr-8）：结论前置、证据折叠、Tab 吸顶带数量、备注折叠、预算条、窄屏不横拖
check('cache bust mr-9', /research\.css\?v=mr-9/.test(research) && /research\.js\?v=mr-9/.test(research));
check('page styles its own shell font and topbar', /PingFang SC/.test(css) && /\.topbar\{/.test(css) && /\.mark\{/.test(css));
check('tabs are sticky', /\.rs-tabs\{[^}]*position:sticky/.test(css));
check('each tab has a count slot filled by js', ['overview','reviews','gaps','draft','trace','cost'].every(n => research.includes(`data-count="${n}"`)) && /function setCount/.test(js));
check('every tab leads with a conclusion card', /id="overviewLead"/.test(research) && (js.match(/lead\("结论"/g) || []).length >= 4 && /结论：还没有被满足/.test(js));
check('evidence folded by default, source buttons stay visible', /evidenceFold/.test(js) && /rs-ev-row/.test(js) && /<details class="rs-fold">/.test(js) && !/<details[^>]*\bopen\b/.test(js));
check('review quotes folded under 原文', /<summary>原文/.test(js));
check('notes rows collapse to one line with per-row and all toggles', /notes-row is-collapsed/.test(js) && /is-collapsed \.rs-notes-body\{white-space:nowrap;overflow:hidden;text-overflow:ellipsis\}/.test(css) && /id="notesToggleAll"/.test(research) && /aria-expanded/.test(js));
check('budget line: estimate vs 5 元 with ok/over chip, no bar', /id="researchBudget"/.test(research) && !/id="researchBudgetFill"/.test(research) && /function renderBudget/.test(js) && /预算内/.test(js) && /超出预算/.test(js) && /预计花费/.test(js));
check('running state shows spinner, elapsed seconds and progress bar', /is-running/.test(js) && /rs-spin/.test(js) && /已用/.test(js) && /is-indeterminate/.test(css));
check('estimate ignores stale responses', /estimateSeq/.test(js));
check('narrow screen: tabs grid, table becomes cards with labels', /@media\(max-width:700px\)[\s\S]*grid-template-columns:repeat\(3/.test(css) && /\.rs-table thead\{display:none\}/.test(css) && /data-label=/.test(js) && /content:attr\(data-label\)/.test(css));
check('table no longer an inner scroll box (sticky header follows page)', !/\.rs-table-wrap\{[^}]*max-height/.test(css) && /top:var\(--rs-tabs-h\)/.test(css));
check('nature tags use dot style and a legend', /\.rs-nature::before/.test(css) && /function legend/.test(js));
check('selectTab no longer nests showApproval', !/function selectTab[^{]*\{\s*function showApproval/.test(js));
check('history.css global th sticky is neutralised on cost tables', /\.rs-roi th,\.rs-roi td\{[^}]*position:static/.test(css));

// mr-9：预估≠进度、任务续接、选品速览、导出、竞品表工具、左栏分组
check('estimate area has no meter bar and says it is a cost estimate', !/rs-meter/.test(research) && /这是花费预估，不是进度/.test(js));
check('jobs persisted in localStorage and resumed on boot', /mr\.jobs\.v1/.test(js) && /function boot/.test(js) && /showJob\(runningNow\(\)\[0\]\[0\]\)/.test(js));
check('server-side runs merged (other device)', /data\.runs/.test(js));
check('lost job (restart) handled, not endless spinner', /status === "lost"/.test(js) && /function lostJob/.test(js) && /调研中断了/.test(js));
check('failed job shows retry and dismiss', /id="jobRetry"/.test(js) && /id="jobDismiss"/.test(js) && /mr\.dismiss\.v1/.test(js));
check('step progress rendered from backend step/steps', /function stepper/.test(js) && /rs-stepper/.test(css) && /j\.steps/.test(js));
check('done while elsewhere -> toast with open action; title flag', /调研完成/.test(js) && /打开报告/.test(js) && /titleFlag/.test(js));
check('polling slows when tab hidden', /document\.hidden \? 10000 : 2000/.test(js));
check('brief: tiles + points + opinion tips with nature labels', /id="researchBrief"/.test(research) && /function renderBrief/.test(js) && /选品速览/.test(js) && /natureBadge\("意见"\)/.test(js));
check('incomplete data warning', /function completeness/.test(js) && /数据不完整/.test(js));
check('export: copy summary, CSV with BOM and formula guard, print all panels', /function copySummary/.test(js) && /\\ufeff/.test(js) && /\[=\+\\-@\]/.test(js) && /is-printing/.test(js) && /@media print/.test(css));
check('table: price + monthly orders columns, amazon link, sort + filter', /col-price/.test(js) && /col-orders/.test(js) && /amazon\.com\/dp\//.test(js) && /rel="noopener noreferrer"/.test(js) && /id="tableSort"/.test(research) && /id="tableQ"/.test(research));
check('sidebar groups: running / needs attention / history with filter', /进行中/.test(js) && /需要处理/.test(js) && /id="sideQ"/.test(js));
check('deep link ?kw= and last viewed', /searchParams\.set\("kw"/.test(js) && /mr\.last\.v1/.test(js));
check('old backend label parsed for today/date', /旧后端只给 label/.test(js));
check('refresh asks before paying again', /window\.confirm\(`重新调研/.test(js));
check('IME composition Enter does not submit', /!e\.isComposing/.test(js));


if (fails) { console.error('FAILED', fails); process.exit(1); }
console.log('all passed');
