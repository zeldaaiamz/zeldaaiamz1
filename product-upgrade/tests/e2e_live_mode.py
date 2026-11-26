#!/usr/bin/env python3
"""Headless Playwright e2e for product-upgrade LIVE mode (?live=1).

Mocks Supabase auth/session + table/RPC/storage and the product-upgrade API.
Uses a fake session object only — never real tokens. No paid SIF/VOC.
"""
from __future__ import annotations

import asyncio
import json
import re
import sys
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path('/workspace/wt-product-upgrade')
SRC = ROOT / 'product-upgrade'
OUT = Path('/workspace/product-upgrade-preview/test/live-e2e')
OUT.mkdir(parents=True, exist_ok=True)
BASE = (
    'http://127.0.0.1:8777/product-upgrade/'
    '?live=1&kw=stain%20glass%20puzzle%20suncatcher&market=US'
    '&lane=2e14d6a36a08021128a6f819110444ed'
)
MOCK_JS = (SRC / 'tests' / 'e2e_live_mock.js').read_text()

# Forbidden demo copy that must never appear in a live-rendered page.
FORBIDDEN = [
    '彩色玻璃拼图阳光捕捉器 · 示例任务',
    '已采集 520 / 700 条',
    '已标注 380 条（示例数字）',
    '（示例评分）',
    '示例名单',
    '打开示例报告',
    '依据（示例）',
    '示例任务已完成',
    '示例数字',
]

CATALOG = {
    'keyword': 'stain glass puzzle suncatcher',
    'translation': '彩色玻璃拼图阳光捕捉器',
    'weeklySearchVolume': 12345,
    'market': 'US',
    'hiddenBelow50': 11,
    'topN': 48,
    'topNFetched': 48,
    'laneOutsideTop48': [],
    'cacheHit': True,
    'suggestedAsins': ['B0H56HW5K2', 'B0H3TCQ2N2'],
    'products': [
        {'asin': 'B0H56HW5K2', 'title': 'Stained Glass Suncatcher A', 'price': 12.9, 'imageUrl': 'http://127.0.0.1:8777/product-upgrade/tests/placeholder.png', 'ratingCount': 79, 'starRating': 3.4, 'firstAvailableDate': '2025-08-01', 'fromLane': True, 'reused': False},
        {'asin': 'B0H3TCQ2N2', 'title': 'Stained Glass Suncatcher B', 'price': 15.5, 'imageUrl': '', 'ratingCount': 264, 'starRating': 3.6, 'firstAvailableDate': '2025-09-01', 'fromLane': True, 'reused': False},
        {'asin': 'B0H1C51SR2', 'title': 'Reusable historical report item', 'price': 9.9, 'imageUrl': '', 'ratingCount': 27, 'starRating': 4.2, 'firstAvailableDate': '2024-01-01', 'fromLane': False, 'reused': False, 'manual': True},
        {'asin': 'B0FRESH01AA', 'title': '', 'price': 11.0, 'imageUrl': '', 'ratingCount': 120, 'starRating': 3.8, 'firstAvailableDate': None, 'fromLane': False, 'reused': False},
        {'asin': 'B0FAIL0001', 'title': '', 'price': 8.0, 'imageUrl': '', 'ratingCount': 88, 'starRating': 3.5, 'firstAvailableDate': None, 'fromLane': False, 'reused': False},
        {'asin': 'B0H2G93P3K', 'title': 'Not auto ticked', 'price': 13.0, 'imageUrl': '', 'ratingCount': 217, 'starRating': 3.6, 'firstAvailableDate': '2025-07-01', 'fromLane': False, 'reused': False},
        {'asin': 'B0PLAIN0001', 'title': '', 'price': None, 'imageUrl': '', 'ratingCount': 60, 'starRating': 4.0, 'firstAvailableDate': None, 'fromLane': False, 'reused': False},
        {'asin': 'B0PLAIN0002', 'title': '', 'price': 7.5, 'imageUrl': '', 'ratingCount': 55, 'starRating': 3.9, 'firstAvailableDate': None, 'fromLane': False, 'reused': False},
    ],
}

POINTS = [
    {'id': 'voc-1', 'source': 'voc', 'sourceLabel': '来自 VOC', 'needType': 'improve', 'needTypeLabel': '改进现有', 'urgency': 'high', 'ease': 'easy', 'title': '挂钩不稳', 'basis': '报告摘要：挂钩松动', 'quotes': ['hook loose'], 'mentionShare': 22, 'negativeShare': 40},
    {'id': 'ai-1', 'source': 'ai', 'sourceLabel': 'AI 潜在需求', 'needType': 'feature_add', 'needTypeLabel': '新增功能', 'urgency': 'mid', 'ease': 'mid', 'title': '增加窗吸配套件', 'basis': '模型根据摘要判断', 'quotes': []},
]
PLANS = [
    {'id': 'plan-1', 'costTier': '低', 'costOrder': 1, 'title': '加强挂钩', 'changes': ['换金属钩'], 'solves': ['voc-1'], 'note': ''},
    {'id': 'plan-2', 'costTier': '中', 'costOrder': 2, 'title': '边角打磨', 'changes': ['增加倒角'], 'solves': ['voc-1'], 'note': ''},
    {'id': 'plan-3', 'costTier': '高', 'costOrder': 3, 'title': '配套吸盘套装', 'changes': ['附赠吸盘'], 'solves': ['ai-1'], 'note': ''},
]
PLANS_REGEN = [
    {'id': 'plan-r1', 'costTier': '低', 'costOrder': 1, 'title': '重新生成：加固挂钩方案', 'changes': ['双层挂钩'], 'solves': ['voc-1'], 'note': '按当前勾选点重新生成'},
    {'id': 'plan-r2', 'costTier': '中', 'costOrder': 2, 'title': '重新生成：中成本方案', 'changes': ['加强包装'], 'solves': ['voc-1'], 'note': ''},
    {'id': 'plan-r3', 'costTier': '高', 'costOrder': 3, 'title': '重新生成：高成本方案', 'changes': ['系列化配件'], 'solves': ['ai-1'], 'note': ''},
]

