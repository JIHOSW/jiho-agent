// 서버 함수 시험: 실제 Claude는 부르지 않고 client를 가짜로 바꿔 끼운다.
import test from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { answer, tooMany, MAX_QUESTION } from '../api/answer.mjs';

const DAY = '2026-12-01';
const q = { question: '부산 출장 숙박비 얼마까지 돼요?' };
const good = { found: true, sentences: [{ text: '부산은 광역시라 1박 9만 원까지 실비로 받습니다.', cites: [{ id: '여비-제5조', quote: '광역시 9만 원' }] }] };
const wrong = { found: true, sentences: [{ text: '1박 7만 원까지입니다.', cites: [{ id: '여비-제5조', quote: '광역시 7만 원' }] }] };
const reply = o => ({ stop_reason: 'end_turn', model: 'claude-opus-5-5', parsed_output: o });
const fake = replies => { const sent = []; return { sent, beta: { messages: { parse: async p => { sent.push({ ...p, messages: [...p.messages] }); const r = replies[sent.length - 1]; if (r instanceof Error) throw r; return r; } } } }; };

test('입력 검사: 빈 질문·긴 질문·키 없음', async () => {
  assert.equal((await answer({ question: ' ' }, {}, null, DAY))[0], 400);
  assert.equal((await answer({ question: 'x'.repeat(MAX_QUESTION + 1) }, {}, null, DAY))[0], 413);
  assert.equal((await answer(null, {}, null, DAY))[0], 400);
  assert.equal((await answer(q, {}, null, DAY))[0], 503);
});

test('검색 결과가 없으면 Claude를 부르지 않고 담당 부서 안내', async () => {
  const c = fake([]);
  const [s, b] = await answer({ question: '주차 등록' }, {}, c, DAY);
  assert.equal(s, 200); assert.equal(b.found, false); assert.equal(b.reason, 'no-match');
  assert.equal(b.dept.dept, '경영지원팀(총무)');
  assert.equal(c.sent.length, 0);
});

test('요청 모양: 검색된 조항을 태그로, 질문은 <질문> 안에, 구조화 출력·폴백', async () => {
  const c = fake([reply(good)]);
  const [s, b] = await answer(q, {}, c, DAY);
  assert.equal(s, 200); assert.equal(b.found, true); assert.equal(b.retries, 0);
  assert.equal(b.changes[0].since, '2026-07-01');
  const p = c.sent[0];
  assert.equal(p.model, 'claude-opus-5-5'); assert.equal(p.fallbacks, 'default'); assert.ok(p.output_config.format);
  assert.match(p.messages[0].content, /<조항 id="여비-제5조" 규정="여비 규정" 제목="숙박비" 시행="2026-07-01">/);
  assert.match(p.messages[0].content, /<질문>\n부산 출장/);
  assert.doesNotMatch(p.messages[0].content, /광역시 7만 원/, '개정 전 조항은 보내지 않는다');
});

test('인용 검사 실패 → 이유를 알려 주고 1번 다시, 고치면 통과', async () => {
  const c = fake([reply(wrong), reply(good)]);
  const [, b] = await answer(q, {}, c, DAY);
  assert.equal(b.found, true); assert.equal(b.retries, 1);
  assert.match(c.sent[1].messages.at(-1).content, /원문에 없는 인용 문구/);
});

test('두 번 다 실패하거나 모델이 거절하면 지어내지 않고 "찾지 못함"', async () => {
  const [, b] = await answer(q, {}, fake([reply(wrong), reply(wrong)]), DAY);
  assert.equal(b.found, false); assert.equal(b.reason, 'cite-check-failed'); assert.ok(b.dept);
  const [, r] = await answer(q, {}, fake([{ stop_reason: 'refusal', parsed_output: null }]), DAY);
  assert.equal(r.found, false); assert.equal(r.reason, 'model-refused');
});

test('SDK 오류는 상태 코드로', async () => {
  assert.equal((await answer(q, {}, fake([new Anthropic.APIConnectionError({ message: 'down' })]), DAY))[0], 502);
  assert.equal((await answer(q, {}, fake([new Error('x')]), DAY))[0], 500);
});

test('호출 제한: 1분에 6번까지', () => {
  const now = 1_000_000_000;
  for (let i = 0; i < 6; i++) assert.equal(tooMany('1.2.3.4', now + i), false);
  assert.equal(tooMany('1.2.3.4', now + 10), true);
});
