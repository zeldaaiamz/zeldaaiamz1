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
    def __init__(self, text=None, error=None):
        self.calls = []
        self.text = text
        self.error = error

    def complete(self, prompt):
        self.calls.append(prompt)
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
        self.assertEqual(body['suggestedAsins'][0], 'B0HIGH0001')
        self.assertEqual(body['suggestedAsins'][1], 'B0MIDLO002')  # same reviews, lower rating first
        self.assertLessEqual(len(body['suggestedAsins']), 7)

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
        self.assertTrue(by['B0LANE0001']['fromLane'])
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

    def test_aggregate_requires_auth(self):
        status, body = pu.handle_aggregate(None, summaries_ok(), pu.Deps(auth=lambda h: None, llm=FakeLLM()))
        self.assertEqual(status, 401)


if __name__ == '__main__':
    unittest.main()
