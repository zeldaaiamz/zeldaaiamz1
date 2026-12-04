'use strict';
window.RootFinderCloud={
  enabled: !['127.0.0.1','localhost'].includes(location.hostname),
  token: '',
  timer:null,
  async login(){this.token=await window.RootFinderSession.getAccessToken();},
  snapshot:null,polling:false,adding:false,
  // Visible loading state for the results area until the first /api/jobs/state arrives (2026-11-04).
  loading(mode,msg){const box=$('#resultsLoading');if(!box)return;clearInterval(this.loadTimer);if(mode==='done'){box.hidden=true;return;}const text=$('#resultsLoadingText'),retry=$('#resultsRetry');box.hidden=false;box.classList.toggle('failed',mode==='failed');retry.hidden=mode!=='failed';if(mode==='failed'){text.textContent='筛选结果加载失败：'+(msg||'请稍后重试');retry.onclick=()=>{this.loading('start');this.snapshot?this.poll(true):this.init();};return;}const t0=Date.now(),tick=()=>{const s=Math.floor((Date.now()-t0)/1000);text.textContent='正在加载筛选结果和赛道库状态…'+(s>=3?`（已等待 ${s} 秒）`:'');};tick();this.loadTimer=setInterval(tick,1000);},
  // 2026-12-04 加载性能：增量拉取（?base=，没变的记录不重下）；构建中服务端回旧快照（stale）时 1.5 秒后补拉；读失败自动下一轮重试，成功后清掉错误提示。
  deltaBase:'',raw:null,pollError:false,
  async fetchState(){
    const base=this.raw&&this.deltaBase?'?base='+encodeURIComponent(this.deltaBase):'';
    const D=window.RootFinderDelta;let raw=await api('/api/jobs/state'+base),state=D?D.merge(this.raw,raw):raw;
    if(!state){raw=await api('/api/jobs/state');state=D?D.merge(null,raw):raw;}   // 本地缺基准（极少）：改拉全量
    this.raw=state;this.deltaBase=raw.deltaBase||'';return {state:{...state},stale:!!raw.stale};
  },
  async poll(force=false){
    if(this.polling||(!force&&curationBusy))return;this.polling=true;let again=false;
    try{
      const seq=window.rfDeleteGuard?window.rfDeleteGuard.next():0;const got=await this.fetchState();let state=got.state;again=got.stale;const aiSig=JSON.stringify([state.aiVerify?[state.aiVerify.counts,state.aiVerify.keywords,state.aiVerify.asins]:null,state.salesFill?[state.salesFill.counts,state.salesFill.state&&state.salesFill.state.paused,state.salesFill.asins]:null]),aiChanged=aiSig!==this.aiSig;this.ai=state.aiVerify||null;this.salesFill=state.salesFill||null;this.aiSig=aiSig;if(aiChanged)window.rfAiOptimistic={};
      if(this.pollError){this.pollError=false;showError('');}
      // New Doubao verdicts (aiVerify.version) re-screen rows, so they are part of the revision; queue-only changes just repaint the 待核实 section.
      const revision=JSON.stringify([state.activeJob,state.paused,state.jobs.map(j=>[j.id,j.updatedAt,j.queuePosition]),state.aiVerify?.version,state.salesFill?[state.salesFill.counts?.done||0,state.salesFill.counts?.nodata||0]:null,(state.records||[]).length]);if(!force&&revision===this.revision){if(aiChanged&&current&&typeof renderQualityPending==='function')renderQualityPending();this.renderQueue();return;}this.revision=revision;
      // Keep optimistic deletes stable until the API finishes; a stale poll must not resurrect them.
      if(window.rfDeleteGuard)state=window.rfDeleteGuard.apply(state,seq);
      this.snapshot=state;
      // attachResultSource 按原行对象缓存包装：没变的记录沿用同一批行对象，筛选缓存（screeningCache）直接命中，不再每轮重算几千行。
      const rows=state.records.flatMap(record=>record.data.opportunities.map(row=>attachResultSource(record,row)));
      current={id:'all-results',floor:0,trafficFloor:0,anomalyPercent:null,market:'US',status:state.activeJob?'running':'complete',data:{keywordRoot:'全部任务',opportunities:rows}};
      setBusy(!!state.activeJob||(!state.paused&&state.jobs.some(j=>j.queuePosition)));render();this.renderQueue();this.loading('done');
    }catch(e){if(!this.snapshot)this.loading('failed',e.message);else{this.pollError=true;showError('读取队列失败（会自动重试），云端任务可能仍在执行：'+e.message);}}finally{this.polling=false;if(again)setTimeout(()=>this.poll(true),1500);}
  },
  renderQueue(){const state=this.snapshot;if(!state)return;$('#queuePanel').hidden=false;const P=window.RootFinderPoints,qt=P?P.quotaText(state.sifQuota):'';$('#queueStatus').textContent=(state.paused?'队列已暂停':state.activeJob?'队列执行中':state.jobs.some(j=>j.queuePosition)?'等待启动下一个任务':'队列空闲')+(qt?' · '+qt:'');$('#queuePause').disabled=state.paused;$('#queueResume').disabled=!state.paused||!!state.activeJob;const allDone=state.jobs.filter(j=>j.status==='complete').sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||''))),done=allDone.slice(0,20),shown=state.jobs.filter(j=>j.status!=='complete'),wasOpen=!!$('#queueHistory')?.open;const card=j=>{const run=j.id===state.activeJob,btn=(k,t,c='')=>`<button class="small-button${c}" data-job-act="${k}" data-job-id="${esc(j.id)}">${t}</button>`,acts=[];if(j.status!=='complete'){if(run||j.queuePosition)acts.push(btn('pause',run?'暂停':'暂停'));else acts.push(btn('restart','重启'));}acts.push(btn('delete','删除',' danger'));const C=window.RootFinderQueueCost,lv=C&&C.pending(j)?C.level(j.estimate,state.sifQuota):'';return `<div class="queue-job${lv?' cost-'+lv+'-job':''}"><div><strong>${esc(j.keywordRoot)}</strong>${C&&C.pending(j)?' '+C.badge(j.estimate,state.sifQuota,esc):''} · ${esc(states[j.status]||j.status)}${j.queuePosition?' · 队列第 '+j.queuePosition+' 项':''}<small>底价 ${money(j.floor)} · 流量 ≥ ${j.trafficFloor||0} · 异常 ≥ ${j.anomalyPercent??'未设置'}% · 已处理 ${j.checked+j.skipped}/${j.count} · ${esc(dateText(j.createdAt))}${j.status!=='complete'&&P&&j.estimate?' · '+esc(P.estimateText(j.estimate)):''}${P&&j.profileSkipped?' · '+esc(P.skippedText(j.profileSkipped)):''}${P&&P.categoryText&&j.categorySkipped?' · '+esc(P.categoryText(j.categorySkipped)):''}${P&&P.duplicateText&&j.duplicateSkipped?' · '+esc(P.duplicateText(j.duplicateSkipped)):j.duplicateSkipped?' · 同义重复已跳过 '+j.duplicateSkipped:''}${P&&P.nearDuplicateText&&j.nearDuplicateSkipped?' · '+esc(P.nearDuplicateText(j.nearDuplicateSkipped)):j.nearDuplicateSkipped?' · 近义重复已跳过 '+j.nearDuplicateSkipped:''}${P&&P.ipText&&j.ipSkipped?' · '+esc(P.ipText(j.ipSkipped)):j.ipSkipped?' · IP 侵权已排除 '+j.ipSkipped:''}</small>${(run||['running','discovering'].includes(j.status))?`<div style="display:flex;gap:8px;align-items:center;margin-top:4px"><progress max="${Math.max(j.count,1)}" value="${j.checked+j.skipped}" style="width:220px"></progress><small style="display:inline">${j.status==='discovering'?'正在拓展关键词…':`已处理 ${j.checked+j.skipped}/${j.count}（${j.count?Math.round((j.checked+j.skipped)*100/j.count):0}%）${j.currentKeyword?' · 当前：'+esc(j.currentKeyword):''}`}</small></div>`:''}${j.error?`<small>${esc(j.error)}</small>`:''}${j.failed?`<small style="color:#a95832">${j.failed} 个词查询失败已跳过（已自动补查；在结果中标为失败）</small>`:''}</div><div class="queue-job-actions" style="display:flex;gap:6px;flex-shrink:0">${acts.join(' ')}</div></div>`};const C=window.RootFinderQueueCost,cs=C?C.summaryText(state.jobs,state.sifQuota):'';$('#queueJobs').innerHTML=(cs?`<p class="queue-cost-summary"><strong>${esc(cs)}</strong><br><small>${esc(C.RULE_TEXT)}</small></p>`:'')+(shown.map(card).join('')||'<p>暂无进行中的任务。输入关键词后加入队列。</p>')+(done.length?`<details id="queueHistory"${wasOpen?' open':''}><summary>历史任务（最近 ${done.length} 个${allDone.length>20?'，共 '+allDone.length+' 个':''}）</summary>${done.map(card).join('')}</details>`:'');},
  // 轮询：有任务在跑/排队时 4 秒一次，空闲 15 秒一次；页面切到后台不轮询，切回来立刻刷新一次（原来所有标签页每 4 秒各下一整包 1.5 MB）。
  interval(){const s=this.snapshot;return s&&(s.activeJob||(!s.paused&&s.jobs.some(j=>j.queuePosition)))?4000:15000;},
  watch(){clearTimeout(this.timer);const tick=()=>{this.timer=setTimeout(async()=>{if(!document.hidden)await this.poll();tick();},this.interval());};tick();if(!this.visBound){this.visBound=true;document.addEventListener('visibilitychange',()=>{if(!document.hidden)this.poll();});}this.poll();},
  async start(mode){
    if(this.adding||curationBusy||!form.reportValidity())return;
    const keywordRoot=form.elements.namedItem('root').value.trim(),priceFloor=Number(form.elements.namedItem('floor').value),id=crypto.randomUUID();
    this.adding=true;$('#submit').disabled=true;showError('');
    try{const res=await api('/api/jobs/start',{id,mode,keywordRoot,priceFloor,anomalyPercent:Number(form.elements.namedItem('anomalyPercent').value),trafficFloor:Number(form.elements.namedItem('trafficFloor').value),country:'US'});await this.poll(true);const P=window.RootFinderPoints,est=P?P.estimateText(res&&res.estimate):'';$('#queueStatus').textContent+=' · 已加入 '+keywordRoot+(est?' · '+est:'')+(historyHintMatched&&this.lastQueriedAt?` · 这个词在 ${dateText(this.lastQueriedAt)} 已经查过`:'');scheduleHistoryHint();}catch(e){showError(e.message);}finally{this.adding=false;$('#submit').disabled=false;}
  },
  abaKey:'sif-aba-last-v2',
  abaLoad(){try{let v=JSON.parse(localStorage.getItem(this.abaKey)||'null');if(!v)v=JSON.parse(localStorage.getItem('sif-aba-last-v1')||'[]');return Array.isArray(v)?v.map(x=>typeof x==='string'?{en:x,zh:''}:{en:String(x?.en||''),zh:String(x?.zh||'')}).filter(x=>x.en):[];}catch(_){return [];}},
  abaRender(){const box=$('#abaList');if(box)box.textContent=this.abaLoad().map(x=>x.zh?`${x.en}（${x.zh}）`:x.en).join('、');},
  async abaNext(){
    const btn=$('#abaNext');if(btn.disabled)return;btn.disabled=true;showError('');
    try{const body=await api('/api/aba/next-batch',{});const roots=(body.roots||[]).map(r=>({en:String(r.root||'').trim(),zh:String(r.rootZh||'').trim()})).filter(x=>x.en).slice(0,10);
      localStorage.setItem(this.abaKey,JSON.stringify(roots));this.abaRender();
    }catch(e){showError('获取关键词失败：'+e.message);}finally{btn.disabled=false;}
  },
  async resume(){try{await api('/api/jobs/resume-queue',{});await this.poll(true);}catch(e){showError(e.message);}},
  async pause(){try{await api('/api/jobs/pause',{});await this.poll(true);}catch(e){showError(e.message);}},
  async init(){
    $('#connectionStatus').textContent='正在连接阿里云…';this.loading('start');
    try{
      if(!this.token)await this.login();
      try{await api('/api/health');}catch(e){if(e.status!==401)throw e;await this.login();await api('/api/health');}
      $('#connectionStatus').textContent='阿里云已连接 · 美国站';
      $('#abaNext').hidden=false;$('#abaNext').onclick=()=>this.abaNext();this.abaRender();$('#queuePause').onclick=()=>this.pause();$('#queueResume').onclick=()=>this.resume();
      $('#queueJobs').onclick=async e=>{const b=e.target.closest('[data-job-act]');if(!b)return;const act=b.dataset.jobAct,id=b.dataset.jobId;if(b.disabled)return;b.disabled=true;b.textContent='处理中…';try{await api({pause:'/api/jobs/pause-job',restart:'/api/jobs/start',delete:'/api/jobs/delete'}[act],{id});this.poll(true);setTimeout(()=>this.poll(true),2500);}catch(err){showError(err.message);b.disabled=false;b.textContent={pause:'暂停',restart:'重启',delete:'删除'}[act];}};
      // Library keys and results load in parallel (was sequential).
      await Promise.all([refreshSavedLanes(),this.poll(true)]);this.watch();scheduleHistoryHint();
    }catch(e){this.loading('failed',e.message);showError('连接失败：'+e.message);$('#connectionStatus').textContent='阿里云暂未连接';}
  }
};
