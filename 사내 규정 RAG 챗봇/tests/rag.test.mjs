// 규정 나누기·검색·인용 검사·발췌 답변 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('../rules.js'); require('../rag.js');
const { RuleRag, RuleData } = globalThis;
const ix = RuleRag.build(RuleData.RULES, '2026-12-01');

test('조항 나누기: 조 번호·제목·시행일·동의어, 개정 전 조항은 현행에서 빠지고 prev로 붙는다', () => {
  const c = ix.byId['여비-제5조'];
  assert.equal(c.title, '숙박비');
  assert.equal(c.start, '2026-07-01');
  assert.ok(c.synonyms.includes('부산'));
  assert.match(c.text, /광역시 9만 원/);
  assert.match(c.prev.text, /광역시 7만 원/);
  assert.equal(ix.clauses.filter(x => x.id === '여비-제5조').length, 1);
  assert.equal(ix.byId['휴가-제3조'].prev, null);
});

test('기준일이 개정 전이면 개정 전 조항이 현행', () => {
  const old = RuleRag.build(RuleData.RULES, '2026-05-01');
  assert.match(old.byId['여비-제5조'].text, /광역시 7만 원/);
  assert.equal(old.byId['여비-제5조'].prev, null);
});

test('검색: 질문에 맞는 조항이 1순위, 규정에 없는 낱말뿐이면 결과 없음', () => {
  assert.equal(ix.search('부산 출장 숙박비')[0].clause.id, '여비-제5조');
  assert.equal(ix.search('휴가 중에 법인카드 써도 되나요?')[0].clause.id, '법인카드-제4조');
  assert.deepEqual(ix.search('주차 등록'), []);
  assert.deepEqual(ix.search('   '), []);
});

test('인용 검사: 검색된 조항의 원문 구절만 통과', () => {
  const ids = ['여비-제5조'];
  const ok = { found: true, sentences: [{ text: '광역시는 1박 9만 원까지입니다.', cites: [{ id: '여비-제5조', quote: '광역시 9만 원' }] }] };
  assert.deepEqual(ix.checkCites(ok, ids), { ok: true, errors: [] });
  const spaced = { found: true, sentences: [{ text: 'x', cites: [{ id: '여비-제5조', quote: '광역시  9만원.' }] }] };
  assert.equal(ix.checkCites(spaced, ids).ok, true, '띄어쓰기·끝 마침표 차이는 허용');
  const bad = (cites, msg) => assert.equal(ix.checkCites({ found: true, sentences: [{ text: 'x', cites }] }, ids).ok, false, msg);
  bad([{ id: '여비-제5조', quote: '광역시 10만 원' }], '원문에 없는 금액');
  bad([{ id: '여비-제6조', quote: '하루 2만 5천 원' }], '검색되지 않은 조항');
  bad([{ id: '없는-제1조', quote: '아무 말' }], '없는 조항');
  bad([{ id: '여비-제5조', quote: '원' }], '너무 짧은 인용');
  bad([], '인용 없는 문장');
  assert.equal(ix.checkCites({ found: true, sentences: [] }, ids).ok, false, '답이 있다면서 문장이 없음');
  assert.equal(ix.checkCites({ found: false, sentences: [] }, ids).ok, true, '찾지 못함은 통과');
  assert.equal(ix.checkCites(null, ids).ok, false);
});

test('발췌 답변: 인용 검사를 늘 통과하고, 겹침이 낮으면 담당 부서 안내', () => {
  for (const q of ['휴가 중에 법인카드 써도 되나요?', '재택근무 통신비 지원 되나요?', '경조휴가 쓰고 바로 연차 붙여 써도 되나요?']) {
    const hits = ix.search(q), a = ix.extractive(q, hits);
    assert.equal(a.found, true, q);
    assert.equal(ix.checkCites(a, hits.map(h => h.clause.id)).ok, true, q);
  }
  const r = ix.extractive('회사 주차 등록은 어떻게 해요?', ix.search('회사 주차 등록은 어떻게 해요?'));
  assert.equal(r.found, false);
  assert.equal(r.dept.dept, '경영지원팀(총무)');
});

test('개정 안내: 개정된 조항을 인용하면 시행일과 이전 내용을 알려 준다', () => {
  const a = { found: true, sentences: [{ text: 'x', cites: [{ id: '여비-제5조', quote: '광역시 9만 원' }, { id: '여비-제9조', quote: '5영업일 안에' }] }] };
  const ch = ix.changes(a);
  assert.equal(ch.length, 1);
  assert.equal(ch[0].since, '2026-07-01');
  assert.match(ch[0].before, /7만 원/);
});

test('시나리오 예시 답변도 인용 검사를 통과한다 (규정을 고치면 여기서 먼저 걸린다)', () => {
  require('../demo.js');
  for (const d of globalThis.RuleDemo) {
    const hits = ix.search(d.q), ids = hits.map(h => h.clause.id);
    assert.deepEqual(ix.checkCites(d.a, ids), { ok: true, errors: [] }, d.q);
    if (!d.a.found) assert.equal(ix.extractive(d.q, hits).found, false, `${d.q}: 발췌 모드도 거절`);
  }
});
