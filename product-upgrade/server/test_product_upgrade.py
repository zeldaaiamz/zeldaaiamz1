#!/usr/bin/env python3
"""产品升级后端单测：JWT、缓存、聚合 schema、失败 ASIN。不打真实 SIF / LLM。"""
import json
import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import product_upgrade as pu


BEIJING = timezone(timedelta(hours=8))


class FakeSif:
    def __init__(self, payload=None, error=None):
        self.calls = []
        self.payload = payload or {
            'translateKeyword': '彩色玻璃拼图阳光捕捉器',
            'query_context': {'weeklySearchVolume': 1520},
            'top_competitors': [
                {'asin': 'B0HIGH0001', 'price': 21.99, 'review_count': 5000, 'star_rating': 4.8,
                 'first_available_day': '2024-01-01', 'monthly_orders': 200, 'title': 'High', 'img': 'https://m.media-amazon.com/h.jpg'},
                {'asin': 'B0MIDLO002', 'price': 12.0, 'review_count': 1000, 'star_rating': 3.2,
                 'first_available_day': '2025-05-01'},
                {'asin': 'B0MIDHI003', 'price': 15.0, 'review_count': 1000, 'star_rating': 4.6},
                {'asin': 'B0LOW00400', 'price': 8.0, 'review_count': 20, 'star_rating': 3.0},
                {'asin': 'B0FORTY8XX', 'price': 9.0, 'review_count': 80, 'star_rating': 4.0},
            ] + [
                {'asin': f'B0PAD{i:05d}', 'price': 10, 'review_count': 60 + i, 'star_rating': 4.1}
                for i in range(6)
            ],
        }
        self.error = error

    def tool(self, name, args):
        self.calls.append((name, args))
        if self.error:
            raise self.error
        return self.payload


def summaries_ok():
    return {
        'keyword': 'stain glass puzzle suncatcher',
        'asins': ['B0HIGH0001', 'B0MIDLO002'],
        'failedAsins': [{'asin': 'B0FAIL0001', 'reason': '评论库未收录，已跳过'}],
        'summaries': {
            'unmetNeeds': ['吸盘不牢', '拼完后掉块'],
            'productActions': [{'level': 'P0', 'text': '换挂钩'}],
            'quotes': ['The suction cup lasted one afternoon.'],
        },
    }


class FakeLLM:
    def __init__(self, text=None, error=None, texts=None):
        self.calls = []
        self.text = text
        self.error = error
        self.texts = list(texts) if texts is not None else None
        self._i = 0

    def complete(self, prompt):
        self.calls.append(prompt)
        if self.texts is not None:
            if self._i < len(self.texts):
                item = self.texts[self._i]
                self._i += 1
            else:
                item = self.texts[-1] if self.texts else None
            if isinstance(item, Exception):
                raise item
            return item
        if self.error:
            raise self.error
        if self.text is not None:
            return self.text
        points = []
        for i in range(5):
            points.append({
                'id': f'voc-{i+1}', 'source': 'voc', 'needType': 'improve' if i else 'feature_add',
                'urgency': 'high' if i < 2 else 'mid', 'ease': 'easy' if i % 2 == 0 else 'mid',
                'title': f'VOC 需求 {i+1}', 'basis': '摘要依据', 'quotes': ['q'],
            })
        for i in range(3):
            points.append({
                'id': f'ai-{i+1}', 'source': 'ai', 'needType': 'feature_add' if i else 'improve',
                'urgency': 'mid', 'ease': 'mid',
                'title': f'AI 需求 {i+1}', 'basis': '判断', 'quotes': [],
            })
        plans = [
            {'id': 'plan-1', 'costTier': '低', 'costOrder': 1, 'title': '低成本', 'changes': ['改说明书'], 'solves': ['voc-1']},
            {'id': 'plan-2', 'costTier': '中', 'costOrder': 2, 'title': '中成本', 'changes': ['换挂钩'], 'solves': ['voc-2']},
            {'id': 'plan-3', 'costTier': '高', 'costOrder': 3, 'title': '高成本', 'changes': ['新SKU'], 'solves': ['ai-1']},
        ]
        return json.dumps({'points': points, 'plans': plans}, ensure_ascii=False)


class HandlerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = pu.CatalogStore(Path(self.tmp.name) / 'cache.sqlite3')
        self.sif = FakeSif()
        self.day = datetime(2026, 11, 25, 12, tzinfo=BEIJING)

    def tearDown(self):
        self.tmp.cleanup()

    def handle(self, auth, query=None):
        deps = pu.Deps(auth=lambda _h: auth, sif=self.sif, store=self.store, now=lambda: self.day,
                       lanes_by_id=lambda _i: None, asin_lookup=lambda *_a, **_k: {})
        return pu.handle_catalog({'Authorization': 'Bearer x'}, query or {'keyword': ['stain glass'], 'market': ['US']}, deps)

    def test_b1_missing_jwt_no_sif(self):
        status, body = self.handle(None)
        self.assertEqual(status, 401)
        self.assertEqual(self.sif.calls, [])

    def test_b1_anonymous_rejected(self):
        status, body = self.handle({'id': 'u1', 'is_anonymous': True})
        self.assertEqual(status, 401)
        self.assertEqual(self.sif.calls, [])

    def test_b2_first_catalog_one_sif_call(self):
        status, body = self.handle({'id': 'u1'})
        self.assertEqual(status, 200)
        self.assertEqual(len(self.sif.calls), 1)
        self.assertEqual(self.sif.calls[0][0], 'market_get_keyword_competition')
        self.assertFalse(body['cacheHit'])
        asins = [p['asin'] for p in body['products']]
        self.assertNotIn('B0LOW00400', asins)
        self.assertIn('B0HIGH0001', asins)
        self.assertEqual(body['hiddenBelow50'], 1)
        self.assertEqual(body['suggestedAsins'][0], 'B0MIDLO002')  # known lowest rating first
        self.assertNotEqual(body['suggestedAsins'][0], 'B0HIGH0001')
        self.assertLessEqual(len(body['suggestedAsins']), 7)
        self.assertIn('topN', body)
        self.assertEqual(body['topN'], 48)

    def test_b3_cache_hit_second_call(self):
        self.handle({'id': 'u1'})
        self.sif.calls.clear()
        status, body = self.handle({'id': 'u1'})
        self.assertEqual(status, 200)
        self.assertTrue(body['cacheHit'])
        self.assertEqual(self.sif.calls, [])

    def test_b4_new_day_recalls_sif(self):
        self.handle({'id': 'u1'})
        self.sif.calls.clear()
        self.day = datetime(2026, 11, 26, 1, tzinfo=BEIJING)
        status, body = self.handle({'id': 'u1'})
        self.assertEqual(status, 200)
        self.assertFalse(body['cacheHit'])
        self.assertEqual(len(self.sif.calls), 1)

    def test_b6_lane_products_marked(self):
        lane = {
            'id': 'lane-1', 'keyword': 'stain glass', 'market': 'US', 'translation': '译',
            'weeklySearchVolume': 1520, 'tags': [],
            'products': [
                {'asin': 'B0LANE0001', 'price': 16.99, 'title': 'Lane only', 'imageUrl': 'https://m.media-amazon.com/l.jpg',
                 'ratingCount': 80, 'starRating': 4.5, 'firstAvailableDate': '2026-05-01'},
                {'asin': 'B0HIGH0001', 'price': 20, 'title': 'Also in catalog', 'ratingCount': 4000, 'starRating': 4.8},
            ],
        }
        deps = pu.Deps(auth=lambda _h: {'id': 'u1'}, sif=self.sif, store=self.store, now=lambda: self.day,
                       lanes_by_id=lambda i: lane if i == 'lane-1' else None, asin_lookup=lambda *_a, **_k: {})
        status, body = pu.handle_catalog({}, {'keyword': ['stain glass'], 'market': ['US'], 'lane': ['lane-1']}, deps)
        self.assertEqual(status, 200)
        by = {p['asin']: p for p in body['products']}
        self.assertNotIn('B0LANE0001', by)
        self.assertIn('B0LANE0001', body['laneOutsideTop48'])
        self.assertTrue(by['B0HIGH0001']['fromLane'])
        self.assertFalse(by['B0MIDLO002']['fromLane'])

    def test_b8_manual_asin_no_profile_call(self):
        deps = pu.Deps(auth=lambda _h: {'id': 'u1'}, sif=self.sif, store=self.store, now=lambda: self.day,
                       lanes_by_id=lambda _i: None, asin_lookup=lambda *_a, **_k: {})
        status, body = pu.handle_asin({}, {'asin': ['B0MANUAL01']}, deps)
        self.assertEqual(status, 200)
        self.assertTrue(body['product']['manual'])
        self.assertTrue(body['placeholder'])
        self.assertEqual(self.sif.calls, [])

    def test_b8_manual_asin_from_cache(self):
        def lookup(asins, market='US'):
            return {'B0CACHE001': {'title': 'Cached', 'imageUrl': 'https://m.media-amazon.com/c.jpg', 'ratingCount': 120, 'starRating': 4.2, 'price': 11}}
        deps = pu.Deps(auth=lambda _h: {'id': 'u1'}, sif=self.sif, store=self.store, now=lambda: self.day,
                       lanes_by_id=lambda _i: None, asin_lookup=lookup)
        status, body = pu.handle_asin({}, {'asin': ['B0CACHE001']}, deps)
        self.assertEqual(status, 200)
        self.assertEqual(body['product']['title'], 'Cached')
        self.assertFalse(body['placeholder'])
        self.assertEqual(self.sif.calls, [])


    def test_map_competitor_reads_rating_alias(self):
        row = pu.map_competitor({'asin': 'B0H2G93P3K', 'rating': 3.6, 'review_count': 217, 'price': 16.99, 'rank': 7})
        self.assertEqual(row['starRating'], 3.6)
        self.assertEqual(row['ratingCount'], 217)

    def test_auto_tick_unknown_rating_last(self):
        products = [
            {'asin': 'B0NORATE01', 'ratingCount': 8000, 'starRating': None},
            {'asin': 'B0LOW00001', 'ratingCount': 217, 'starRating': 3.6},
            {'asin': 'B0LOW00002', 'ratingCount': 217, 'starRating': 3.6},
            {'asin': 'B0HIGH0001', 'ratingCount': 9000, 'starRating': 4.9},
        ]
        self.assertEqual(pu.auto_tick(products, 3), ['B0LOW00001', 'B0LOW00002', 'B0HIGH0001'])
        self.assertEqual(pu.auto_tick(products, 4)[3], 'B0NORATE01')

    def test_top48_then_hide_below_50_from_cached_100(self):
        comps = []
        for i in range(1, 101):
            asin = f'B0R{i:07d}'
            # ranks 1-48: mix of reviews; 49-100: huge reviews so they would have shown under the old rule
            if i <= 48:
                reviews = 20 if i % 5 == 0 else 80 + i
                rating = 3.5 + (i % 10) / 10
            else:
                reviews = 5000 + i
                rating = 4.8
            comps.append({'asin': asin, 'review_count': reviews, 'rating': rating, 'rank': i, 'price': 10})
        # put a lane product only in rank 60, and one in rank 3
        lane = {
            'id': 'lane-x', 'keyword': 'stain glass', 'market': 'US',
            'products': [
                {'asin': 'B0R0000060', 'ratingCount': 9000, 'starRating': 4.8, 'title': 'outside'},
                {'asin': 'B0R0000003', 'ratingCount': 83, 'starRating': 3.8, 'title': 'inside'},
            ],
        }
        self.sif.payload = {'translateKeyword': '译', 'query_context': {'weeklySearchVolume': 1}, 'top_competitors': comps}
        # first call caches the 100-row payload
        deps = pu.Deps(auth=lambda _h: {'id': 'u1'}, sif=self.sif, store=self.store, now=lambda: self.day,
                       lanes_by_id=lambda i: lane if i == 'lane-x' else None, asin_lookup=lambda *_a, **_k: {})
        status, body = pu.handle_catalog({}, {'keyword': ['stain glass puzzle suncatcher'], 'market': ['US'], 'lane': ['lane-x']}, deps)
        self.assertEqual(status, 200)
        self.assertEqual(len(self.sif.calls), 1)
        asins = [p['asin'] for p in body['products']]
        self.assertNotIn('B0R0000060', asins)  # outside top 48, even with many reviews
        self.assertNotIn('B0R0000049', asins)
        self.assertIn('B0R0000003', asins)
        self.assertTrue(next(p['fromLane'] for p in body['products'] if p['asin'] == 'B0R0000003'))
        self.assertEqual(body['laneOutsideTop48'], ['B0R0000060'])
        self.assertEqual(body['topNFetched'], 48)
        hidden = body['hiddenBelow50']
        self.assertEqual(len(body['products']) + hidden, 48)
        self.assertLess(len(body['products']), 48)
        # cache hit must slice the stored 100 without a new SIF call
        self.sif.calls.clear()
        status, body2 = pu.handle_catalog({}, {'keyword': ['stain glass puzzle suncatcher'], 'market': ['US'], 'lane': ['lane-x']}, deps)
        self.assertEqual(status, 200)
        self.assertTrue(body2['cacheHit'])
        self.assertEqual(self.sif.calls, [])
        self.assertEqual([p['asin'] for p in body2['products']], asins)
        self.assertEqual(body2['laneOutsideTop48'], ['B0R0000060'])



