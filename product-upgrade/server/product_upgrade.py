"""产品升级服务：目录缓存（SIF 2 点/词/日）与标签摘要聚合。不在日志中写入 token 或密钥。"""
from __future__ import annotations

import json
import logging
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
log = logging.getLogger("product_upgrade")

def _emit(msg: str):
    log.info(msg)
    try:
        print(msg, flush=True)
    except Exception:
        pass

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



URGENCY_ALIASES = {
    'high': 'high', 'mid': 'mid', 'low': 'low', 'medium': 'mid', 'med': 'mid',
    '高': 'high', '中': 'mid', '低': 'low',
    '急需': 'high', '紧急': 'high', '高优先': 'high',
    '一般': 'mid', '中等': 'mid',
    '不急': 'low', '较低': 'low',
}
EASE_ALIASES = {
    'easy': 'easy', 'mid': 'mid', 'hard': 'hard', 'medium': 'mid', 'difficult': 'hard', 'simple': 'easy',
    '易': 'easy', '容易': 'easy', '简单': 'easy', '好改': 'easy',
    '中': 'mid', '一般': 'mid', '中等': 'mid',
    '难': 'hard', '困难': 'hard', '很难': 'hard', '复杂': 'hard',
}
NEED_TYPE_ALIASES = {
    'feature_add': 'feature_add', 'feature-add': 'feature_add', 'featureAdd': 'feature_add', 'add': 'feature_add',
    'improve': 'improve', 'improvement': 'improve',
    '新增功能': 'feature_add', '功能增加': 'feature_add', '新功能': 'feature_add', '新增': 'feature_add',
    '改进现有': 'improve', '改进': 'improve', '优化': 'improve',
}
SOURCE_ALIASES = {
    'voc': 'voc', 'VOC': 'voc', 'Voc': 'voc',
    'ai': 'ai', 'AI': 'ai', 'Ai': 'ai',
    'mine': 'mine', 'user': 'mine', '我的观察': 'mine',
    '来自 VOC': 'voc', 'AI 潜在需求': 'ai',
}
COST_TIER_ALIASES = {'低': '低', '中': '中', '高': '高', 'low': '低', 'mid': '中', 'medium': '中', 'high': '高', '1': '低', '2': '中', '3': '高'}


def _alias(value: Any, table: dict) -> str | None:
    if value is None:
        return None
    s = str(value).strip()
    if s in table:
        return table[s]
    return table.get(s.lower())


def _as_list(value: Any) -> list:
    if isinstance(value, list):
        return [v for v in value if v is not None and v != '']
    if value is None or value == '':
        return []
    if isinstance(value, str):
        text = value.strip()
        if text.startswith('[') and text.endswith(']'):
            try:
                parsed = json.loads(text)
                if isinstance(parsed, list):
                    return [v for v in parsed if v is not None and v != '']
            except json.JSONDecodeError:
                pass
        parts = re.split(r'[\n;；]+', text)
        parts = [p.strip() for p in parts if p.strip()]
        return parts or [text]
    return [value]


def parse_model_json(text: Any) -> tuple[Any, str | None]:
    if text is None:
        return None, 'empty'
    raw = str(text).strip()
    if not raw:
        return None, 'empty'
    raw = re.sub(r'^```(?:json)?\s*', '', raw, flags=re.I)
    raw = re.sub(r'\s*```$', '', raw).strip()
    candidates = [raw, re.sub(r',\s*([}\]])', r'\1', raw)]
    match = re.search(r'\{.*\}', raw, re.S)
    if match:
        candidates.append(match.group(0))
        candidates.append(re.sub(r',\s*([}\]])', r'\1', match.group(0)))
    last_err = 'no-json'
    seen = set()
    for cand in candidates:
        if cand in seen:
            continue
        seen.add(cand)
        try:
            return json.loads(cand), None
        except json.JSONDecodeError as e:
            last_err = f'json:{e}'
    return None, last_err


def normalize_point(p: Any) -> dict | None:
    if not isinstance(p, dict):
        return None
    q = dict(p)
    if 'needType' not in q and 'need_type' in q:
        q['needType'] = q['need_type']
    q['source'] = _alias(q.get('source'), SOURCE_ALIASES) or q.get('source')
    q['needType'] = _alias(q.get('needType'), NEED_TYPE_ALIASES) or q.get('needType')
    q['urgency'] = _alias(q.get('urgency'), URGENCY_ALIASES) or q.get('urgency')
    q['ease'] = _alias(q.get('ease'), EASE_ALIASES) or q.get('ease')
    q['quotes'] = [str(x) for x in _as_list(q.get('quotes'))]
    return q


