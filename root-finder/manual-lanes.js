// 赛道库「手动添加赛道」的纯逻辑（2026-12-04）：缺数据判断、去查询链接、结果文案。不碰 DOM、不联网，方便单测。
(function(g){
  'use strict';
  const MAX_KEYWORDS=50,KW_MIN=2,KW_MAX=80,FILL_MAX_IDS=200;
  const num=v=>typeof v==='number'&&Number.isFinite(v);
  function missingOf(x){
    if(!x||!x.manualAdd)return [];
    const out=[];
    if(!Array.isArray(x.products)||!x.products.length)out.push('商品数据');
    if(!num(x.weeklySearchVolume))out.push('周搜索量');
    if(!x.translation)out.push('中文翻译');
    return out;
  }
  // 指向「选赛道」页的链接：只预填词根，不自动提交（点数只在用户自己点「加入查询队列」后才会花）。
  function queryHref(keyword){return './?root='+encodeURIComponent(String(keyword||'').trim().slice(0,KW_MAX));}
  function needFill(items){return (items||[]).filter(x=>missingOf(x).length).map(x=>x.id);}
  function countLines(text){return String(text||'').split(/\r\n|\r|\n|\u2028|\u2029/).filter(l=>l.trim()).length;}
  function chunk(ids,n=FILL_MAX_IDS){const out=[];for(let i=0;i<ids.length;i+=n)out.push(ids.slice(i,i+n));return out;}
  const norm=s=>String(s).toLowerCase().split(/\s+/).filter(Boolean).join(' ');
  const q=s=>'「'+s+'」';
  // 汇总一次添加 / 预检的结果。返回 {summary, lines[]}（纯文本，渲染时再转义）。
  function describe(r){
    const lines=[],added=r.added||[],ex=r.existing||[],dup=r.duplicatesInInput||[],bad=r.invalid||[];
    const n=r.dryRun?(r.wouldAdd||0):added.length;
    const parts=[];
    if(r.dryRun)parts.push(`将新增 ${n} 条`);else parts.push(`已添加 ${n} 条`);
    if(ex.length)parts.push(`${ex.length} 条赛道库里已有`);
    if(dup.length)parts.push(`${dup.length} 条输入重复`);
    if(bad.length)parts.push(`${bad.length} 行无法添加`);
    const summary=parts.join(' · ');
    if(!r.dryRun&&added.length){
      const withData=added.filter(a=>!(a.missing||[]).length).length,part=added.filter(a=>(a.missing||[]).length&&(a.missing||[]).length<3).length,none=added.filter(a=>(a.missing||[]).length>=3).length;
      const bits=[];
      if(withData)bits.push(`${withData} 条数据齐全（用了本地已有的查询结果）`);
      if(part)bits.push(`${part} 条只有部分数据`);
      if(none)bits.push(`${none} 条本地还没有数据`);
      lines.push('新增的赛道：'+bits.join('，')+'。缺的数据在卡片上有标记，可以点「去查询」；查完回来会自动补全。');
    }
    if(ex.length)lines.push('赛道库里已经有（没有重复添加，也没有改动）：'+ex.map(e=>q(e.input)+(e.keyword&&norm(e.keyword)!==norm(e.input)?' → 已有'+q(e.keyword):'')+(e.topic?'（'+e.topic+'）':'')).join('、'));
    if(dup.length)lines.push('输入里重复的（只算一次）：'+dup.map(d=>q(d.input)).join('、'));
    for(const b of bad)lines.push(`第 ${b.line} 行${b.input?q(b.input):''}：${b.reason}`);
    return {summary,lines};
  }
  g.ManualLanes={MAX_KEYWORDS,KW_MIN,KW_MAX,FILL_MAX_IDS,missingOf,queryHref,needFill,countLines,chunk,describe};
  if(typeof module!=='undefined')module.exports=g.ManualLanes;
})(typeof window!=='undefined'?window:globalThis);
