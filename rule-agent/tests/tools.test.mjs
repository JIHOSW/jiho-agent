// 에이전트 도구 시험: 검색·조항 읽기·계산·되묻기·문의 초안·답(인용 검사), AI 미연결 순서, 예시 시나리오 계획
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('../rules.js'); require('../rag.js'); require('../tools.js'); require('../demo.js');
const { RuleRag, RuleData, RuleTools, RuleDemo } = globalThis;
const ix = RuleRag.build(RuleData.RULES, '2026-12-01');
const T = RuleTools.create(ix);

test('도구 정의: 6개 모두 strict, 필수 필드·추가 속성 금지', () => {
  assert.equal(T.DEFS.length, 6);
  for (const d of T.DEFS) {
    assert.equal(d.strict, true, d.name);
    assert.equal(d.input_schema.additionalProperties, false, d.name);
    assert.deepEqual(d.input_schema.required, Object.keys(d.input_schema.properties), d.name);
  }
});

test('검색·조항 읽기: 기록이 남고, 읽은 조항만 인용 가능 목록에 들어간다', () => {
  const st = T.state();
  const s = T.exec('search_rules', { query: '출장 숙박비' }, st);
  assert.equal(s.output[0].id, '여비-제5조'); assert.equal(s.output[0].개정됨, true);
  assert.deepEqual(st.read, []);
  const r = T.exec('read_clause', { id: '여비-제5조' }, st);
  assert.match(r.output.본문, /광역시 9만 원/); assert.match(r.output.개정전.본문, /광역시 7만 원/);
  assert.deepEqual(st.read, ['여비-제5조']);
  assert.equal(T.exec('read_clause', { id: '없는-제1조' }, st).isError, true);
  assert.deepEqual(st.trace.map(t => t.t), ['search', 'read', 'read']);
  assert.deepEqual(T.exec('search_rules', { query: '주차' }, st).output, { 결과: '맞는 조항 없음' });
});

test('계산: 사칙연산만, 그 밖의 글자는 실행하지 않는다', () => {
  const st = T.state();
  assert.equal(T.exec('calculate', { expression: '90000*2 + 25000*3', label: 'x' }, st).output.value, 255000);
  assert.equal(T.exec('calculate', { expression: '(100,000 + 50000) / 3', label: 'x' }, st).output.value, 50000);
  for (const bad of ['process.exit()', 'alert(1)', '1/0', '2**10**10', '']) assert.equal(T.exec('calculate', { expression: bad, label: 'x' }, st).isError, true, bad);
  assert.equal(st.trace.length, 2);
});

test('답: 읽지 않은 조항·원문에 없는 구절은 오류로 돌려주고, 통과하면 차례가 끝난다', () => {
  const st = T.state();
  const ans = { sentences: [{ text: '9만 원까지입니다.', cites: [{ id: '여비-제5조', quote: '광역시 9만 원' }] }] };
  const r1 = T.exec('final_answer', ans, st);
  assert.equal(r1.isError, true); assert.equal(r1.terminal, null); assert.equal(st.fails, 1);
  T.exec('read_clause', { id: '여비-제5조' }, st);
  assert.equal(T.exec('final_answer', { sentences: [{ text: 'x', cites: [{ id: '여비-제5조', quote: '광역시 10만 원' }] }] }, st).isError, true);
  const r3 = T.exec('final_answer', ans, st);
  assert.equal(r3.terminal.kind, 'answer');
  assert.equal(r3.terminal.answer.changes[0].since, '2026-07-01');
});

test('되묻기·문의 초안: 값을 다듬어 차례를 끝내고, 없는 부서는 오류', () => {
  const st = T.state();
  const a = T.exec('ask_user', { question: '어떤 휴가인가요?', options: ['연차', '', '경조휴가', 'a', 'b', 'c'] }, st);
  assert.deepEqual(a.terminal, { kind: 'ask', question: '어떤 휴가인가요?', options: ['연차', '경조휴가', 'a', 'b'] });
  assert.equal(T.exec('draft_inquiry', { dept: '마케팅팀', title: 't', body: 'b' }, st).isError, true);
  const d = T.exec('draft_inquiry', { dept: 'IT팀', title: '노트북 문의', body: '수리 절차' }, st);
  assert.equal(d.terminal.contact, '내선 1401');
});

test('AI 미연결 순서: 답이 있으면 검색 → 읽기 → 인용 검사, 없으면 문의 초안', () => {
  const o = T.offline('휴가 중에 법인카드 써도 되나요?');
  assert.equal(o.result.kind, 'answer');
  assert.deepEqual(o.trace.map(t => t.t), ['search', 'read', 'check']);
  const n = T.offline('회사 주차 등록은 어떻게 해요?');
  assert.equal(n.result.kind, 'inquiry'); assert.equal(n.result.dept, '경영지원팀(총무)');
  assert.deepEqual(n.trace.map(t => t.t), ['search', 'giveup']);
});

test('예시 시나리오 계획은 도구 오류 없이 의도한 결과로 끝난다 (규정을 고치면 여기서 먼저 걸린다)', () => {
  const expect = [['answer'], ['ask', 'answer'], ['inquiry']];
  RuleDemo.forEach((d, i) => {
    const kinds = d.turns.map(turn => {
      const st = T.state();
      let end = null;
      for (const [name, input] of turn.steps) { const r = T.exec(name, input, st); assert.equal(r.isError, false, `${d.q} ${name} ${JSON.stringify(r.output)}`); end = r.terminal || end; }
      return end && end.kind;
    });
    assert.deepEqual(kinds, expect[i], d.q);
  });
  // 예시 1의 계산 결과가 답 문장의 금액과 같다
  const st = T.state();
  for (const [name, input] of RuleDemo[0].turns[0].steps) T.exec(name, input, st);
  assert.equal(st.trace.find(t => t.t === 'calc').value, 255000);
});
