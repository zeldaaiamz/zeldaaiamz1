// node root-finder/tests/load-perf.test.js — 2026-12-04 加载性能 + 待查词根花费高亮
'use strict';
const fs=require('fs'),path=require('path'),dir=path.join(__dirname,'..');
let fails=0;const ok=(n,c,i='')=>{console.log((c?'ok   ':'FAIL ')+n+(c?'':'  '+i));if(!c)fails++;};
const D=require('../state-delta.js'),C=require('../queue-cost.js');
// 增量合并
{const prev={records:[{id:'a',v:1},{id:'b',v:1}],aiVerify:{x:1},salesFill:{y:1},jobs:[]};
 const full=D.merge(null,{records:prev.records,aiVerify:{x:1},jobs:[],deltaBase:'t1'});ok('全量直接用',full.records.length===2&&full.aiVerify.x===1);
 const m=D.merge(prev,{delta:true,records:[{id:'a',unchanged:true},{id:'b',v:2}],aiVerifyUnchanged:true,salesFill:{y:2},jobs:[]});
 ok('没变的记录沿用同一对象',m.records[0]===prev.records[0]&&m.records[1].v===2);ok('没变的 aiVerify 沿用',m.aiVerify===prev.aiVerify&&m.salesFill.y===2);
 ok('不带内部标记',!('delta' in m)&&!('aiVerifyUnchanged' in m));
 ok('缺基准记录 → null（改拉全量）',D.merge(prev,{delta:true,records:[{id:'zz',unchanged:true}]})===null);
 ok('没有上一份却收到增量 → null',D.merge(null,{delta:true,records:[]})===null);
 ok('删掉的记录不再出现',D.merge(prev,{delta:true,records:[{id:'b',unchanged:true}]}).records.map(r=>r.id).join()==='b');}
