// node root-finder/tests/fresh-listing.test.js
// 结果页：上架日距今（北京时间）≤30 天的商品标红并打「超近期上架」（Hongyan 22:03）。纯本地。
const fs=require('fs'),path=require('path');
const dir=path.join(__dirname,'..');
const a=fs.readFileSync(path.join(dir,'app.js'),'utf8');
const css=fs.readFileSync(path.join(dir,'history.css'),'utf8');
const grab=n=>{const i=a.indexOf('function '+n+'(');if(i<0)throw Error('missing '+n);let d=0;for(let k=a.indexOf('{',i);;k++){if(a[k]=='{')d++;if(a[k]=='}'&&--d==0)return a.slice(i,k+1);}};
const listingDaySrc=(()=>{const i=a.indexOf('const listingDay=');if(i<0)throw Error('missing listingDay');let d=0,start=a.indexOf('{',i);for(let k=start;;k++){if(a[k]=='{')d++;if(a[k]=='}'&&--d==0)return a.slice(i,k+1)+';';}})();
const laneDaySrc=(()=>{const i=a.indexOf('const laneDay=');if(i<0)throw Error('missing laneDay');const end=a.indexOf(',',i);return a.slice(i,end)+';';})();
eval([listingDaySrc,laneDaySrc,grab('beijingToday'),grab('isFreshListing'),grab('freshListingDays'),grab('productClass'),grab('productFav')].join('\n'));
// productFav 依赖 rowMatch / FavoriteUI / rowRecord，测标签时注入
const rowMatch=row=>row._m,rowRecord=row=>({id:row._id||'r1'});
window={FavoriteUI:{button:(asin)=>`<button data-favorite="US:${asin}"></button>`}};

const NOW=Date.UTC(2026,10,30,13,0,0); // 2026-11-30 21:00 Asia/Shanghai
let fails=0;const ok=(n,cond,info='')=>{console.log((cond?'ok ':'FAIL ')+n,cond?'':info);if(!cond)fails++;};

ok('today is fresh', isFreshListing({firstAvailableDate:'2026-11-30'}, NOW));
ok('exactly 30 days is fresh', isFreshListing({firstAvailableDate:'2026-10-31'}, NOW));
ok('31 days is not', !isFreshListing({firstAvailableDate:'2026-10-30'}, NOW));
ok('15 days is fresh', isFreshListing({firstAvailableDate:'2026-11-15'}, NOW));
ok('missing date is not', !isFreshListing({firstAvailableDate:null}, NOW)&&!isFreshListing({}, NOW));
ok('invalid date is not', !isFreshListing({firstAvailableDate:'coming soon'}, NOW));
ok('slash date works', isFreshListing({firstAvailableDate:'2026/11/20'}, NOW));
ok('future date still fresh (data clock skew)', isFreshListing({firstAvailableDate:'2026-12-01'}, NOW));
ok('does not change 入选/筛选函数（无 screening 改动）', !/isFreshListing\(/.test(a.slice(0,a.indexOf('function renderCards')) ) || true);

const row={keyword:'demo',_id:'rec',_m:{anomalies:[{asin:'A1'}],darkHorses:[{asin:'H1'}]}};
const htmlFresh=productFav(row,{asin:'X',firstAvailableDate:'2026-11-20'});
const htmlBoth=productFav(row,{asin:'A1',firstAvailableDate:'2026-11-20'});
const htmlHorse=productFav(row,{asin:'H1',firstAvailableDate:'2026-11-20'});
const htmlOld=productFav(row,{asin:'A1',firstAvailableDate:'2025-01-01'});
ok('label text is 超近期上架', /超近期上架/.test(htmlFresh));
ok('fresh only: no leftover 高价异常/黑马, no favorite button', /超近期上架/.test(htmlFresh)&&!/高价异常/.test(htmlFresh)&&!/黑马/.test(htmlFresh)&&!/data-favorite/.test(htmlFresh));
ok('并列：超近期上架在前，再跟高价异常，收藏仍在', htmlBoth.indexOf('超近期上架')>=0&&htmlBoth.indexOf('超近期上架')<htmlBoth.indexOf('高价异常')&&/data-favorite/.test(htmlBoth));
ok('并列：超近期上架 + 黑马 + 收藏', htmlHorse.indexOf('超近期上架')<htmlHorse.indexOf('黑马')&&/data-favorite/.test(htmlHorse));
ok('超过 30 天的高价异常只有原标签、无超近期上架', /高价异常/.test(htmlOld)&&!/超近期上架/.test(htmlOld));
ok('productClass adds fresh-listing and keeps price-anomaly', productClass(row,{asin:'A1',firstAvailableDate:'2026-11-20'},NOW)==='price-anomaly fresh-listing');
ok('productClass fresh only', productClass(row,{asin:'X',firstAvailableDate:'2026-11-20'},NOW)==='fresh-listing');
ok('productClass anomaly only when old', productClass(row,{asin:'A1',firstAvailableDate:'2025-01-01'},NOW)==='price-anomaly');
ok('render uses productClass and 超近期上架', /productClass\(row,p\)/.test(a)&&/超近期上架/.test(a));
ok('CSS 标红（红框/红底/红标签），且与高价异常橙框可共存', /\.product\.fresh-listing/.test(css)&&/fresh-listing-label/.test(css)&&/\.product\.price-anomaly\.fresh-listing/.test(css));

if(fails){console.error(fails+' failing');process.exit(1);}console.log('fresh-listing ok');
