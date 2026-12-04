// node root-finder/tests/results-delete-below-50.test.js
// 结果页「符合条件的赛道」一键删除 50 分以下 + 黑马收藏（Hongyan t536u / 21:55）。纯本地，不联网。
const fs=require('fs'),path=require('path');
const dir=path.join(__dirname,'..');
const h=fs.readFileSync(path.join(dir,'index.html'),'utf8');
const a=fs.readFileSync(path.join(dir,'app.js'),'utf8');
let fails=0;const ok=(n,cond,info='')=>{console.log((cond?'ok ':'FAIL ')+n,cond?'':info);if(!cond)fails++;};

ok('library.html was not given a 一键删除50分以下 button (AC-7 重做：赛道库不删)', !/id="deleteBelow50"/.test(fs.readFileSync(path.join(dir,'library.html'),'utf8')));
ok('results page has 一键删除50分以下赛道 next to 删除所选', /id="resultDeleteBelow50"/.test(h)&&/一键删除50分以下赛道/.test(h)&&h.indexOf('resultBulkDelete')<h.indexOf('resultDeleteBelow50'));
ok('只看 50 分以下 control on results tools', /id="scoreBelow50"/.test(h)&&/只看 50 分以下/.test(h));
ok('confirm dialog lists names, scores, count, 无法撤销', /id="resultBelow50Dialog"/.test(h)&&/id="resultBelow50List"/.test(h)&&/id="resultBelow50Summary"/.test(h)&&/删除后无法撤销/.test(h));
ok('uses LaneScore.valid and strict <50 on result scores', /function belowFiftyResult\(/.test(a)&&/LaneScore\.valid\(/.test(a)&&/rowScore\(/.test(a)&&/\.score\s*<\s*50/.test(a));
ok('posts /api/results/delete-below-score threshold 50 confirm true', /\/api\/results\/delete-below-score/.test(a)&&/threshold:\s*50/.test(a)&&/confirm:\s*true/.test(a));
ok('success notice has no undoId', /已删除 \$\{out\.deleted\} 条 50 分以下赛道/.test(a)&&!/delete-below-score[\s\S]{0,600}undoId/.test(a));
ok('delete only pending unsaved (符合条件块), not library lanes', /pendingLanes\(/.test(a)&&!/\/api\/lanes\/delete-below-score/.test(a));
ok('cache bust app.js del50-res', /app\.js\?v=(?:del50-res-1|near-dup-1|signal-seen-1|loadperf-1|manual-1)/.test(h));

// 黑马收藏：与高价异常同一 FavoriteUI.button
ok('helper productFav or equivalent adds FavoriteUI.button for 黑马', /function productFav\(/.test(a)||(/darkHorses[\s\S]{0,400}FavoriteUI\.button/.test(a)));
ok('高价异常仍有收藏按钮', /FavoriteUI\.button\(p\.asin/.test(a));
ok('不再只给高价异常商品加收藏（黑马也能收藏）', !/\$\{rowMatch\(row\)\.anomalies\.some\(a=>a\.asin===p\.asin\)\?'<span class="anomaly-label">高价异常<\/span>' \+ window\.FavoriteUI\.button/.test(a.replace(/\s+/g,' ')));

if(fails){console.error(fails+' failing');process.exit(1);}console.log('results-delete-below-50 fe ok');
