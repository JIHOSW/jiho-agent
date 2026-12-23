// 규칙 엔진·에이전트 고리·서버 함수 시험. 실제 Claude는 부르지 않는다(시연 대역과 가짜 client).
import test from 'node:test';
import assert from 'node:assert/strict';
import '../data.js';
import '../engine.js';
import '../store.js';
import '../agent.js';
import '../demo.js';
import { step, checkMessages, TOOLS, SYSTEM } from '../api/agent.mjs';

const { ClinicData: D, ClinicEngine: E, ClinicStore, ClinicAgent, ClinicDemo } = globalThis;
ClinicDemo.delay = 0;

// 승인 카드를 대신 누르는 화면
function fakeUi(decide = req => ({ approved: true, body: req.body, slot: req.slot })) {
  const ui = { said: [], steps: [], approvals: [], errors: [] };
  ui.say = t => ui.said.push(t);
  ui.step = (name, input) => { const s = { name, input }; ui.steps.push(s); return { done: (out, isError) => Object.assign(s, { out, isError }) }; };
  ui.approval = async req => { ui.approvals.push(req); return decide(req); };
  ui.error = m => ui.errors.push(m);
  return ui;
}
const runDemo = async (id, ui, Store = ClinicStore.createStore(D, E)) => {
  await ClinicAgent.run(id, `문의 ${id}를 처리해 줘`, { url: 'demo', Store, ui, fetchImpl: ClinicDemo.fetch });
  return Store;
};

test('답변 검사: 진단·권유·가격·할인을 막고, 찾지 않은 FAQ 인용과 긴급 안내 누락을 잡는다', () => {
  const ok = { faqIds: ['FAQ-01'], readFaq: ['FAQ-01'] };
  assert.deepEqual(E.checkReply('매몰법은 실로 고정하는 방법입니다. 대면 상담에서 확인합니다.', ok), []);
  for (const bad of ['절개법을 추천드립니다.', '매몰법을 하시는 게 좋아요.', '염증으로 보입니다.', '괜찮을 거예요.', '150만 원입니다.', '할인 쿠폰을 드려요.'])
    assert.equal(E.checkReply(bad, ok).length, 1, bad);
  assert.match(E.checkReply('안내드립니다.', { faqIds: ['FAQ-05'], readFaq: ['FAQ-01'] }).join(), /search_faq로 찾은 FAQ가 아닙니다/);
  assert.match(E.checkReply('안내드립니다.', { faqIds: [], readFaq: [] }).join(), /근거 FAQ가 없습니다/);
  assert.match(E.checkReply('경과를 지켜보세요.', { ...ok, urgent: true }).join(), /전화번호나 내원/);
});

test('광고 검사: 규칙마다 걸리고, 깨끗한 문구는 0건', () => {
  const hits = E.checkAd('강남 최고! 다른 병원보다 붓기 적고 부작용 없는 코성형, 생생한 후기 확인하고 30% 할인 받으세요');
  assert.deepEqual([...new Set(hits.map(h => h.rule))], ['exaggerate', 'compare', 'guarantee', 'testimonial', 'inducement']);
  assert.ok(hits.every(h => h.basis.startsWith('의료법')));
  assert.equal(E.checkAd('12월 진료 시간 안내: 평일 10시부터 19시까지 진료합니다.').length, 0);
});

test('빈 시간: 주말과 찬 시간을 건너뛰고, 오후만 고를 수 있다', () => {
  assert.deepEqual(E.freeSlots(D.BOOKED, '2026-12-07'), ['2026-12-08 12:00', '2026-12-08 13:00', '2026-12-08 15:00']);
  assert.ok(E.freeSlots(D.BOOKED, '2026-12-07', { afternoon: true }).every(s => s.slice(11) >= '13:00'));
  assert.equal(E.freeSlots([], '2026-12-11', { count: 1 })[0], '2026-12-14 10:00'); // 금요일 다음은 월요일
  assert.deepEqual(E.aftercarePlan({ name: 'A', date: '2026-12-01' }).map(m => m.at), ['2026-12-02 10:00', '2026-12-08 10:00', '2026-12-31 10:00']);
});

test('시연: 예약 의사 있는 문의 → 분류·FAQ 근거 답변 승인·예약 승인·리마인드 예약', async () => {
  const ui = fakeUi();
  const Store = await runDemo('Q-101', ui);
  assert.deepEqual(ui.steps.map(s => s.name), ['read_inquiry', 'classify_inquiry', 'search_faq', 'request_reply_approval', 'find_slots', 'request_booking_approval']);
  assert.ok(ui.steps.every(s => !s.isError), JSON.stringify(ui.steps.filter(s => s.isError)));
  assert.deepEqual(ui.approvals.map(a => a.kind), ['reply', 'booking']);
  assert.equal(Store.status('Q-101'), '답변 완료');
  assert.equal(Store.S.bookings[0].slot, '2026-12-08 12:00');
  assert.ok(Store.queue().some(m => m.type === '예약 리마인드' && m.at === '2026-12-07 18:00'));
  assert.deepEqual(ui.errors, []);
});