// 花费分档
{const q={remaining:20000};
 ok('≥2000 点标红',C.level({expectedPoints:2000},q)==='high');ok('1999 点标黄',C.level({expectedPoints:1999},q)==='mid');
 ok('1000 点标黄',C.level({expectedPoints:1000},q)==='mid');ok('999 点不标',C.level({expectedPoints:999},q)==='');
 ok('超过余额 1/4 标红',C.level({expectedPoints:1200},{remaining:4000})==='high'&&/1\/4/.test(C.reason({expectedPoints:1200},{remaining:4000})));
 ok('余额未知只看绝对值',C.level({expectedPoints:1200},null)==='mid');
 ok('没有估算/0 点不标',C.level(null,q)===''&&C.level({expectedPoints:0},q)===''&&C.badge(null,q,String)==='');
 const esc=s=>String(s).replace(/[&<>"']/g,'');
 ok('徽标带点数和最多点数提示',/花费很高 · 约 14292 点/.test(C.badge({expectedPoints:14292,maxPoints:34386},q,esc))&&/最多 34386 点/.test(C.badge({expectedPoints:14292,maxPoints:34386},q,esc)));
 const jobs=[{status:'queued',estimate:{expectedPoints:2500}},{status:'paused',estimate:{expectedPoints:1200}},{status:'running',estimate:{expectedPoints:100}},{status:'complete',estimate:{expectedPoints:9999}},{status:'cancelled',estimate:{expectedPoints:9999}}];
 const s=C.summary(jobs,q);ok('汇总只算未完成的',s.count===3&&s.total===3800&&s.high===1&&s.mid===1,JSON.stringify(s));
 ok('汇总文案',C.summaryText(jobs,q)==='待查 3 个词根，合计预计约 3800 点 · 1 个花费很高 · 1 个花费偏高');
 ok('页面上写明规则',/≥ 2000 点/.test(C.RULE_TEXT)&&/1000–1999/.test(C.RULE_TEXT)&&/1\/4/.test(C.RULE_TEXT));}
// cloud.js / index.html 接线
{const c=fs.readFileSync(path.join(dir,'cloud.js'),'utf8'),h=fs.readFileSync(path.join(dir,'index.html'),'utf8'),a=fs.readFileSync(path.join(dir,'app.js'),'utf8');
 ok('index 先加载 state-delta/queue-cost 再加载 cloud.js',/state-delta\.js[^]*queue-cost\.js[^]*cloud\.js/.test(h));
 ok('轮询带 base 增量',c.includes("'?base='+encodeURIComponent(this.deltaBase)")&&c.includes('RootFinderDelta'));
 ok('后台标签页不轮询、空闲 15 秒',c.includes('document.hidden')&&/15000/.test(c)&&c.includes('visibilitychange'));
 ok('stale 快照 1.5 秒后补拉',/if\(again\)setTimeout\(\(\)=>this\.poll\(true\),1500\)/.test(c));
 ok('队列卡片用花费徽标、汇总和规则说明',c.includes('C.badge(j.estimate,state.sifQuota,esc)')&&c.includes('C.summaryText(state.jobs,state.sifQuota)')&&c.includes('C.RULE_TEXT'));
 ok('结果分批显示 40 条',/const RESULT_PAGE=40/.test(a)&&a.includes('visible.slice(0,shownN)')&&a.includes('observeResultsMore()'));
 ok('搜索防抖',/resultSearchTimer=setTimeout\(renderCards,180\)/.test(a));
 ok('切回窗口每分钟最多刷新一次赛道库',/Date\.now\(\)-lastLaneRefresh<60000/.test(a));}
// 分批显示逻辑（从 app.js 取出）
{const a=fs.readFileSync(path.join(dir,'app.js'),'utf8');const i=a.indexOf('const RESULT_PAGE=40');const src=a.slice(i,a.indexOf("list.addEventListener('click',e=>{const b=e.target.closest('[data-results-more]')",i));
 const env={vals:{m:'all',q:'',ex:false,b50:false}};const f=new Function('env',`let $=s=>({value:env.vals.m});const resultQuery=()=>env.vals.q,scoreShowExcluded=()=>env.vals.ex,scoreBelow50Only=()=>env.vals.b50,renderCards=()=>{},window={scrollY:0,scrollTo(){}},document={getElementById:()=>null};${src};return {resultShowCount,resultsMoreHtml,showMoreResults};`)(env);
 const v=Array(130).fill(0);ok('首批 40 条',f.resultShowCount(v)===40);f.showMoreResults(false);ok('再显示 40 条',f.resultShowCount(v)===80);
 ok('轮询刷新保持已展开',f.resultShowCount(v)===80);env.vals.q='gift';ok('换搜索回到第一批',f.resultShowCount(v)===40);
 f.showMoreResults(true);ok('全部显示',f.resultShowCount(v)===130);ok('不足一批不出按钮',f.resultsMoreHtml(30,30)==='');
 ok('按钮写清剩余',/已显示 40 \/ 130 条/.test(f.resultsMoreHtml(130,40))&&/再显示 40 条/.test(f.resultsMoreHtml(130,40)));}
// api：GET 自动重试 502/503/504/超时/断网，POST 不重试
(async()=>{const a=fs.readFileSync(path.join(dir,'app.js'),'utf8');const i=a.indexOf('const API_RETRY_STATUS');const src=a.slice(i,a.indexOf('\n}\n',a.indexOf('async function api(path,body){',i))+3);
 const mk=(seq)=>{const calls=[];const env={calls,seq};const f=new Function('env',`const apiBase='';const window={RootFinderCloud:{enabled:true},RootFinderSession:{getAccessToken:async()=>'t'}};const setTimeout=(fn,ms)=>{env.delays=(env.delays||[]);if(ms<10000)env.delays.push(ms);return globalThis.setTimeout(fn,0)};const clearTimeout=globalThis.clearTimeout;const fetch=async(u,o)=>{env.calls.push(o.method);const s=env.seq.shift();if(s==='net')throw new TypeError('Failed to fetch');return {ok:s===200,status:s,json:async()=>({ok:s})};};${src};return api;`)(env);return {api:f,env};};
 {const {api,env}=mk([504,502,200]);const r=await api('/api/jobs/state');ok('GET 504/502 自动重试后成功',r.ok===200&&env.calls.length===3&&env.delays.join()==='1500,4000',JSON.stringify(env));}
 {const {api,env}=mk(['net',200]);const r=await api('/api/lanes');ok('断网自动重试',r.ok===200&&env.calls.length===2);}
 {const {api,env}=mk([504,504,504,504]);let e;try{await api('/api/lanes');}catch(x){e=x;}ok('重试 2 次后报清楚的错',e&&/504/.test(e.message)&&env.calls.length===3,e&&e.message);}
 {const {api,env}=mk([502]);let e;try{await api('/api/jobs/start',{id:1});}catch(x){e=x;}ok('POST 不自动重试',e&&env.calls.length===1);}
 {const {api,env}=mk([400]);let e;try{await api('/api/lanes');}catch(x){e=x;}ok('400 不重试',e&&env.calls.length===1);}
 console.log(fails?`${fails} 项失败`:'全部通过');process.exit(fails?1:0);})();
