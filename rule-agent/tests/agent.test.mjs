// 에이전트 루프 시험: 실제 Claude는 부르지 않고, 정해 둔 응답(도구 호출)을 차례로 돌려주는 가짜 client를 쓴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { agent, tooMany, MAX_QUESTION, MAX_STEPS } from '../api/agent.mjs';

const DAY = '2026-12-01';
const q = { question: '부산 2박 3일 출장이면 숙박비랑 일비 합쳐서 얼마까지 받아요?' };
let n = 0;
const use = (name, input) => ({ type: 'tool_use', id: `tu_${++n}`, name, input });
const turn = (...content) => ({ stop_reason: 'tool_use', model: 'claude-opus-5-5', content });
const fake = replies => {
  const sent = [];
  return { sent, beta: { messages: { create: async p => { sent.push({ ...p, messages: [...p.messages] }); const r = replies[sent.length - 1]; if (r instanceof Error) throw r; if (!r) throw new Error('응답 부족'); return r; } } } };
};
const goodFinal = use('final_answer', { sentences: [
  { text: '부산은 광역시라 숙박비는 1박 9만 원까지입니다.', cites: [{ id: '여비-제5조', quote: '광역시 9만 원' }] },
  { text: '일비 하루 2만 5천 원을 더하면 모두 25만 5천 원까지 받을 수 있습니다.', cites: [{ id: '여비-제6조', quote: '하루 2만 5천 원' }] }] });

test('입력 검사: 빈 질문·긴 질문·키 없음', async () => {
  assert.equal((await agent({ question: ' ' }, {}, null, DAY))[0], 400);
  assert.equal((await agent({ question: 'x'.repeat(MAX_QUESTION + 1) }, {}, null, DAY))[0], 413);
  assert.equal((await agent(null, {}, null, DAY))[0], 400);
  assert.equal((await agent(q, {}, null, DAY))[0], 503);
});

test('여러 단계: 검색 → 조항 읽기 2개 → 계산 → 답, 작업 기록과 개정 안내가 남는다', async () => {
  const c = fake([
    turn(use('search_rules', { query: '출장 숙박비' }), use('search_rules', { query: '출장 일비' })),
    turn(use('read_clause', { id: '여비-제5조' }), use('read_clause', { id: '여비-제6조' })),
    turn(use('calculate', { expression: '90000*2 + 25000*3', label: '숙박 2박 + 일비 3일' })),
    turn(goodFinal),
  ]);
  const [s, b] = await agent(q, {}, c, DAY);
  assert.equal(s, 200);
  assert.equal(b.kind, 'answer');
  assert.equal(b.steps, 4);
  assert.deepEqual(b.trace.map(t => t.t), ['search', 'search', 'read', 'read', 'calc', 'check']);
  assert.equal(b.trace[4].value, 255000);
  assert.deepEqual(b.answer.changes.map(x => x.id), ['여비-제5조', '여비-제6조']);
  // 한 차례의 도구 결과 두 개를 한 user 메시지로 돌려보냈다
  const second = c.sent[1].messages.at(-1);
  assert.equal(second.role, 'user'); assert.equal(second.content.length, 2);
  assert.ok(second.content.every(r => r.type === 'tool_result'));
});

