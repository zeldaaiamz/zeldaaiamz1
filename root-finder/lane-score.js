// 2026-11-25 赛道「值得关注」评分草图 score-v0（预览，未上线）：分数由后端算（/api/lanes 每条带 score；/api/lane-scores 给结果页待入库赛道），前端只展示分数+加分原因、按分数排序、低于门槛的隐藏。拿不到分数 → 不排序、不隐藏。
(function(g){
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function valid(s){return !!s&&typeof s.score==='number'&&Number.isFinite(s.score);}
function key(recordId,keyword){return JSON.stringify([String(recordId??''),String(keyword??'').trim().toLowerCase()]);}
function index(items){const m=new Map();for(const x of items||[])if(x&&valid(x.score))m.set(key(x.recordId,x.keyword),x.score);return m;}
function sortRows(rows,get){const v=x=>valid(x)?x.score:-Infinity;return rows.map((x,i)=>[get(x),i,x]).sort((p,q)=>(v(q[0])-v(p[0]))||p[1]-q[1]).map(p=>p[2]);}   // 同分保持原顺序；没分的排最后
function split(rows,get){const shown=[],excluded=[];for(const r of rows){const s=get(r);(valid(s)&&s.excluded?excluded:shown).push(r);}return {shown,excluded};}
function tip(s){if(!valid(s))return '';const sig=s.signals||{},L=['值得关注评分（'+(s.version||'')+'）：'+s.score+' 分'];
 for(const r of s.reasons||[])L.push((r.points>0?'+':'')+r.points+' '+r.text);
 if((s.excludeReasons||[]).length)L.push('排除：'+s.excludeReasons.join('；'));
 if(s.incomplete)L.push('数据不全（前10一半以上缺上架日或月购），不按分数排除');
 if(typeof sig.roi==='number')L.push('粗估 ROI '+sig.roi.toFixed(1)+(sig.fba!=null?'，FBA 约 $'+Number(sig.fba).toFixed(2):'')+'（只显示，不加分、不排除）');
 L.push(sig.trend==null?'需求趋势：暂无环比/同比数据，未计分':'需求趋势 '+Math.round(sig.trend*100)+'%');
 return L.join('\n');}
function badge(s,base='tag'){if(!valid(s))return '';const cls=s.excluded?'tag-score-low':s.score>=50?'tag-score-high':'tag-score';const top=(s.reasons||[]).filter(r=>r.points>0).slice(0,3).map(r=>esc(r.text)).join(' · ');
 return `<span class="${base} ${cls}" title="${esc(tip(s))}">${s.excluded?'评分排除':'值得关注'} ${esc(s.score)} 分${s.incomplete?' · 数据不全':''}</span>${top?`<span class="score-why">${top}</span>`:''}`;}
g.LaneScore={valid,key,index,sortRows,split,badge,tip};
})(typeof window!=='undefined'?window:globalThis);
