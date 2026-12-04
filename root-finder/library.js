'use strict';
const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const base=String(window.ROOT_FINDER_API_BASE||'').replace(/\/+$/,''),cloud=!['127.0.0.1','localhost'].includes(location.hostname);
let token='',items=[],topic=new URLSearchParams(location.search).get('topic')||'',drafts=new Map(),selectedIds=new Set(),bulkBusy=false;
// 2026-12-04 思路参考库：view=lanes|ideas；ideasOk=后端支持（旧后端 404 时不显示相关按钮）；saver=备注自动保存
const IL=window.IdeaLibrary;let view=new URLSearchParams(location.search).get('view')==='ideas'?'ideas':'lanes',ideas=[],ideasOk=false,ideasErr='',ideaIds=new Set(),ideaBusy=false,ideaFocus='';
const dollars=x=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(x);
function thumbnail(p,abnormal=false){let url='';try{const u=new URL(p.imageUrl||'');if(u.protocol==='https:'&&(u.hostname==='m.media-amazon.com'||u.hostname.endsWith('.ssl-images-amazon.com')))url=u.href;}catch(_){}return `<a class="thumb-item ${abnormal?'price-anomaly':''}" href="https://www.amazon.com/dp/${encodeURIComponent(p.asin)}" target="_blank" rel="noopener" title="${esc(p.title||p.asin)}"><span class="product-thumb"><span>暂无图片</span>${url?`<img data-src="${esc(url)}" alt="${esc(p.title||p.asin)}" width="56" height="56" decoding="async" loading="lazy">`:''}</span><span>${typeof p.price==='number'?dollars(p.price):'价格缺失'}</span>${abnormal?'<b>高价异常</b>':''}</a>`;}
function representativeImages(x){const abnormal=new Set(x.filters.filter(f=>f.type==='high_price_anomaly').flatMap(f=>(f.evidence||[]).map(p=>p.asin)));return [...x.products.filter(p=>abnormal.has(p.asin)),...x.products.filter(p=>!abnormal.has(p.asin))].slice(0,3).map(p=>'<div>'+thumbnail(p,abnormal.has(p.asin))+(abnormal.has(p.asin)?window.FavoriteUI.button(p.asin,{laneId:x.id}):'')+'</div>').join('');}
const imageObserver=new IntersectionObserver(entries=>entries.forEach(({target,isIntersecting})=>{if(isIntersecting){target.src=target.dataset.src;imageObserver.unobserve(target);}}),{rootMargin:'200px'});
function observeImages(){imageObserver.disconnect();document.querySelectorAll('img[data-src]').forEach(img=>{if(!img.closest('details')||img.closest('details').open)imageObserver.observe(img);});}
document.addEventListener('toggle',e=>{if(e.target.matches?.('details'))observeImages();},true);
document.addEventListener('error',e=>{if(e.target.matches?.('.product-thumb img'))e.target.remove();},true);
async function request(path,body){return window.RootFinderFetch.request(base,path,body,cloud?async()=>(token=await window.RootFinderSession.getAccessToken()):null);}
async function api(path,body){try{return await request(path,body);}catch(e){if(cloud&&e.status===401){await login();return request(path,body);}throw e;}}
async function login(){token=await window.RootFinderSession.getAccessToken();}
function announce(text,undoId){const box=$('#notice');box.replaceChildren(document.createTextNode(text));if(undoId){const button=document.createElement('button');button.textContent='撤销删除';button.onclick=async()=>{button.disabled=true;try{await api('/api/curation/undo',{undoId});await refresh();announce('已恢复赛道');}catch(e){$('#error').textContent=e.message;button.disabled=false;}};box.append(button);}}
// 规则 v2b（2026-11-17）：赛道库标签。黑马 / 有改进空间存在 filters 里；ruleCheck = 按新规则重新判定的结果（旧记录没有就不显示）。
function laneTagHtml(f){const p=f.parameters||{};return `<span class="tag${f.type==='dark_horse'?' tag-horse':f.type==='manual_confirm'?' tag-manual':''}"${f.type==='dark_horse'?` title="${esc((f.evidence||[]).map(h=>h.asin+' · 上架 '+h.listingDay+' · 评价 '+h.ratingCount+' · 月购买量 '+h.monthlyPurchases).join('\n'))}"`:''}>${esc(f.label)}${f.type==='price_floor'?' · 前 '+p.topN+' 商品均 > '+dollars(p.floor):f.type==='high_price_anomaly'?' · 高出其余9个均价 ≥ '+p.percent+'%'+(p.qualityVersion?' · 购买量 ≥50 · 已校正数量':' · 历史规则，未校正数量及购买量'):f.type==='low_competition'?' · 返回 '+p.productCount+' 个商品':f.type==='young_market'?' · '+(p.reasons||[]).join('、'):f.type==='traffic_floor'?' · 周搜索量 ≥ '+p.floor.toLocaleString():f.type==='dark_horse'?' · '+esc((f.evidence||[]).map(h=>h.asin).join('、')):f.type==='improvable'?' · 平均评分 '+Number(p.avgStar).toFixed(2):f.type==='manual_confirm'?' · 原待人工：'+esc((p.reasons||[]).join('；')):''}</span>`;}
const ML=window.ManualLanes;
const RULE_CHECK_TEXT={fail:'新规则未通过',pending:'新规则待核实',review:'新规则待人工',manual:'人工确认通过'};   // v3.1：review = 待人工；manual = 待人工赛道人工确认入库（重判不标未通过）
function ruleCheckHtml(x){const c=x.ruleCheck;if(!c||!RULE_CHECK_TEXT[c.status])return '';const when='规则 '+(c.version||'')+' 重新判定 · '+(c.checkedAt?new Date(c.checkedAt).toLocaleString('zh-CN'):'');if(c.status==='manual')return `<span class="tag tag-manual" title="${esc(when+'\n当前规则：'+((c.reasons||[]).join('；')||'—'))}">${RULE_CHECK_TEXT.manual}</span>`;return `<span class="tag tag-warn" title="${esc(when)}">${RULE_CHECK_TEXT[c.status]} · ${esc((c.reasons||[]).join('；'))}</span>`;}   // manual：原待人工原因已在「人工确认」标签里，这里只标状态，当前规则原因放悬停
function laneMethodMatch(x,method){if(!method)return true;if(method==='manual_add')return !!x.manualAdd;if(method==='rule_failed')return x.ruleCheck?.status==='fail';return (x.filters||[]).some(f=>f.type===method);}
// 2026-11-19 纸类优先（只排序和打标签，不改筛选规则）：后端 /api/lanes 每条带 paper{level:'paper'|'maybe'|'none'}（词库只在后台）；旧后端没有这个字段就当作不标。
function isHpa(x){return (x.filters||[]).some(f=>f.type==='high_price_anomaly');}
function paperLevel(x){const l=x&&x.paper&&x.paper.level;return l==='paper'||l==='maybe'?l:'none';}
function paperRank(x){const l=paperLevel(x),h=isHpa(x);return l!=='none'?(h?0:1):2;}   // paper-2 纸类宁可多判：0 (纸类|可能纸类)+高价异常 · 1 纸类|可能纸类 · 2 其余（同档内保持入库时间顺序）
function paperMatch(x,mode){const l=paperLevel(x);if(mode==='paper'||mode==='any')return l!=='none';if(mode==='paper_hpa')return l!=='none'&&isHpa(x);if(mode==='strong')return l==='paper';if(mode==='maybe')return l==='maybe';return true;}
function sortByPaper(rows,mode){if(mode==='time')return rows.slice();return rows.map((x,i)=>[paperRank(x),i,x]).sort((p,q)=>p[0]-q[0]||p[1]-q[1]).map(p=>p[2]);}   // 同一档内保持原来的时间顺序
function paperTagHtml(x){const l=paperLevel(x);if(l==='none')return '';const p=x.paper,n=Number(p.paperCount)||0,t=Number(p.total)||0,d=Number(p.doubtCount)||0,k=!!p.keywordHit;const tip='按前 '+t+' 个商品标题判断：纸类 '+n+' 个'+(d?'，拿不准 '+d+' 个':'')+(k?'；关键词本身像纸类':'')+(l==='maybe'?'；证据较弱，按纸类一起排在前面':'');return l==='paper'?`<span class="tag tag-paper" title="${esc(tip)}">${esc(p.label||'纸类')} · ${n+d?(n+d)+'/'+t:(k?'关键词':'0/'+t)}</span>`:`<span class="tag tag-paper-maybe" title="${esc(tip)}">${esc(p.label||'可能纸类')}</span>`;}
function countText(rows){const pp=rows.filter(x=>paperLevel(x)!=='none'),ph=pp.filter(isHpa).length,pm=pp.filter(x=>paperLevel(x)==='maybe').length,extra=[ph?'高价异常 '+ph:'',pm?'其中可能纸类 '+pm:''].filter(Boolean).join('；');return `${rows.length} 条赛道`+(pp.length?` · 纸类 ${pp.length} 条`+(extra?`（${extra}）`:''):'');}
function filteredItems(){
 const q=$('#search').value.trim().toLowerCase(),method=$('#method').value,paper=$('#paper').value;
 const rows=sortByPaper(items.filter(x=>(!topic||x.topic===topic)&&(!q||(x.keyword+' '+(x.translation||'')+' '+(drafts.get(x.id)??x.note)).toLowerCase().includes(q))&&laneMethodMatch(x,method)&&paperMatch(x,paper)),paper);
 return $('#scoreSort')&&$('#scoreSort').value==='score'&&window.LaneScore?window.LaneScore.sortRows(rows,x=>x.score):rows;   // 2026-11-25 score-v0：默认纸类优先（Hongyan 卡片）；下拉选「按评分（高→低）」才按分数排，同分保持纸类优先/时间顺序
}
function updateSelection(){const rows=filteredItems(),n=rows.filter(x=>selectedIds.has(x.id)).length;$('#selectionCount').textContent=`已选 ${n} / ${rows.length} 条`;$('#selectAll').checked=rows.length>0&&n===rows.length;$('#selectAll').indeterminate=n>0&&n<rows.length;$('#selectAll').disabled=bulkBusy||!rows.length;$('#bulkDelete').disabled=bulkBusy||!n;$('#bulkDelete').textContent=bulkBusy?'正在删除…':`删除所选（${n}）`;const bi=$('#bulkIdea');if(bi){bi.hidden=!ideasOk;bi.disabled=bulkBusy||ideaBusy||!n;bi.textContent=ideaBusy?'正在加入…':`加入思路参考库（${n}）`;}}
function laneNoteHtml(x){return `<div class="note-row"><label class="note-label" for="note-${x.id}">备注</label><input id="note-${x.id}" data-note="${x.id}" maxlength="2000" value="${esc(drafts.get(x.id)??x.note)}" placeholder="添加简短备注"><button data-save="${x.id}" class="primary">保存</button></div><span class="saved" id="state-${x.id}">${drafts.has(x.id)?'有未保存的备注':'已保存 · '+new Date(x.updatedAt).toLocaleString('zh-CN')}</span>`;}
function manualTagHtml(x){if(!x.manualAdd)return '';const got=(x.manualAdd.cachedFields||[]).length;return `<span class="tag tag-manual-add" title="${esc('手动输入添加的赛道'+(x.manualAdd.addedAt?'（'+new Date(x.manualAdd.addedAt).toLocaleString('zh-CN')+'）':'')+(got?'；已用本地已有的查询结果补进数据':'；添加时本地没有现成数据'))}">手动添加</span>`;}
function manualMissingHtml(x){const m=ML.missingOf(x);if(!m.length)return '';return `<div class="manual-missing" role="note"><strong>缺少：${esc(m.join('、'))}</strong>${x.products&&x.products.length?'':'（所以暂不评分）'} <a class="idea-btn" href="${esc(ML.queryHref(x.keyword))}">去选赛道页查询这个词</a><span class="meta">只会把词填进查询框，点「加入查询队列」前不查询；预计点数会先显示，不会自动扣点。查完回来这里会自动补全。</span></div>`;}
function laneBodyHtml(x,noteHtml){const prices=x.products.map(p=>p.price).filter(p=>typeof p==='number'); return `<div class="lane-body"><div class="lane-thumbnails">${representativeImages(x)}</div><div class="lane-summary"><div class="tags">${window.LaneScore?window.LaneScore.badge(x.score):''}${paperTagHtml(x)}<span class="tag">${esc(x.topic)} · ${esc(x.market)}</span>${manualTagHtml(x)}${x.filters.filter(f=>f.type!=='traffic_floor').map(laneTagHtml).join('')}${ruleCheckHtml(x)}</div><div class="meta">${x.filters.some(f=>f.type==='traffic_floor')?'基础条件：'+[...new Set(x.filters.filter(f=>f.type==='traffic_floor').map(f=>'周搜索量 ≥ '+f.parameters.floor.toLocaleString()))].join(' / ')+'<br>':''}商品价格 ${prices.length?dollars(Math.min(...prices))+' – '+dollars(Math.max(...prices)):'未记录'} · 周搜索量 ${Number.isFinite(x.weeklySearchVolume)?x.weeklySearchVolume.toLocaleString():'未记录'}</div>${x.filters.filter(f=>f.type==='high_price_anomaly').map(f=>`<p class="meta">${(f.evidence||[]).map(p=>esc(p.asin)+' · '+dollars(p.price)+' · 其余9个均价 '+dollars(p.otherAverage)+' · 高出 '+p.upliftPercent.toFixed(2)+'%'+(p.unitPrice!=null?' · 单价 '+dollars(p.unitPrice)+' · 单价高出 '+p.unitUpliftPercent.toFixed(2)+'%':'')).join('<br>')}</p>`).join('')}${manualMissingHtml(x)}${noteHtml}</div></div><details><summary>${x.manualAdd&&!x.products.length?'商品数据：本地还没有':`查看前 ${x.products.length} 个商品及筛选来源`}</summary><ol class="products">${x.products.map(p=>`<li>${x.filters.some(f=>f.type==='high_price_anomaly'&&(f.evidence||[]).some(a=>a.asin===p.asin))?window.FavoriteUI.button(p.asin,{laneId:x.id}):''}${thumbnail(p,x.filters.some(f=>f.type==='high_price_anomaly'&&(f.evidence||[]).some(a=>a.asin===p.asin)))}<a href="https://www.amazon.com/dp/${encodeURIComponent(p.asin)}" target="_blank" rel="noopener">${esc(p.asin)}</a> · ${typeof p.price==='number'?dollars(p.price):'价格缺失'}<br>${esc(p.title)}</li>`).join('')}</ol><p class="meta">${x.manualAdd?'手动添加 · '+esc(x.manualAdd.addedAt?new Date(x.manualAdd.addedAt).toLocaleString('zh-CN'):'时间未记录')+(x.filters.length?'<br>':''):''}${x.filters.map(f=>esc(f.label)+' · 查询时间 '+esc(f.checkedAt?new Date(f.checkedAt).toLocaleString('zh-CN'):'未记录')).join('<br>')}</p></details>`;}
function laneCardHtml(x){return `<article class="lane ${x.filters.some(f=>f.type==='low_competition')?'low-competition-lane':''} ${paperRank(x)===0?'paper-hpa-lane':''}" data-id="${esc(x.id)}"><div class="lane-head"><div class="lane-select"><input type="checkbox" data-select="${esc(x.id)}" aria-label="选择 ${esc(x.keyword)}" ${selectedIds.has(x.id)?'checked':''} ${bulkBusy?'disabled':''}><div><h3>${esc(x.keyword)}</h3><div class="keyword-translation">${esc(x.translation||'暂无中文翻译')}</div></div></div><a class="primary" style="text-decoration:none;display:inline-flex;align-items:center;padding:0 10px;height:32px;border-radius:8px" href="../product-upgrade/?kw=${encodeURIComponent(x.keyword)}&market=${encodeURIComponent(x.market||'US')}&lane=${encodeURIComponent(x.id)}${(['127.0.0.1','localhost'].includes(location.hostname)?'&live=1':'')}">产品升级</a>${ideaAddButton(x)}<button class="danger" data-delete="${esc(x.id)}">删除</button></div>${laneBodyHtml(x,laneNoteHtml(x))}</article>`;}
function render(){
 renderTabs();if(view==='ideas'){renderIdeas();return;}
 const topics=new Map();for(const item of items)topics.set(item.topic,(topics.get(item.topic)||0)+1);
 $('#topics').innerHTML=[['',items.length],...Array.from(topics).sort((a,b)=>a[0].localeCompare(b[0]))].map(([t,n])=>`<button data-topic="${esc(t)}" aria-pressed="${topic===t}"><span>${esc(t||'全部主题')}</span><span>${n}</span></button>`).join('');
 $('#title').textContent=topic||'全部赛道';
 const rows=filteredItems();
 const visible=new Set(rows.map(x=>x.id));selectedIds=new Set([...selectedIds].filter(id=>visible.has(id)));
 updateSelection();
 $('#count').textContent=countText(rows)+(()=>{const n=rows.filter(x=>x.score&&x.score.excluded).length;return n?` · 评分低于门槛 ${n} 条`:'';})();
 $('#lanes').innerHTML=rows.map(laneCardHtml).join('')||(items.length?'<div class="empty">当前筛选下没有赛道。<br>可以把上面的筛选改回「纸类优先」或「全部筛选方法」。</div>':'<div class="empty">当前没有赛道。<br>在词根选品中整理结果后，点击“保存到赛道库”，或者点上面的「手动添加赛道」。</div>');
 observeImages();
}
async function refresh(){await window.FavoriteUI.refresh(api);const [lanesOut]=await Promise.all([api('/api/lanes'),loadIdeas()]);items=lanesOut.items;const selected=$('#method').value,methods=new Map();items.forEach(x=>x.filters.filter(f=>['price_floor','high_price_anomaly','low_competition','young_market','dark_horse','improvable','manual_confirm'].includes(f.type)).forEach(f=>methods.set(f.type,f.label)));if(items.some(x=>x.ruleCheck?.status==='fail'))methods.set('rule_failed','新规则未通过');if(items.some(x=>x.manualAdd))methods.set('manual_add','手动添加');$('#method').innerHTML='<option value="">全部筛选方法</option>'+Array.from(methods).map(([key,label])=>`<option value="${esc(key)}">${esc(label)}</option>`).join('');if(methods.has(selected))$('#method').value=selected;render();}
$('#topics').onclick=e=>{const b=e.target.closest('[data-topic]');if(!b)return;selectedIds.clear();topic=b.dataset.topic;syncUrl();render();};
$('#search').oninput=()=>{selectedIds.clear();render();};$('#method').onchange=()=>{selectedIds.clear();render();};$('#scoreSort').onchange=()=>{selectedIds.clear();render();};$('#paper').onchange=()=>{selectedIds.clear();render();};$('#refresh').onclick=()=>refresh().then(()=>{$('#error').textContent='';}).catch(e=>window.RootFinderFetch.showError($('#error'),'读取失败：',e,refresh));
$('#lanes').oninput=e=>{if(e.target.dataset.note){drafts.set(e.target.dataset.note,e.target.value);$('#state-'+e.target.dataset.note).textContent='有未保存的备注';}};
$('#lanes').onclick=async e=>{const b=e.target.closest('[data-delete],[data-save]');if(!b)return;b.disabled=true;$('#error').textContent='';try{if(b.dataset.delete){const kept=ideaIds.has(b.dataset.delete),out=await api('/api/lanes/delete',{id:b.dataset.delete});drafts.delete(b.dataset.delete);await refresh();announce('已从赛道库删除。查询历史中的原始结果仍保留。'+(kept?'它在思路参考库里的条目会保留，并标注「已从赛道库移除」。':''),out.undoId);}else{const id=b.dataset.save,note=$('#note-'+id).value;await api('/api/lanes/note',{id,note});const item=items.find(x=>x.id===id);item.note=note;item.updatedAt=new Date().toISOString();if($('#note-'+id).value===note)drafts.delete(id);$('#state-'+id).textContent=drafts.has(id)?'有未保存的备注':'备注已保存';}}catch(e){$('#error').textContent=e.message;}finally{b.disabled=false;}};
window.addEventListener('beforeunload',e=>{if(drafts.size||saver.unsaved().length){e.preventDefault();e.returnValue='';}});

