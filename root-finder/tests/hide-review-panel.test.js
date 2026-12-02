// node root-finder/tests/hide-review-panel.test.js
// 结果页去掉「待人工」整块（Hongyan t533u）：不要标题、列表、计数或入口，不要折叠空壳。
// 不改入选判定；后端接口保留。纯本地，不联网。
const fs=require('fs'),path=require('path'),dir=path.join(__dirname,'..');
const root=path.join(dir,'..');
const h=fs.readFileSync(path.join(dir,'index.html'),'utf8');
const q=fs.readFileSync(path.join(dir,'quality.js'),'utf8');
const a=fs.readFileSync(path.join(dir,'app.js'),'utf8');
let fails=0;const ok=(n,cond,info='')=>{console.log((cond?'ok ':'FAIL ')+n,cond?'':info);if(!cond)fails++;};

ok('index has no qualityPending markup', !/id="qualityPending"/.test(h)&&!/id="qualityPendingTitle"/.test(h)&&!/id="qualityPendingList"/.test(h));
ok('index has no 待人工 · N 标题或「不计入入选结果」', !/待人工 ·/.test(h)&&!/不计入入选结果/.test(h));
ok('index has no 人工确认入库 button or empty details shell for 待人工', !/人工确认入库/.test(h)&&!/<details[^>]*qualityPending/.test(h));
ok('reviewExcluded panel is kept', /id="reviewExcluded"/.test(h)&&/id="reviewExcludedList"/.test(h));
ok('quality.js does not fill a 待人工 list', !/待人工 · \$\{rows\.length\}/.test(q)&&!/qualityPendingTitle/.test(q)&&!/qualityPendingList/.test(q));
ok('quality.js still updates 排除规则 panel only', /function renderQualityPending\(/.test(q)&&/reviewExcludedTitle/.test(q)&&/排除规则 ·/.test(q));
ok('入选判定 unchanged: rowPass still requires no manualReview', /function rowPass\(row\)\{const m=rowMatch\(row\);return sureReason\(m\)&&!m\.manualReview\.length(?:&&!row\.signalRepeatExcluded&&!m\.signalSeenExcluded)?;\}/.test(a));
ok('筛选口径 says 结果页只展示入选, not 结果分三类：入选 / 待人工', /结果页只展示入选赛道/.test(h)&&!/结果分三类：入选 \/ 待人工 \/ 排除/.test(h));
ok('筛选口径 still notes 待人工判定（结果页不展示）', /待人工判定（结果页不展示）/.test(h));

// 其他页面不要链到结果页待人工块；选品雷达「待人工核查」是另一功能，不在此删。
const pages=['library.html','trend.html','favorites.html'];
for(const f of pages){
  const t=fs.readFileSync(path.join(dir,f),'utf8');
  ok(f+' does not link to #qualityPending or 待人工结果入口', !/#qualityPending/.test(t)&&!/不计入入选结果/.test(t));
}
ok('trend page still has no 待人工 block', !/待人工/.test(fs.readFileSync(path.join(dir,'trend.html'),'utf8')));

if(fails){console.error(fails+' failing');process.exit(1);}console.log('hide-review-panel ok');