def normalize_plan(p: Any) -> dict | None:
    if not isinstance(p, dict):
        return None
    q = dict(p)
    if 'costTier' not in q and 'cost_tier' in q:
        q['costTier'] = q['cost_tier']
    if 'costOrder' not in q and 'cost_order' in q:
        q['costOrder'] = q['cost_order']
    q['costTier'] = _alias(q.get('costTier'), COST_TIER_ALIASES) or q.get('costTier')
    q['changes'] = [str(x) for x in _as_list(q.get('changes'))]
    q['solves'] = [str(x) for x in _as_list(q.get('solves'))]
    return q


def normalize_aggregate(data: Any) -> dict | None:
    if not isinstance(data, dict):
        return None
    inner = data.get('data') if isinstance(data.get('data'), dict) and 'points' not in data and 'plans' not in data else data
    points = inner.get('points') if isinstance(inner.get('points'), list) else None
    if not points:
        collected = []
        for key, default_source in (
            ('vocNeeds', 'voc'), ('voc_needs', 'voc'), ('voc', 'voc'),
            ('aiNeeds', 'ai'), ('ai_needs', 'ai'), ('ai', 'ai'),
            ('needs', None), ('items', None),
        ):
            block = inner.get(key)
            if not isinstance(block, list):
                continue
            for item in block:
                if not isinstance(item, dict):
                    continue
                row = dict(item)
                if default_source and not row.get('source'):
                    row['source'] = default_source
                collected.append(row)
        points = collected
    plans = inner.get('plans') if isinstance(inner.get('plans'), list) else None
    if not plans:
        for key in ('productPlans', 'product_plans', 'planList', 'scheme', '方案'):
            if isinstance(inner.get(key), list):
                plans = inner[key]
                break
        else:
            plans = []
    return {
        'points': [x for x in (normalize_point(p) for p in (points or [])) if x],
        'plans': [x for x in (normalize_plan(p) for p in (plans or [])) if x],
    }


def parse_and_validate(text: Any) -> tuple[dict | None, str | None]:
    data, err = parse_model_json(text)
    if err:
        return None, err
    norm = normalize_aggregate(data)
    if not norm:
        return None, 'not-object'
    valid = validate_aggregate(norm)
    if valid:
        return valid, None
    voc = [p for p in norm['points'] if _valid_point(p) and _valid_point(p)['source'] == 'voc']
    # recount via validated points only
    raw_valid = [_valid_point(p) for p in norm['points']]
    raw_valid = [p for p in raw_valid if p]
    voc_n = sum(1 for p in raw_valid if p['source'] == 'voc')
    ai_n = sum(1 for p in raw_valid if p['source'] == 'ai')
    plan_n = sum(1 for p in norm['plans'] if _valid_plan(p))
    return None, f'invalid-schema voc={voc_n} ai={ai_n} plans={plan_n} raw_points={len(norm["points"])} raw_plans={len(norm["plans"])}'


def build_repair_prompt(original_prompt: str, previous: str, reason: str) -> str:
    snippet = (previous or '')[:6000]
    return (
        '你上次输出的 JSON 没有通过校验。原因：' + reason + '。\n'
        '请只输出一个纠正后的 JSON 对象，不要 Markdown 代码块，不要其它文字。\n'
        '顶层必须恰好是 {"points":[...],"plans":[...]}，不要 vocNeeds/aiNeeds/productPlans。\n'
        'points 须含全部 VOC 需求（source=voc）以及恰好 3 条 AI 需求（source=ai）。\n'
        'urgency 只用 high|mid|low，ease 只用 easy|mid|hard，needType 只用 feature_add|improve。\n'
        'quotes、changes 必须是字符串数组，solves 必须是 point id 数组。\n'
        'plans 恰好 3 条，costTier 为 低/中/高 各一。\n'
        '上次输出：\n' + snippet + '\n'
        '原任务：\n' + original_prompt
    )


