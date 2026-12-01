// node root-finder/tests/synonym-skip-status.test.js
// 进度条把「同义重复已跳过」算进已处理，文案写清 N。纯本地，不联网。
const fs=require('fs'),path=require('path');
const dir=path.join(__dirname,'..');
const app=fs.readFileSync(path.join(dir,'app.js'),'utf8');
const cloud=fs.readFileSync(path.join(dir,'cloud.js'),'utf8');
const points=fs.readFileSync(path.join(dir,'sif-points.js'),'utf8');
let fails=0;
const eq=(a,b,n)=>{const ok=a===b;console.log((ok?'ok ':'FAIL ')+n,ok?'':`got ${JSON.stringify(a)} expected ${JSON.stringify(b)}`);if(!ok)fails++;};
const ok=(n,cond,info='')=>{console.log((cond?'ok ':'FAIL ')+n,cond?'':info);if(!cond)fails++;};

function grab(src,name){
  const i=src.indexOf('function '+name+'(');
  if(i<0) throw Error('missing '+name);
  let d=0;
  for(let k=src.indexOf('{',i);;k++){
    if(src[k]=='{')d++;
    if(src[k]=='}'&&--d==0) return src.slice(i,k+1);
  }
}

// sif-points：与 categoryText 同口径
const g={}; eval(points.replace('window.RootFinderPoints=','g.RootFinderPoints='));
ok('duplicateText exists', typeof g.RootFinderPoints.duplicateText==='function');
eq(g.RootFinderPoints.duplicateText(3),'同义重复已跳过 3','duplicateText 3');
eq(g.RootFinderPoints.duplicateText(0),'','duplicateText 0');
eq(g.RootFinderPoints.duplicateText(),'','duplicateText empty');

// statusText：进度条把同义跳过算进已处理
const els={};
const $=s=>els[s]||(els[s]={textContent:'',max:0,value:0,hidden:false,disabled:false});
const states={complete:'已完成',running:'查询中',paused:'已暂停'};
let busy=false,requestName='',requestStarted=0;
let current={status:'complete',data:{opportunities:[
  {keyword:'travel watercolor set',queried:true},
  {keyword:'travel water color paint set',skippedDuplicate:{keptKeyword:'travel watercolor set'}},
  {keyword:'low vol',skippedTraffic:true},
  {keyword:'heated socks',skippedCategory:{reason:'带电'}},
  {keyword:'pending'},
]}};
eval(grab(app,'isNearDup')+';'+grab(app,'statusText')+'; statusText();');
eq($('#scanStatus').textContent,'已完成 · 已处理 4/5 · 已核价 1 · 流量未达标跳过 1 · 不做的品类跳过 1 · 同义重复已跳过 1','status text includes synonym skip');
eq($('#scanProgress').max,5,'progress max');
eq($('#scanProgress').value,4,'progress value counts synonym skip as processed');

// 本地继续查询 / 空态：同义跳过的词不算「还没核价」
ok('rowDone helper', app.includes('function rowDone(') || /queried\|\|r\.skippedTraffic\|\|r\.skippedCategory\|\|r\.skippedDuplicate/.test(app));
ok('resume treats synonym skip as done', /opportunities\.some\(r=>!r\.queried&&!r\.skippedTraffic&&!r\.skippedCategory&&!r\.skippedDuplicate\)/.test(app) || /opportunities\.some\(r=>!rowDone\(r\)\)/.test(app));
ok('scanAll skips synonym rows', /row\.queried\|\|row\.skippedCategory\|\|row\.skippedDuplicate/.test(app) || /if\(rowDone\(row\)\)continue/.test(app));
ok('empty state not "仍有未核价" when only synonym left', /!r\.queried&&!r\.skippedTraffic&&!r\.skippedCategory&&!r\.skippedDuplicate/.test(app) || /rows\.some\(r=>!rowDone\(r\)\)/.test(app));

// 云端队列卡片（现网实际看到的进度条）
ok('queue card uses duplicateSkipped', /j\.duplicateSkipped/.test(cloud) && /同义重复已跳过/.test(cloud) || /duplicateText\(j\.duplicateSkipped\)/.test(cloud));

process.exit(fails?1:0);