// ---- 手动添加赛道（2026-12-04）：只写赛道库，不查询、不花点数；缺数据的补全只读本地已有结果 ----
let manualOpenState=false,manualBusy=false,manualSeq=0,manualTimer=null,manualFillDone=false,manualFillBusy=false;
function manualInput(){return {keywords:$('#manualKeywords').value,topic:$('#manualTopic').value,note:$('#manualNote').value};}
function manualMsgHtml(r){const d=ML.describe(r);return `<p><strong>${esc(d.summary)}</strong></p>`+(d.lines.length?`<ul>${d.lines.map(l=>`<li>${esc(l)}</li>`).join('')}</ul>`:'');}
function setManualOpen(open){manualOpenState=open;$('#manualOpen').setAttribute('aria-expanded',String(open));$('#manualPanel').hidden=!open||view==='ideas';if(open){$('#manualTopics').innerHTML=[...new Set(items.map(x=>x.topic))].sort().map(t=>`<option value="${esc(t)}">`).join('');$('#manualKeywords').focus();manualPreviewSoon(0);}}
function manualPreviewSoon(ms=400){clearTimeout(manualTimer);manualTimer=setTimeout(manualPreview,ms);}
async function manualPreview(){
 const seq=++manualSeq,inp=manualInput(),box=$('#manualPreview'),btn=$('#manualSubmit');
 if(!ML.countLines(inp.keywords)){box.textContent='';btn.disabled=true;return;}
 try{const r=await api('/api/lanes/manual-add',{...inp,dryRun:true});if(seq!==manualSeq)return;box.innerHTML=manualMsgHtml(r);btn.disabled=manualBusy||!r.wouldAdd;}
 catch(e){if(seq!==manualSeq)return;btn.disabled=true;box.innerHTML=`<span class="manual-err">${esc(e.status===404||e.status===405?'服务器还没更新到支持手动添加赛道':e.message)}</span>`;}
}
function revealLanes(ids){
 const want=ids.filter(Boolean);if(!want.length)return;
 if(view!=='lanes')setView('lanes');
 if(!filteredItems().some(x=>want.includes(x.id))){topic='';$('#search').value='';$('#method').value='';$('#paper').value='';syncUrl();render();}
 const el=[...document.querySelectorAll('#lanes [data-id]')].find(n=>want.includes(n.dataset.id));if(!el)return;
 el.scrollIntoView({block:'center'});el.classList.add('lane-flash');setTimeout(()=>el.classList.remove('lane-flash'),3500);
}
$('#manualOpen').onclick=()=>setManualOpen(!manualOpenState);
$('#manualCancel').onclick=()=>{setManualOpen(false);$('#manualOpen').focus();};
for(const id of ['#manualKeywords','#manualTopic','#manualNote'])$(id).addEventListener('input',()=>{$('#manualResult').textContent='';$('#manualSubmit').disabled=true;manualPreviewSoon();});
$('#manualPanel').onsubmit=async e=>{
 e.preventDefault();if(manualBusy)return;
 manualBusy=true;manualSeq++;clearTimeout(manualTimer);$('#manualSubmit').disabled=true;$('#manualSubmit').textContent='添加中…';$('#error').textContent='';
 let out=null;
 try{out=await api('/api/lanes/manual-add',manualInput());}
 catch(err){$('#error').textContent='添加失败：'+(err.message||'未知错误')+'（输入的内容还在，可以直接再点一次）';}
 manualBusy=false;$('#manualSubmit').textContent='添加到赛道库';
 if(!out){manualPreviewSoon(0);return;}
 $('#manualPreview').textContent='';$('#manualResult').innerHTML=manualMsgHtml(out);
 if((out.added||[]).length){$('#manualKeywords').value='';$('#manualNote').value='';}
 try{await refresh();revealLanes((out.added||[]).length?out.added.map(a=>a.id):(out.existing||[]).map(x=>x.id).slice(0,1));}
 catch(err){$('#error').textContent='已添加，但刷新赛道列表失败：'+(err.message||'')+'（点右上角「刷新」重试）';}
 manualPreviewSoon(0);
};
async function manualFill(manual){
 const ids=ML.needFill(items);
 if(!ids.length){if(manual)announce('没有需要补全的手动添加赛道。');return;}
 if(manualFillBusy)return;manualFillBusy=true;$('#manualFill').disabled=true;$('#manualFill').textContent='补全中…';   // 自动补全进行中时按钮同样置灰，不会点了没反应
 try{let filled=0,still=0;for(const c of ML.chunk(ids)){const r=await api('/api/lanes/manual-fill',{ids:c});filled+=r.filled.length;still+=r.stillMissing;}
  if(filled){await refresh();announce(`已用本地已有的查询结果补全 ${filled} 条手动添加赛道的数据。`+(still?` 还有 ${still} 条本地没有数据，需要先去查询。`:''));}
  else if(manual)announce('本地还没有这些词的新查询结果。先点卡片上的「去选赛道页查询这个词」，查完回来再点这里。');}
 catch(e){if(manual)$('#error').textContent='补全失败：'+(e.message||'未知错误');}
 finally{manualFillBusy=false;$('#manualFill').disabled=false;$('#manualFill').textContent='用本地结果补全';}
}
$('#manualFill').onclick=()=>manualFill(true);
$('#error').textContent='正在读取…';refresh().then(()=>{$('#error').textContent='';if(!manualFillDone){manualFillDone=true;manualFill(false);}}).catch(e=>window.RootFinderFetch.showError($('#error'),'读取失败：',e,refresh));

