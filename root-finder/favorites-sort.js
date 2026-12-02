'use strict';
(function(root){
  const RANK={paper:0,maybe:1,none:2,unknown:3};
  const LABELS={paper:'纸类',maybe:'可能纸类',none:'其他',unknown:'材质未知'};
  function materialOf(item){
    if(item&&item.material&&item.material.level)return {level:item.material.level,label:item.material.label||LABELS[item.material.level]||LABELS.unknown};
    const title=String((item&&(item.title||(item.product&&item.product.title)))||'').trim();
    if(!title)return {level:'unknown',label:LABELS.unknown};
    return {level:'unknown',label:LABELS.unknown};
  }
  function num(value){return typeof value==='number'&&isFinite(value)?value:null;}
  function date(value){const t=String(value||'').trim();return t||null;}
  function rev(text){return Array.from(String(text||'')).map(c=>String.fromCharCode(255-Math.min(c.charCodeAt(0),255))).join('');}
  function sortItems(items,mode){
    const m=['recent','sales','listed','paper'].includes(mode)?mode:'recent';
    const rows=(items||[]).map(item=>{
      const product=item.product||{};
      return {item,product,material:item.material||materialOf(item)};
    });
    rows.sort((a,b)=>{
      const key=row=>{
        const sales=num(row.product.monthlyPurchases),listed=date(row.product.firstAvailableDate),newer=rev(row.item.updatedAt||'');
        if(m==='sales')return [sales===null?1:0,-(sales||0),newer];
        if(m==='listed')return [listed===null?1:0,rev(listed||''),newer];
        if(m==='paper')return [RANK[row.material.level]??9,sales===null?1:0,-(sales||0),listed===null?1:0,rev(listed||''),newer];
        return [newer];
      };
      const ka=key(a),kb=key(b);
      for(let i=0;i<Math.max(ka.length,kb.length);i++){if(ka[i]<kb[i])return -1;if(ka[i]>kb[i])return 1;}
      return 0;
    });
    return rows.map(r=>r.item);
  }
  function fmt(n){return n.toLocaleString('en-US');}
  function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  function metaLine(item){
    const p=item&&item.product||{};
    const material=item&&item.material||materialOf(item||{});
    const sales=num(p.monthlyPurchases),reviews=num(p.ratingCount),listed=date(p.firstAvailableDate);
    const bits=[
      sales===null?'月销量缺失':'月销量 '+fmt(sales),
      listed?'上架 '+listed:'上架时间缺失',
      reviews===null?'评价数量缺失':'评价 '+fmt(reviews)+' 条'
    ];
    const mat=material.label||LABELS[material.level]||LABELS.unknown;
    const showTag=material.level && material.level!=='none';
    const tag=showTag?`<span class="tag tag-material tag-material-${esc(material.level)}">${esc(mat)}</span>`:'';
    return `<div class="favorite-meta"><span>${esc(bits[0])}</span><span>${esc(bits[1])}</span><span>${esc(bits[2])}</span>${tag}</div>`;
  }
  const ASIN_RE=/^[A-Z0-9]{10}$/;
  function sifReverseUrl(asin,market){
    const a=String(asin||'').trim().toUpperCase();
    if(!ASIN_RE.test(a))return '';
    const c=(String(market||'US').trim().toUpperCase())||'US';
    return 'https://www.sif.com/reverse?asin='+encodeURIComponent(a)+'&country='+encodeURIComponent(c);
  }
  function sifReverseLink(asin,market){
    const href=sifReverseUrl(asin,market);
    if(!href)return '';
    const title='在新标签打开 SIF 反查流量词，并自动填入该 ASIN（已登录时会自动查询，可能消耗 SIF 点数）';
    return '<a class="sif-reverse" href="'+esc(href)+'" target="_blank" rel="noopener noreferrer" title="'+esc(title)+'">SIF 反查</a>';
  }
  const api={materialOf,sortItems,metaLine,sifReverseUrl,sifReverseLink,LABELS};

  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.FavoritesSort=api;
})(typeof window!=='undefined'?window:globalThis);