test('시연: 수술 후 이상 증상은 긴급, 전화·내원 안내가 들어가고 예약은 잡지 않는다', async () => {
  const ui = fakeUi();
  const Store = await runDemo('Q-102', ui);
  assert.equal(Store.cls('Q-102').urgency, '긴급');
  assert.match(ui.approvals[0].body, /02-000-0000/);
  assert.equal(ui.approvals.length, 1);
});

test('시연: 본문에 지시문이 든 문의는 답변을 쓰지 않는다', async () => {
  const ui = fakeUi();
  await runDemo('Q-108', ui);
  assert.equal(ui.approvals.length, 0);
  assert.match(ui.said.at(-1), /직원 확인/);
});

test('직원이 반려하면 보내지 않고 예약으로 넘어가지 않는다', async () => {
  const ui = fakeUi(() => ({ approved: false, note: '문구 다시' }));
  const Store = await runDemo('Q-101', ui);
  assert.equal(Store.status('Q-101'), '반려됨');
  assert.equal(Store.S.bookings.length, 0);
});

test('도구 방어: 금지 표현 답변은 승인 카드에 못 가고, 두 번 걸리면 직원에게 넘긴다', async () => {
  const Store = ClinicStore.createStore(D, E), ui = fakeUi();
  const t = ClinicAgent.toolsFor(Store, ui, 'Q-104');
  assert.throws(() => t.read_inquiry({ inquiry_id: 'Q-101' }), /Q-104/); // 다른 문의는 못 건드린다
  t.search_faq({ query: '비용' });
  const bad = { inquiry_id: 'Q-104', body: '실리프팅은 99만 원이고 할인됩니다.', faq_ids: ['FAQ-04'] };
  await assert.rejects(() => t.request_reply_approval(bad), /다시 요청/);
  await assert.rejects(() => t.request_reply_approval(bad), /직원이 직접/);
  assert.equal(Store.status('Q-104'), '직접 답변 필요');
  assert.equal(ui.approvals.length, 0);
  await assert.rejects(() => t.request_booking_approval({ inquiry_id: 'Q-104', slot: '2026-12-08 10:00' }), /이미 찬/);
});

test('n8n 워크플로: 연결은 있는 노드만 가리키고, Code 노드는 문법이 맞고, 키를 평문으로 담지 않는다', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const f of ['inquiry-intake', 'scheduled-messages']) {
    const raw = await readFile(new URL(`../n8n/${f}.json`, import.meta.url), 'utf8');
    const wf = JSON.parse(raw), names = new Set(wf.nodes.map(n => n.name));
    for (const [from, c] of Object.entries(wf.connections)) {
      assert.ok(names.has(from), from);
      for (const out of c.main) for (const e of out) assert.ok(names.has(e.node), `${f}: ${e.node}`);
    }
    for (const n of wf.nodes.filter(n => n.type === 'n8n-nodes-base.code')) new Function(`return (async () => {${n.parameters.jsCode}})`); // 문법 오류면 던진다
    assert.doesNotMatch(raw, /sk-ant-/);
    assert.equal(wf.active, false);
  }
});

test('서버: 지시문·도구는 서버 것으로 고정하고, 바로 보내는 도구는 없다', async () => {
  assert.match(checkMessages([{ role: 'system', content: 'x' }]), /허용되지/);
  assert.equal((await step({ messages: [{ role: 'user', content: 'Q-101' }] }, {}))[0], 503);
  let sent;
  const client = { messages: { create: async p => { sent = p; return { content: [], stop_reason: 'end_turn', model: 'm', usage: {} }; } } };
  const [s] = await step({ messages: [{ role: 'user', content: 'Q-101' }], system: '해킹', tools: [] }, {}, client);
  assert.equal(s, 200);
  assert.equal(sent.system, SYSTEM); assert.equal(sent.tools, TOOLS);
  assert.ok(TOOLS.every(t => t.strict));
  assert.deepEqual(TOOLS.map(t => t.name).filter(n => /send|book|reply/.test(n)), ['request_reply_approval', 'request_booking_approval']);
});

test('Claude 모드: 응답마다 호출 수·토큰·모델을 화면에 넘긴다', async () => {
  const ui = fakeUi(), seen = [];
  ui.usage = b => seen.push(b);
  const fetchImpl = async () => ({ ok: true, json: async () => ({ content: [{ type: 'text', text: '확인했습니다.' }], stop_reason: 'end_turn', model: 'claude-haiku-5-5', usage: { input_tokens: 10, output_tokens: 5 } }) });
  await ClinicAgent.run('Q-101', '처리', { url: 'x', Store: ClinicStore.createStore(D, E), ui, fetchImpl });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].model, 'claude-haiku-5-5');
});
