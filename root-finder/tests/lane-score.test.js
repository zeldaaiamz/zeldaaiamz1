// node root-finder/tests/lane-score.test.js — 2026-11-25 赛道评分草图 score-v0（预览，未上线）：分数由后端算，前端只展示分数+加分原因、按分数排序、低于门槛的直接隐藏（可勾选查看）；接口失败/旧后端 → 不排序不隐藏。
const fs=require('fs'),path=require('path'),D=path.join(__dirname,'..');
const src=fs.readFileSync(path.join(D,'lane-score.js'),'utf8'),lib=fs.readFileSync(path.join(D,'library.js'),'utf8'),app=fs.readFileSync(path.join(D,'app.js'),'utf8'),lh=fs.readFileSync(path.join(D,'library.html'),'utf8'),ih=fs.readFileSync(path.join(D,'index.html'),'utf8'),css=fs.readFileSync(path.join(D,'library.css'),'utf8')+fs.readFileSync(path.join(D,'history.css'),'utf8');
let fails=0;const check=(n,ok,info='')=>{console.log((ok?'ok ':'FAIL ')+n,ok?'':info);if(!ok)fails++;};
const g={};new Function('globalThis','window',src)(g,g);const S=g.LaneScore;
check('LaneScore exported', S&&['valid','key','index','sortRows','split','badge','tip'].every(k=>typeof S[k]==='function'));
const sc=(score,excluded=false,extra={})=>({version:'score-v0',score,excluded,excludeReasons:excluded?['总分 '+score+' 低于门槛 25']:[],reasons:[{signal:'new',points:20,text:'黑马 3 个'},{signal:'open',points:12,text:'评价中位数 59'},{signal:'fit',points:8,text:'纸类'},{signal:'fit',points:-6,text:'5 个标题是带电品'}],signals:{roi:1.4,trend:null},parts:{new:20,open:12,roi:0,fit:2,trend:0},...extra});
check('valid: number score only', S.valid(sc(10))&&!S.valid(null)&&!S.valid({score:'x'})&&!S.valid({score:NaN})&&!S.valid(undefined));
check('key: record + keyword (trim, case-insensitive)', S.key('R1',' Sticky Notes ')===S.key('R1','sticky notes')&&S.key('R1','a')!==S.key('R2','a'));
const m=S.index([{recordId:'R1',keyword:'A b',score:sc(50)},{recordId:'R1',keyword:'bad',score:null},{recordId:'R2',keyword:'x',score:sc(10,true)}]);
check('index: skips null scores', m.size===2&&m.get(S.key('R1','a b')).score===50&&!m.has(S.key('R1','bad')));
const rows=[{k:'a',s:sc(30)},{k:'b',s:null},{k:'c',s:sc(70)},{k:'d',s:sc(30)},{k:'e',s:sc(10,true)}];
const sorted=S.sortRows(rows,r=>r.s).map(r=>r.k).join('');
check('sort: high → low, stable on ties, no score last', sorted==='cadeb',sorted);
check('sort does not mutate input', rows.map(r=>r.k).join('')==='abcde');
const sp=S.split(rows,r=>r.s);
check('split: excluded hidden, unscored kept (fail-open)', sp.shown.map(r=>r.k).join('')==='abcd'&&sp.excluded.map(r=>r.k).join('')==='e');
const b=S.badge(sc(62)),bl=S.badge(sc(12,true)),bb=S.badge(sc(62),'badge');
check('badge: 值得关注 N 分 + top-3 positive reasons inline', /值得关注 62 分/.test(b)&&/黑马 3 个 · 评价中位数 59 · 纸类/.test(b)&&!/带电品<\/span>/.test(b.split('score-why')[1]||''),b);
check('badge: high score class', /tag-score-high/.test(b));
check('badge: excluded shows 评分排除 + low class', /评分排除 12 分/.test(bl)&&/tag-score-low/.test(bl),bl);
check('badge: custom base class for results page', /class="badge tag-score-high"/.test(bb),bb);
check('badge: empty for no score', S.badge(null)===''&&S.badge(undefined)==='');
const t=S.tip(sc(12,true));
check('tooltip lists every reason with sign, exclude reason, ROI is coarse-only, trend not available', /\+20 黑马 3 个/.test(t)&&/-6 5 个标题是带电品/.test(t)&&/低于门槛 25/.test(t)&&/ROI/.test(t)&&/只粗筛/.test(t)&&/趋势/.test(t)&&/暂无/.test(t),t);
check('badge escapes text', !/<script>/.test(S.badge({score:5,excluded:false,reasons:[{points:5,text:'<script>'}]})));
// 赛道库
check('library.html loads lane-score.js before library.js and has score sort select', /lane-score\.js\?v=score-v0-1[^]*library\.js\?v=score-v0-1/.test(lh)&&/<select id="scoreSort"/.test(lh)&&/按评分（高→低）/.test(lh));
check('library card renders score badge', /LaneScore\.badge\(x\.score\)/.test(lib));
check('library filteredItems sorts by score when chosen', /scoreSort/.test(lib)&&/LaneScore\.sortRows\(/.test(lib));
check('library score select re-renders', /\$\('#scoreSort'\)\.onchange=/.test(lib));
// 结果页
check('index.html loads lane-score.js before app.js; version bumped', /lane-score\.js\?v=score-v0-1[^]*app\.js\?v=score-v0-1/.test(ih));
check('index.html has show-excluded toggle', /id="scoreShowExcluded"/.test(ih)&&/id="scoreExcludedNote"/.test(ih));
check('app fetches /api/lane-scores (fail-open: empty map on error)', /api\('\/api\/lane-scores'\)/.test(app)&&/laneScores=new Map\(\)/.test(app));
check('app: visible list and bulk-select list use the same score view', /function scoreView\(/.test(app)&&/scoreView\(passed\.filter/.test(app)&&/return scoreView\(pendingLanes\(\)\.filter/.test(app));
check('app: result card shows score badge', /LaneScore\.badge\(rowScore\(row\),'badge'\)/.test(app));
check('css has score tag styles', /\.tag-score-high/.test(css)&&/\.score-why/.test(css));
process.exit(fails?1:0);