RESULTS = {}


def record(name, ok, **info):
    RESULTS[name] = {'pass': bool(ok), **info}
    status = 'PASS' if ok else 'FAIL'
    print(f'[{status}] {name} {info}')
    return ok


async def shot(page, name, wait=None):
    if wait:
        await page.wait_for_selector(wait, timeout=20000)
    await page.wait_for_timeout(120)
    path = OUT / name
    await page.screenshot(path=str(path), full_page=True)
    print('saved', path, path.stat().st_size)
    return path


def visible_text_ok(text):
    hits = [s for s in FORBIDDEN if s and s in (text or '')]
    return hits


async def body_text(page):
    return await page.locator('body').inner_text()


async def attach_routes(page, catalog_delay=0.0, seed_db=None):
    page._catalog_hits = 0
    async def catalog(route):
        page._catalog_hits = getattr(page, '_catalog_hits', 0) + 1
        if catalog_delay:
            await asyncio.sleep(catalog_delay)
        await route.fulfill(
            status=200,
            content_type='application/json',
            body=json.dumps(CATALOG),
        )

    async def aggregate(route):
        page._aggregate_hits = getattr(page, '_aggregate_hits', 0) + 1
        await asyncio.sleep(0.25)
        payload = {}
        raw = route.request.post_data
        if raw:
            try:
                payload = json.loads(raw)
            except Exception:
                payload = {}
        if payload.get('selectedPoints'):
            body = {'plans': PLANS_REGEN, 'points': POINTS}
        else:
            failed = payload.get('failedAsins') or []
            # mixed path includes B0FAIL0001 in selection
            asins = payload.get('asins') or []
            if 'B0FAIL0001' in asins and not failed:
                failed = [{'asin': 'B0FAIL0001', 'reason': '评论库未收录'}]
            body = {'points': POINTS, 'plans': PLANS, 'failedAsins': failed}
        await route.fulfill(status=200, content_type='application/json', body=json.dumps(body))

    async def mock_supabase_script(route):
        await route.fulfill(status=200, content_type='application/javascript; charset=utf-8', body=MOCK_JS)

    async def block_real(route):
        # Safety net: never hit real Supabase or the cloud API with anything else.
        await route.fulfill(status=599, content_type='application/json', body='{"error":"blocked-by-e2e-mock"}')

    await page.route(re.compile(r'https://47\.98\.137\.124/.*'), block_real)
    await page.route(re.compile(r'https://.*\.supabase\.co/.*'), block_real)
    await page.route('**/assets/vendor/supabase.js', mock_supabase_script)
    await page.route(re.compile(r'https://47\.98\.137\.124/api/product-upgrade/catalog.*'), catalog)
    await page.route(re.compile(r'https://47\.98\.137\.124/api/product-upgrade/aggregate'), aggregate)

    await page.add_init_script('window.__PU_POLL_MS = 350;')
    if seed_db:
        payload = json.dumps(seed_db, ensure_ascii=False)
        await page.add_init_script('localStorage.setItem("__PU_E2E_DB", ' + json.dumps(payload) + ');')


async def new_page(browser, catalog_delay=0.0, seed_db=None):
    ctx = await browser.new_context(viewport={'width': 1280, 'height': 900})
    page = await ctx.new_page()
    logs = []
    page.on('console', lambda m: logs.append({'type': m.type, 'text': m.text}))
    page.on('pageerror', lambda e: logs.append({'type': 'pageerror', 'text': str(e)}))
    page._e2e_logs = logs
    page._e2e_ctx = ctx
    await attach_routes(page, catalog_delay=catalog_delay, seed_db=seed_db)
    return page


def js_errors(logs):
    return [
        x for x in logs
        if x.get('type') in ('error', 'pageerror')
        and 'm.media-amazon.com' not in x.get('text', '')
        and 'ERR_CONNECTION' not in x.get('text', '')
        and 'Failed to load resource' not in x.get('text', '')
        and 'blocked-by-e2e-mock' not in x.get('text', '')
    ]