$('#selectAll').onchange=e=>{selectedIds=new Set(e.target.checked?filteredItems().map(x=>x.id):[]);render();};
$('#lanes').onchange=e=>{const id=e.target.dataset.select;if(!id)return;if(e.target.checked)selectedIds.add(id);else selectedIds.delete(id);updateSelection();};
$('#bulkDelete').onclick=async()=>{
 if(bulkBusy)return;
 const ids=filteredItems().filter(x=>selectedIds.has(x.id)).map(x=>x.id);if(!ids.length)return;
 bulkBusy=true;updateSelection();$('#error').textContent='';
 try{const keptN=ids.filter(id=>ideaIds.has(id)).length,out=await api('/api/lanes/bulk-delete',{ids});ids.forEach(id=>{selectedIds.delete(id);drafts.delete(id);});await refresh();announce(`已删除 ${out.deleted} 条赛道。`+(keptN?`其中 ${keptN} 条在思路参考库里，条目会保留并标注「已从赛道库移除」。`:''),out.undoId);}catch(e){$('#error').textContent=e.message;}finally{bulkBusy=false;render();}
};

// ===== 思路参考库（2026-12-04，Hongyan）：从赛道库里手动二次加入、写备注。服务端表 idea_refs；见 idea-library.js =====
async function loadIdeas(){
 try{const out=await api('/api/idea-refs');ideas=out.items||[];ideasOk=true;ideasErr='';}
 catch(e){if(e.status===404||e.status===405){ideasOk=false;ideas=[];ideasErr='unsupported';}else{ideasOk=true;ideasErr=e.message||'读取失败';}}   // 只有 404/405 才说明服务器还没更新；断网/超时只是这次没读到   // 其它错误（断网/超时）：保留上次的条目，只在思路参考库里提示
 ideaIds=new Set(ideas.map(x=>x.laneId));
}
function syncUrl(){const q=new URLSearchParams();if(view==='ideas')q.set('view','ideas');if(topic)q.set('topic',topic);history.replaceState(null,'',q.toString()?'?'+q:location.pathname);}
function ideaAddButton(x){if(!ideasOk)return '';return ideaIds.has(x.id)?`<button type="button" class="idea-btn idea-in" data-idea-goto="${esc(x.id)}" title="已在思路参考库，点击去查看">✓ 已在思路参考库</button>`:`<button type="button" class="idea-btn" data-idea-add="${esc(x.id)}">加入思路参考库</button>`;}
function renderTabs(){
 $('#viewLanes').setAttribute('aria-selected',String(view==='lanes'));$('#viewIdeas').setAttribute('aria-selected',String(view==='ideas'));
 $('#viewLanesCount').textContent=items.length;$('#viewIdeasCount').textContent=ideasOk?ideas.length:'';
 $('#viewIdeas').title=ideasOk?'':'服务器还没更新到支持思路参考库';$('#viewIdeas').setAttribute('aria-disabled',String(!ideasOk));
 for(const id of ['#laneFilters','#laneBulk','#lanes'])$(id).hidden=view==='ideas';$('#ideaView').hidden=view!=='ideas';
 {const need=ML.needFill(items).length;$('#manualFillBar').hidden=view==='ideas'||!need;$('#manualFillText').textContent=`有 ${need} 条手动添加的赛道还缺数据（商品 / 搜索量 / 翻译）。去查询之后点右边按钮，会把本地已有的查询结果补进来（不花点数）。`;$('#manualOpen').hidden=view==='ideas';$('#manualPanel').hidden=view==='ideas'||!manualOpenState;}
 $('#search').placeholder=view==='ideas'?'搜索关键词、翻译或思路备注':'搜索赛道或备注';
}
function ideaNoteOf(e){const t=saver.latest(e.laneId);return t===null?e.note:t;}
function ideaRows(){const byId=new Map(items.map(x=>[x.id,x]));return {byId,rows:IL.view(ideas,byId,{q:$('#search').value,topic,only:$('#ideaOnly').value,sort:$('#ideaSort').value,noteOf:ideaNoteOf})};}
function ideaStateHtml(id,state,info,e){
 if(state==='dirty')return '<span class="st-dirty">有改动，停下来就自动保存…</span>';
 if(state==='saving')return '<span class="st-saving">保存中…</span>';
 if(state==='failed')return `<span class="st-failed">保存失败：${esc(info.error||'未知错误')}（${info.retryInMs?Math.round(info.retryInMs/1000)+' 秒后自动重试':'已停止自动重试'}）</span> <button type="button" class="idea-btn" data-idea-retry="${esc(id)}">立即重试</button>`;
 if(state==='saved'&&info.at)return `<span class="st-saved">✓ 已保存 · ${info.at.toLocaleTimeString('zh-CN')}</span>`;
 return e&&String(e.note||'').trim()?`<span class="st-saved">✓ 已保存 · 备注更新于 ${esc(new Date(e.noteUpdatedAt).toLocaleString('zh-CN'))}</span>`:'<span class="st-idle">还没写备注（写了会自动保存）</span>';
}
function ideaNoteHtml(e,lane){
 const id=e.laneId,text=ideaNoteOf(e);
 return `<div class="note-row idea-note-row"><label class="note-label" for="idea-note-${esc(id)}">思路备注</label><textarea id="idea-note-${esc(id)}" data-idea-note="${esc(id)}" maxlength="${IL.NOTE_MAX}" rows="2" placeholder="写下这条赛道可以参考的思路…（自动保存）">${esc(text)}</textarea></div><div class="idea-state" id="idea-state-${esc(id)}" role="status" aria-live="polite">${ideaStateHtml(id,saver.state(id),{},e)}</div>${lane&&lane.note?`<p class="meta idea-lane-note">赛道库里的备注：${esc(lane.note)}</p>`:''}`;
}
function ideaCardHtml(e,lane){
 const id=e.laneId,L={filters:[],products:[],...(lane||{})},when=new Date(e.addedAt).toLocaleString('zh-CN');
 const head=`<article class="lane idea-lane${e.removed?' idea-removed':''}${L.filters.some(f=>f.type==='low_competition')?' low-competition-lane':''}" data-idea-id="${esc(id)}"><div class="lane-head"><div class="lane-select"><div><h3>${esc(L.keyword||e.keyword)}</h3><div class="keyword-translation">${esc(L.translation||'暂无中文翻译')}</div></div></div>${!e.removed&&lane?`<a class="primary idea-upgrade" href="../product-upgrade/?kw=${encodeURIComponent(L.keyword)}&market=${encodeURIComponent(L.market||'US')}&lane=${encodeURIComponent(id)}${(['127.0.0.1','localhost'].includes(location.hostname)?'&live=1':'')}">产品升级</a>`:''}<button type="button" class="idea-btn danger-soft" data-idea-remove="${esc(id)}" title="只把它移出思路参考库，赛道库里的赛道不受影响">移出思路参考库</button></div><p class="idea-meta">加入于 ${esc(when)}${e.removed?' · <span class="tag tag-warn">已从赛道库移除</span> 下面的赛道数据是最后一次保存时的快照，思路备注不受影响。若在赛道库里撤销删除，这里会自动恢复。':''}</p>`;
 const body=lane?laneBodyHtml(L,ideaNoteHtml(e,lane)):`<div class="lane-body"><div class="lane-summary"><p class="meta">赛道数据暂时读不到，刷新页面再试。</p>${ideaNoteHtml(e,null)}</div></div>`;
 return head+body+'</article>';
}
function autosizeNotes(){document.querySelectorAll('#ideas textarea[data-idea-note]').forEach(t=>{t.style.height='auto';t.style.height=Math.max(54,t.scrollHeight+2)+'px';});}
function renderIdeas(){
 const {byId,rows}=ideaRows(),topics=new Map();
 for(const e of ideas){const t=IL.topicOf(e,IL.laneFor(e,byId));topics.set(t,(topics.get(t)||0)+1);}
 $('#topics').innerHTML=[['',ideas.length],...Array.from(topics).sort((a,b)=>a[0].localeCompare(b[0]))].map(([t,n])=>`<button data-topic="${esc(t)}" aria-pressed="${topic===t}"><span>${esc(t||'全部主题')}</span><span>${n}</span></button>`).join('');
 $('#title').textContent='思路参考库'+(topic?' · '+topic:'');
 $('#count').textContent=IL.summary(rows)+(rows.length!==ideas.length?`（共 ${ideas.length} 条）`:'');
 let html;
 if(!ideasOk)html='<div class="empty">思路参考库需要服务器先更新后才能使用。<br>赛道库本身不受影响。</div>';
 else if(ideasErr&&!ideas.length)html=`<p class="idea-warn" role="alert">思路参考库读取失败：${esc(ideasErr)}。点上方「刷新」重试。</p>`;
 else html=(ideasErr?`<p class="idea-warn" role="alert">思路参考库读取失败：${esc(ideasErr)}（下面是上次读到的内容，点上方「刷新」重试）</p>`:'')+(rows.map(e=>ideaCardHtml(e,IL.laneFor(e,byId))).join('')||(ideas.length?'<div class="empty">当前筛选下没有条目。<br>可以清空搜索，或把「全部条目」选回来。</div>':'<div class="empty">思路参考库还是空的。<br>切到「全部赛道」，在想参考的赛道上点「加入思路参考库」；也可以勾选多条后批量加入。</div>'));
 $('#ideas').innerHTML=html;autosizeNotes();observeImages();
 if(ideaFocus){const el=document.querySelector(`[data-idea-id="${CSS.escape(ideaFocus)}"]`);ideaFocus='';if(el){el.scrollIntoView({block:'center'});el.classList.add('idea-flash');}}
}
// 备注自动保存：每条独立；失败显示原因并自动重试；移除/刷新/关页前都会先保存
const saver=IL.createSaver({
 delay:800,
 save:async(id,text)=>{const out=await api('/api/idea-refs/note',{id,note:text});const e=ideas.find(x=>x.laneId===id);if(e){e.note=text;e.noteUpdatedAt=out.noteUpdatedAt;}return out;},
 onState:(id,state,info)=>{const el=document.getElementById('idea-state-'+id);if(el)el.innerHTML=ideaStateHtml(id,state,info,ideas.find(x=>x.laneId===id));}
});
function noticeWith(text,actions=[]){const box=$('#notice');box.replaceChildren(document.createTextNode(text+' '));for(const [label,fn] of actions){const b=document.createElement('button');b.textContent=label;b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){$('#error').textContent=e.message;b.disabled=false;}};box.append(b);}}
function setView(v,focusId=''){if(v==='ideas'&&!ideasOk)return;if(v!==view)selectedIds.clear();view=v;ideaFocus=focusId;syncUrl();render();}
async function addIdeas(ids){
 if(ideaBusy||!ids.length)return;ideaBusy=true;updateSelection();$('#error').textContent='';
 try{const out={added:0,existing:0,missing:[]};for(const part of IL.chunk(ids)){const o=await api('/api/idea-refs/add',{ids:part});out.added+=o.added;out.existing+=o.existing;out.missing.push(...(o.missing||[]));}await loadIdeas();ideaBusy=false;render();
  const msg=out.added?`已加入思路参考库 ${out.added} 条`+(out.existing?`（另有 ${out.existing} 条本来就在）`:''):'这些赛道本来就在思路参考库里';
  noticeWith(msg+(out.missing&&out.missing.length?`；${out.missing.length} 条在赛道库里已找不到，没有加入`:'')+'。',[['去思路参考库看看',()=>setView('ideas',ids[0])]]);
 }catch(e){$('#error').textContent=e.message;}finally{ideaBusy=false;updateSelection();}
}
$('#lanes').addEventListener('click',e=>{const a=e.target.closest('[data-idea-add]'),g=e.target.closest('[data-idea-goto]');if(a){a.disabled=true;a.textContent='加入中…';addIdeas([a.dataset.ideaAdd]).then(()=>{if(document.body.contains(a)&&!ideaIds.has(a.dataset.ideaAdd)){a.disabled=false;a.textContent='加入思路参考库';}});}else if(g)setView('ideas',g.dataset.ideaGoto);});
$('#bulkIdea').onclick=()=>addIdeas(filteredItems().filter(x=>selectedIds.has(x.id)).map(x=>x.id));
$('#viewLanes').onclick=()=>setView('lanes');$('#viewIdeas').onclick=()=>setView('ideas');
$('#ideaSort').onchange=render;$('#ideaOnly').onchange=render;
$('#ideas').addEventListener('input',e=>{const t=e.target.closest('[data-idea-note]');if(!t)return;saver.input(t.dataset.ideaNote,t.value);t.style.height='auto';t.style.height=Math.max(54,t.scrollHeight+2)+'px';});
$('#ideas').addEventListener('focusout',e=>{const t=e.target.closest&&e.target.closest('[data-idea-note]');if(t)saver.flush(t.dataset.ideaNote);});
$('#ideas').addEventListener('click',async e=>{
 const r=e.target.closest('[data-idea-retry]');if(r){saver.retry(r.dataset.ideaRetry);return;}
 const b=e.target.closest('[data-idea-remove]');if(!b)return;const id=b.dataset.ideaRemove,en=ideas.find(x=>x.laneId===id);if(!en)return;
 if(!confirm(`把「${en.keyword}」移出思路参考库？\n赛道库里的赛道不会被删除。这条的备注会一起移出，之后随时可以点「撤销」找回。`))return;
 b.disabled=true;$('#error').textContent='';
 try{
  if(await saver.flush(id)==='failed')throw new Error('这条的备注还没保存成功，先点「立即重试」保存好再移出，避免备注丢失');
  const out=await api('/api/idea-refs/remove',{id});saver.forget(id);await loadIdeas();render();
  noticeWith('已移出思路参考库，赛道库里的这条赛道没有动。',[['撤销',async()=>{await api('/api/idea-refs/undo',{undoId:out.undoId});await loadIdeas();render();noticeWith('已恢复到思路参考库。');}]]);
 }catch(err){$('#error').textContent=err.message;b.disabled=false;}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)saver.flushAll();});
window.addEventListener('pagehide',()=>{saver.flushAll();});
