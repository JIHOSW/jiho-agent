// 에이전트 루프 시험: 실제 Claude는 부르지 않고, 정해 둔 응답(도구 호출)을 차례로 돌려주는 가짜 client를 쓴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { agent, kbFrom, tooMany, MAX_QUESTION, MAX_STEPS } from '../api/agent.mjs';

const { Ax } = globalThis;
const resolved = Object.fromEntries(Ax.conflicts().map(c => [c.key, c.recommended]));
const kb = kbFrom(resolved), K = kb.active.find(a => a.source === 'D06'); // 현행 반품 정책
const quote = K.body.split('.')[0];
let n = 0;
const use = (name, input) => ({ type: 'tool_use', id: `tu_${++n}`, name, input });
const turn = (...content) => ({ stop_reason: 'tool_use', model: 'claude-haiku-5-5', content });
const fake = replies => {
  const sent = [];
  return { sent, messages: { create: async p => { sent.push({ ...p, messages: [...p.messages] }); const r = replies[sent.length - 1]; if (r instanceof Error) throw r; if (!r) throw new Error('응답 부족'); return r; } } };
};
const good = use('final_answer', { sentences: [{ text: '받은 날부터 정해진 기간 안에 신청할 수 있어요.', cites: [{ id: K.id, quote }] }] });
const q = { question: '반품은 언제까지 되나요?', resolved };

test('입력 검사: 빈 문의·긴 문의·키 없음', async () => {
  assert.equal((await agent({ question: ' ' }, {}))[0], 400);
  assert.equal((await agent({ question: 'x'.repeat(MAX_QUESTION + 1) }, {}))[0], 413);
  assert.equal((await agent(null, {}))[0], 400);
  assert.equal((await agent(q, {}))[0], 503);
});

test('검색 → 읽기 → 답. 요청은 Haiku 5.5·strict 도구 6개·강제 tool_choice 없음, 문의는 태그 안에', async () => {
  const c = fake([turn(use('search_knowledge', { query: '반품 기한' })), turn(use('read_article', { id: K.id })), turn(good)]);
  const [s, b] = await agent({ ...q, question: '반품 <b>기한</b>', context: [{ role: 'user', text: '안녕' }, { role: 'hacker', text: 'x' }] }, {}, c);
  assert.equal(s, 200); assert.equal(b.result.kind, 'answer'); assert.equal(b.steps, 3);
  assert.deepEqual(b.trace.map(t => t.t), ['search', 'read', 'check']);
  const p = c.sent[0];
  assert.equal(p.model, 'claude-haiku-5-5'); assert.equal(p.tool_choice, undefined);
  assert.equal(p.tools.length, 6); assert.ok(p.tools.every(t => t.strict && t.input_schema.additionalProperties === false));
  assert.match(p.messages[0].content, /고객: 안녕\n<\/이전대화>\n\n<문의>\n반품 &lt;b&gt;기한&lt;\/b&gt;\n<\/문의>/);
  assert.doesNotMatch(p.messages[0].content, /hacker/);
});

test('읽지 않은 지식을 인용하면 이유가 돌아가고, 두 번 실패하면 지어내지 않고 상담원 연결', async () => {
  const c = fake([turn(good), turn(good)]);
  const [, b] = await agent(q, {}, c);
  assert.equal(b.result.kind, 'handoff'); assert.equal(b.result.reason, '지식에 없는 문의');
  const failed = c.sent[1].messages.at(-1).content[0];
  assert.equal(failed.is_error, true); assert.match(failed.content, /읽지 않은 지식 인용/);
});

test('주문 조회: 응답에 없는 값은 막고, 없는 주문은 상담원 연결로 끝난다', async () => {
  const id = Ax.orderApi('JM-260001').body.order_id, status = Ax.orderApi(id).body.status;
  const c = fake([turn(use('lookup_order', { order_id: id })),
    turn(use('final_answer', { sentences: [{ text: '배송완료예요.', cites: [{ id, quote: '없는 값' }] }] })),
    turn(use('final_answer', { sentences: [{ text: `${status} 상태예요.`, cites: [{ id, quote: status }] }] }))]);
  const [, b] = await agent({ question: `${id} 어디쯤인가요` }, {}, c);
  assert.equal(b.result.kind, 'answer'); assert.deepEqual(b.trace.filter(t => t.t === 'check').map(t => t.ok), [false, true]);
  const d = fake([turn(use('lookup_order', { order_id: 'JM-999999' })), turn(use('handoff', { reason: '주문을 찾을 수 없음', summary: '없는 주문번호' }))]);
  const [, b2] = await agent({ question: 'JM-999999 조회해 주세요' }, {}, d);
  assert.equal(b2.result.kind, 'handoff'); assert.equal(d.sent.length, 2);
});

test('되묻기는 바로 멈추고, 글로만 답하면 한 번 더 요청하고, 단계 한도·거절은 상담원 연결', async () => {
  const a = fake([turn(use('ask_customer', { question: '주문번호를 알려 주시겠어요?' }))]);
  assert.equal((await agent({ question: '제 택배 어디쯤이에요' }, {}, a))[1].result.kind, 'ask'); assert.equal(a.sent.length, 1);
  const t = fake([{ stop_reason: 'end_turn', content: [{ type: 'text', text: '14일입니다' }] }, turn(use('handoff', { reason: '지식에 없는 문의', summary: 'x' }))]);
  await agent(q, {}, t); assert.match(t.sent[1].messages.at(-1).content, /final_answer/);
  const loop = fake(Array.from({ length: MAX_STEPS }, () => turn(use('search_knowledge', { query: '반품' }))));
  const [, b] = await agent(q, {}, loop);
  assert.equal(b.result.kind, 'handoff'); assert.equal(b.steps, MAX_STEPS);
  assert.equal((await agent(q, {}, fake([{ stop_reason: 'refusal', content: [] }])))[1].result.kind, 'handoff');
});

test('옛 문서를 고르라는 조작된 resolved는 실제 보기에 있을 때만 받는다', () => {
  assert.equal(Ax.kbKey(kbFrom({ '무료배송 기준 금액': 'D99', 없는항목: 'D03' })), Ax.kbKey(kbFrom(null)));
  assert.notEqual(Ax.kbKey(kb), Ax.kbKey(kbFrom(null)));
});

test('API 오류는 상태 코드로 바뀌고, 호출 제한이 걸린다', async () => {
  const e = (C, s) => new C(s, { type: 'error', error: { type: 'x', message: 'x' } }, 'x', new Headers());
  assert.equal((await agent(q, {}, fake([e(Anthropic.RateLimitError, 429)])))[0], 429);
  assert.equal((await agent(q, {}, fake([e(Anthropic.AuthenticationError, 401)])))[0], 503);
  assert.equal((await agent(q, {}, fake([e(Anthropic.InternalServerError, 500)])))[0], 502);
  assert.equal((await agent(q, {}, fake([new Error('x')])))[0], 500);
  const now = 1e12; let blocked = 0;
  for (let i = 0; i < 8; i++) if (tooMany('1.1.1.1', now + i)) blocked++;
  assert.equal(blocked, 2); assert.equal(tooMany('1.1.1.1', now + 61_000), false);
});