def grep_live_paths():
    """Prove 示例 strings in app.js live render paths are behind liveMode/isDemo guards."""
    app = (SRC / 'app.js').read_text()
    html = (SRC / 'index.html').read_text()
    issues = []
    # Every 示例 in executable app.js must be on a line containing liveMode or isDemo, or in a comment, or hydrateDemo-only path.
    for i, line in enumerate(app.splitlines(), 1):
        if '示例' not in line:
            continue
        stripped = line.strip()
        if stripped.startswith('//') or stripped.startswith('*') or stripped.startswith('/*'):
            continue
        # bind() banner: "已关闭示例数据" is live messaging, allowed
        if '已关闭示例数据' in line:
            continue
        window = '\n'.join(app.splitlines()[max(0, i - 16):i])
        if 'liveMode' in line or 'isDemo()' in line or 'liveMode' in window or 'isDemo()' in window:
            continue
        issues.append(f'app.js:{i}: {stripped}')
    # index.html: 示例 only allowed in demo-banner (rewritten/hidden in live) and report-dialog (demo openReport only)
    for i, line in enumerate(html.splitlines(), 1):
        if '示例' not in line:
            continue
        if 'id="demo-banner"' in line or '示例数据' in line:
            continue
        if 'report-dialog' in line or '示例 VOC 报告' in line or '本原型不跳转' in line:
            continue
        # comments
        if '<!--' in line:
            continue
        issues.append(f'index.html:{i}: {line.strip()}')
    report = OUT / 'grep-live-paths.txt'
    report.write_text(
        'Live-path 示例 grep\n'
        + ('NO unguarded 示例 in live render paths.\n' if not issues else 'ISSUES:\n' + '\n'.join(issues) + '\n')
        + '\n--- app.js 示例 lines ---\n'
        + '\n'.join(f'{n}: {ln}' for n, ln in enumerate(app.splitlines(), 1) if '示例' in ln)
        + '\n--- index.html 示例 lines ---\n'
        + '\n'.join(f'{n}: {ln}' for n, ln in enumerate(html.splitlines(), 1) if '示例' in ln)
    )
    return issues


async def pick_only(page, asins):
    # Uncheck everything then check requested asins
    boxes = page.locator('#product-grid input[data-asin]')
    count = await boxes.count()
    for i in range(count):
        box = boxes.nth(i)
        asin = await box.get_attribute('data-asin')
        checked = await box.is_checked()
        want = asin in asins
        if checked != want:
            # disabled when at cap and trying to check
            if not want or not await box.is_disabled():
                await box.click()
    # if some wanted were disabled, uncheck extras first already done; retry
    for i in range(await boxes.count()):
        box = boxes.nth(i)
        asin = await box.get_attribute('data-asin')
        checked = await box.is_checked()
        want = asin in asins
        if want and not checked and not await box.is_disabled():
            await box.click()


async def run_flash_and_pick(browser):
    page = await new_page(browser, catalog_delay=0.9)
    await page.goto(BASE, wait_until='domcontentloaded', timeout=60000)
    preview = await page.get_attribute('html', 'data-preview')
    ready = await page.evaluate('document.body.classList.contains("live-ready")')
    loading_visible = await page.locator('#live-loading').is_visible()
    cards_visible = await page.locator('#product-grid .card').count() if ready else 0
    # If main is hidden, card count in DOM might still be 0
    text = await body_text(page)
    hits = visible_text_ok(text)
    await shot(page, 'live-e2e-01-loading-no-demo-flash.png')
    record(
        'pick_no_demo_flash',
        preview == 'live' and not ready and loading_visible and '示例评分' not in text and not hits,
        preview=preview, ready=ready, loading_visible=loading_visible,
        cards_visible=cards_visible, hits=hits, text_head=text[:180],
    )

    await page.wait_for_selector('body.live-ready', timeout=20000)
    await page.wait_for_selector('#product-grid .card', timeout=20000)
    n = await page.locator('#product-grid .card').count()
    text = await body_text(page)
    hits = visible_text_ok(text)
    cost = await page.locator('#cost-text').inner_text()
    detail = await page.locator('#cost-detail').inner_text()
    await shot(page, 'live-e2e-02-pick-loaded.png', '#product-grid .card')
    # 8 catalog cards, not 28 demo; cost bar is from live selection (suggested 2), not demo 7 / ¥3.8
    ok = (
        n == 8
        and not hits
        and '已选 2 / 7' in cost
        and '¥3.8' not in detail
        and '700 条' not in detail
        and '示例评分' not in text
    )
    record('pick_load_no_demo_list', ok, cards=n, cost=cost, detail=detail, hits=hits)

    # missing title/image placeholders + amazon link
    placeholders = await page.locator('.thumb-placeholder').count()
    amazon_links = await page.locator('a.asin-link, a.thumb[href*="amazon.com/dp/"]').count()
    record('missing_art_placeholder', placeholders >= 1 and amazon_links >= 8, placeholders=placeholders, amazon_links=amazon_links)

    # 只看已选
    await page.check('#only-selected')
    shown = await page.locator('#product-grid .card').count()
    selected_cards = await page.locator('#product-grid .card.selected').count()
    await shot(page, 'live-e2e-03-only-selected.png')
    record('only_selected_toggle', shown == selected_cards and shown == 2, shown=shown, selected=selected_cards)
    await page.uncheck('#only-selected')
    return page


