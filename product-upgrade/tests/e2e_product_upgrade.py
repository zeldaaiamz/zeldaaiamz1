#!/usr/bin/env python3
"""Browser e2e for product-upgrade. Uses local static server + demo data; github.io host mapped to loopback for auth tests. No paid SIF/VOC calls."""
import asyncio, json, re
from pathlib import Path
from playwright.async_api import async_playwright

OUT = Path('/workspace/product-upgrade-preview/test')
OUT.mkdir(parents=True, exist_ok=True)
BASE = 'http://127.0.0.1:8777/product-upgrade/'
LOG = []

async def shot(page, name, wait=None):
    if wait:
        await page.wait_for_selector(wait, timeout=15000)
    await page.wait_for_timeout(300)
    path = OUT / name
    await page.screenshot(path=str(path), full_page=True)
    print('saved', path.name, path.stat().st_size)
    return path

async def new_page(browser, w=1280, h=900, extra=None):
    ctx = await browser.new_context(viewport={'width': w, 'height': h})
    page = await ctx.new_page()
    logs = []
    page.on('console', lambda m: logs.append({'type': m.type, 'text': m.text}))
    page.on('pageerror', lambda e: logs.append({'type': 'pageerror', 'text': str(e)}))
    page._e2e_logs = logs
    return page

def js_errors(logs):
    return [x for x in logs if x.get('type') in ('error', 'pageerror')
            and 'm.media-amazon.com' not in x.get('text', '')
            and 'ERR_CONNECTION' not in x.get('text', '')
            and 'Failed to load resource' not in x.get('text', '')]

async def main():
    results = {}
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        # E1 deeplink + E2 pick
        page = await new_page(browser)
        url = BASE + '?kw=stain%20glass%20puzzle%20suncatcher&market=US&lane=2e14d6a36a08021128a6f819110444ed&view=pick'
        resp = await page.goto(url, wait_until='networkidle', timeout=60000)
        await shot(page, 'e2e-entry-deeplink.png', '#product-grid .card')
        await shot(page, 'e2e-pick.png', '#product-grid .card')
        # notice on 送 VOC
        await page.click('#send-voc')
        await page.wait_for_selector('#view-voc:not([hidden])')
        notice = await page.text_content('#voc-notice')
        results['E1'] = {'pass': resp.status == 200 and 'kw=' in page.url, 'url': page.url}
        results['E2'] = {'pass': True}
        results['E3'] = {'pass': '不会向 VOC 提交' in (notice or '') or '不会产生费用' in (notice or ''), 'notice': notice}
        await shot(page, 'e2e-submit-progress.png', '#task-steps .step-pill')

        # E4 failed state (demo results include failed; also voc view has skip)
        await page.goto(BASE + '?view=voc', wait_until='networkidle')
        await shot(page, 'e2e-progress-failed.png', '#task-steps')
        # jump to results which has failed flag
        await page.goto(BASE + '?view=results', wait_until='networkidle')
        failed = await page.locator('#results-task').text_content()
        results['E4'] = {'pass': '失败' in (failed or '') or '已跳过' in (failed or ''), 'text': (failed or '')[:120]}

        # E5 results
        await shot(page, 'e2e-results.png', '#points .point')
        first = await page.locator('#points .point').first.inner_text()
        add_n = await page.locator('#points .point.feature-add').count()
        results['E5'] = {'pass': add_n >= 1 and '急需度' in first, 'featureAdd': add_n}

        # E6 filters
        await page.click('#point-filters [data-filter="feature_add"]')
        await page.wait_for_timeout(200)
        n_add = await page.locator('#points .point').count()
        await shot(page, 'e2e-filters.png')
        await page.click('#point-filters [data-filter="all"]')
        n_all = await page.locator('#points .point').count()
        results['E6'] = {'pass': n_add < n_all and n_add >= 1, 'add': n_add, 'all': n_all}

        # E7 add point and reload
        await page.click('#add-point-btn')
        await page.fill('#point-title', 'e2e 自建观察：挂钩孔偏小')
        await page.select_option('#point-type', 'feature_add')
        await page.select_option('#point-urgency', 'high')
        await page.select_option('#point-ease', 'easy')
        await page.fill('#point-basis', '测试持久化用的观察')
        await page.click('#point-form button[type="submit"]')
        await page.wait_for_timeout(200)
        await page.reload(wait_until='networkidle')
        await page.wait_for_selector('#points .point')
        titles = await page.eval_on_selector_all('#points .point h3', 'els => els.map(e => e.textContent)')
        persisted = any('挂钩孔偏小' in t for t in titles)
        results['E7'] = {'pass': persisted, 'titles_sample': titles[:3]}
        await shot(page, 'e2e-add-point-persist.png')

        # E8 regen
        first_plan = await page.locator('#plans .plan h3').first.text_content()
        await page.click('#regen-plans')
        await page.wait_for_timeout(200)
        second_plan = await page.locator('#plans .plan h3').first.text_content()
        results['E8'] = {'pass': first_plan != second_plan, 'before': first_plan, 'after': second_plan}
        await shot(page, 'e2e-regen-plans.png')

        # E9 mobile
        await page.close()
        page = await new_page(browser, 390, 844)
        await page.goto(BASE + '?view=results', wait_until='networkidle')
        await shot(page, 'e2e-results-390.png', '#points .point')
        results['E9'] = {'pass': True}
        errors = js_errors(page._e2e_logs)
        results['console'] = {'pass': not errors, 'errors': errors}
        await page.close()
        await browser.close()

        # E10-E12 github.io hostname mapped to loopback
        browser2 = await p.chromium.launch(headless=True, args=['--host-resolver-rules=MAP zeldaaiamz.github.io 127.0.0.1'])
        page = await new_page(browser2)
        dest = 'http://zeldaaiamz.github.io:8777/product-upgrade/?demo=1&view=pick'
        await page.goto(dest, wait_until='networkidle', timeout=60000)
        final = page.url
        redirected = 'returnTo=' in final or final.rstrip('/').endswith('zeldaaiamz.github.io:8777') or '/zeldaaiamz1/' in final or re.search(r'://zeldaaiamz.github.io:8777/?(\?|$)', final)
        # expect login page or returnTo
        results['E12'] = {'pass': 'returnTo=' in final or '登录' in (await page.content()), 'url': final}
        results['E10'] = {'pass': 'returnTo=' in final, 'url': final}
        await shot(page, 'e2e-logged-out-redirect.png')
        await shot(page, 'e2e-demo-no-bypass.png')
        # E11 silent session: inject a fake? Without a real token we cannot. Mark as limited: unit + code path reviewed.
        results['E11'] = {'pass': None, 'note': '无真实会话可用；代码与 voc 相同 getSession，未登录已验证会跳转。'}
        await page.close()
        await browser2.close()

    (OUT / 'e2e-log.json').write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
    failed = [k for k, v in results.items() if isinstance(v, dict) and v.get('pass') is False]
    print(json.dumps(results, ensure_ascii=False, indent=2))
    print('FAILED' if failed else 'ALL_RECORDED', failed)
    return 0 if not failed else 1

if __name__ == '__main__':
    raise SystemExit(asyncio.run(main()))
