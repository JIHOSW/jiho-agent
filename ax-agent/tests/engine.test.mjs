// 계산 엔진 시험: 가상 데이터로 전 과정을 돌려 수치와 검사 규칙이 맞는지 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('../data.js'); require('../engine.js');
const { Ax, AxData: D } = globalThis;
const RESOLVED = { '무료배송 기준 금액': 'D02', '기본 배송비': 'D02', '반품 신청 기한': 'D06' };

test('데이터: 로그 150건·문서 20개·주문 50건·테스트 30문항, 언제 불러도 같다', () => {
  assert.deepEqual([D.LOGS.length, D.DOCS.length, D.ORDERS.length, D.TESTS.length], [150, 20, 50, 30]);
  assert.equal(D.LOGS[0].id, 'L001');
  for (const f of D.FACTS) assert.ok(D.DOCS.find(d => d.id === f.doc).body.includes(f.quote), `${f.doc} 원문에 없는 구절: ${f.quote}`);
});

test('1단계: 비중 합 100%, 자동화율·절감 시간은 계산식과 같고, 수정하면 정확도가 오른다', () => {
  const p = Ax.pipeline(), d = p.diag;
  assert.equal(d.rows.reduce((s, r) => s + r.count, 0), 150);
  assert.equal(d.autoRate, Math.round(1000 * d.autoCount / 150) / 10);
  assert.equal(d.monthlyHours, Math.round(10 * d.autoMin / 3 / 60) / 10);
  assert.ok(d.accuracy >= 90 && d.accuracy < 100);
  const wrong = d.logs.filter(l => l.ai !== l.cat);
  const fixed = Ax.pipeline({ fixes: Object.fromEntries(wrong.map(l => [l.id, l.cat])) }).diag;
  assert.equal(fixed.accuracyFixed, 100);
});

test('2단계: 충돌 3건을 찾고, 해결하면 옛 문서가 지식에서 빠진다', () => {
  const before = Ax.pipeline().kb;
  assert.deepEqual(before.conflicts.map(c => c.key).sort(), Object.keys(RESOLVED).sort());
  assert.ok(before.conflicts.every(c => ['D02', 'D06'].includes(c.recommended)));
  assert.ok(before.unresolved > 0);
  const after = Ax.pipeline({ resolved: RESOLVED }).kb;
  assert.deepEqual(after.articles.filter(a => a.status === '제외').map(a => a.source), ['D03', 'D07']);
  assert.equal(after.active.length, 18);
  assert.ok(after.gaps.some(x => x.text.includes('해외')));
});

test('4단계: 근거 검사가 지어낸 구절·읽지 않은 지식·없는 주문 값을 막는다', () => {
  const kb = Ax.pipeline({ resolved: RESOLVED }).kb, T = Ax.tools(kb), st = T.state();
  T.exec('read_article', { id: 'K06' }, st);
  const ans = cites => T.exec('final_answer', { sentences: [{ text: '답', cites }] }, st);
  assert.equal(ans([{ id: 'K06', quote: '상품을 받은 날부터 14일 안에 반품을 신청할 수 있습니다' }]).terminal.kind, 'answer');
  assert.ok(ans([{ id: 'K06', quote: '30일 안에 반품할 수 있습니다' }]).isError);
  assert.ok(ans([{ id: 'K05', quote: '상품을 받은 날부터 14일 안에 교환을 신청할 수 있습니다' }]).isError, '읽지 않은 지식');
  assert.ok(ans([{ id: 'K07', quote: '7일 이내에만 가능합니다' }]).isError, '제외된 옛 문서');
  assert.ok(ans([]).isError);
  const id = D.ORDERS[2].id;
  T.exec('lookup_order', { order_id: id }, st);
  assert.equal(ans([{ id, quote: D.ORDERS[2].status }]).terminal.kind, 'answer');
  assert.ok(ans([{ id, quote: '환불완료' }]).isError);
  assert.ok(T.exec('lookup_order', { order_id: 'JM-999999' }, st).isError);
});

test('4단계: 규칙 기반 테스트는 오답 없이 80% 이상 맞히고, 충돌을 안 풀면 옛 문서를 인용해 오답이 난다', () => {
  const ok = Ax.pipeline({ resolved: RESOLVED }).test.summary;
  assert.equal(ok.wrong, 0);
  assert.ok(ok.okRate >= 80, `성공률 ${ok.okRate}%`);
  assert.equal(ok.rate.조회, 100);
  assert.equal(ok.rate.상담원, 100);
  const stale = Ax.pipeline({ resolved: { '무료배송 기준 금액': 'D03', '기본 배송비': 'D03', '반품 신청 기한': 'D07' } }).test;
  assert.ok(stale.summary.wrong > 0, '옛 문서를 기준으로 고르면 오답이 나와야 한다');
});

test('5단계: 세그먼트 합이 맞고, 메시지 검사가 근거 없는 숫자와 긴 SMS를 잡는다', () => {
  const p = Ax.pipeline({ resolved: RESOLVED });
  const used = new Set(p.seg.segs.slice(0, 3).flatMap(s => s.list.map(c => c.id)));
  assert.equal(used.size + p.seg.segs[3].list.length, D.CUSTOMERS.length);
  assert.ok(p.messages.every(m => !m.errors.length), JSON.stringify(p.messages.map(m => m.errors)));
  const m = { ...Ax.MESSAGES[2] };
  assert.ok(Ax.checkMessage({ ...m, body: 'VIP 고객님은 10%를 적립해 드립니다.' }, p.kb).some(e => e.includes('10%')));
  assert.ok(Ax.checkMessage({ ...Ax.MESSAGES[1], body: '가'.repeat(91) }, p.kb).some(e => e.includes('90자')));
  assert.ok(Ax.checkMessage({ ...m, cites: ['K07'] }, p.kb).some(e => e.includes('K07')));
  assert.ok(Ax.pipeline({ resolved: RESOLVED, seg: { gap: 90 } }).seg.segs[0].list.length <= p.seg.segs[0].list.length);
});

test('6단계: 실측 자동화율은 유형 비중 × 테스트 성공률의 합이다', () => {
  const p = Ax.pipeline({ resolved: RESOLVED }), share = t => p.diag.rows.filter(r => r.type === t).reduce((s, r) => s + r.count, 0) / 150;
  const want = Math.round(10 * (share('지식') * p.test.summary.rate.지식 + share('조회') * p.test.summary.rate.조회)) / 10;
  assert.equal(p.report.measured, want);
  assert.ok(p.report.measured <= p.diag.autoRate);
  assert.equal(p.report.rows.length, 4);
});