def estimate_ark_cny(usage: dict | None) -> float:
    usage = usage or {}
    prompt = int(usage.get('prompt_tokens') or 0)
    completion = int(usage.get('completion_tokens') or 0)
    if prompt <= 32000:
        pin, pout = 0.2, 2.0
    elif prompt <= 128000:
        pin, pout = 0.4, 4.0
    else:
        pin, pout = 0.8, 8.0
    return round(prompt / 1e6 * pin + completion / 1e6 * pout, 6)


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
            'title': title[:120], 'basis': 'AI 汇总失败，已按标签展示。',
            'quotes': [], 'evidence': {'degraded': True},
        })
    points.extend([
        {'id': 'ai-fb-1', 'source': 'ai', 'sourceLabel': 'AI 潜在需求', 'needType': 'improve', 'needTypeLabel': '改进现有',
         'urgency': 'mid', 'ease': 'mid', 'title': '包装与开箱体验有提升空间', 'basis': 'AI 汇总失败，已按标签展示。', 'quotes': [], 'evidence': {'degraded': True}},
        {'id': 'ai-fb-2', 'source': 'ai', 'sourceLabel': 'AI 潜在需求', 'needType': 'feature_add', 'needTypeLabel': '新增功能',
         'urgency': 'mid', 'ease': 'mid', 'title': '使用场景配套能力不足', 'basis': 'AI 汇总失败，已按标签展示。', 'quotes': [], 'evidence': {'degraded': True}},
        {'id': 'ai-fb-3', 'source': 'ai', 'sourceLabel': 'AI 潜在需求', 'needType': 'feature_add', 'needTypeLabel': '新增功能',
         'urgency': 'low', 'ease': 'hard', 'title': '系列化或更大规格的延伸机会', 'basis': 'AI 汇总失败，已按标签展示。', 'quotes': [], 'evidence': {'degraded': True}},
    ])
    plans = [
        {'id': 'plan-fb-1', 'costTier': '低', 'costOrder': 1, 'title': '先改文案与配件说明', 'note': 'AI 汇总失败后的占位方案', 'changes': ['根据评论补说明书与主图说明'], 'solves': [points[0]['id']]},
        {'id': 'plan-fb-2', 'costTier': '中', 'costOrder': 2, 'title': '更换关键配件', 'note': 'AI 汇总失败后的占位方案', 'changes': ['升级最常被投诉的配件'], 'solves': [points[min(1, len(points)-1)]['id']]},
        {'id': 'plan-fb-3', 'costTier': '高', 'costOrder': 3, 'title': '结构或新规格升级', 'note': 'AI 汇总失败后的占位方案', 'changes': ['评估新模具或新 SKU'], 'solves': [points[-1]['id']]},
    ]
    return {'points': points, 'plans': plans}


def compact_summaries(summaries: dict) -> dict:
    """Keep tag summaries; drop bulky group-call traces that bloat the prompt."""
    raw = _strip_raw(summaries) if isinstance(summaries, dict) else {}
    out = {
        'unmetNeeds': raw.get('unmetNeeds') or [],
        'productActions': raw.get('productActions') or [],
    }
    groups = raw.get('groups')
    compact_dims = []
    if isinstance(groups, dict):
        dims = groups.get('dimensions') if isinstance(groups.get('dimensions'), dict) else {}
        for name, dim in dims.items():
            if not isinstance(dim, dict):
                continue
            entries = dim.get('entries') or dim.get('groups') or []
            slim = []
            if isinstance(entries, list):
                for e in entries[:20]:
                    if isinstance(e, dict):
                        slim.append({'main': e.get('main') or e.get('label'), 'count': e.get('count'), 'members': (e.get('members') or [])[:8]})
                    elif e:
                        slim.append(str(e))
            compact_dims.append({'dimension': name, 'groups': slim})
        if compact_dims:
            out['groupThemes'] = compact_dims
    return out


