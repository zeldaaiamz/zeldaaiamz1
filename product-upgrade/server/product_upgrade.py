"""产品升级服务：目录缓存（SIF 2 点/词/日）与标签摘要聚合。不在日志中写入 token 或密钥。"""
from __future__ import annotations

import json
import re
import sqlite3
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

BEIJING = timezone(timedelta(hours=8))
MAX_SELECT = 7
MIN_REVIEWS = 50
TOP_N = 48
SIF_TOOL = 'market_get_keyword_competition'
RAW_KEYS = ('rawReviews', 'raw_reviews', 'reviews', 'reviewTexts', 'review_texts')

URGENCY = {'high', 'mid', 'low'}
EASE = {'easy', 'mid', 'hard'}
NEED_TYPE = {'feature_add', 'improve'}
SOURCE = {'voc', 'ai', 'mine'}


def beijing_day(now: datetime | None = None) -> str:
    now = now or datetime.now(BEIJING)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    return now.astimezone(BEIJING).date().isoformat()


def _asin(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    s = value.strip().upper()
    return s if re.fullmatch(r'[A-Z0-9]{10}', s) else None


class CatalogStore:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self._con() as con:
            con.execute(
                'CREATE TABLE IF NOT EXISTS product_upgrade_catalog ('
                'keyword TEXT NOT NULL, market TEXT NOT NULL, day TEXT NOT NULL, '
                'payload TEXT NOT NULL, created_at TEXT NOT NULL, '
                'PRIMARY KEY (keyword, market, day))'
            )

    def _con(self):
        con = sqlite3.connect(self.path)
        con.execute('PRAGMA journal_mode=WAL')
        return con

    def get(self, keyword: str, market: str, day: str) -> dict | None:
        with self._con() as con:
            row = con.execute(
                'SELECT payload FROM product_upgrade_catalog WHERE keyword=? AND market=? AND day=?',
                (keyword, market, day),
            ).fetchone()
        return json.loads(row[0]) if row else None

    def put(self, keyword: str, market: str, day: str, payload: dict, now: datetime | None = None):
        stamp = (now or datetime.now(timezone.utc)).astimezone(timezone.utc).isoformat()
        with self._con() as con:
            con.execute(
                'INSERT OR REPLACE INTO product_upgrade_catalog VALUES (?,?,?,?,?)',
                (keyword, market, day, json.dumps(payload, ensure_ascii=False), stamp),
            )
            con.commit()


@dataclass
class Deps:
    auth: Callable[[dict], dict | None] = lambda _h: None
    sif: Any = None
    store: CatalogStore | None = None
    now: Callable[[], datetime] = lambda: datetime.now(BEIJING)
    lanes_by_id: Callable[[str], dict | None] = lambda _i: None
    asin_lookup: Callable[..., dict] = lambda *_a, **_k: {}
    llm: Any = None


def map_competitor(row: dict) -> dict | None:
    if not isinstance(row, dict):
        return None
    asin = _asin(row.get('asin'))
    if not asin:
        return None
    price = row.get('price')
    try:
        price = float(price) if price is not None else None
    except (TypeError, ValueError):
        price = None
    reviews = row.get('review_count', row.get('ratingCount'))
    try:
        reviews = int(reviews) if reviews is not None else None
    except (TypeError, ValueError):
        reviews = None
    rating = row.get('star_rating', row.get('starRating'))
    if rating is None:
        rating = row.get('rating')
    try:
        rating = float(rating) if rating is not None else None
    except (TypeError, ValueError):
        rating = None
    image = row.get('img') or row.get('imageUrl') or row.get('image_url') or ''
    return {
        'asin': asin,
        'price': price,
        'title': row.get('title') or '',
        'imageUrl': image,
        'ratingCount': reviews,
        'starRating': rating,
        'firstAvailableDate': row.get('first_available_day') or row.get('firstAvailableDate'),
        'monthlyPurchases': row.get('monthly_orders', row.get('monthlyPurchases')),
        'fromLane': False,
        'manual': False,
    }


def visible(products: list[dict]) -> list[dict]:
    return [p for p in products if p.get('ratingCount') is not None and int(p['ratingCount']) >= MIN_REVIEWS]


def hidden_count(products: list[dict]) -> int:
    return len(products) - len(visible(products))


def merge_products(lane_products: list[dict], catalog_products: list[dict]) -> list[dict]:
    merged: dict[str, dict] = {}
    def put(p: dict, from_lane: bool):
        asin = _asin(p.get('asin')) if isinstance(p, dict) else None
        if not asin:
            return
        row = {**p, 'asin': asin, 'fromLane': bool(p.get('fromLane') or from_lane)}
        prev = merged.get(asin)
        if not prev:
            merged[asin] = row
            return
        richer = row if (row.get('ratingCount') or 0) > (prev.get('ratingCount') or 0) or (row.get('imageUrl') and not prev.get('imageUrl')) else prev
        richer = {**prev, **richer, 'fromLane': prev.get('fromLane') or row.get('fromLane')}
        merged[asin] = richer
    for p in lane_products or []:
        put(p, True)
    for p in catalog_products or []:
        put(p, False)
    return list(merged.values())


def _known_rating(p: dict) -> bool:
    v = p.get('starRating')
    if v is None:
        return False
    try:
        float(v)
        return True
    except (TypeError, ValueError):
        return False


def auto_tick(products: list[dict], max_n: int = MAX_SELECT) -> list[str]:
    known, unknown = [], []
    for p in products or []:
        if p.get('ratingCount') is None:
            continue
        (known if _known_rating(p) else unknown).append(p)
    known.sort(key=lambda p: (float(p['starRating']), -int(p['ratingCount'])))
    unknown.sort(key=lambda p: -int(p['ratingCount']))
    return [p['asin'] for p in (known + unknown)[:max_n]]


def fetch_competition(sif, keyword: str, market: str) -> dict:
    return sif.tool(SIF_TOOL, {
        'keyword': keyword,
        'country': market or 'US',
        'returnFields': ['top_competitors[:100]', 'query_context', 'translateKeyword'],
    }) or {}


def enrich_from_cache(products: list[dict], asin_lookup, market: str) -> list[dict]:
    asins = [p['asin'] for p in products]
    cached = asin_lookup(asins, market=market) or {}
    out = []
    for p in products:
        extra = cached.get(p['asin']) or {}
        if not isinstance(extra, dict):
            extra = {}
        row = dict(p)
        if not extra.get('imageUrl') and extra.get('img'):
            extra = {**extra, 'imageUrl': extra.get('img')}
        if extra.get('starRating') is None and extra.get('rating') is not None:
            extra = {**extra, 'starRating': extra.get('rating')}
        for key in ('title', 'imageUrl', 'starRating', 'price', 'firstAvailableDate', 'ratingCount'):
            if not row.get(key) and extra.get(key) is not None:
                row[key] = extra[key]
        out.append(row)
    return out


def take_top_ranked(raw: dict, n: int = TOP_N) -> list[dict]:
    """Keep SIF search-rank order, unique ASINs, then slice to n. Works on a cached 100-row payload."""
    rows = raw.get('top_competitors') or []
    mapped: list[dict] = []
    for i, row in enumerate(rows):
        item = map_competitor(row) if isinstance(row, dict) else None
        if not item:
            continue
        rank = row.get('rank', row.get('searchRank'))
        try:
            rank = int(rank) if rank is not None else i + 1
        except (TypeError, ValueError):
            rank = i + 1
        item['searchRank'] = rank
        mapped.append(item)
    mapped.sort(key=lambda p: (p.get('searchRank') or 10**9, p['asin']))
    unique: list[dict] = []
    seen: set[str] = set()
    for item in mapped:
        if item['asin'] in seen:
            continue
        seen.add(item['asin'])
        unique.append(item)
        if len(unique) >= n:
            break
    return unique


def _lane_asins(lane: dict | None) -> list[dict]:
    out = []
    for p in (lane or {}).get('products') or []:
        if not isinstance(p, dict):
            continue
        asin = _asin(p.get('asin'))
        if asin:
            out.append({**p, 'asin': asin})
    return out


def build_catalog(keyword: str, market: str, lane: dict | None, raw: dict, asin_lookup=None) -> dict:
    catalog_rows = take_top_ranked(raw, TOP_N)
    if asin_lookup:
        catalog_rows = enrich_from_cache(catalog_rows, asin_lookup, market)
    top_asins = {p['asin'] for p in catalog_rows}
    lane_in, lane_out = [], []
    for p in _lane_asins(lane):
        if p['asin'] in top_asins:
            lane_in.append(p)
        else:
            lane_out.append(p['asin'])
    # Mark lane products that fall inside top N; never append ones outside.
    merged = merge_products(lane_in, catalog_rows)
    # restore rank order (merge_products uses dict insertion)
    order = {p['asin']: i for i, p in enumerate(catalog_rows)}
    merged.sort(key=lambda p: order.get(p['asin'], 10**9))
    vis = visible(merged)
    ctx = raw.get('query_context') or {}
    return {
        'keyword': keyword,
        'market': market or 'US',
        'translation': (lane or {}).get('translation') or raw.get('translateKeyword') or '',
        'weeklySearchVolume': (lane or {}).get('weeklySearchVolume') or ctx.get('weeklySearchVolume'),
        'lane': {'id': (lane or {}).get('id'), 'tags': (lane or {}).get('filters') or (lane or {}).get('tags') or []} if lane else None,
        'products': vis,
        'suggestedAsins': auto_tick(vis),
        'hiddenBelow50': hidden_count(merged),
        'topN': TOP_N,
        'topNFetched': len(catalog_rows),
        'laneOutsideTop48': lane_out,
        'reviewsPerAsin': 100,
        'costPerNewAsin': [0.543, 0.586],
    }


def handle_catalog(headers: dict, query: dict, deps: Deps) -> tuple[int, dict]:
    user = deps.auth(headers)
    if not user or not user.get('id') or user.get('is_anonymous'):
        return 401, {'error': '请先登录'}
    keyword = (query.get('keyword') or [''])[0].strip()
    market = (query.get('market') or ['US'])[0].strip() or 'US'
    lane_id = (query.get('lane') or [''])[0].strip()
    if not 1 <= len(keyword) <= 80 or market != 'US':
        return 400, {'error': '关键词或站点不正确'}
    lane = deps.lanes_by_id(lane_id) if lane_id else None
    day = beijing_day(deps.now())
    cached = deps.store.get(keyword.lower(), market, day) if deps.store else None
    cache_hit = cached is not None
    if cached is None:
        raw = fetch_competition(deps.sif, keyword, market)
        if deps.store:
            deps.store.put(keyword.lower(), market, day, raw, deps.now())
        cached = raw
    body = build_catalog(keyword, market, lane, cached, deps.asin_lookup)
    body['cacheHit'] = cache_hit
    body['day'] = day
    return 200, body


def handle_asin(headers: dict, query: dict, deps: Deps) -> tuple[int, dict]:
    user = deps.auth(headers)
    if not user or not user.get('id') or user.get('is_anonymous'):
        return 401, {'error': '请先登录'}
    asin = _asin((query.get('asin') or [''])[0])
    if not asin:
        return 400, {'error': '请输入 10 位 ASIN'}
    cached = (deps.asin_lookup([asin], market='US') or {}).get(asin)
    if cached:
        product = {'asin': asin, **cached, 'manual': True, 'fromLane': False}
        return 200, {'product': product, 'placeholder': False}
    return 200, {
        'product': {
            'asin': asin, 'title': asin, 'ratingCount': None, 'starRating': None,
            'imageUrl': '', 'firstAvailableDate': None, 'price': None,
            'fromLane': False, 'reused': False, 'manual': True,
        },
        'placeholder': True,
    }


def _strip_raw(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {k: _strip_raw(v) for k, v in obj.items() if k not in RAW_KEYS}
    if isinstance(obj, list):
        return [_strip_raw(v) for v in obj]
    return obj


def _valid_point(p: Any) -> dict | None:
    if not isinstance(p, dict):
        return None
    title = str(p.get('title') or '').strip()
    source = p.get('source') if p.get('source') in SOURCE else None
    need_type = p.get('needType') if p.get('needType') in NEED_TYPE else None
    urgency = p.get('urgency') if p.get('urgency') in URGENCY else None
    ease = p.get('ease') if p.get('ease') in EASE else None
    if not (title and source and need_type and urgency and ease):
        return None
    quotes = p.get('quotes') if isinstance(p.get('quotes'), list) else []
    quotes = [str(q) for q in quotes if isinstance(q, (str, int, float))]
    return {
        'id': str(p.get('id') or title)[:80],
        'source': source,
        'sourceLabel': '来自 VOC' if source == 'voc' else ('AI 潜在需求' if source == 'ai' else '我的观察'),
        'needType': need_type,
        'needTypeLabel': '新增功能' if need_type == 'feature_add' else '改进现有',
        'urgency': urgency,
        'ease': ease,
        'title': title[:120],
        'basis': str(p.get('basis') or '')[:800],
        'quotes': quotes[:6],
        'evidence': p.get('evidence') if isinstance(p.get('evidence'), dict) else {},
    }


def _valid_plan(p: Any) -> dict | None:
    if not isinstance(p, dict):
        return None
    title = str(p.get('title') or '').strip()
    tier = p.get('costTier')
    if tier not in ('低', '中', '高') or not title:
        return None
    order = {'低': 1, '中': 2, '高': 3}[tier]
    changes = p.get('changes') if isinstance(p.get('changes'), list) else []
    solves = p.get('solves') if isinstance(p.get('solves'), list) else []
    return {
        'id': str(p.get('id') or title)[:80],
        'costTier': tier,
        'costOrder': int(p.get('costOrder') or order),
        'title': title[:120],
        'note': str(p.get('note') or ''),
        'changes': [str(c) for c in changes if c][:12],
        'solves': [str(s) for s in solves][:20],
    }


def validate_aggregate(data: Any) -> dict | None:
    if not isinstance(data, dict):
        return None
    points = [_valid_point(p) for p in (data.get('points') or [])]
    points = [p for p in points if p]
    voc = [p for p in points if p['source'] == 'voc']
    ai = [p for p in points if p['source'] == 'ai']
    if len(voc) < 1 or len(ai) != 3:
        return None
    plans = [_valid_plan(p) for p in (data.get('plans') or [])]
    plans = [p for p in plans if p]
    plans = sorted(plans, key=lambda p: p['costOrder'])
    if len(plans) != 3:
        return None
    if {p['costOrder'] for p in plans} != {1, 2, 3}:
        # allow if all three tiers present via costTier
        tiers = {p['costTier'] for p in plans}
        if tiers != {'低', '中', '高'}:
            return None
    return {'points': points, 'plans': plans}


def _need_title(item: Any) -> str:
    if isinstance(item, dict):
        return str(item.get('tag') or item.get('title') or '').strip()
    return str(item or '').strip()


def fallback_aggregate(summaries: dict, keyword: str) -> dict:
    unmet = []
    raw = summaries if isinstance(summaries, dict) else {}
    if isinstance(raw.get('unmetNeeds'), list):
        unmet = [_need_title(x) for x in raw['unmetNeeds'] if _need_title(x)]
    if not unmet:
        unmet = [f'{keyword} 的未满足需求（汇总降级）']
    points = []
    for i, title in enumerate(unmet):
        points.append({
            'id': f'voc-fb-{i+1}', 'source': 'voc', 'sourceLabel': '来自 VOC',
            'needType': 'improve', 'needTypeLabel': '改进现有',
            'urgency': 'mid' if i else 'high', 'ease': 'mid',
            'title': title[:120], 'basis': '模型输出无法校验，已按标签摘要降级展示。',
            'quotes': [], 'evidence': {'degraded': True},
        })
    points.extend([
        {'id': 'ai-fb-1', 'source': 'ai', 'sourceLabel': 'AI 潜在需求', 'needType': 'improve', 'needTypeLabel': '改进现有',
         'urgency': 'mid', 'ease': 'mid', 'title': '包装与开箱体验有提升空间', 'basis': '降级占位（示例判断，非正式生成）。', 'quotes': [], 'evidence': {'degraded': True}},
        {'id': 'ai-fb-2', 'source': 'ai', 'sourceLabel': 'AI 潜在需求', 'needType': 'feature_add', 'needTypeLabel': '新增功能',
         'urgency': 'mid', 'ease': 'mid', 'title': '使用场景配套能力不足', 'basis': '降级占位（示例判断，非正式生成）。', 'quotes': [], 'evidence': {'degraded': True}},
        {'id': 'ai-fb-3', 'source': 'ai', 'sourceLabel': 'AI 潜在需求', 'needType': 'feature_add', 'needTypeLabel': '新增功能',
         'urgency': 'low', 'ease': 'hard', 'title': '系列化或更大规格的延伸机会', 'basis': '降级占位（示例判断，非正式生成）。', 'quotes': [], 'evidence': {'degraded': True}},
    ])
    plans = [
        {'id': 'plan-fb-1', 'costTier': '低', 'costOrder': 1, 'title': '先改文案与配件说明', 'note': '降级方案', 'changes': ['根据评论补说明书与主图说明'], 'solves': [points[0]['id']]},
        {'id': 'plan-fb-2', 'costTier': '中', 'costOrder': 2, 'title': '更换关键配件', 'note': '降级方案', 'changes': ['升级最常被投诉的配件'], 'solves': [points[min(1, len(points)-1)]['id']]},
        {'id': 'plan-fb-3', 'costTier': '高', 'costOrder': 3, 'title': '结构或新规格升级', 'note': '降级方案', 'changes': ['评估新模具或新 SKU'], 'solves': [points[-1]['id']]},
    ]
    return {'points': points, 'plans': plans}


def build_prompt(keyword: str, asins: list[str], summaries: dict) -> str:
    clean = _strip_raw(summaries)
    return (
        '你是产品升级分析助手。只根据给定的 VOC 标签摘要（不是原始评论）输出 JSON，不要输出其它文字。\n'
        '要求：列出全部互不相同的 VOC 需求（不要限制为 3 条），以及恰好 3 条 AI 潜在需求。\n'
        '每条含 id,source(voc|ai),needType(feature_add|improve),urgency(high|mid|low),ease(easy|mid|hard),title,basis,quotes。\n'
        '另给恰好 3 个产品方案 plans，costTier 为 低/中/高 各一，costOrder 1/2/3，含 title,changes,solves。\n'
        f'关键词：{keyword}\nASIN：{json.dumps(asins, ensure_ascii=False)}\n'
        f'摘要：{json.dumps(clean, ensure_ascii=False)}\n'
    )



def build_plans_prompt(keyword: str, points: list[dict]) -> str:
    slim = [{'id': p.get('id'), 'title': p.get('title'), 'source': p.get('source'), 'needType': p.get('needType'), 'urgency': p.get('urgency'), 'ease': p.get('ease')} for p in points]
    return (
        '你是产品升级分析助手。只根据给定的已勾选需求点，输出 JSON，不要输出其它文字。\n'
        '要求：恰好 3 个产品方案 plans，costTier 为 低/中/高 各一，costOrder 1/2/3，含 title,note,changes,solves。\n'
        '按实现成本从低到高，优先消化急需且容易的点。solves 使用给定需求的 id。\n'
        f'关键词：{keyword}\n需求点：{json.dumps(slim, ensure_ascii=False)}\n'
    )


def handle_aggregate(user: dict | None, payload: dict, deps: Deps) -> tuple[int, dict]:
    if not user or not user.get('id') or user.get('is_anonymous'):
        return 401, {'error': '请先登录'}
    if not isinstance(payload, dict):
        return 400, {'error': '请求格式不对'}
    payload = _strip_raw(payload)
    keyword = str(payload.get('keyword') or '').strip() or 'keyword'
    failed = payload.get('failedAsins') if isinstance(payload.get('failedAsins'), list) else []
    failed = [f if isinstance(f, dict) else {'asin': str(f), 'reason': '已跳过'} for f in failed]
    failed_ids = {_asin(f.get('asin')) for f in failed}
    asins = [a for a in (payload.get('asins') or []) if _asin(a) and _asin(a) not in failed_ids]
    summaries = payload.get('summaries') if isinstance(payload.get('summaries'), dict) else {}
    summaries = _strip_raw(summaries)
    selected_points = payload.get('selectedPoints') if isinstance(payload.get('selectedPoints'), list) else None
    degraded = False
    parsed = None
    try:
        if selected_points:
            kept = [_valid_point(p) or _valid_point({**p, 'source': p.get('source') or 'mine', 'needType': p.get('needType') or 'improve', 'urgency': p.get('urgency') or 'mid', 'ease': p.get('ease') or 'mid'}) for p in selected_points]
            kept = [p for p in kept if p]
            prompt = build_plans_prompt(keyword, kept)
            text = deps.llm.complete(prompt) if deps.llm else None
            plans = []
            if text:
                match = re.search(r'\{.*\}', text, re.S)
                data = json.loads(match.group(0) if match else text)
                plans = [_valid_plan(p) for p in (data.get('plans') or [])]
                plans = [p for p in plans if p]
                plans = sorted(plans, key=lambda p: p['costOrder'])
            if len(plans) != 3:
                parsed = fallback_aggregate({'unmetNeeds': [p['title'] for p in kept]}, keyword)
                parsed['points'] = kept or parsed['points']
                degraded = True
            else:
                parsed = {'points': kept, 'plans': plans}
        else:
            prompt = build_prompt(keyword, asins, summaries)
            text = deps.llm.complete(prompt) if deps.llm else None
            if text:
                match = re.search(r'\{.*\}', text, re.S)
                data = json.loads(match.group(0) if match else text)
                parsed = validate_aggregate(data)
    except Exception:
        parsed = None
    if parsed is None:
        parsed = fallback_aggregate(summaries, keyword)
        degraded = True
    body = {**parsed, 'degraded': degraded, 'failedAsins': failed, 'keyword': keyword, 'asins': asins}
    return 200, body


def dispatch(method: str, path: str, headers: dict, query: dict, body: dict | None, deps: Deps) -> tuple[int, dict]:
    method = (method or 'GET').upper()
    if method == 'GET' and path == '/api/product-upgrade/catalog':
        return handle_catalog(headers, query, deps)
    if method == 'GET' and path == '/api/product-upgrade/asin':
        return handle_asin(headers, query, deps)
    if method == 'POST' and path == '/api/product-upgrade/aggregate':
        return handle_aggregate(deps.auth(headers), body or {}, deps)
    return 404, {'error': 'Not found'}


class ArkMini:
    """豆包 mini；不把密钥写入日志。"""
    URL = 'https://ark.cn-beijing.volces.com/api/v3/chat/completions'
    MODEL = 'doubao-seed-2-0-mini-260428'

    def __init__(self, key: str | None):
        self._key = key

    def complete(self, prompt: str) -> str:
        if not self._key:
            raise RuntimeError('ARK_API_KEY 未配置')
        import urllib.request
        body = json.dumps({
            'model': self.MODEL,
            'messages': [{'role': 'user', 'content': prompt}],
            'temperature': 0.2,
        }).encode()
        req = urllib.request.Request(self.URL, body, {'Authorization': 'Bearer ' + self._key, 'Content-Type': 'application/json'})
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.load(resp)
        return ((data.get('choices') or [{}])[0].get('message') or {}).get('content') or ''


def live_deps(auth_fn):
    """在 sif-root-finder 进程内装配依赖。"""
    import server as core
    import lanes
    import asin_cache
    root = Path(getattr(core, 'ROOT', Path('/opt/sif-root-finder')))
    store = CatalogStore(root / 'data' / 'product_upgrade_catalog.sqlite3')

    class _Sif:
        def tool(self, name, args):
            client = core.MCP().connect()
            return client.tool(name, args)

    def lanes_by_id(lane_id):
        if not lane_id:
            return None
        for item in (lanes.listing().get('items') or []):
            if item.get('id') == lane_id:
                return item
        return None

    def asin_lookup(asins, market='US'):
        try:
            return asin_cache.lookup(asins, market=market) or {}
        except Exception:
            return {}

    key = None
    try:
        key = json.loads((root / '.env').read_text()).get('ARK_API_KEY')
    except (OSError, ValueError):
        key = None
    return Deps(auth=auth_fn, sif=_Sif(), store=store, lanes_by_id=lanes_by_id, asin_lookup=asin_lookup, llm=ArkMini(key))
