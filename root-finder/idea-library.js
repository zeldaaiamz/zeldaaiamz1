// 赛道库 · 思路参考库（2026-12-04）的纯逻辑：筛选/排序/备注自动保存。页面接线在 library.js。node root-finder/tests/idea-library.test.js 测。
(function(root){
  'use strict';
  const SORTS=[['added_desc','按加入时间（新→旧）'],['added_asc','按加入时间（旧→新）'],['score_desc','按评分（高→低）'],['keyword_asc','按关键词（A→Z）'],['note_desc','按备注最近编辑']];
  const ONLY=[['','全部条目'],['noted','只看已写备注'],['unnoted','只看还没写备注'],['removed','只看已从赛道库移除的']];
  const NOTE_MAX=4000;
  // 活赛道用 /api/lanes 里最新的数据；赛道已被删则用服务端给的快照（removed）。都没有（刚在别处加入、本页还没刷新）返回 null。
  function laneFor(entry,byId){return byId.get(entry.laneId)||entry.lane||null;}
  function searchText(entry,lane,note){const l=lane||{};return [entry.keyword,l.keyword,l.translation,l.topic||entry.topic,note??entry.note,l.note,(l.aliases||[]).join(' ')].filter(Boolean).join(' ').toLowerCase();}
  function scoreOf(lane){const s=lane&&lane.score&&lane.score.score;return typeof s==='number'&&Number.isFinite(s)?s:null;}
  function topicOf(entry,lane){return (lane&&lane.topic)||entry.topic||'';}
  function view(entries,byId,o={}){
    const q=String(o.q||'').trim().toLowerCase(),noteOf=o.noteOf||(e=>e.note);
    let rows=entries.filter(e=>{const lane=laneFor(e,byId),note=noteOf(e);
      if(o.topic&&topicOf(e,lane)!==o.topic)return false;
      if(o.only==='removed'&&!e.removed)return false;
      if(o.only==='noted'&&!String(note||'').trim())return false;
      if(o.only==='unnoted'&&String(note||'').trim())return false;
      return !q||searchText(e,lane,note).includes(q);});
    const time=(a,b)=>String(b.addedAt).localeCompare(String(a.addedAt));
    const by={added_desc:time,added_asc:(a,b)=>-time(a,b),
      score_desc:(a,b)=>{const x=scoreOf(laneFor(a,byId)),y=scoreOf(laneFor(b,byId));return (x===null)-(y===null)||(x!==null&&y!==null&&y-x)||time(a,b);},
      keyword_asc:(a,b)=>String(a.keyword).localeCompare(String(b.keyword),'en',{sensitivity:'base'})||time(a,b),
      note_desc:(a,b)=>String(b.noteUpdatedAt).localeCompare(String(a.noteUpdatedAt))||time(a,b)};
    return rows.slice().sort(by[o.sort]||by.added_desc);
  }
  function summary(rows){const rm=rows.filter(e=>e.removed).length,noted=rows.filter(e=>String(e.note||'').trim()).length;return `${rows.length} 条`+(noted?` · 已写备注 ${noted} 条`:'')+(rm?` · 已从赛道库移除 ${rm} 条`:'');}
  // 备注自动保存：停止输入 delay 毫秒后保存；同一条同一时间只发一个请求，保存中又改了就接着再存最新的；失败自动重试几次，之后停在「失败」等人点重试。
  // 状态：idle / dirty / saving / saved / failed（onState(id,state,info)）。
  function createSaver(o){
    const delay=o.delay??800,retries=o.retries??[3000,8000,20000],set=o.setTimeout||setTimeout,clear=o.clearTimeout||clearTimeout,now=o.now||(()=>new Date());
    const S=new Map(); // id -> {latest, saved, state, timer, running, tries, waiters}
    const get=id=>{let s=S.get(id);if(!s){s={latest:null,saved:null,state:'idle',timer:null,running:false,tries:0,waiters:[]};S.set(id,s);}return s;};
    const emit=(id,s,state,info)=>{s.state=state;o.onState&&o.onState(id,state,info||{});};
    async function run(id){
      const s=get(id);if(s.running)return;s.running=true;clear(s.timer);s.timer=null;
      try{
        while(s.latest!==null&&s.latest!==s.saved){
          const text=s.latest;emit(id,s,'saving');
          try{const out=await o.save(id,text);s.saved=text;s.tries=0;if(s.latest===text){emit(id,s,'saved',{at:now(),out});}}
          catch(e){const wait=retries[s.tries++];emit(id,s,'failed',{error:e&&e.message||String(e),retryInMs:wait===undefined?null:wait});if(wait!==undefined)s.timer=set(()=>{s.timer=null;run(id);},wait);break;}
        }
      }finally{s.running=false;const w=s.waiters.splice(0);w.forEach(f=>f(s.state));}
    }
    return {
      input(id,text){const s=get(id);s.latest=String(text);if(s.saved===null)s.saved=s.saved;clear(s.timer);s.tries=0;if(s.latest===s.saved&&!s.running){emit(id,s,'saved',{at:now(),unchanged:true});return;}emit(id,s,'dirty');s.timer=set(()=>{s.timer=null;run(id);},delay);},
      baseline(id,text){const s=get(id);s.saved=String(text);if(s.latest===null)s.latest=String(text);},
      // 立刻保存（失焦、关页、移除前）。返回最终状态。
      flush(id){const s=get(id);if(s.latest===null||s.latest===s.saved&&!s.running)return Promise.resolve(s.state);clear(s.timer);s.timer=null;return new Promise(res=>{s.waiters.push(res);run(id);});},
      retry(id){const s=get(id);s.tries=0;return this.flush(id);},
      flushAll(){return Promise.all([...S.keys()].map(id=>this.flush(id)));},
      latest(id){const s=S.get(id);return s&&s.latest!==null&&s.latest!==s.saved?s.latest:null;},   // 还没存上的文字（刷新列表时别覆盖）
      state(id){return get(id).state;},
      unsaved(){return [...S.entries()].filter(([,s])=>s.latest!==null&&s.latest!==s.saved).map(([id])=>id);},
      forget(id){const s=S.get(id);if(s){clear(s.timer);S.delete(id);}}
    };
  }
  // 服务端单次最多收 200 条；全选后批量加入可能超过，前端按 200 一批依次发
  function chunk(ids,n=200){const out=[];for(let i=0;i<ids.length;i+=n)out.push(ids.slice(i,i+n));return out;}
  const api={chunk,SORTS,ONLY,NOTE_MAX,laneFor,searchText,topicOf,scoreOf,view,summary,createSaver};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.IdeaLibrary=api;
})(typeof window!=='undefined'?window:globalThis);