def build_prompt(keyword: str, asins: list[str], summaries: dict) -> str:
    clean = compact_summaries(summaries) if isinstance(summaries, dict) else {}
    return (
        '你是产品升级分析助手。只根据给定的 VOC 标签摘要（不是原始评论）输出 JSON。\n'
        '只输出一个 JSON 对象，不要 Markdown 代码块，不要其它文字。\n'
        '顶层必须恰好是这两个键：{"points":[...],"plans":[...]}。\n'
        '禁止使用 vocNeeds、aiNeeds、productPlans 或其它键名。\n'
        'points：列出全部互不相同的 VOC 需求（source 必须是 voc，不要限制为 3 条），外加恰好 3 条 AI 潜在需求（source 必须是 ai）。\n'
        '每条 point 必须含 id,source,needType,urgency,ease,title,basis,quotes。\n'
        'source 只能是 voc 或 ai；needType 只能是 feature_add 或 improve；urgency 只能是 high、mid 或 low；ease 只能是 easy、mid 或 hard（不要用中文）。\n'
        'quotes 必须是字符串数组（没有则 []）。\n'
        'plans：恰好 3 个方案，costTier 为 低、中、高 各一，costOrder 为 1、2、3，含 id,title,note,changes,solves。\n'
        'changes 必须是字符串数组；solves 必须是对应 point 的 id 数组。\n'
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
    degraded_reason = None
    usages = []
    try:
        def _complete(prompt_text):
            if not deps.llm:
                return None
            if hasattr(deps.llm, 'complete_ex'):
                result = deps.llm.complete_ex(prompt_text) or {}
                usage = result.get('usage') or {}
                if usage:
                    usages.append(usage)
                    _emit('aggregate model finish=%s tokens=%s/%s cost_cny=%s' % (
                        result.get('finish_reason'), usage.get('prompt_tokens'), usage.get('completion_tokens'),
                        estimate_ark_cny(usage),
                    ))
                if result.get('error'):
                    raise RuntimeError(result['error'])
                return result.get('content')
            return deps.llm.complete(prompt_text)

        if selected_points:
            kept = [_valid_point(p) or _valid_point({**p, 'source': p.get('source') or 'mine', 'needType': p.get('needType') or 'improve', 'urgency': p.get('urgency') or 'mid', 'ease': p.get('ease') or 'mid'}) for p in selected_points]
            kept = [p for p in kept if p]
            prompt = build_plans_prompt(keyword, kept)
            text = _complete(prompt)
            plans = []
            reason = 'empty-model'
            if text:
                data, reason = parse_model_json(text)
                if data is not None:
                    norm = normalize_aggregate(data)
                    plans = [_valid_plan(p) for p in ((norm or {}).get('plans') or [])]
                    plans = [p for p in plans if p]
                    plans = sorted(plans, key=lambda p: p['costOrder'])
                    reason = None if len(plans) == 3 else f'plans={len(plans)}'
            if len(plans) != 3 and text:
                text2 = _complete(build_repair_prompt(prompt, text, reason or 'plans!=3'))
                if text2:
                    data, reason2 = parse_model_json(text2)
                    if data is not None:
                        norm = normalize_aggregate(data)
                        plans = [_valid_plan(p) for p in ((norm or {}).get('plans') or [])]
                        plans = [p for p in plans if p]
                        plans = sorted(plans, key=lambda p: p['costOrder'])
                        reason = None if len(plans) == 3 else (reason2 or f'plans={len(plans)}')
            if len(plans) != 3:
                parsed = fallback_aggregate({'unmetNeeds': [p['title'] for p in kept]}, keyword)
                parsed['points'] = kept or parsed['points']
                degraded = True
                degraded_reason = reason or 'plans!=3'
            else:
                parsed = {'points': kept, 'plans': plans}
        else:
            prompt = build_prompt(keyword, asins, summaries)
            text = _complete(prompt)
            parsed, reason = parse_and_validate(text) if text else (None, 'empty-model')
            if parsed is None and text:
                log.info('aggregate first pass failed: %s', reason)
                text2 = _complete(build_repair_prompt(prompt, text, reason or 'invalid-schema'))
                parsed, reason = parse_and_validate(text2) if text2 else (None, reason)
            degraded_reason = None if parsed else reason
    except Exception as exc:
        parsed = None
        degraded_reason = f'{type(exc).__name__}'
        log.warning('aggregate exception: %s', type(exc).__name__)
    if parsed is None:
        parsed = fallback_aggregate(summaries, keyword)
        degraded = True
        log.warning('aggregate degraded reason=%s', degraded_reason)
    cost = sum(estimate_ark_cny(u) for u in usages)
    body = {**parsed, 'degraded': degraded, 'failedAsins': failed, 'keyword': keyword, 'asins': asins}
    if degraded:
        body['degradedReason'] = degraded_reason or 'unknown'
    if usages:
        body['modelUsage'] = {'calls': len(usages), 'costCny': cost, 'tokens': usages}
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

    def complete_ex(self, prompt: str) -> dict:
        if not self._key:
            raise RuntimeError('ARK_API_KEY 未配置')
        import time
        import urllib.error
        import urllib.request
        body = json.dumps({
            'model': self.MODEL,
            'messages': [{'role': 'user', 'content': prompt}],
            'temperature': 0.2,
            'max_tokens': 8192,
        }).encode()
        req = urllib.request.Request(self.URL, body, {'Authorization': 'Bearer ' + self._key, 'Content-Type': 'application/json'})
        t0 = time.time()
        try:
            with urllib.request.urlopen(req, timeout=90) as resp:
                data = json.load(resp)
        except urllib.error.HTTPError as exc:
            # do not include the request or the key
            raise RuntimeError('ARK HTTP ' + str(exc.code)) from exc
        elapsed = time.time() - t0
        choice = (data.get('choices') or [{}])[0]
        content = ((choice.get('message') or {}).get('content')) or ''
        usage = data.get('usage') or {}
        log.info(
            'ark complete finish=%s elapsed=%.1fs prompt_tokens=%s completion_tokens=%s cost_cny=%s',
            choice.get('finish_reason'), elapsed, usage.get('prompt_tokens'), usage.get('completion_tokens'),
            estimate_ark_cny(usage),
        )
        return {
            'content': content,
            'usage': usage,
            'finish_reason': choice.get('finish_reason'),
            'elapsed_s': elapsed,
        }

    def complete(self, prompt: str) -> str:
        return (self.complete_ex(prompt) or {}).get('content') or ''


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


STAGE_PILL = {
    '排队中': '排队中',
    '采集': '抓评论',
    '抓评论': '抓评论',
    '标注': '标注中',
    '标注中': '标注中',
    '归集': '生成报告',
    '生成旅程': '生成报告',
    '生成报告': '生成报告',
    '报告已生成': '完成',
    '完成': '完成',
    '失败': '失败',
}

_ASIN_RE = re.compile(r'^[A-Z0-9]{10}$')


def _task_asins(task: dict | None, strict: bool = True) -> list[str]:
    if not task or not task.get('asins'):
        return []
    raw = task.get('asins')
    parts = raw if isinstance(raw, list) else re.split(r'[+\s,;]+', str(raw))
    out = []
    for part in parts:
        s = str(part).strip().upper()
        if not s:
            continue
        if not strict or _ASIN_RE.fullmatch(s):
            out.append(s)
    return out


def stage_pill(task: dict | None) -> str:
    if not task:
        return '排队中'
    if task.get('status') == '失败':
        return '失败'
    if task.get('status') == '完成':
        return '完成'
    raw = task.get('execution_phase') or task.get('status') or task.get('stage') or '排队中'
    return STAGE_PILL.get(raw, raw)


def _target_reviews(task: dict | None) -> float:
    asins = _task_asins(task)
    per = task.get('reviews_per_asin') if task else None
    try:
        per_n = float(per)
    except (TypeError, ValueError):
        per_n = 0
    from_asins = len(asins) * per_n if asins and per_n else 0
    collected = (task or {}).get('collected_count')
    if collected is None:
        collected = (task or {}).get('collected')
    try:
        collected_n = float(collected)
    except (TypeError, ValueError):
        collected_n = 0
    return from_asins or collected_n or 0


def progress_pct(task: dict | None) -> int:
    stage = stage_pill(task)
    if stage in ('完成', '失败'):
        return 100
    if stage == '排队中':
        return 8
    if stage == '抓评论':
        target = _target_reviews(task) or 1
        c = (task or {}).get('collected_count')
        if c is None:
            c = (task or {}).get('collected') or 0
        try:
            c = float(c)
        except (TypeError, ValueError):
            c = 0
        return int(round(10 + 30 * min(1, max(0, c / target))))
    if stage == '标注中':
        collected = (task or {}).get('collected_count')
        if collected is None:
            collected = (task or {}).get('collected') or 0
        try:
            collected = float(collected)
        except (TypeError, ValueError):
            collected = 0
        denom = collected or _target_reviews(task) or 1
        a = (task or {}).get('annotated_count')
        if a is None:
            a = (task or {}).get('annotated') or 0
        try:
            a = float(a)
        except (TypeError, ValueError):
            a = 0
        return int(round(45 + 35 * min(1, max(0, a / denom))))
    if stage == '生成报告':
        return 90
    return 20


def _report_path_of(task: dict | None, versions: list | None) -> str | None:
    if task and (task.get('report_path') or task.get('reportPath')):
        return task.get('report_path') or task.get('reportPath')
    for v in versions or []:
        if v and (v.get('report_path') or v.get('reportPath')):
            return v.get('report_path') or v.get('reportPath')
    return None


def _asin_for_review(task: dict | None, n: int) -> str:
    rows = ((task or {}).get('sample_summary') or {}).get('perAsin') or []
    for row in rows:
        idxs = row.get('reviewIndices') or row.get('review_indices') or []
        for x in idxs:
            try:
                if int(x) == int(n):
                    return str(row.get('requestedAsin') or row.get('asin') or '').upper()
            except (TypeError, ValueError):
                continue
    return ''


def _collect_failed(task: dict, selected: list[str]) -> list[dict]:
    failed: list[dict] = []
    seen: set[str] = set()

    def add(asin, reason):
        a = str(asin or '').upper()
        if not a or a in seen:
            return
        seen.add(a)
        failed.append({'asin': a, 'reason': reason or '失败'})

    summary = task.get('sample_summary') or {}
    listed = list(task.get('failed_asins') or []) + list(summary.get('failed_asins') or [])
    for f in listed:
        if isinstance(f, str):
            add(f, '该商品评论全部无法标注，已跳过')
        elif isinstance(f, dict):
            add(f.get('asin') or f.get('requestedAsin'), f.get('reason'))
    by_asin = ((summary.get('skipped') or {}).get('byAsin') or {})
    for asin, info in by_asin.items():
        if not isinstance(info, dict):
            continue
        try:
            total = int(info.get('total') or 0)
            skipped = int(info.get('skipped') or 0)
        except (TypeError, ValueError):
            continue
        if total > 0 and skipped >= total:
            add(asin, f'标注全部跳过（{skipped} 条）')
    for row in (summary.get('perAsin') or []):
        asin = row.get('requestedAsin') or row.get('asin')
        try:
            count = int(row.get('count'))
        except (TypeError, ValueError):
            count = -1
        if asin and count == 0:
            stop = row.get('stopReason') or row.get('stop_reason') or '未采集到评论'
            add(asin, f'{stop}（0 条）')
    reason = task.get('failure_reason')
    if reason:
        m = re.search(r'评论\s*(\d+)', str(reason))
        if m:
            asin = _asin_for_review(task, int(m.group(1)))
            if asin:
                add(asin, reason)
    return failed


def task_outcome(task: dict | None, opts: dict | None = None) -> dict:
    opts = opts or {}
    selected_raw = opts.get('selected') or _task_asins(task)
    selected = [str(a).upper() for a in selected_raw if a]
    reused = opts.get('reusedTasks') or opts.get('reused_tasks') or []
    versions = opts.get('versions') or []
    failed = _collect_failed(task or {}, selected)
    failed_set = {f['asin'] for f in failed}
    reports: list[dict] = []
    ok: list[str] = []
    path = _report_path_of(task, versions)
    if path and task:
        reports.append({'id': task.get('id'), 'report_path': path, 'status': '完成'})
        mine = set(_task_asins(task, strict=False))
        for a in selected:
            if a not in failed_set and a in mine:
                ok.append(a)
    seen_report = {f"{r.get('id') or ''}|{r['report_path']}" for r in reports}
    for t in reused:
        p = (t or {}).get('report_path') or (t or {}).get('reportPath')
        if not p:
            continue
        key = f"{(t or {}).get('id') or ''}|{p}"
        if key not in seen_report:
            seen_report.add(key)
            reports.append({'id': (t or {}).get('id'), 'report_path': p, 'status': '完成'})
        for a in _task_asins(t):
            if a in selected and a not in failed_set and a not in ok:
                ok.append(a)
    status = (task or {}).get('status')
    in_flight = bool(status and status not in ('完成', '失败'))
    if not in_flight:
        for a in selected:
            if a not in ok and a not in failed_set:
                failed.append({'asin': a, 'reason': '任务未完成，没有可用报告'})
                failed_set.add(a)
    aggregate = bool(reports and ok)
    terminal = (not in_flight) and (not aggregate)
    skipped_count = 0
    try:
        skipped_count = int((((task or {}).get('sample_summary') or {}).get('skipped') or {}).get('count') or 0)
    except (TypeError, ValueError):
        skipped_count = 0
    notice = ''
    if aggregate and failed:
        labeled = '标注' in str((task or {}).get('failure_reason') or '') or any('标注' in str(f.get('reason') or '') for f in failed)
        kind = '标注失败' if labeled else '失败'
        notice = f'{len(failed)} 个商品{kind}已跳过，用其余 {len(ok)} 个汇总'
    if aggregate and skipped_count:
        extra = f'标注跳过 {skipped_count} 条评论，报告已按其余评论生成'
        notice = (notice + '。' + extra) if notice else extra
    return {
        'stage': stage_pill(task),
        'terminal': terminal,
        'aggregate': aggregate,
        'inFlight': in_flight,
        'reports': reports,
        'okAsins': ok,
        'failed': failed,
        'skippedCount': skipped_count,
        'notice': notice,
    }
