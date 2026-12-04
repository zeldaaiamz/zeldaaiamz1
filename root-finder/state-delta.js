'use strict';
// /api/jobs/state 增量合并（2026-12-04 加载性能）：服务端对带 ?base= 的请求，没变的记录只回 {id,unchanged:true}，
// 没变的 aiVerify / salesFill 省掉（xxxUnchanged:true）。这里用上一份完整状态补回来；补不齐返回 null，调用方改拉全量。
(function(root){
  function merge(prev,raw){
    if(!raw||typeof raw!=='object')return null;
    const out={...raw};delete out.delta;
    if(raw.delta){
      if(!prev)return null;
      const byId=new Map((prev.records||[]).map(r=>[r.id,r]));
      const recs=(raw.records||[]).map(r=>r&&r.unchanged?byId.get(r.id):r);
      if(recs.some(r=>!r))return null;
      out.records=recs;
      for(const k of ['aiVerify','salesFill'])if(raw[k+'Unchanged']){if(!(k in prev))return null;out[k]=prev[k];}
    }
    delete out.aiVerifyUnchanged;delete out.salesFillUnchanged;
    return out;
  }
  const api={merge};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RootFinderDelta=api;
})(typeof window!=='undefined'?window:globalThis);
