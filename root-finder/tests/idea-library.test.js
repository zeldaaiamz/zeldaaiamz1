// node root-finder/tests/idea-library.test.js — 思路参考库：筛选/排序/备注自动保存（纯逻辑）
'use strict';
const L=require('../idea-library.js');let fails=0;const ok=(n,c,i='')=>{console.log((c?'ok   ':'FAIL ')+n+(c?'':'  '+i));if(!c)fails++;};
const E=(id,o={})=>({laneId:id,keyword:'kw '+id,topic:'art',market:'US',note:'',addedAt:'2026-12-0'+(o.d||1)+'T00:00:00Z',noteUpdatedAt:'2026-12-0'+(o.nd||1)+'T00:00:00Z',removed:false,...o});
const byId=new Map([['a',{id:'a',keyword:'paper cup',translation:'纸杯',topic:'party',note:'赛道备注xyz',score:{score:70}}],['b',{id:'b',keyword:'zebra toy',topic:'toys',score:{score:90}}],['c',{id:'c',keyword:'apple',topic:'art',score:null}]]);
const es=[E('a',{d:3,note:'做成套装'}),E('b',{d:1,nd:5}),E('c',{d:2,nd:2}),E('d',{d:4,removed:true,keyword:'gone kw',lane:{id:'d',keyword:'gone kw',translation:'已删赛道',topic:'art',score:null}})];
const ids=r=>r.map(e=>e.laneId).join('');
ok('默认按加入时间新→旧',ids(L.view(es,byId,{}))==='dacb');
ok('加入时间旧→新',ids(L.view(es,byId,{sort:'added_asc'}))==='bcad');
ok('评分高→低，没分的排最后',ids(L.view(es,byId,{sort:'score_desc'}))==='badc',ids(L.view(es,byId,{sort:'score_desc'})));
ok('关键词 A→Z',ids(L.view(es,byId,{sort:'keyword_asc'}))==='dabc',ids(L.view(es,byId,{sort:'keyword_asc'})));
ok('备注最近编辑',ids(L.view(es,byId,{sort:'note_desc'}))[0]==='b');
ok('搜关键词',ids(L.view(es,byId,{q:'ZEBRA'}))==='b');ok('搜中文翻译',ids(L.view(es,byId,{q:'纸杯'}))==='a');
ok('搜思路备注',ids(L.view(es,byId,{q:'套装'}))==='a');ok('搜赛道自己的备注',ids(L.view(es,byId,{q:'xyz'}))==='a');
ok('搜已删赛道的快照翻译',ids(L.view(es,byId,{q:'已删赛道'}))==='d');
ok('搜索用「正在输入、还没存上」的备注',ids(L.view(es,byId,{q:'草稿词',noteOf:e=>e.laneId==='c'?'草稿词':e.note}))==='c');
ok('按主题（活赛道用最新主题）',ids(L.view(es,byId,{topic:'party'}))==='a'&&ids(L.view(es,byId,{topic:'art'}))==='dc');
ok('只看已移除',ids(L.view(es,byId,{only:'removed'}))==='d');ok('只看有备注',ids(L.view(es,byId,{only:'noted'}))==='a');ok('只看没备注',ids(L.view(es,byId,{only:'unnoted'}))==='dcb');
ok('空白备注不算已写',ids(L.view([E('x',{note:'  \n '})],byId,{only:'noted'}))==='');
ok('laneFor：活赛道优先、已删用快照、都没有为 null',L.laneFor(es[0],byId).keyword==='paper cup'&&L.laneFor(es[3],byId).translation==='已删赛道'&&L.laneFor(E('zz'),byId)===null);
ok('不改原数组顺序',ids(es)==='abcd');
ok('汇总文案',L.summary(es)==='4 条 · 已写备注 1 条 · 已从赛道库移除 1 条');
ok('批量加入按 200 条一批',L.chunk(Array.from({length:450},(_,i)=>i)).map(c=>c.length).join()==='200,200,50'&&L.chunk([]).length===0);
// 自动保存
(async()=>{
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const mk=(saveImpl,o={})=>{const log=[],states=[];const sv=L.createSaver({delay:30,retries:[20,40],save:async(id,t)=>{log.push([id,t]);return saveImpl(id,t,log);},onState:(id,s,i)=>states.push(s+(i&&i.error?':'+i.error:'')),...o});return {sv,log,states};};
  {const {sv,log,states}=mk(async()=>({}));sv.input('a','1');sv.input('a','12');sv.input('a','123');ok('连续输入只在停下后保存一次',states.join()==='dirty,dirty,dirty'&&log.length===0);await sleep(80);
   ok('停手后保存最新内容',log.length===1&&log[0][1]==='123'&&states.slice(-1)[0]==='saved'&&sv.state('a')==='saved'&&sv.unsaved().length===0,JSON.stringify([log,states]));}
  {let n=0;const {sv,log}=mk(async()=>{n++;await sleep(40);});sv.input('a','x');await sleep(50);sv.input('a','xy');await sleep(10);sv.input('a','xyz');await sleep(200);
   ok('保存中又改了：不并发，保存完再存最新的',log.map(l=>l[1]).join()==='x,xyz'&&sv.unsaved().length===0,JSON.stringify(log));}
  {let fail=2;const {sv,log,states}=mk(async()=>{if(fail-->0)throw new Error('网络断了');});sv.input('a','hi');await sleep(250);
   ok('失败：显示错误、自动重试、最终保存成功',states.filter(s=>s.startsWith('failed')).length===2&&states.slice(-1)[0]==='saved'&&log.length===3,states.join('|'));}
  {const {sv,states}=mk(async()=>{throw new Error('服务暂时不可用');});sv.input('a','hi');await sleep(300);
   ok('重试用完后停在失败，仍记着没存上的文字',sv.state('a')==='failed'&&sv.unsaved().join()==='a'&&sv.latest('a')==='hi'&&states.filter(s=>s.startsWith('failed')).length===3,states.join('|'));
   let ok2=false;sv.retry('a');await sleep(20);ok('手动重试会再发一次',states.filter(s=>s==='saving').length===4);}
  {const {sv,log}=mk(async()=>{});sv.input('a','q');const st=await sv.flush('a');ok('flush（失焦/关页/移除前）立刻保存',st==='saved'&&log.length===1);
   const again=await sv.flush('a');ok('没有改动时 flush 不重复请求',log.length===1&&again==='saved');}
  {const {sv,log}=mk(async()=>{});sv.baseline('a','服务端的');sv.input('a','服务端的');await sleep(60);ok('改回原样（与已保存相同）不发请求',log.length===0&&sv.state('a')==='saved');}
  {const {sv,log}=mk(async(id,t)=>{if(id==='b')throw new Error('x');},{retries:[]});sv.input('a','1');sv.input('b','2');await sleep(100);ok('多条互不影响',sv.state('a')==='saved'&&sv.state('b')==='failed'&&sv.unsaved().join()==='b');}
  {const {sv,log}=mk(async()=>{});sv.input('a','1');sv.input('b','2');await sv.flushAll();ok('flushAll',log.length===2&&sv.unsaved().length===0);}
  {const {sv,log}=mk(async()=>{});sv.input('a','1');sv.forget('a');await sleep(80);ok('forget 取消待保存（条目已移除时用）',log.length===0);}
  console.log(fails?`${fails} 项失败`:'全部通过');process.exit(fails?1:0);
})();
