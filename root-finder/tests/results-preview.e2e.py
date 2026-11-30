#!/usr/bin/env python3
"""e2e：结果页一键删除 50 分以下 + 黑马收藏 + 超近期上架（本地预览 :8797，只改副本）。"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import urllib.request, json, time

BASE='http://127.0.0.1:8797'
URL=BASE+'/root-finder/'
FAV=BASE+'/root-finder/favorites.html'
SHOT=Path('/workspace/rf-abovefloor/preview_results_del50/shots')
SHOT.mkdir(parents=True, exist_ok=True)
fails=[]

def check(name,ok,info=''):
    print(('ok ' if ok else 'FAIL ')+name, '' if ok else info)
    if not ok: fails.append(name)

def api(path, body=None):
    req=urllib.request.Request(BASE+path, method='GET' if body is None else 'POST')
    if body is not None:
        data=json.dumps(body).encode()
        req.add_header('Content-Type','application/json')
        req.data=data
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode())

def main():
    lanes0=api('/api/lanes')
    n0=len(lanes0['items'])
    print('library before', n0)
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True, args=['--no-sandbox','--disable-gpu'])
        page=browser.new_page(viewport={'width':1440,'height':1400})
        page.goto(URL, wait_until='domcontentloaded', timeout=60000)
        page.wait_for_selector('#resultDeleteBelow50', timeout=30000)
        page.wait_for_function("() => /（\\d+）/.test((document.querySelector('#resultDeleteBelow50')||{}).textContent||'')", timeout=60000)
        page.wait_for_selector('#resultList .lane', timeout=60000)
        btn=page.locator('#resultDeleteBelow50')
        text=btn.inner_text()
        check('button enabled with count', btn.is_enabled() and '一键删除50分以下赛道（' in text, text)
        page.screenshot(path=str(SHOT/'01-button.png'), full_page=False)
        # 只看 50 分以下
        page.locator('#scoreBelow50').check()
        page.wait_for_timeout(400)
        check('filter shows only <50 and button still enabled', btn.is_enabled() and page.locator('#resultList .lane').count()>0)
        page.screenshot(path=str(SHOT/'02-below50-filter.png'), full_page=False)
        btn.click()
        page.wait_for_selector('#resultBelow50Dialog', state='visible')
        dlg=page.locator('#resultBelow50Dialog')
        check('dialog lists names+scores and 无法撤销', page.locator('#resultBelow50List li').count()>0 and '删除后无法撤销' in dlg.inner_text() and '分' in dlg.inner_text())
        page.screenshot(path=str(SHOT/'03-dialog.png'), full_page=False)
        page.locator('#resultBelow50Cancel').click()
        page.wait_for_selector('#resultBelow50Dialog', state='hidden')

        # 超近期上架
        page.locator('#scoreBelow50').uncheck()
        page.fill('#resultSearch', '50th anniversary gift ideas')
        page.wait_for_timeout(400)
        page.wait_for_selector('#resultList .lane', timeout=15000)
        fresh=page.locator('.fresh-listing-label', has_text='超近期上架')
        check('超近期上架 label visible', fresh.count()>=1, str(fresh.count()))
        card=page.locator('article.product.fresh-listing').first
        check('fresh product has red highlight class', card.count()==1)
        card.scroll_into_view_if_needed()
        page.screenshot(path=str(SHOT/'04-fresh-listing.png'), full_page=False)

        # 黑马收藏
        page.fill('#resultSearch', '50th anniversary gifts')
        page.wait_for_timeout(400)
        # exact-ish: the lane name span
        lane=page.locator('#resultList .lane', has=page.locator('.lane-name span', has_text='50th anniversary gifts'))
        # there may be several; prefer the one that is exactly that keyword
        target=None
        for i in range(lane.count()):
            name=lane.nth(i).locator('.lane-name > label span').first.inner_text().strip()
            if name=='50th anniversary gifts':
                target=lane.nth(i); break
        if target is None and lane.count():
            target=lane.first
        check('found 50th anniversary gifts lane', target is not None)
        horse_btn=None
        if target is not None:
            # a product that has 黑马 label and a favorite button
            prod=target.locator('article.product', has=page.locator('.anomaly-label', has_text='黑马'))
            check('黑马 product has favorite button', prod.count()>=1 and prod.first.locator('[data-favorite]').count()>=1, str(prod.count()))
            if prod.count():
                horse_btn=prod.first.locator('[data-favorite]').first
                horse_btn.scroll_into_view_if_needed()
                page.screenshot(path=str(SHOT/'05-horse-favorite-button.png'), full_page=False)
                key=horse_btn.get_attribute('data-favorite')
                # if already on, click to off then on
                if 'is-on' in (horse_btn.get_attribute('class') or '') or horse_btn.inner_text().find('♥')>=0:
                    # FavoriteUI uses class or text; just read keys via API after toggle to on
                    pass
                horse_btn.click()
                page.wait_for_timeout(800)
                # ensure favorited: click again if the toast says 已取消
                toast=(page.locator('#favoriteNotice').inner_text() if page.locator('#favoriteNotice').count() else '')
                if '已取消' in toast:
                    horse_btn.click()
                    page.wait_for_timeout(800)
                    toast=page.locator('#favoriteNotice').inner_text() if page.locator('#favoriteNotice').count() else ''
                check('favorited 黑马 shows 潜力单品 toast', '潜力单品' in toast or '已收藏' in toast, toast)
                asin=key.split(':')[-1] if key else ''
                page.goto(FAV, wait_until='domcontentloaded', timeout=30000)
                page.wait_for_selector('#favorites', timeout=20000)
                if asin:
                    page.fill('#search', asin)
                    page.wait_for_timeout(300)
                check('favorited 黑马 appears in 潜力单品', page.locator('#favorites .lane').count()>=1 and asin in page.locator('#favorites').inner_text(), asin)
                page.screenshot(path=str(SHOT/'06-favorites-has-horse.png'), full_page=False)
                page.locator('#favorites [data-remove]').first.click()
                page.wait_for_timeout(600)
                if asin:
                    page.fill('#search', asin)
                    page.wait_for_timeout(300)
                gone=page.locator('#favorites .lane').count()==0 or (asin and asin not in page.locator('#favorites').inner_text())
                check('can unfavorite from 潜力单品', gone or '已取消收藏' in page.locator('#notice').inner_text())
                page.screenshot(path=str(SHOT/'07-favorites-unfavorited.png'), full_page=False)

        # 确认删除 <50
        page.goto(URL, wait_until='domcontentloaded', timeout=60000)
        page.wait_for_function("() => /（\\d+）/.test((document.querySelector('#resultDeleteBelow50')||{}).textContent||'')", timeout=60000)
        page.locator('#resultDeleteBelow50').click()
        page.locator('#resultBelow50Confirm').click()
        page.wait_for_function("() => (document.querySelector('#curationMessage')||{}).textContent.includes('已删除')", timeout=30000)
        notice=page.locator('#curationMessage').inner_text()
        check('notice without undo', '50 分以下赛道' in notice and page.locator('#curationMessage button').count()==0, notice)
        page.wait_for_timeout(500)
        # button should be disabled now (none left)
        left=page.locator('#resultDeleteBelow50').inner_text()
        check('after delete, no remaining <50 (button disabled or 0)', (not page.locator('#resultDeleteBelow50').is_enabled()) or '（0）' in left, left)
        page.screenshot(path=str(SHOT/'08-after-delete.png'), full_page=False)
        n1=len(api('/api/lanes')['items'])
        check('library count unchanged', n1==n0, f'{n0} -> {n1}')
        browser.close()
    if fails:
        raise SystemExit(1)
    print('results-preview e2e ok')

if __name__=='__main__':
    main()