async def run_all_reused(page):
    await pick_only(page, ['B0H1C51SR2'])
    await page.wait_for_timeout(200)
    detail = await page.locator('#cost-detail').inner_text()
    await shot(page, 'live-e2e-04-all-reused-cost.png')
    record('all_reused_cost', '复用' in detail or '不新扣' in detail, detail=detail)

    await page.click('#send-voc')
    # Should land on voc aggregating, then results. Capture whichever is visible quickly.
    try:
        await page.wait_for_selector('#view-voc:not([hidden])', timeout=4000)
        voc_text = await page.locator('#view-voc').inner_text()
        await shot(page, 'live-e2e-05-all-reused-aggregating.png')
        hits = visible_text_ok(voc_text)
        record(
            'all_reused_no_demo_progress',
            not hits and '示例任务' not in voc_text and '520' not in voc_text and '380' not in voc_text,
            hits=hits, head=voc_text[:240],
        )
    except Exception as err:
        record('all_reused_no_demo_progress', False, error=str(err))

    await page.wait_for_selector('#view-results:not([hidden])', timeout=20000)
    await page.wait_for_selector('#points .point', timeout=20000)
    url = page.url
    results_text = await page.locator('#view-results').inner_text()
    hits = visible_text_ok(results_text)
    await shot(page, 'live-e2e-06-all-reused-results.png', '#points .point')
    rpc = await page.evaluate('() => (JSON.parse(localStorage.getItem("__PU_E2E_DB")||"{}").rpcCalls||[])')
    submitted = [c for c in rpc if c.get('name') == 'voc_submit_task']
    record(
        'all_reused_to_results',
        'run=' in url and '挂钩不稳' in results_text and not hits and not submitted,
        url=url, rpc=rpc, hits=hits,
    )

    # open report
    await page.evaluate('window.__lastOpenUrl = null')
    await page.click('#open-report-done')
    await page.wait_for_timeout(200)
    opened = await page.evaluate('window.__lastOpenUrl')
    record(
        'all_reused_report_link',
        isinstance(opened, str) and 'voc/report/' in opened and 'd193603b-reuse-0001' in opened,
        opened=opened,
    )

    # reload restores
    await page.reload(wait_until='domcontentloaded')
    await page.wait_for_selector('body.live-ready', timeout=20000)
    await page.wait_for_selector('#view-results:not([hidden]) #points .point', timeout=20000)
    url2 = page.url
    text2 = await page.locator('#view-results').inner_text()
    cards_after = await page.locator('#product-grid .card').count()  # hidden view may still have 0 if not rendered
    hits = visible_text_ok(await body_text(page))
    await shot(page, 'live-e2e-07-all-reused-reload.png')
    record(
        'all_reused_reload_restores',
        'run=' in url2 and '挂钩不稳' in text2 and 'view=results' in url2 and not hits,
        url=url2, hits=hits, cards_in_dom=cards_after,
    )
    # run-id-only URL (no kw/market/lane) must restore results without a catalog call
    import re as _re
    m = _re.search(r'[?&]run=([^&]+)', url2 or '')
    run_id = m.group(1) if m else None
    if run_id:
        page._catalog_hits = 0
        only = 'http://127.0.0.1:8777/product-upgrade/?live=1&run=' + run_id + '&view=results'
        await page.goto(only, wait_until='domcontentloaded', timeout=60000)
        await page.wait_for_selector('body.live-ready', timeout=20000)
        await page.wait_for_selector('#view-results:not([hidden]) #points .point', timeout=20000)
        text3 = await body_text(page)
        hits3 = visible_text_ok(text3)
        title = await page.locator('#lane-title').inner_text()
        results_vis = await page.locator('#view-results:not([hidden])').count()
        await shot(page, 'live-e2e-14-run-only-after-submit.png')
        record(
            'all_reused_run_only_url',
            results_vis and '挂钩不稳' in text3 and '载入商品目录失败' not in text3
            and '关键词或站点不正确' not in text3 and 'stain glass' in title.lower()
            and page._catalog_hits == 0 and not hits3,
            url=page.url, catalog_hits=page._catalog_hits, title=title, hits=hits3,
        )
    else:
        record('all_reused_run_only_url', False, url=url2, reason='could not parse run id')
    await page._e2e_ctx.close()


