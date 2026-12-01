// 서버 함수 시험: 실제 Claude는 부르지 않고 client를 가짜로 바꿔 끼운다.
import test from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { extract, calendar, tooMany, MAX_MEMO } from '../api/extract.mjs';

const ok = { memo: '[회의]\n준호 씨가 견적서를 수요일까지 정리', date: '2026-11-30', members: ['박준호'] };
const fake = reply => ({ beta: { messages: { parse: async params => (typeof reply === 'function' ? reply(params) : reply) } } });

test('입력 검사: 빈 메모·너무 긴 메모·잘못된 날짜·키 없음은 Claude를 부르기 전에 막는다', async () => {
  assert.equal((await extract({ ...ok, memo: '  ' }, {}))[0], 400);
  assert.equal((await extract({ ...ok, memo: 'x'.repeat(MAX_MEMO + 1) }, {}))[0], 413);
  assert.equal((await extract({ ...ok, date: '11/30' }, {}))[0], 400);
  const [s, b] = await extract(ok, {});
  assert.equal(s, 503); assert.match(b.error, /API 키/);
});

test('요청 모양: 모델·폴백·구조화 출력, 메모는 태그 안에, 달력과 명단 포함', async () => {
  let sent;
  const [s, b] = await extract(ok, {}, fake(p => { sent = p; return { stop_reason: 'end_turn', model: 'claude-opus-5-5', parsed_output: { isMeeting: true, decisions: [], actions: [{ task: '견적서 정리', assignee: '박준호', due: '2026-12-02', evidence: '수요일까지' }] } }; }));
  assert.equal(s, 200);
  assert.equal(b.actions[0].due, '2026-12-02');
  assert.equal(sent.model, 'claude-opus-5-5');
  assert.equal(sent.fallbacks, 'default');
  assert.deepEqual(sent.betas, ['server-side-fallback-2026-07-01']);
  assert.ok(sent.output_config.format);
  const text = sent.messages[0].content;
  assert.match(text, /<회의메모>\n\[회의\]/);
  assert.match(text, /팀원 명단: 박준호/);
  assert.match(text, /2026-12-02\(수\)/);
});

test('거절·회의 아님·SDK 오류는 오류로 돌려주고 내용을 지어내지 않는다', async () => {
  assert.equal((await extract(ok, {}, fake({ stop_reason: 'refusal', parsed_output: null })))[0], 422);
  assert.equal((await extract(ok, {}, fake({ stop_reason: 'end_turn', parsed_output: { isMeeting: false, decisions: [], actions: [] } })))[0], 422);
  const boom = err => ({ beta: { messages: { parse: async () => { throw err; } } } });
  const [s] = await extract(ok, {}, boom(new Anthropic.APIConnectionError({ message: 'down' })));
  assert.equal(s, 502);
  assert.equal((await extract(ok, {}, boom(new Error('x'))))[0], 500);
});

test('달력은 회의일부터 요일을 붙여 3주치', () => {
  const c = calendar('2026-11-30').split('\n');
  assert.equal(c[0], '2026-11-30(월) 회의일');
  assert.equal(c[4], '2026-12-04(금)');
  assert.equal(c.length, 22);
});

test('호출 제한: 1분에 6번까지', () => {
  const now = 1_000_000_000;
  for (let i = 0; i < 6; i++) assert.equal(tooMany('1.2.3.4', now + i), false);
  assert.equal(tooMany('1.2.3.4', now + 10), true);
  assert.equal(tooMany('5.6.7.8', now + 10), false);
});
