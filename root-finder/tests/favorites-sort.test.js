// node root-finder/tests/favorites-sort.test.js
'use strict';
const fs=require('fs'),path=require('path'),assert=require('assert');
const dir=path.join(__dirname,'..');
const sortPath=path.join(dir,'favorites-sort.js');
assert.ok(fs.existsSync(sortPath),'favorites-sort.js 应存在');
const fsApi=require(sortPath);

const item=(asin,title,{sales=null,reviews=null,listed=null,updated='2026-12-01T00:00:00+00:00',material}={})=>{
  const product={asin,title,price:12,monthlyPurchases:sales,ratingCount:reviews,firstAvailableDate:listed};
  return {id:'US:'+asin,asin,market:'US',product,updatedAt:updated,material:material||fsApi.materialOf(product)};
};

// 前端不重复实现 paper.title_class，材质以后端 listing 下发的 material 为准。
assert.equal(fsApi.materialOf({material:{level:'paper',label:'纸类'}}).level,'paper');
assert.equal(fsApi.materialOf({material:{level:'maybe',label:'可能纸类'}}).label,'可能纸类');
assert.equal(fsApi.materialOf({title:''}).level,'unknown');
assert.equal(fsApi.materialOf({}).label,'材质未知');

const salesRows=[
  item('B0SALES0001','A',{sales:100,updated:'2026-12-02T00:00:00+00:00'}),
  item('B0SALES0002','B',{sales:1000,updated:'2026-11-01T00:00:00+00:00'}),
  item('B0SALES0003','C',{sales:null,updated:'2026-12-03T00:00:00+00:00'}),
  item('B0SALES0004','D',{sales:1000,updated:'2026-12-01T00:00:00+00:00'}),
];
assert.deepEqual(fsApi.sortItems(salesRows,'sales').map(x=>x.asin),['B0SALES0004','B0SALES0002','B0SALES0001','B0SALES0003']);

const dateRows=[
  item('B0DATE00001','A',{listed:'2026-01-01',updated:'2026-12-03T00:00:00+00:00'}),
  item('B0DATE00002','B',{listed:'2026-10-18',updated:'2026-11-01T00:00:00+00:00'}),
  item('B0DATE00003','C',{listed:null,updated:'2026-12-04T00:00:00+00:00'}),
  item('B0DATE00004','D',{listed:'',updated:'2026-12-05T00:00:00+00:00'}),
];
assert.deepEqual(fsApi.sortItems(dateRows,'listed').map(x=>x.asin),['B0DATE00002','B0DATE00001','B0DATE00004','B0DATE00003']);

const paperRows=[
  item('B0NONE00001','Stainless Steel Turkey Roasting Pan with Lid',{sales:9000,listed:'2026-10-01',material:{level:'none',label:'其他'}}),
  item('B0PAPER0001','Handmade Scrapbook Journal',{sales:200,listed:'2026-01-01',material:{level:'paper',label:'纸类'}}),
  item('B0PAPER0002','Birthday Greeting Card Pack',{sales:2000,listed:'2026-02-01',material:{level:'paper',label:'纸类'}}),
  item('B0MAYBE0001','Advent Calendar',{sales:30000,listed:'2026-03-01',material:{level:'maybe',label:'可能纸类'}}),
  item('B0UNK000001','',{sales:8000,listed:'2026-09-01',material:{level:'unknown',label:'材质未知'}}),
];
assert.deepEqual(fsApi.sortItems(paperRows,'paper').map(x=>x.asin),['B0PAPER0002','B0PAPER0001','B0MAYBE0001','B0NONE00001','B0UNK000001']);

const recent=[item('B0OLD000001','A',{updated:'2026-11-01T00:00:00+00:00'}),item('B0NEW000001','B',{updated:'2026-12-01T00:00:00+00:00'})];
assert.deepEqual(fsApi.sortItems(recent,'recent').map(x=>x.asin),['B0NEW000001','B0OLD000001']);
assert.deepEqual(fsApi.sortItems(recent).map(x=>x.asin),['B0NEW000001','B0OLD000001']);