async def run_mixed(browser):
    page = await new_page(browser, catalog_delay=0.0)
    await page.goto(BASE, wait_until='domcontentloaded', timeout=60000)
    await page.wait_for_selector('body.live-ready', timeout=20000)
    await page.wait_for_selector('#product-grid .card', timeout=20000)
    await pick_only(page, ['B0H1C51SR2', 'B0FRESH01AA', 'B0FAIL0001'])
    await shot(page, 'live-e2e-08-mixed-pick.png')
    await page.click('#send-voc')
    await page.wait_for_selector('#view-voc:not([hidden])', timeout=10000)
    # collect progress statuses + pill mapping / bar
    seen = []
    pills = []
    bars = []
    deadline = asyncio.get_event_loop().time() + 15
    while asyncio.get_event_loop().time() < deadline:
        txt = await page.locator('#task-progress-text').inner_text()
        current = ''
        if await page.locator('#task-steps .step-pill.current').count():
            current = (await page.locator('#task-steps .step-pill.current').first.inner_text()).strip()
        width = await page.locator('#task-bar').evaluate('el => el.style.width')
        if txt and (not seen or seen[-1] != txt):
            seen.append(txt)
            pills.append(current)
            bars.append(width)
            name = f'live-e2e-09-progress-{len(seen):02d}.png'
            await shot(page, name)
        if await page.locator('#view-results:not([hidden])').count():
            break
        await page.wait_for_timeout(80)
    await page.wait_for_selector('#view-results:not([hidden]) #points .point', timeout=20000)
    results_text = await page.locator('#view-results').inner_text()
    hits = visible_text_ok(results_text + ' '.join(seen))
    failed_ok = 'B0FAIL0001' in results_text and ('未收录' in results_text or '失败' in results_text)
    phases_ok = any('排队中' in s or '抓评论' in s or '标注中' in s for s in seen)
    no_demo_nums = all('520' not in s and '380' not in s and '示例' not in s for s in seen)
    pill_collect = any(s and '抓评论' in s and pills[i] == '抓评论' for i, s in enumerate(seen))
    pill_label = any(s and '标注中' in s and pills[i] == '标注中' for i, s in enumerate(seen))
    bar_moves = any(w and w != '62%' for w in bars)
    url = page.url
    rpc = await page.evaluate('() => (JSON.parse(localStorage.getItem("__PU_E2E_DB")||"{}").rpcCalls||[])')
    submitted = [c for c in rpc if c.get('name') == 'voc_submit_task']
    await shot(page, 'live-e2e-10-mixed-results.png', '#points .point')
    record(
        'mixed_progress_to_results',
        phases_ok and no_demo_nums and failed_ok and '挂钩不稳' in results_text and submitted and 'run=' in url and not hits,
        seen=seen, url=url, rpc=submitted, hits=hits, failed_ok=failed_ok,
    )
    results_card = await page.locator('#results-task').inner_text()
    results_html = await page.locator('#results-task').inner_html()
    degraded_hidden = await page.locator('#aggregate-degraded').is_hidden()
    body_html = await page.evaluate('() => document.body.innerHTML')
    # Strip script tags so app.js source is not counted as rendered copy.
    import re as _re
    rendered = _re.sub(r'<script\b[^>]*>[\s\S]*?</script>', '', body_html, flags=_re.I)
    record(
        'mixed_auto_aggregates_on_complete',
        getattr(page, '_aggregate_hits', 0) >= 1 and '挂钩不稳' in results_text and await page.locator('#view-results:not([hidden]) #points .point').count() > 0,
        aggregate_hits=getattr(page, '_aggregate_hits', 0),
    )
    record(
        'results_shows_voc_task_id',
        'task-mixed-e2e-0001' in results_card and 'voc/report/' in results_html and 'task-mixed-e2e-0001' in results_html,
        card=results_card[:400],
    )
    record(
        'results_shows_per_asin_badges',
        '已出报告' in results_card and 'B0FRESH01AA' in results_card and 'B0FAIL0001' in results_card and ('未收录' in results_card or '失败' in results_card),
        card=results_card[:500],
    )
    record(
        'live_results_hides_fallback_and_demo_copy',
        degraded_hidden and 'AI 汇总失败' not in results_text and '示例' not in results_text and '示例' not in rendered,
        degraded_hidden=degraded_hidden,
        leftover=[s for s in ('示例', 'AI 汇总失败') if s in rendered or s in results_text],
    )
    record(
        'stage_pills_map_backend_phases',
        pill_collect and pill_label and bar_moves,
        pills=pills, bars=bars, seen=seen, pill_collect=pill_collect, pill_label=pill_label, bar_moves=bar_moves,
    )
    record('failed_asin_flagged', failed_ok, text=results_text[:400])

    # + point persists
    await page.click('#add-point-btn')
    await page.fill('#point-title', 'e2e 自建观察：窗框容易刮花')
    await page.fill('#point-basis', '汇总后仍觉得边框要加护垫')
    await page.click('#point-form button[type="submit"]')
    await page.wait_for_selector('#point-form-slot .msg.ok, #points .point:has-text("窗框容易刮花")', timeout=10000)
    await shot(page, 'live-e2e-11-add-point.png')
    db = await page.evaluate('() => JSON.parse(localStorage.getItem("__PU_E2E_DB")||"{}")')
    point_rows = []
    for rows in (db.get('points') or {}).values():
        point_rows.extend(rows)
    persisted = any('窗框容易刮花' in (r.get('title') or '') for r in point_rows)
    record('add_point_persists', persisted and '窗框容易刮花' in await page.locator('#points').inner_text(), persisted=persisted, n_points=len(point_rows))

    # regenerate
    await page.click('#regen-plans')
    try:
        await page.wait_for_selector('#plans .plan:has-text("重新生成")', timeout=15000)
    except Exception as err:
        await shot(page, 'live-e2e-12-regenerate-timeout.png')
        slot = await page.locator('#plan-form-slot').inner_text()
        plans_text = await page.locator('#plans').inner_text()
        record('regenerate_plans', False, error=str(err), slot=slot, head=plans_text[:400])
        # continue other checks
    else:
        await shot(page, 'live-e2e-12-regenerate.png')
        plans_text = await page.locator('#plans').inner_text()
        record('regenerate_plans', '重新生成：加固挂钩方案' in plans_text, head=plans_text[:300])

    # report link for mixed (new task id)
    await page.evaluate('window.__lastOpenUrl = null')
    await page.click('#open-report-done')
    await page.wait_for_timeout(200)
    opened = await page.evaluate('window.__lastOpenUrl')
    record(
        'mixed_report_link',
        isinstance(opened, str) and 'voc/report/' in opened and 'task-mixed-e2e-0001' in opened,
        opened=opened,
    )

    # reload restores mixed done run, including user point and failed flag
    url_before = page.url
    await page.reload(wait_until='domcontentloaded')
    await page.wait_for_selector('body.live-ready', timeout=20000)
    await page.wait_for_selector('#view-results:not([hidden]) #points .point', timeout=20000)
    text = await page.locator('#view-results').inner_text()
    hits = visible_text_ok(await body_text(page))
    await shot(page, 'live-e2e-13-mixed-reload.png')
    record(
        'mixed_reload_restores',
        'run=' in page.url and page.url.split('run=')[-1][:8] in url_before and '挂钩不稳' in text
        and '窗框容易刮花' in text and 'B0FAIL0001' in text and 'task-mixed-e2e-0001' in text
        and '已出报告' in text and not hits,
        url=page.url, hits=hits,
    )
    await page._e2e_ctx.close()


