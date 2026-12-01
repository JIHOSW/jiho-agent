import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
createRequire(import.meta.url)('../engine.js');
const E = globalThis.WorkEngine;
const today = '2026-11-25'; // 수요일
const members = ['김민수', '이서연', '박준호', '최유나'];

test('기한 표현을 날짜로 읽고, 못 읽으면 null', () => {
  assert.equal(E.parseDue('11/27까지', today), '2026-11-27');
  assert.equal(E.parseDue('12월 3일까지', today), '2026-12-03');
  assert.equal(E.parseDue('이번 주 금요일까지', today), '2026-11-27');
  assert.equal(E.parseDue('다음 주 월요일', today), '2026-11-30');
  assert.equal(E.parseDue('내일 오전', today), '2026-11-26');
  assert.equal(E.parseDue('1/5까지', '2026-12-20'), '2027-01-05');
  assert.equal(E.parseDue('빨리 부탁', today), null);
});

test('소수·버전 번호·없는 날짜는 기한이 아니다', () => {
  assert.equal(E.parseDue('매출 3.5% 증가', today), null);
  assert.equal(E.parseDue('버전 2.1 배포', today), null);
  assert.equal(E.parseDue('13/45까지', today), null);
  assert.equal(E.parseDue('11.30까지', today), '2026-11-30');
  assert.equal(E.parseDue('12. 2(수) 오전', today), '2026-12-02');
  const r = E.extractActions('[t]\n- 매출 3.5% 증가 확인\n- 3.5% 개선안 11/30까지 정리', { members: [], today });
  assert.deepEqual(r.actions.map(a => [a.text, a.due]), [['매출 3.5% 증가 확인', null], ['3.5% 개선안 정리', '2026-11-30']]);
});

test('회의록에서 결정사항과 할 일을 나누고, 빈 담당자·기한은 지어내지 않는다', () => {
  const memo = `[11/24 주간 영업회의] 참석: 김민수, 이서연
- 4분기 신규 고객 목표 12곳으로 확정
- 한빛물류 제안서 수정본 @이서연 11/26까지
- 전시회 부스 예약 진행
- 견적 양식 정리 @홍길동
- 고객 반응이 좋았다는 이야기
- 다음 회의는 12/1 오전 10시로 결정`;
  const r = E.extractActions(memo, { members, today });
  assert.equal(r.title, '11/24 주간 영업회의');
  assert.deepEqual(r.decisions, ['4분기 신규 고객 목표 12곳으로 확정', '다음 회의는 12/1 오전 10시로 결정']);
  assert.equal(r.actions.length, 3);
  const [a, b, c] = r.actions;
  assert.equal(a.text, '한빛물류 제안서 수정본');
  assert.equal(a.assignee, '이서연'); assert.equal(a.due, '2026-11-26'); assert.deepEqual(a.missing, []);
  assert.equal(b.assignee, E.UNKNOWN); assert.deepEqual(b.missing, ['담당자', '기한']);
  assert.deepEqual(c.missing, ['담당자(팀원 명단에 없음)', '기한']);
  assert.match(E.meetingShareDraft(r, '이서연'), /정해지지 않은 항목이 2건/);
});

test('메일 유형·긴급도 분류와 근거', () => {
  const opts = { vip: ['한빛물류'], today };
  const ad = E.classifyMail({ org: '마케팅툴', subject: '(광고) 오늘까지 50% 할인', body: '수신거부' }, opts);
  assert.equal(ad.type, '광고'); assert.equal(ad.priority, '낮음'); assert.equal(ad.needsReply, false); assert.equal(ad.task, null);
  const urgent = E.classifyMail({ org: '세움건설', subject: '견적서 긴급 요청', body: '오늘 중으로 보내 주실 수 있을까요?' }, opts);
  assert.equal(urgent.type, '요청'); assert.equal(urgent.priority, '긴급'); assert.equal(urgent.due, today);
  const vip = E.classifyMail({ org: '한빛물류', subject: '자료 요청', body: '교육 자료 보내 주세요.' }, opts);
  assert.equal(vip.priority, '높음'); assert.deepEqual(vip.missing, ['희망 기한']); assert.equal(vip.task.due, null);
  assert.equal(E.classifyMail({ org: 'A', subject: '참고', body: '자료입니다' }, opts).type, '참조');
  const ref = E.classifyMail({ org: 'A', subject: '서버 장애 안내', body: '어제 장애가 있었습니다.' }, opts);
  assert.equal(ref.type, '참조'); assert.equal(ref.typeReason, null); assert.deepEqual(ref.reasons, ["'장애' 표현 → 긴급"]);
  assert.equal(urgent.typeReason, "'요청' 표현 → 요청");
  assert.equal(E.classifyMail({ org: 'A', subject: '결과 공유드립니다', body: '참고 부탁드립니다.' }, opts).type, '보고');
  assert.equal(E.classifyMail({ org: 'A', subject: '일정 조율', body: '화요일 미팅 가능할까요?' }, opts).type, '일정');
});