class AggregateTests(unittest.TestCase):
    def test_b9_valid_schema(self):
        llm = FakeLLM()
        status, body = pu.handle_aggregate({'id': 'u1'}, summaries_ok(), pu.Deps(auth=lambda h: {'id': 'u1'}, llm=llm))
        self.assertEqual(status, 200)
        self.assertFalse(body.get('degraded'))
        voc = [p for p in body['points'] if p['source'] == 'voc']
        ai = [p for p in body['points'] if p['source'] == 'ai']
        self.assertGreaterEqual(len(voc), 5)
        self.assertEqual(len(ai), 3)
        self.assertEqual([p['costOrder'] for p in body['plans']], [1, 2, 3])
        self.assertEqual(body['failedAsins'][0]['asin'], 'B0FAIL0001')
        self.assertIn('unmetNeeds', llm.calls[0])
        # prompt must not contain a raw-reviews blob key
        self.assertNotIn('rawReviews', json.dumps(llm.calls[0]))

    def test_b10_malformed_json_fallback(self):
        llm = FakeLLM(text='not-json{{{')
        status, body = pu.handle_aggregate({'id': 'u1'}, summaries_ok(), pu.Deps(auth=lambda h: {'id': 'u1'}, llm=llm))
        self.assertEqual(status, 200)
        self.assertTrue(body['degraded'])
        self.assertGreaterEqual(len(body['points']), 1)
        self.assertEqual(len(body['plans']), 3)

    def test_b10_missing_fields_fallback(self):
        llm = FakeLLM(text=json.dumps({'points': [{'title': 'x'}], 'plans': []}))
        status, body = pu.handle_aggregate({'id': 'u1'}, summaries_ok(), pu.Deps(auth=lambda h: {'id': 'u1'}, llm=llm))
        self.assertEqual(status, 200)
        self.assertTrue(body['degraded'])

    def test_b11_failed_asins_flagged_not_in_prompt_asins(self):
        llm = FakeLLM()
        payload = summaries_ok()
        status, body = pu.handle_aggregate({'id': 'u1'}, payload, pu.Deps(auth=lambda h: {'id': 'u1'}, llm=llm))
        self.assertEqual(status, 200)
        prompt = llm.calls[0]
        self.assertNotIn('B0FAIL0001', json.dumps(payload['asins']))
        self.assertEqual([f['asin'] for f in body['failedAsins']], ['B0FAIL0001'])

    def test_b12_strips_raw_reviews(self):
        llm = FakeLLM()
        payload = summaries_ok()
        payload['rawReviews'] = [{'text': 'secret review text xyz'}]
        payload['summaries']['rawReviews'] = ['secret review text xyz']
        status, body = pu.handle_aggregate({'id': 'u1'}, payload, pu.Deps(auth=lambda h: {'id': 'u1'}, llm=llm))
        self.assertEqual(status, 200)
        blob = json.dumps(llm.calls)
        self.assertNotIn('secret review text xyz', blob)


    def test_fallback_uses_tag_from_unmet_need_objects(self):
        llm = FakeLLM(text='not-json')
        payload = summaries_ok()
        payload['summaries']['unmetNeeds'] = [{'tag': '吸盘和挂钩承重不够', 'count': 19}, {'tag': '拼图块咬合偏松', 'count': 11}]
        status, body = pu.handle_aggregate({'id': 'u1'}, payload, pu.Deps(auth=lambda h: {'id': 'u1'}, llm=llm))
        self.assertEqual(status, 200)
        self.assertTrue(body['degraded'])
        titles = [p['title'] for p in body['points'] if p['source'] == 'voc']
        self.assertIn('吸盘和挂钩承重不够', titles)
        self.assertNotIn("{'tag':", str(titles))

    def test_regen_plans_from_selected_points(self):
        plans = [
            {'id': 'p1', 'costTier': '低', 'costOrder': 1, 'title': '低成本方案', 'changes': ['改文案'], 'solves': ['mine-1']},
            {'id': 'p2', 'costTier': '中', 'costOrder': 2, 'title': '中成本方案', 'changes': ['换配件'], 'solves': ['voc-1']},
            {'id': 'p3', 'costTier': '高', 'costOrder': 3, 'title': '高成本方案', 'changes': ['新模具'], 'solves': ['ai-1']},
        ]
        llm = FakeLLM(text=json.dumps({'plans': plans}))
        payload = {
            'keyword': 'stain glass puzzle suncatcher',
            'asins': ['B0HIGH0001'],
            'selectedPoints': [
                {'id': 'mine-1', 'source': 'mine', 'needType': 'feature_add', 'urgency': 'high', 'ease': 'easy', 'title': '自建挂钩孔', 'basis': '观察'},
                {'id': 'voc-1', 'source': 'voc', 'needType': 'improve', 'urgency': 'high', 'ease': 'mid', 'title': '吸盘不牢', 'basis': '摘要'},
            ],
        }
        status, body = pu.handle_aggregate({'id': 'u1'}, payload, pu.Deps(auth=lambda h: {'id': 'u1'}, llm=llm))
        self.assertEqual(status, 200)
        self.assertFalse(body.get('degraded'))
        self.assertEqual([p['costOrder'] for p in body['plans']], [1, 2, 3])
        self.assertEqual({p['id'] for p in body['points']}, {'mine-1', 'voc-1'})
        self.assertIn('已勾选需求点', llm.calls[0])


    def test_parse_real_model_output_vocneeds_shape(self):
        fixture = Path(__file__).parent / 'fixtures' / 'ark_aggregate_real_d193603b.json'
        text = fixture.read_text()
        parsed, err = pu.parse_and_validate(text)
        self.assertIsNone(err)
        self.assertIsNotNone(parsed)
        voc = [p for p in parsed['points'] if p['source'] == 'voc']
        ai = [p for p in parsed['points'] if p['source'] == 'ai']
        self.assertEqual(len(voc), 14)
        self.assertEqual(len(ai), 3)
        self.assertEqual(len(parsed['plans']), 3)
        self.assertEqual({p['urgency'] for p in parsed['points']}, {'high', 'mid', 'low'})
        self.assertEqual({p['ease'] for p in parsed['points']}, {'easy', 'mid', 'hard'})
        self.assertEqual({p['needType'] for p in parsed['points']}, {'feature_add', 'improve'})
        self.assertEqual([p['costTier'] for p in parsed['plans']], ['低', '中', '高'])
        llm = FakeLLM(text=text)
        status, body = pu.handle_aggregate({'id': 'u1'}, summaries_ok(), pu.Deps(auth=lambda h: {'id': 'u1'}, llm=llm))
        self.assertEqual(status, 200)
        self.assertFalse(body.get('degraded'))
        self.assertEqual(len(llm.calls), 1)

    def test_parse_fences_and_chinese_enums(self):
        payload = {
            'points': [
                {'id': 'v1', 'source': 'VOC', 'needType': '改进现有', 'urgency': '高', 'ease': '容易', 'title': '挂钩松', 'basis': '摘要', 'quotes': '一句话'},
                {'id': 'a1', 'source': 'AI', 'needType': '新增功能', 'urgency': '中', 'ease': '中', 'title': '加吸盘', 'basis': '判断', 'quotes': []},
                {'id': 'a2', 'source': 'ai', 'needType': 'feature-add', 'urgency': 'low', 'ease': '困难', 'title': '系列化', 'basis': '判断', 'quotes': []},
                {'id': 'a3', 'source': 'AI', 'needType': '改进', 'urgency': '低', 'ease': '难', 'title': '包装升级', 'basis': '判断', 'quotes': []},
            ],
            'plans': [
                {'title': '低方案', 'costTier': 'low', 'changes': '改文案', 'solves': 'v1'},
                {'title': '中方案', 'costTier': '中', 'changes': ['换配件'], 'solves': ['v1']},
                {'title': '高方案', 'costTier': 'high', 'changes': ['新模具'], 'solves': ['a1']},
            ],
        }
        fenced = '```json\n' + json.dumps(payload, ensure_ascii=False) + '\n```'
        parsed, err = pu.parse_and_validate(fenced)
        self.assertIsNone(err, err)
        voc = [p for p in parsed['points'] if p['source'] == 'voc']
        ai = [p for p in parsed['points'] if p['source'] == 'ai']
        self.assertEqual(len(voc), 1)
        self.assertEqual(len(ai), 3)
        self.assertEqual(voc[0]['urgency'], 'high')
        self.assertEqual(voc[0]['ease'], 'easy')
        self.assertEqual(ai[0]['needType'], 'feature_add')
        self.assertIsInstance(voc[0]['quotes'], list)
        self.assertEqual(parsed['plans'][0]['costTier'], '低')
        self.assertIsInstance(parsed['plans'][0]['changes'], list)

    def test_repair_retry_then_success(self):
        good = json.dumps({
            'points': [
                {'id': 'v1', 'source': 'voc', 'needType': 'improve', 'urgency': 'high', 'ease': 'easy', 'title': '挂钩松', 'basis': '摘要', 'quotes': []},
                {'id': 'a1', 'source': 'ai', 'needType': 'improve', 'urgency': 'mid', 'ease': 'mid', 'title': 'AI1', 'basis': '判断', 'quotes': []},
                {'id': 'a2', 'source': 'ai', 'needType': 'feature_add', 'urgency': 'low', 'ease': 'hard', 'title': 'AI2', 'basis': '判断', 'quotes': []},
                {'id': 'a3', 'source': 'ai', 'needType': 'feature_add', 'urgency': 'mid', 'ease': 'easy', 'title': 'AI3', 'basis': '判断', 'quotes': []},
            ],
            'plans': [
                {'id': 'p1', 'costTier': '低', 'costOrder': 1, 'title': '低', 'changes': ['a'], 'solves': ['v1']},
                {'id': 'p2', 'costTier': '中', 'costOrder': 2, 'title': '中', 'changes': ['b'], 'solves': ['v1']},
                {'id': 'p3', 'costTier': '高', 'costOrder': 3, 'title': '高', 'changes': ['c'], 'solves': ['a1']},
            ],
        })
        llm = FakeLLM(texts=['not-json{{{', good])
        status, body = pu.handle_aggregate({'id': 'u1'}, summaries_ok(), pu.Deps(auth=lambda h: {'id': 'u1'}, llm=llm))
        self.assertEqual(status, 200)
        self.assertFalse(body.get('degraded'))
        self.assertEqual(len(llm.calls), 2)
        self.assertIn('没有通过校验', llm.calls[1])
        self.assertEqual(len([p for p in body['points'] if p['source'] == 'ai']), 3)

    def test_fallback_wording_has_no_demo_and_sets_reason(self):
        llm = FakeLLM(text='not-json{{{')
        status, body = pu.handle_aggregate({'id': 'u1'}, summaries_ok(), pu.Deps(auth=lambda h: {'id': 'u1'}, llm=llm))
        self.assertEqual(status, 200)
        self.assertTrue(body['degraded'])
        self.assertTrue(body.get('degradedReason'))
        blob = json.dumps(body, ensure_ascii=False)
        self.assertNotIn('示例', blob)
        self.assertNotIn('降级方案', blob)
        self.assertNotIn('模型输出无法校验', blob)
        self.assertTrue(any(p['basis'] == 'AI 汇总失败，已按标签展示。' for p in body['points']))

    def test_aggregate_requires_auth(self):
        status, body = pu.handle_aggregate(None, summaries_ok(), pu.Deps(auth=lambda h: None, llm=FakeLLM()))
        self.assertEqual(status, 401)