SEED_RUN_ID = '5ad1fe35-2534-48ec-8785-d1fcfa607564'
SEED_DB = {
    'runs': {
        SEED_RUN_ID: {
            'id': SEED_RUN_ID,
            'user_id': '11111111-1111-4111-8111-111111111111',
            'keyword': 'stain glass puzzle suncatcher',
            'market': 'US',
            'lane_id': '2e14d6a36a08021128a6f819110444ed',
            'asins': ['B0H1C51SR2'],
            'voc_task_ids': ['d193603b-reuse-0001'],
            'status': 'done',
            'failed_asins': [],
        }
    },
    'points': {
        SEED_RUN_ID: [
            {'id': 'voc-1', 'run_id': SEED_RUN_ID, 'source': 'voc', 'need_type': 'improve', 'urgency': 'high', 'ease': 'easy', 'title': '挂钩不稳', 'basis': '报告摘要：挂钩松动', 'quotes': ['hook loose'], 'evidence': {'mentionShare': 22}, 'is_user_added': False, 'sort_rank': 1},
            {'id': 'ai-1', 'run_id': SEED_RUN_ID, 'source': 'ai', 'need_type': 'feature_add', 'urgency': 'mid', 'ease': 'mid', 'title': '增加窗吸配套件', 'basis': '模型根据摘要判断', 'quotes': [], 'evidence': {}, 'is_user_added': False, 'sort_rank': 2},
            {'id': 'mine-9', 'run_id': SEED_RUN_ID, 'source': 'mine', 'need_type': 'improve', 'urgency': 'mid', 'ease': 'mid', 'title': '窗框容易刮花', 'basis': '我添加的观察', 'quotes': [], 'evidence': {}, 'is_user_added': True, 'sort_rank': 3},
        ]
    },
    'plans': {
        SEED_RUN_ID: [
            {'id': 'plan-r1', 'run_id': SEED_RUN_ID, 'cost_tier': '低', 'cost_order': 1, 'title': '重新生成：加固挂钩方案', 'note': '按当前勾选点重新生成', 'changes': ['双层挂钩'], 'solves': ['voc-1'], 'is_user_added': False},
            {'id': 'plan-u1', 'run_id': SEED_RUN_ID, 'cost_tier': '中', 'cost_order': 2, 'title': '我添加的方案', 'note': '我添加的方案', 'changes': ['加护垫'], 'solves': ['mine-9'], 'is_user_added': True},
        ]
    },
    'vocPoll': 0,
    'rpcCalls': [],
    'reuseTasks': [{
        'id': 'd193603b-reuse-0001',
        'asins': 'B0H1C51SR2',
        'status': '完成',
        'reviews_per_asin': 100,
        'review_scope': 'include_variants',
        'report_path': 'reports/d193603b-reuse-0001.html',
        'collected_count': 30,
        'duplicate_of': None,
    }],
}


async def run_only_url(browser):
    page = await new_page(browser, catalog_delay=0.0, seed_db=SEED_DB)
    only = 'http://127.0.0.1:8777/product-upgrade/?live=1&run=' + SEED_RUN_ID + '&view=results'
    await page.goto(only, wait_until='domcontentloaded', timeout=60000)
    await page.wait_for_selector('body.live-ready', timeout=20000)
    await page.wait_for_selector('#view-results:not([hidden]) #points .point', timeout=20000)
    text = await body_text(page)
    hits = visible_text_ok(text)
    title = await page.locator('#lane-title').inner_text()
    points = await page.locator('#points').inner_text()
    plans = await page.locator('#plans').inner_text()
    await shot(page, 'live-e2e-15-run-only-seeded.png')
    record(
        'run_only_url_restores_results',
        await page.locator('#view-results:not([hidden])').count()
        and '挂钩不稳' in points
        and '窗框容易刮花' in points
        and '重新生成：加固挂钩方案' in plans
        and '我添加的方案' in plans
        and '载入商品目录失败' not in text
        and '关键词或站点不正确' not in text
        and 'stain glass' in title.lower()
        and page._catalog_hits == 0
        and not hits,
        url=page.url, catalog_hits=page._catalog_hits, title=title, hits=hits,
        points_head=points[:200], plans_head=plans[:200],
    )
    await page._e2e_ctx.close()