test('요청 모양: strict 도구 6개, 강제 tool_choice 없음, 폴백, 질문은 태그 안에', async () => {
  const c = fake([turn(use('search_rules', { query: 'x' })), turn(use('ask_user', { question: '어떤 휴가인가요?', options: ['연차', '경조휴가'] }))]);
  await agent({ question: '휴가 <b>신청</b>', context: [{ role: 'user', text: '안녕' }, { role: 'agent', text: '네' }, { role: 'hacker', text: 'x' }] }, {}, c, DAY);
  const p = c.sent[0];
  assert.equal(p.model, 'claude-opus-5-5'); assert.equal(p.fallbacks, 'default'); assert.deepEqual(p.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(p.tool_choice, undefined);
  assert.deepEqual(p.tools.map(t => t.name), ['search_rules', 'read_clause', 'calculate', 'ask_user', 'draft_inquiry', 'final_answer']);
  assert.ok(p.tools.every(t => t.strict && t.input_schema.additionalProperties === false));
  assert.match(p.messages[0].content, /<질문>\n휴가 &lt;b&gt;신청&lt;\/b&gt;\n<\/질문>/);
  assert.match(p.messages[0].content, /직원: 안녕\n에이전트: 네\n<\/이전대화>/);
  assert.doesNotMatch(p.messages[0].content, /hacker/);
});

test('되묻기·문의 초안을 부르면 모델을 더 부르지 않고 바로 멈춘다', async () => {
  const a = fake([turn(use('ask_user', { question: '어떤 휴가인가요?', options: ['연차', '경조휴가', '병가'] }))]);
  const [, b1] = await agent({ question: '휴가 쓰려고요' }, {}, a, DAY);
  assert.equal(b1.kind, 'ask'); assert.deepEqual(b1.options, ['연차', '경조휴가', '병가']); assert.equal(a.sent.length, 1);
  const d = fake([turn(use('search_rules', { query: '주차' })), turn(use('draft_inquiry', { dept: '경영지원팀(총무)', title: '주차 등록 문의', body: '주차 등록 방법을 알려 주세요.' }))]);
  const [, b2] = await agent({ question: '주차 등록은?' }, {}, d, DAY);
  assert.equal(b2.kind, 'inquiry'); assert.equal(b2.contact, '내선 1202'); assert.equal(d.sent.length, 2);
});

test('읽지 않은 조항을 인용하면 이유가 도구 결과로 돌아가고, 고쳐 내면 통과', async () => {
  const c = fake([
    turn(use('read_clause', { id: '여비-제5조' })),
    turn(goodFinal), // 여비-제6조를 읽지 않고 인용
    turn(use('read_clause', { id: '여비-제6조' })),
    turn(goodFinal),
  ]);
  const [, b] = await agent(q, {}, c, DAY);
  assert.equal(b.kind, 'answer');
  const failed = c.sent[2].messages.at(-1).content[0];
  assert.equal(failed.is_error, true); assert.match(failed.content, /근거로 받지 않은 조항 인용: 여비-제6조/);
  assert.deepEqual(b.trace.filter(t => t.t === 'check').map(t => t.ok), [false, true]);
});

test('인용 검사를 두 번 못 넘거나, 거절·한도에 걸리면 지어내지 않고 문의 초안', async () => {
  const bad = use('final_answer', { sentences: [{ text: '7만 원입니다.', cites: [{ id: '여비-제5조', quote: '광역시 7만 원' }] }] });
  const [, b1] = await agent(q, {}, fake([turn(use('read_clause', { id: '여비-제5조' })), turn(bad), turn(bad)]), DAY);
  assert.equal(b1.kind, 'inquiry'); assert.equal(b1.trace.at(-1).reason, 'cite-check-failed');
  const [, b2] = await agent(q, {}, fake([{ stop_reason: 'refusal', content: [] }]), DAY);
  assert.equal(b2.kind, 'inquiry'); assert.equal(b2.trace.at(-1).reason, 'model-refused');
  const loop = Array.from({ length: MAX_STEPS }, () => turn(use('search_rules', { query: '출장' })));
  const c = fake(loop);
  const [, b3] = await agent(q, {}, c, DAY);
  assert.equal(b3.trace.at(-1).reason, 'step-limit'); assert.equal(c.sent.length, MAX_STEPS);
});

test('도구 없이 글로만 답하면 끝내는 도구를 쓰라고 한 번 더 요청', async () => {
  const c = fake([{ stop_reason: 'end_turn', content: [{ type: 'text', text: '9만 원입니다.' }] }, turn(use('draft_inquiry', { dept: '경영지원팀', title: 't', body: 'b' }))]);
  const [, b] = await agent(q, {}, c, DAY);
  assert.equal(b.kind, 'inquiry');
  assert.match(c.sent[1].messages.at(-1).content, /final_answer/);
});

test('SDK 오류는 상태 코드로', async () => {
  assert.equal((await agent(q, {}, fake([new Anthropic.APIConnectionError({ message: 'down' })]), DAY))[0], 502);
  assert.equal((await agent(q, {}, fake([new Error('x')]), DAY))[0], 500);
});

test('호출 제한: 1분에 6번까지', () => {
  const now = 1_000_000_000;
  for (let i = 0; i < 6; i++) assert.equal(tooMany('1.2.3.4', now + i), false);
  assert.equal(tooMany('1.2.3.4', now + 10), true);
});