// 评价数量不参与排序
const rev=[
  item('B0REV000001','Handmade Scrapbook Journal',{sales:10,reviews:9999,listed:'2026-01-01',material:{level:'paper',label:'纸类'}}),
  item('B0REV000002','Birthday Greeting Card Pack',{sales:20,reviews:1,listed:'2026-02-01',material:{level:'paper',label:'纸类'}}),
];
assert.deepEqual(fsApi.sortItems(rev,'sales').map(x=>x.asin),['B0REV000002','B0REV000001']);

const meta=fsApi.metaLine({product:{monthlyPurchases:1000,ratingCount:250,firstAvailableDate:'2026-10-04'},material:{level:'paper',label:'纸类'}});
assert.match(meta,/月销量/);
assert.match(meta,/1,000|1000/);
assert.match(meta,/上架/);
assert.match(meta,/2026-10-04/);
assert.match(meta,/评价/);
assert.match(meta,/250/);
assert.match(meta,/纸类/);
assert.doesNotMatch(meta,/评价数量不|sort/);
const missing=fsApi.metaLine({product:{},material:{level:'unknown',label:'材质未知'}});
assert.match(missing,/月销量缺失/);
assert.match(missing,/上架时间缺失/);
assert.match(missing,/评价数量缺失/);
assert.match(missing,/材质未知/);
// 评价数字 0 是有效值，不是缺失
assert.match(fsApi.metaLine({product:{monthlyPurchases:0,ratingCount:0,firstAvailableDate:'2024-01-01'},material:{level:'none',label:'其他'}}),/评价[^<]*0/);
assert.doesNotMatch(fsApi.metaLine({product:{monthlyPurchases:0,ratingCount:0,firstAvailableDate:'2024-01-01'},material:{level:'none',label:'其他'}}),/>其他</);

const html=fs.readFileSync(path.join(dir,'favorites.html'),'utf8');
assert.match(html,/id="sort"/);
assert.match(html,/value="recent"/);
assert.match(html,/value="sales"/);
assert.match(html,/value="listed"/);
assert.match(html,/value="paper"/);
assert.match(html,/最近收藏/);
assert.match(html,/销量从高到低/);
assert.match(html,/上架时间从新到旧/);
assert.match(html,/纸制品类优先/);
assert.match(html,/favorites-sort\.js\?v=fav-sort-2/);
assert.match(html,/favorites\.js\?v=fav-sort-2/);

const src=fs.readFileSync(path.join(dir,'favorites.js'),'utf8');
assert.match(src,/FavoritesSort\.sortItems/);
assert.match(src,/FavoritesSort\.metaLine/);
assert.match(src,/\$\('#sort'\)/);
assert.doesNotMatch(src,/ratingCount\s*[<>]=|monthlyPurchases\s*[<>]=/); // 评价不参与前端临时比较逻辑以外的误用即可；排序走模块

assert.equal(typeof fsApi.sifReverseUrl,'function');
assert.equal(fsApi.sifReverseUrl('B0GPY41JGK','US'),'https://www.sif.com/reverse?asin=B0GPY41JGK&country=US');
assert.equal(fsApi.sifReverseUrl('b0gpy41jgk','us'),'https://www.sif.com/reverse?asin=B0GPY41JGK&country=US');
assert.equal(fsApi.sifReverseUrl('B0GPY41JGK'),'https://www.sif.com/reverse?asin=B0GPY41JGK&country=US');
assert.equal(fsApi.sifReverseUrl(''),'');
assert.equal(fsApi.sifReverseUrl('bad'),'');
assert.equal(fsApi.sifReverseLink('B0GPY41JGK','US'),'<a class="sif-reverse" href="https://www.sif.com/reverse?asin=B0GPY41JGK&amp;country=US" target="_blank" rel="noopener noreferrer" title="在新标签打开 SIF 反查流量词，并自动填入该 ASIN（已登录时会自动查询，可能消耗 SIF 点数）">SIF 反查</a>');
assert.equal(fsApi.sifReverseLink('<img>','US'),'');
assert.match(src,/FavoritesSort\.sifReverseLink/);
assert.match(src,/favorite-footer/);
assert.match(html,/\.sif-reverse|favorite-footer/);
console.log('favorites-sort frontend ok');
