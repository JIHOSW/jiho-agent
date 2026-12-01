// 대화 처리(agent.js say) 시험: 가짜 서버(fetch)·가짜 화면(ui)으로 도구 실행·사람 승인·끊긴 대화 정리를 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
req('../engine.js'); req('../gmail.js'); req('../data.js'); req('../agent.js');
const { Store, WorkAgent } = globalThis;

const tu = (id, name, input) => ({ type: 'tool_use', id, name, input });
// 정해진 순서로 답하는 가짜 서버. 받은 요청 본문을 기록한다
function server(script) {
  const seen = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body); seen.push(body);
    const turn = body.messages.filter(m => m.role === 'assistant').length;
    const content = script[turn] || [{ type: 'text', text: '끝' }];
    return new Response(JSON.stringify({ content, stop_reason: content.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn', usage: {} }), { status: 200 });
  };
  return { fetchImpl, seen };
}
function fakeUi(approve) {
  const log = [];
  return { log, nuri: t => log.push(['nuri', t]), error: t => log.push(['error', t]), usage: () => {},
    step: (n) => { const e = ['step', n, null]; log.push(e); return { done: (out, err) => { e[2] = err ? 'ERR:' + out.error : 'ok'; } }; },
    approval: async r => { log.push(['approval', r.to.join(','), r.subject]); return approve(r); } };
}

test('대화: 도구 실행 → 결과를 돌려주고, 생각 블록은 그대로 다시 보낸다', async () => {
  Store.reset();
  const { fetchImpl, seen } = server([
    [{ type: 'thinking', thinking: '', signature: 's1' }, { type: 'text', text: '메일부터 볼게요.' }, tu('a', 'list_inbox', {}), tu('b', 'read_mail', { mail_id: 'nope' })],
    [{ type: 'thinking', thinking: '', signature: 's2' }, tu('c', 'add_task', { task: '견적서 정리', assignee: '박준호', due: '2026-11-28', source_id: 'e1', evidence: '오늘 중으로' }), tu('d', 'draft_reply', { mail_id: 'e1', body: '안녕하세요' })],
    [{ type: 'text', text: '할 일 1건 등록, 초안 1건 작성했어요.' }],
  ]);
  const ui = fakeUi(() => ({ approved: false }));
  await WorkAgent.say('급한 것부터 처리해 줘', { url: 'x', Store, ui, fetchImpl });
  assert.match(seen[0].messages[0].content, /^\[상황\] 오늘: 11\/27\(금\).*\n\[누리가 먼저 보낸 인사\].*\n\n급한 것부터 처리해 줘$/s);
  assert.deepEqual(seen[2].messages[1].content[0], { type: 'thinking', thinking: '', signature: 's1' });
  const results = seen[1].messages[2].content;
  assert.equal(results.length, 2); assert.equal(results[1].is_error, true); assert.match(results[1].content, /그런 메일이 없습니다/);
  assert.deepEqual(ui.log.filter(e => e[0] === 'step').map(e => e.slice(1)), [['list_inbox', 'ok'], ['read_mail', 'ERR:그런 메일이 없습니다: nope'], ['add_task', 'ok'], ['draft_reply', 'ok']]);
  const t = Store.S.tasks.at(-1);
  assert.equal(t.by, 'ai'); assert.equal(t.assignee, '박준호'); assert.equal(t.source, '수정 견적서 긴급 요청');
  assert.equal(Store.S.drafts.e1.body, '안녕하세요');
  assert.equal(ui.log.at(-1)[1], '할 일 1건 등록, 초안 1건 작성했어요.');
  // 다음 말은 이어지는 대화로 붙는다(상황 설명은 첫 말에만)
  await WorkAgent.say('고마워', { url: 'x', Store, ui, fetchImpl });
  assert.equal(seen.at(-1).messages.at(-1).content, '고마워');
});

test('보내기: 사람이 승인하면 기록하고 처리 완료, 거절하면 보내지 않았다고 돌려준다', async () => {
  Store.reset();
  const ask = tu('s', 'request_send', { mail_id: 'e1', to: [], cc: [], subject: 'RE: 수정 견적서 긴급 요청', body: '보내드립니다' });
  let srv = server([[ask], [{ type: 'text', text: '보냈어요.' }]]);
  let ui = fakeUi(r => ({ approved: true, via: 'gmail', to: ['me@gmail.com'], cc: [], subject: r.subject }));
  await WorkAgent.say('세움건설에 회신 보내 줘', { url: 'x', Store, ui, fetchImpl: srv.fetchImpl });
  assert.deepEqual(ui.log.find(e => e[0] === 'approval'), ['approval', 'hyunwoo.choi@seum.example', 'RE: 수정 견적서 긴급 요청']); // 받는 사람이 비면 원래 보낸 사람으로 채움
  const back = JSON.parse(srv.seen[1].messages.at(-1).content[0].content);
  assert.equal(back.approved, true); assert.deepEqual(back.to, ['me@gmail.com']);
  assert.equal(Store.S.sent.e1.via, 'gmail'); assert.ok(Store.S.closed.e1);

  Store.reset();
  srv = server([[ask], [{ type: 'text', text: '알겠어요, 초안으로 둘게요.' }]]);
  ui = fakeUi(() => ({ approved: false }));
  await WorkAgent.say('세움건설에 회신 보내 줘', { url: 'x', Store, ui, fetchImpl: srv.fetchImpl });
  assert.equal(JSON.parse(srv.seen[1].messages.at(-1).content[0].content).approved, false);
  assert.deepEqual(Store.S.sent, {}); assert.equal(Store.S.closed.e1, undefined);
});

test('끊긴 대화 정리: 도구 결과를 못 받은 마지막 답은 빼고 이어 간다', () => {
  const m = [{ role: 'user', content: 'a' }, { role: 'assistant', content: [tu('x', 'list_inbox', {})] }];
  WorkAgent.repair(m);
  assert.equal(m.length, 1);
  const ok = [{ role: 'user', content: 'a' }, { role: 'assistant', content: [{ type: 'text', text: '네' }] }];
  WorkAgent.repair(ok);
  assert.equal(ok.length, 2);
});

test('서버 오류·거절은 화면에 알리고 멈춘다', async () => {
  Store.reset();
  const ui = fakeUi(() => ({}));
  await WorkAgent.say('안녕', { url: 'x', Store, ui, fetchImpl: async () => new Response(JSON.stringify({ error: '요청이 너무 많아요.' }), { status: 429 }) });
  assert.deepEqual(ui.log.at(-1), ['error', '요청이 너무 많아요.']);
  await WorkAgent.say('안녕', { url: 'x', Store, ui, fetchImpl: async () => new Response(JSON.stringify({ content: [], stop_reason: 'refusal' }), { status: 200 }) });
  assert.match(ui.log.at(-1)[1], /처리하지 않겠다/);
});
