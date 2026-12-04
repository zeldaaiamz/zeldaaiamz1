// node root-finder/tests/near-dup-ip-status.test.js — 进度文案：近义重复已跳过 / IP 侵权已排除
const fs=require('fs'),path=require('path');
const dir=path.join(__dirname,'..');
const app=fs.readFileSync(path.join(dir,'app.js'),'utf8');
const cloud=fs.readFileSync(path.join(dir,'cloud.js'),'utf8');
const points=fs.readFileSync(path.join(dir,'sif-points.js'),'utf8');
const index=fs.readFileSync(path.join(dir,'index.html'),'utf8');
let fails=0;
const ok=(n,c)=>{if(!c){fails++;console.log('FAIL',n);}else console.log('ok',n);};

ok('cache bust near-dup-1', /sif-points\.js\?v=near-dup-1/.test(index) && /cloud\.js\?v=(?:near-dup-1|loadperf-1)/.test(index) && /app\.js\?v=(?:near-dup-1|signal-seen-1|loadperf-1|manual-1)/.test(index));
ok('rowDone includes skippedIp', /function rowDone\(r\)\{return !!\([^)]*skippedIp/.test(app));
ok('statusText splits 同义 / 近义 / IP', /同义重复已跳过 \$\{dupSkipped\}/.test(app) && /近义重复已跳过 \$\{nearSkipped\}/.test(app) && /IP 侵权已排除 \$\{ipSkipped\}/.test(app));
ok('isNearDup looks at 近义 reason', /function isNearDup\(r\)\{return String\(\(r\.skippedDuplicate\|\|\{\}\)\.reason\|\|''\)\.startsWith\('近义'\)/.test(app));

ok('points helpers', /nearDuplicateText\(n\)\{return n\?`近义重复已跳过 \$\{n\}`/.test(points) && /ipText\(n\)\{return n\?`IP 侵权已排除 \$\{n\}`/.test(points));
ok('queue card uses nearDuplicateSkipped and ipSkipped',
  (/j\.nearDuplicateSkipped/.test(cloud) && /近义重复已跳过/.test(cloud) || /nearDuplicateText\(j\.nearDuplicateSkipped\)/.test(cloud))
  && (/j\.ipSkipped/.test(cloud) && /IP 侵权已排除/.test(cloud) || /ipText\(j\.ipSkipped\)/.test(cloud)));

// 跑一段 statusText：近义与 IP 都应出现，且不把近义算进「同义」
function grab(src,name){
  const start=src.indexOf('function '+name);
  if(start<0) throw Error('missing '+name);
  let i=src.indexOf('{',start), depth=0;
  for(let j=i;j<src.length;j++){
    if(src[j]==='{')depth++;
    else if(src[j]==='}'){depth--;if(!depth)return src.slice(start,j+1);}
  }
  throw Error('unclosed '+name);
}
const dummy={
  $:{},
  textContent:'',
};
// 最小 eval：抽出 isNearDup + 改写 statusText 依赖
eval(grab(app,'isNearDup'));
const rows=[
  {keyword:'drawing projector',queried:true},
  {keyword:'drawing projector for kids',queried:false,skippedDuplicate:{reason:'近义重复',keptKeyword:'drawing projector'}},
  {keyword:'disney scrapbook supplies',queried:false,skippedIp:{reason:'IP 侵权（disney）'}},
  {keyword:'travel watercolor set',queried:false,skippedDuplicate:{reason:'同义重复',keptKeyword:'travel water color paint set'}},
];
const nearSkipped=rows.filter(r=>!r.queried&&r.skippedDuplicate&&isNearDup(r)).length;
const dupSkipped=rows.filter(r=>!r.queried&&r.skippedDuplicate&&!isNearDup(r)).length;
const ipSkipped=rows.filter(r=>!r.queried&&r.skippedIp).length;
ok('counts split correctly', nearSkipped===1 && dupSkipped===1 && ipSkipped===1);

process.exit(fails?1:0);
