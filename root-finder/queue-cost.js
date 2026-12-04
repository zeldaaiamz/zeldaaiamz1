'use strict';
// 待查询词根的预计花费高亮（Hongyan 2026-12-04 11:04「待查询的词根，如果预计花费点数很多，要高亮显示」）。
// 点数用服务端现有估算（sif_quota.estimate：剩余待查词数 × 每词预期点数 + 拓词点数），这里只分档、不重算。
// 分档：预计 ≥ 2000 点，或超过当前 SIF 余额的 1/4 → 红「花费很高」；1000–1999 点 → 黄「花费偏高」；其余不标。
// 依据：历史 66 个词根入队预估的中位数约 620 点、75% 分位约 1300 点、90% 分位约 2800 点；
// 150 点是「测试花费」的审批线，正常查一个词根中位数就有约 620 点，用 150 当高亮线会让几乎每个词根都标红，失去提示意义。
(function(root){
  const HIGH=2000,MID=1000,QUOTA_SHARE=0.25;
  const pending=j=>j&&j.status!=='complete'&&j.status!=='cancelled';
  function points(e){return e&&Number.isFinite(e.expectedPoints)?e.expectedPoints:null;}
  function level(e,quota){
    const p=points(e);if(p==null||p<=0)return '';
    const rem=quota&&typeof quota.remaining==='number'?quota.remaining:null;
    if(p>=HIGH||(rem!=null&&rem>0&&p>=rem*QUOTA_SHARE))return 'high';
    return p>=MID?'mid':'';
  }
  function reason(e,quota){
    const p=points(e),lv=level(e,quota),rem=quota&&typeof quota.remaining==='number'?quota.remaining:null;
    if(lv==='high')return p>=HIGH?`预计约 ${p} 点，≥ ${HIGH} 点`:`预计约 ${p} 点，超过 SIF 余额（${rem} 点）的 1/4`;
    if(lv==='mid')return `预计约 ${p} 点，${MID}–${HIGH-1} 点`;
    return '';
  }
  function badge(e,quota,esc){
    const lv=level(e,quota),p=points(e);if(p==null)return '';
    const t=lv==='high'?'花费很高':lv==='mid'?'花费偏高':'预计';
    const title=(reason(e,quota)||`预计约 ${p} 点`)+(e.maxPoints!=null?`；最多 ${e.maxPoints} 点`:'');
    return `<span class="cost-chip${lv?' cost-'+lv:''}" title="${esc(title)}">${t} · 约 ${p} 点</span>`;
  }
  function summary(jobs,quota){
    const list=(jobs||[]).filter(j=>pending(j)&&points(j.estimate)!=null);
    const total=list.reduce((s,j)=>s+points(j.estimate),0),high=list.filter(j=>level(j.estimate,quota)==='high').length,mid=list.filter(j=>level(j.estimate,quota)==='mid').length;
    return {count:list.length,total,high,mid};
  }
  function summaryText(jobs,quota){
    const s=summary(jobs,quota);if(!s.count)return '';
    return `待查 ${s.count} 个词根，合计预计约 ${s.total} 点`+(s.high?` · ${s.high} 个花费很高`:'')+(s.mid?` · ${s.mid} 个花费偏高`:'');
  }
  const RULE_TEXT=`高亮规则：预计 ≥ ${HIGH} 点或超过 SIF 余额的 1/4 标红，${MID}–${HIGH-1} 点标黄（历史词根中位数约 620 点；150 点审批线几乎每个词根都会超过，所以不用它来标）。点数是服务端按剩余待查词数做的预计值，悬停可看最多点数。`;
  const api={HIGH,MID,QUOTA_SHARE,level,reason,badge,summary,summaryText,pending,RULE_TEXT};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RootFinderQueueCost=api;
})(typeof window!=='undefined'?window:globalThis);