test('회신 초안: 기한이 없으면 묻고, 광고는 초안 없음', () => {
  const mail = { fromName: '정다은', org: '한빛물류', subject: '자료 요청', body: '교육 자료 보내 주세요.' };
  const cls = E.classifyMail(mail, { vip: [], today });
  assert.match(E.replyDraft(mail, cls, '이서연'), /언제까지 필요하신지/);
  assert.equal(E.replyDraft({}, { needsReply: false }, '이서연'), '');
});

test('주간보고: 완료·진행·지연·다음 주 분류와 미정 항목', () => {
  const t = (text, extra) => ({ text, assignee: '이서연', ...extra });
  const r = E.buildWeeklyReport([
    t('완료 건', { done: true, doneAt: '2026-11-24', due: '2026-11-24' }),
    t('지난주 완료', { done: true, doneAt: '2026-11-18' }),
    t('지연 건', { due: '2026-11-24' }),
    t('진행 건', { due: '2026-11-27' }),
    t('다음 주 건', { due: '2026-12-02' }),
    { text: '미정 건', assignee: E.UNKNOWN, due: null },
    t('명단 밖 담당', { due: '2026-11-27', missing: ['담당자(팀원 명단에 없음)'] }),
  ], { today, team: '사업지원팀' });
  assert.equal(r.range, '11/23(월) ~ 11/27(금)');
  assert.deepEqual([r.done, r.late, r.next].map(a => a.map(x => x.text)), [['완료 건'], ['지연 건'], ['다음 주 건']]);
  assert.deepEqual(r.doing.map(x => x.text), ['진행 건', '명단 밖 담당', '미정 건']);
  assert.equal(r.unassigned.length, 2);
  assert.match(E.reportText(r), /■ 기한 지남 1건/);
});

test('AI 결과 검증: 없는 날짜·빈 할 일은 버리고 명단 밖 담당자는 표시', () => {
  const r = E.fromAI({
    decisions: ['내년 계획은 1월에 다시 논의', ''],
    actions: [
      { task: '세움건설 견적서 정리해서 발송', assignee: '박준호', due: '2026-12-02', evidence: '준호 씨가 수요일까지' },
      { task: '교육 자료 초안 공유', assignee: '최유나', due: '2026-02-30', evidence: '' },
      { task: '부스 예약', assignee: null, due: null, evidence: '담당자 미정' },
      { task: '비용 정리', assignee: '정우성', due: 'next week' },
      { task: '   ', assignee: '이서연', due: '2026-12-01' },
    ],
  }, { members, title: '12/1 주간 회의' });
  assert.equal(r.by, 'ai');
  assert.deepEqual(r.decisions, ['내년 계획은 1월에 다시 논의']);
  assert.equal(r.actions.length, 4);
  assert.deepEqual(r.actions.map(a => [a.assignee, a.due, a.missing]), [
    ['박준호', '2026-12-02', []],
    ['최유나', null, ['기한']],
    [E.UNKNOWN, null, ['담당자', '기한']],
    ['정우성', null, ['담당자(팀원 명단에 없음)', '기한']],
  ]);
  assert.equal(r.actions[0].source, '12/1 주간 회의');
  assert.deepEqual(E.fromAI(null, { members }).actions, []);
});

test('규칙: @ 없이 쓴 담당자(이름·이름+호칭)와 요일만 쓴 기한', () => {
  assert.equal(E.parseDue('수요일까지', '2026-11-30'), '2026-12-02');
  assert.equal(E.parseDue('월요일까지', '2026-11-30'), '2026-12-07'); // 같은 요일이면 다음 주
  const r = E.extractActions(`[12/1 회의]
준호 씨가 견적서를 수요일까지 다시 정리해서 보내기로 했다.
서연 매니저는 한빛물류에 일정 확인 메일을 보내야 한다.
김민수 팀장이 예산안 검토
내년 계획은 1월에 다시 논의하기로 했다.`, { members, today: '2026-11-30' });
  assert.deepEqual(r.decisions, ['내년 계획은 1월에 다시 논의하기로 했다.']);
  assert.deepEqual(r.actions.map(a => [a.text, a.assignee, a.due]), [
    ['견적서를 다시 정리해서 보내기로 했다.', '박준호', '2026-12-02'],
    ['한빛물류에 일정 확인 메일을 보내야 한다.', '이서연', null],
    ['예산안 검토', '김민수', null],
  ]);
});
