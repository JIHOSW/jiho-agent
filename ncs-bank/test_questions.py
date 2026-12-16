# usage: python3 -m unittest ncs-bank/test_questions.py  (또는 python3 ncs-bank/test_questions.py)
import json, os, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
AREAS = {'의사소통', '수리', '문제해결'}

class TestQuestions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.load(open(os.path.join(HERE, 'questions.json'), encoding='utf-8'))
        cls.qs = cls.data['questions']

    def test_count(self):
        self.assertEqual(self.data['count'], len(self.qs))
        self.assertGreater(len(self.qs), 0)

    def test_ids_unique(self):
        ids = [q['id'] for q in self.qs]
        self.assertEqual(len(ids), len(set(ids)))

    def test_schema(self):
        for q in self.qs:
            with self.subTest(q['id']):
                self.assertIn(q['area'], AREAS)
                self.assertTrue(q['question'].strip())
                self.assertEqual(len(q['choices']), 4)
                self.assertTrue(all(c.strip() for c in q['choices']), '빈 보기')
                self.assertIn(q['answer'], (1, 2, 3, 4))
                self.assertTrue(q['explanation'].strip())
                self.assertIn(q['explanation_by'], ('공식', 'AI'))
                t = q['source']['type']
                self.assertIn(t, ('official', 'public', 'ai'))
                if t in ('official', 'public'):  # 외부 출처 문항은 URL 필수
                    self.assertTrue(q['source']['url'].startswith('https://'))
                # 공식 정답·해설이 있는 건 official뿐, 나머지는 AI 풀이
                self.assertEqual(q['explanation_by'], '공식' if t == 'official' else 'AI')

    def test_table_shape(self):
        for q in self.qs:
            t = q.get('table')
            if t:
                with self.subTest(q['id']):
                    self.assertTrue(all(len(r) == len(t['header']) for r in t['rows']))

    def test_no_figure_needed(self):
        # 그림이 꼭 필요한 문항은 제외 원칙: 본문에 그림·그래프를 보고 풀라는 지시가 없어야 함
        for q in self.qs:
            with self.subTest(q['id']):
                self.assertNotRegex(q['question'] + q['passage'], r'다음 그림|아래 그림|다음 그래프를 보고|아래 그래프')

    def test_no_float_artifacts(self):  # f-string에 실수가 그대로 찍히는 실수 방지
        for q in self.qs:
            with self.subTest(q['id']):
                text = json.dumps(q, ensure_ascii=False)
                self.assertNotRegex(text, r'\d\.\d*(0000|9999)\d')

if __name__ == '__main__':
    unittest.main()