PARTIAL_RUN_ID = 'aaaaaaaa-1111-4111-8111-000000000001'
FAILED_RUN_ID = 'aaaaaaaa-1111-4111-8111-000000000002'
VOC_RUN_ID = 'aaaaaaaa-1111-4111-8111-000000000003'
PARTIAL_TASK_ID = 'task-partial-e2e-0001'
FAILED_TASK_ID = 'task-failed-e2e-0001'
VOC_TASK_ID = 'task-collect-e2e-0001'

LANE_SNAP = {
    'id': '2e14d6a36a08021128a6f819110444ed',
    'keyword': 'stain glass puzzle suncatcher',
    'translation': '彩色玻璃拼图阳光捕捉器',
    'weeklySearchVolume': 1520,
    'dataPeriod': '近30天',
    'market': 'US',
    'tags': [{'label': '新兴赛道'}, {'label': '流量达标'}, {'label': '黑马'}],
}


def _run_row(run_id, task_id, status, asins, snapshot_products, failed=None):
    return {
        'id': run_id,
        'user_id': '11111111-1111-4111-8111-111111111111',
        'keyword': 'stain glass puzzle suncatcher',
        'market': 'US',
        'lane_id': LANE_SNAP['id'],
        'asins': asins,
        'voc_task_ids': [task_id],
        'status': status,
        'failed_asins': failed or [],
        'snapshot': {'lane': LANE_SNAP, 'products': snapshot_products},
    }


async def partial_failure_aggregates(browser):
    asins = ['B0H56HW5K2', 'B0FAIL0001']
    products = [
        {'asin': 'B0H56HW5K2', 'title': 'Stained Glass Suncatcher A', 'imageUrl': ''},
        {'asin': 'B0FAIL0001', 'title': 'Failed item', 'imageUrl': ''},
    ]
    seed = {
        'runs': {PARTIAL_RUN_ID: _run_row(PARTIAL_RUN_ID, PARTIAL_TASK_ID, 'voc', asins, products, [{'asin': 'B0FAIL0001', 'reason': '标注连续两次失败'}])},
        'points': {},
        'plans': {},
        'vocPoll': 0,
        'rpcCalls': [],
        'reuseTasks': [],
        'tasks': {
            PARTIAL_TASK_ID: {
                'id': PARTIAL_TASK_ID,
                'asins': 'B0H56HW5K2+B0FAIL0001',
                'status': '失败',
                'execution_phase': '标注',
                'collected_count': 100,
                'annotated_count': 80,
                'report_path': 'reports/task-partial-e2e-0001.html',
                'failure_reason': '标注连续两次失败：标签格式不符合维度约束',
                'failed_asins': [{'asin': 'B0FAIL0001', 'reason': '标注连续两次失败：标签格式不符合维度约束'}],
                'reviews_per_asin': 100,
            }
        },
        'reportVersions': [{'task_id': PARTIAL_TASK_ID, 'report_path': 'reports/task-partial-e2e-0001.html'}],
    }
    page = await new_page(browser, catalog_delay=0.0, seed_db=seed)
    only = 'http://127.0.0.1:8777/product-upgrade/?live=1&run=' + PARTIAL_RUN_ID
    await page.goto(only, wait_until='domcontentloaded', timeout=60000)
    await page.wait_for_selector('body.live-ready', timeout=20000)
    await page.wait_for_selector('#view-results:not([hidden]) #points .point', timeout=20000)
    text = await body_text(page)
    hits = visible_text_ok(text)
    await shot(page, 'live-e2e-16-partial-aggregate.png')
    record(
        'partial_failure_aggregates',
        await page.locator('#view-results:not([hidden])').count()
        and '挂钩不稳' in text
        and '1 个商品标注失败已跳过，用其余 1 个汇总' in text
        and 'B0FAIL0001' in text
        and '载入商品目录失败' not in text
        and page._catalog_hits == 0
        and not hits,
        url=page.url, catalog_hits=page._catalog_hits, hits=hits, head=text[:500],
    )
    await page._e2e_ctx.close()


async def partial_failure_terminal_when_no_report(browser):
    asins = ['B0H56HW5K2', 'B0GYS14N76']
    products = [
        {'asin': 'B0H56HW5K2', 'title': 'Zero review item', 'imageUrl': ''},
        {'asin': 'B0GYS14N76', 'title': 'Label failed item', 'imageUrl': ''},
    ]
    seed = {
        'runs': {FAILED_RUN_ID: _run_row(FAILED_RUN_ID, FAILED_TASK_ID, 'voc', asins, products)},
        'points': {},
        'plans': {},
        'vocPoll': 0,
        'rpcCalls': [],
        'reuseTasks': [],
        'tasks': {
            FAILED_TASK_ID: {
                'id': FAILED_TASK_ID,
                'asins': 'B0GYS14N76+B0H56HW5K2',
                'status': '失败',
                'execution_phase': '标注',
                'collected_count': 100,
                'annotated_count': 99,
                'report_path': None,
                'failure_reason': '标注连续两次失败，等待核对：标签格式不符合维度约束：评论 99 / 产品使用对象，最多5个，每个2–8字',
                'sample_summary': {
                    'total': 100,
                    'perAsin': [
                        {'requestedAsin': 'B0GYS14N76', 'count': 100, 'reviewIndices': list(range(1, 101))},
                        {'requestedAsin': 'B0H56HW5K2', 'count': 0, 'stopReason': '接口不足一页'},
                    ],
                },
                'reviews_per_asin': 100,
            }
        },
    }
    page = await new_page(browser, catalog_delay=0.0, seed_db=seed)
    only = 'http://127.0.0.1:8777/product-upgrade/?live=1&run=' + FAILED_RUN_ID
    await page.goto(only, wait_until='domcontentloaded', timeout=60000)
    await page.wait_for_selector('body.live-ready', timeout=20000)
    await page.wait_for_selector('#view-voc:not([hidden])', timeout=20000)
    await page.wait_for_timeout(400)
    text = await page.locator('#view-voc').inner_text()
    rows = await page.locator('#task-asins li').all_inner_texts()
    hits = visible_text_ok(text)
    await shot(page, 'live-e2e-17-terminal-no-report.png')
    blamed = any('B0GYS14N76' in r and '失败' in r for r in rows)
    not_fake_report = not any('已出报告' in r for r in rows)
    zero_flag = 'B0H56HW5K2' in text and '0 条' in text
    record(
        'partial_failure_terminal_no_report',
        await page.locator('#view-results:not([hidden])').count() == 0
        and '任务失败' in text
        and '评论 99' in text
        and blamed
        and not_fake_report
        and zero_flag
        and 'B0GYS14N76 · B0GYS14N76' not in text
        and page._catalog_hits == 0
        and not hits,
        url=page.url, rows=rows, head=text[:500], catalog_hits=page._catalog_hits, hits=hits,
    )
    await page._e2e_ctx.close()


