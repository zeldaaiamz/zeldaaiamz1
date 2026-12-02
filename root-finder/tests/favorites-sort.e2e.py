#!/usr/bin/env python3
"""e2e：潜力单品排序（销量/上架时间/纸类优先）与评价数量展示。本地预览 :8810，只读快照。"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, urllib.request

BASE='http://127.0.0.1:8810'
URL=BASE+'/root-finder/favorites.html'
SHOT=Path('/workspace/rf-abovefloor/preview_fav_sort/shots')
SHOT.mkdir(parents=True, exist_ok=True)
fails=[]

def check(name, ok, info=''):
    print(('ok ' if ok else 'FAIL ')+name, '' if ok else info)
    if not ok: fails.append(name+(' '+info if info else ''))

def api(path):
    with urllib.request.urlopen(BASE+path, timeout=30) as r:
        return json.loads(r.read().decode())

def first_asins(page, n=5):
    return page.locator('#favorites article.lane a[href*="/dp/"]').evaluate_all(
        f'(els) => els.slice(0,{n}).map(a => (a.getAttribute("href")||"").match(/dp\\/([A-Z0-9]{{10}})/)||[]).map(m=>m[1]).filter(Boolean)'
    )

def main():
    health=api('/api/health')
    check('health preview', health.get('ok') and health.get('mode')=='preview-fav-sort', str(health))
    data=api('/api/favorites')
    items=data['items']
    check('91 active favorites', len(items)==91, str(len(items)))
    filled=next(x for x in items if x['asin']=='B0DJ3JVNJY')
    check('expired cache still fills reviews/sales/date', filled['product'].get('monthlyPurchases')==1000 and filled['product'].get('ratingCount')==250 and filled['product'].get('firstAvailableDate')=='2024-09-27')
    check('material present', all('material' in x and x['material'].get('label') for x in items))
    expect={'sales':'B0GPY41JGK','listed':'B0H3P9GJCV','paper':'B0GX1242YR'}
    for mode, asin in expect.items():
        got=api('/api/favorites?sort='+mode)['items'][0]['asin']
        check('api first '+mode, got==asin, got)

    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True, args=['--no-sandbox','--disable-gpu'])
        page=browser.new_page(viewport={'width':1440,'height':1400})
        errs=[]
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.goto(URL, wait_until='domcontentloaded', timeout=60000)
        page.wait_for_selector('#favorites article.lane', timeout=30000)
        page.wait_for_function("() => /评价/.test(document.querySelector('#favorites')?.innerText||'')", timeout=15000)
        check('sort control present', page.locator('#sort').count()==1)
        check('default is 最近收藏', page.locator('#sort').input_value()=='recent')
        check('review count visible', '评价' in page.locator('#favorites article.lane').first.inner_text())
        check('meta has 月销量 and 上架', all(k in page.locator('#favorites article.lane').first.inner_text() for k in ('月销量','上架','评价')))
        page.screenshot(path=str(SHOT/'01-recent.png'), full_page=False)

        for mode, filename, asin in (
            ('sales','02-sales.png','B0GPY41JGK'),
            ('listed','03-listed.png','B0H3P9GJCV'),
            ('paper','04-paper.png','B0GX1242YR'),
        ):
            page.select_option('#sort', mode)
            page.wait_for_timeout(400)
            asins=first_asins(page, 3)
            check('ui first '+mode, asins and asins[0]==asin, str(asins))
            check('评价 still visible after '+mode, '评价' in page.locator('#favorites article.lane').first.inner_text())
            page.screenshot(path=str(SHOT/filename), full_page=False)

        # scroll a paper card? already first. also a mid-page shot of paper list
        page.screenshot(path=str(SHOT/'05-paper-full.png'), full_page=True)
        check('no page errors', not errs, str(errs))
        browser.close()
    if fails:
        raise SystemExit('FAILED: '+'; '.join(fails))
    print('favorites-sort e2e ok')

if __name__=='__main__':
    main()