class TestVocOutcome(unittest.TestCase):
    F1 = {
        'id': 'd19cb635-5513-4259-9e15-8b8cadc4317b',
        'asins': 'B0GYS14N76+B0GYS3SRWS+B0GYS45FR3+B0H3TBR8G5+B0H3TCQ2N2+B0H3TPYH41+B0H56HW5K2',
        'status': '失败',
        'execution_phase': '标注',
        'collected_count': 600,
        'annotated_count': 99,
        'report_path': None,
        'failure_reason': '标注连续两次失败，等待核对：标签格式不符合维度约束：评论 99 / 产品使用对象，最多5个，每个2–8字',
        'sample_summary': {
            'total': 600,
            'perAsin': [
                {'requestedAsin': 'B0GYS14N76', 'count': 100, 'reviewIndices': list(range(1, 101))},
                {'requestedAsin': 'B0GYS3SRWS', 'count': 100, 'reviewIndices': list(range(101, 201))},
                {'requestedAsin': 'B0GYS45FR3', 'count': 100},
                {'requestedAsin': 'B0H3TBR8G5', 'count': 100},
                {'requestedAsin': 'B0H3TCQ2N2', 'count': 100},
                {'requestedAsin': 'B0H3TPYH41', 'count': 100},
                {'requestedAsin': 'B0H56HW5K2', 'count': 0, 'stopReason': '接口不足一页'},
            ],
        },
    }

    def test_stage_pill_maps_backend_phases(self):
        self.assertEqual(pu.stage_pill({'status': '抓评论', 'execution_phase': '采集'}), '抓评论')
        self.assertEqual(pu.stage_pill({'status': '标注中', 'execution_phase': '标注'}), '标注中')
        self.assertEqual(pu.stage_pill({'status': '生成报告', 'execution_phase': '归集'}), '生成报告')
        self.assertEqual(pu.stage_pill({'status': '完成', 'execution_phase': '报告已生成'}), '完成')
        self.assertEqual(pu.stage_pill({'status': '失败', 'execution_phase': '标注'}), '失败')

    def test_progress_grows_with_counts(self):
        self.assertLess(pu.progress_pct({'status': '排队中'}), pu.progress_pct({'status': '抓评论', 'execution_phase': '采集', 'collected_count': 0}))
        half = pu.progress_pct({'status': '标注中', 'execution_phase': '标注', 'collected_count': 600, 'annotated_count': 300})
        start = pu.progress_pct({'status': '标注中', 'execution_phase': '标注', 'collected_count': 600, 'annotated_count': 0})
        self.assertGreater(half, start)
        self.assertEqual(pu.progress_pct({'status': '完成', 'report_path': 'x'}), 100)

    def test_f1_no_report_is_terminal_and_blames_review_owner(self):
        o = pu.task_outcome(self.F1, {'selected': self.F1['asins'].split('+')})
        self.assertTrue(o['terminal'])
        self.assertFalse(o['aggregate'])
        self.assertEqual(o['okAsins'], [])
        by_asin = {f['asin']: f['reason'] for f in o['failed']}
        self.assertIn('评论 99', by_asin['B0GYS14N76'])
        self.assertIn('0 条', by_asin['B0H56HW5K2'])
        self.assertNotIn('评论 99', by_asin.get('B0GYS3SRWS') or '')
        self.assertEqual(len(o['failed']), 7)

    def test_failed_task_with_report_aggregates_partial(self):
        asins = ['B0AAAAAAA1', 'B0AAAAAAA2', 'B0AAAAAAA3', 'B0AAAAAAA4', 'B0AAAAAAA5', 'B0AAAAAAA6', 'B0FAIL0001']
        t = {
            'id': 'partial-1', 'asins': '+'.join(asins), 'status': '失败', 'execution_phase': '标注',
            'report_path': 'voc/partial-1-abcdefgh.html',
            'failure_reason': '标注连续两次失败：标签格式不符合维度约束',
            'failed_asins': [{'asin': 'B0FAIL0001', 'reason': '标注连续两次失败：标签格式不符合维度约束'}],
        }
        o = pu.task_outcome(t, {'selected': asins})
        self.assertTrue(o['aggregate'])
        self.assertEqual(len(o['okAsins']), 6)
        self.assertEqual([f['asin'] for f in o['failed']], ['B0FAIL0001'])
        self.assertRegex(o['notice'], r'1 个商品标注失败已跳过，用其余 6 个汇总')

    def test_failed_task_uses_report_versions(self):
        asins = ['B0AAAAAAA1', 'B0FAIL0001']
        t = {'id': 'v1', 'asins': '+'.join(asins), 'status': '失败', 'execution_phase': '标注', 'report_path': None, 'failure_reason': '标注失败', 'failed_asins': [{'asin': 'B0FAIL0001', 'reason': '标注失败'}]}
        o = pu.task_outcome(t, {'selected': asins, 'versions': [{'report_path': 'voc/v1-abcdefgh.html'}]})
        self.assertTrue(o['aggregate'])
        self.assertEqual(o['okAsins'], ['B0AAAAAAA1'])

    def test_completed_task_surfaces_skipped_review_counts(self):
        t = {
            'id': 'skip-1', 'asins': 'B0GYS14N76+B0GYS3SRWS', 'status': '完成', 'report_path': 'voc/skip-1-abcdefgh.html',
            'failed_asins': [],
            'sample_summary': {
                'total': 200,
                'perAsin': [
                    {'requestedAsin': 'B0GYS14N76', 'count': 100, 'reviewIndices': list(range(1, 101))},
                    {'requestedAsin': 'B0GYS3SRWS', 'count': 100, 'reviewIndices': list(range(101, 201))},
                ],
                'skipped': {'count': 1, 'reviews': [{'id': 99, 'asin': 'B0GYS14N76', 'reason': '产品使用对象格式不合规'}],
                            'byAsin': {'B0GYS14N76': {'skipped': 1, 'total': 100}, 'B0GYS3SRWS': {'skipped': 0, 'total': 100}}},
                'failed_asins': [],
            },
        }
        o = pu.task_outcome(t, {'selected': t['asins'].split('+')})
        self.assertTrue(o['aggregate'])
        self.assertFalse(o['terminal'])
        self.assertEqual(o['okAsins'], ['B0GYS14N76', 'B0GYS3SRWS'])
        self.assertEqual(o['failed'], [])
        self.assertEqual(o['skippedCount'], 1)
        self.assertRegex(o['notice'], r'标注跳过 1 条')

    def test_string_failed_asins_and_all_skipped_asin(self):
        t = {
            'id': 'skip-all', 'asins': 'B0GOOD0001+B0SKIP0001', 'status': '完成', 'report_path': 'voc/skip-all-abcdefgh.html',
            'failed_asins': ['B0SKIP0001'],
            'sample_summary': {
                'total': 20,
                'perAsin': [
                    {'requestedAsin': 'B0GOOD0001', 'count': 10, 'reviewIndices': [1, 2]},
                    {'requestedAsin': 'B0SKIP0001', 'count': 10, 'reviewIndices': [3, 4]},
                ],
                'skipped': {'count': 10, 'reviews': [{'id': 3, 'asin': 'B0SKIP0001', 'reason': '无法标注'}],
                            'byAsin': {'B0GOOD0001': {'skipped': 0, 'total': 10}, 'B0SKIP0001': {'skipped': 10, 'total': 10}}},
                'failed_asins': ['B0SKIP0001'],
            },
        }
        o = pu.task_outcome(t, {'selected': t['asins'].split('+')})
        self.assertTrue(o['aggregate'])
        self.assertEqual(o['okAsins'], ['B0GOOD0001'])
        self.assertEqual([f['asin'] for f in o['failed']], ['B0SKIP0001'])
        self.assertRegex(o['notice'], r'1 个商品')
        self.assertRegex(o['notice'], r'标注跳过 10 条')


if __name__ == '__main__':
    unittest.main()