async def reload_restore_snapshot_and_live_stage(browser):
    asins = ['B0H3TCQ2N2', 'B0H56HW5K2']
    products = [
        {'asin': 'B0H3TCQ2N2', 'title': 'Stained Glass Suncatcher B', 'imageUrl': ''},
        {'asin': 'B0H56HW5K2', 'title': 'Stained Glass Suncatcher A', 'imageUrl': ''},
    ]
    seed = {
        'runs': {VOC_RUN_ID: _run_row(VOC_RUN_ID, VOC_TASK_ID, 'voc', list(reversed(asins)), products)},
        'points': {},
        'plans': {},
        'vocPoll': 0,
        'rpcCalls': [],
        'reuseTasks': [],
        'tasks': {
            VOC_TASK_ID: {
                'id': VOC_TASK_ID,
                'asins': 'B0H3TCQ2N2+B0H56HW5K2',
                'status': '抓评论',
                'execution_phase': '采集',
                'collected_count': 200,
                'annotated_count': 0,
                'report_path': None,
                'reviews_per_asin': 100,
            }
        },
    }
    page = await new_page(browser, catalog_delay=0.0, seed_db=seed)
    only = 'http://127.0.0.1:8777/product-upgrade/?live=1&run=' + VOC_RUN_ID
    await page.goto(only, wait_until='domcontentloaded', timeout=60000)
    await page.wait_for_selector('body.live-ready', timeout=20000)
    await page.wait_for_selector('#view-voc:not([hidden])', timeout=20000)
    title = await page.locator('#lane-title').inner_text()
    meta = await page.locator('#lane-meta').inner_text()
    progress = await page.locator('#task-progress-text').inner_text()
    current = (await page.locator('#task-steps .step-pill.current').first.inner_text()).strip()
    bar = await page.locator('#task-bar').evaluate('el => el.style.width')
    rows = await page.locator('#task-asins li').all_inner_texts()
    text = await page.locator('#view-voc').inner_text()
    hits = visible_text_ok(await body_text(page))
    await shot(page, 'live-e2e-18-reload-snapshot-live-stage.png')
    record(
        'reload_restore_snapshot_and_live_stage',
        '彩色玻璃拼图阳光捕捉器' in title
        and '新兴赛道' in meta and '流量达标' in meta and '黑马' in meta
        and ('1,520' in meta or '1520' in meta)
        and current == '抓评论'
        and '当前阶段：抓评论' in progress
        and '排队中' not in progress
        and bar != '62%'
        and rows and rows[0].startswith('B0H3TCQ2N2')
        and 'Stained Glass Suncatcher B' in rows[0]
        and 'B0H3TCQ2N2 · B0H3TCQ2N2' not in text
        and page._catalog_hits == 0
        and not hits,
        title=title, meta=meta, progress=progress, current=current, bar=bar, rows=rows,
        catalog_hits=page._catalog_hits, hits=hits,
    )
    await page._e2e_ctx.close()


async def main():
    grep_issues = grep_live_paths()
    record('grep_no_ungarded_shili_in_live_paths', not grep_issues, issues=grep_issues)

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await run_flash_and_pick(browser)
        await run_all_reused(page)
        await run_mixed(browser)
        await run_only_url(browser)
        await partial_failure_aggregates(browser)
        await partial_failure_terminal_when_no_report(browser)
        await reload_restore_snapshot_and_live_stage(browser)
        await browser.close()

    report = {
        'all_pass': all(v.get('pass') for v in RESULTS.values()),
        'results': RESULTS,
        'screenshots': sorted(str(p) for p in OUT.glob('live-e2e-*.png')),
        'grep': str(OUT / 'grep-live-paths.txt'),
        'spend': {'sif_points': 0, 'voc_cny': 0, 'note': 'network fully mocked; no real tokens'},
    }
    (OUT / 'RESULTS.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report['all_pass'] else 1


if __name__ == '__main__':
    sys.exit(asyncio.run(main()))
