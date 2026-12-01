// 가상 업무 데이터와 저장 상태. 비서(agent.js)의 도구와 화면(index.html)이 함께 쓴다.
// 상태는 이 브라우저의 localStorage에만 둔다(서버에 저장하지 않음).
(function (g) {
  'use strict';
  const E = g.WorkEngine;
  const TODAY = '2026-11-27', ME = '이서연', TEAM = '사업지원팀';
  const MEMBERS = ['김민수', '이서연', '박준호', '최유나'];
  const VIP = ['한빛물류', '세움건설'];
  // 가상 메일 주소(.example은 실제로 쓰이지 않는 예시용 도메인)
  const MEMBER_EMAIL = {'김민수': 'minsu.kim@nuriworks.example', '이서연': 'seoyeon.lee@nuriworks.example', '박준호': 'junho.park@nuriworks.example', '최유나': 'yuna.choi@nuriworks.example'};

  const MEETINGS = [
    {id: 'm1', kind: '회의록', date: '2026-11-24', memo: `[11/24 주간 영업회의] 참석: 김민수, 이서연, 박준호
- 4분기 신규 고객 목표 12곳으로 확정
- 한빛물류 제안서 수정본 @이서연 11/26까지
- 세움건설 견적 재산정 @박준호 이번 주 금요일까지
- 전시회 부스 예약 진행
- 다음 회의는 12/1 오전 10시로 결정`},
    {id: 'm2', kind: '회의록', date: '2026-11-25', memo: `[11/25 고객 교육 준비 회의] 참석: 이서연, 최유나
- 교육 장소는 본사 3층 대회의실로 결정
- 교육 자료 초안은 유나 씨가 다음 주 화요일까지 만들기로 함
- 실습 계정 10개 생성 @이서연 다음 주 월요일까지
- 만족도 설문지 양식 검토`},
    {id: 'm3', kind: '회의록', date: '2026-11-26', memo: `[11/26 월간 운영 점검] 참석: 김민수, 이서연, 박준호, 최유나
- 서버 점검 공지 메일은 민수 팀장님이 내일까지 발송
- 비용 절감안 정리 @정우성 12/3까지
- 업무 툴 교체는 내년에 다시 논의하기로 함`},
  ];
  const MAILS = [
    {id: 'e1', kind: '메일', org: '세움건설', fromName: '최현우 과장', fromEmail: 'hyunwoo.choi@seum.example', subject: '수정 견적서 긴급 요청', body: '오늘 중으로 수정 견적서 보내 주실 수 있을까요? 내일 오전에 내부 보고가 있습니다.'},
    {id: 'e2', kind: '메일', org: '한빛물류', fromName: '정다은 대리', fromEmail: 'daeun.jung@hanbit.example', subject: '사용자 교육 자료 요청', body: '지난번 말씀하신 사용자 교육 자료 보내 주세요.'},
    {id: 'e3', kind: '메일', org: '그린푸드', fromName: '한지민 팀장', fromEmail: 'jimin.han@greenfood.example', subject: '다음 주 미팅 일정 조율', body: '다음 주 화요일이나 수요일 오후에 미팅 가능할까요?'},
    {id: 'e4', kind: '메일', org: '경영지원팀', fromName: '오민지 매니저', fromEmail: 'minji.oh@nuriworks.example', subject: '11월 법인카드 사용 내역 제출', body: '12월 3일까지 영수증과 함께 제출 부탁드립니다.'},
    {id: 'e5', kind: '메일', org: '클라우드툴', fromName: '클라우드툴', fromEmail: 'promo@cloudtool.example', subject: '(광고) 오늘까지 연간 구독 40% 할인', body: '지금 가입하면 할인 혜택! 수신거부는 하단 링크.'},
    {id: 'e6', kind: '메일', org: '모노랩', fromName: '윤도현 책임', fromEmail: 'dohyun.yoon@monolab.example', subject: '서비스 도입 결과 공유드립니다', body: '지난달 도입한 문서관리 서비스 사용 결과를 공유드립니다. 참고 부탁드립니다.'},
  ];
  const SEED_TASKS = [
    {text: '10월 매출 집계 제출', assignee: '최유나', due: '2026-11-24', done: true, doneAt: '2026-11-24', source: '기존'},
    {text: '그린푸드 계약서 날인본 발송', assignee: '박준호', due: '2026-11-25', done: true, doneAt: '2026-11-25', source: '기존'},
    {text: '신규 입사자 계정 발급 요청', assignee: '이서연', due: '2026-11-26', source: '기존'},
  ];

  // ---- 저장 상태 ----
  // messages: Claude와 주고받은 대화(생각 블록 포함, 손대지 않고 보관), chat: 화면에 그리는 대화 기록
  const KEY = 'work-ai-agent:v1';
  const fresh = () => ({tasks: SEED_TASKS.map(t => ({...t})), closed: {}, drafts: {}, sent: {}, messages: [], chat: [], rec: []});
  let S;
  try { S = JSON.parse(localStorage.getItem(KEY)); } catch (e) { S = null; }
  const ok = S && Array.isArray(S.tasks) && Array.isArray(S.messages) && Array.isArray(S.chat) && S.closed && S.drafts && S.sent;
  if (!ok) S = fresh();
  if (!Array.isArray(S.rec)) S.rec = []; // 녹화 기능 전에 저장된 상태도 그대로 쓴다
  let replaying = false; // 녹화본 재생 중에는 저장하지 않고, 메일함도 가상 데이터로 고정
  const save = () => { if (replaying) return; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* 저장이 막힌 브라우저: 이 페이지에서만 유지 */ } };
  const listeners = [];
  const changed = () => { save(); listeners.forEach(f => f()); };

  // Gmail을 연결했으면 받은편지함은 실제 메일(gmail.js가 이 탭에 둔 목록)
  const live = () => (g.Gmail && g.Gmail.cached()) || null;
  const mails = () => (!replaying && live() ? live().items : MAILS);
  const meetings = () => MEETINGS;
  const byId = id => [...meetings(), ...mails()].find(i => i.id === id) || null;
  const titleOf = it => it.kind === '회의록' ? it.memo.split('\n')[0].replace(/^\[|\].*$/g, '') : it.subject;
  const classify = m => E.classifyMail(m, {vip: VIP, today: TODAY});

  // ---- 비서가 쓰는 기능 ----
  function addTask({task, assignee, due, source_id, evidence}) {
    const src = byId(source_id);
    const [t] = E.fromAI({actions: [{task, assignee, due, evidence}]}, {members: MEMBERS, title: src ? titleOf(src) : '대화'}).actions;
    if (!t) throw new Error('할 일 내용이 비어 있습니다');
    const added = {...t, by: 'ai', addedAt: Date.now()};
    S.tasks.push(added); changed();
    return added;
  }
  function completeTask(no) {
    const t = S.tasks[no - 1];
    if (!t) throw new Error('그런 번호의 할 일이 없습니다: ' + no);
    t.done = true; t.doneAt = TODAY; changed();
    return t;
  }
  function setDraft(id, body) {
    const it = byId(id);
    if (!it || it.kind !== '메일') throw new Error('그런 메일이 없습니다: ' + id);
    S.drafts[id] = {body: String(body).slice(0, 4000), at: Date.now()}; changed();
  }
  function markDone(id, summary) {
    if (!byId(id)) throw new Error('그런 항목이 없습니다: ' + id);
    if (S.closed[id]) return false;
    S.closed[id] = {msg: String(summary).slice(0, 200), at: Date.now()}; changed();
    return true;
  }
  function recordSent(id, info) {
    S.sent[id || 'new_' + Date.now()] = {...info, at: Date.now()};
    if (id && byId(id) && !S.closed[id]) S.closed[id] = {msg: '회신 보냄', at: Date.now()};
    changed();
  }

  const counts = () => {
    const open = mails().filter(m => !S.closed[m.id]);
    return {
      mails: open.length, urgent: open.filter(m => classify(m).priority === '긴급').length,
      meetings: meetings().filter(m => !S.closed[m.id]).length,
      late: S.tasks.filter(t => !t.done && t.due && t.due < TODAY).length,
      unsettled: S.tasks.filter(E.isUnsettled).length,
      open: S.tasks.filter(t => !t.done).length,
    };
  };
  // 첫 인사: 비서가 먼저 오늘 상황을 알린다(규칙으로 센 숫자, Claude 호출 없음)
  function greeting() {
    const n = counts(), parts = [];
    if (n.mails) parts.push(`처리 안 한 메일 ${n.mails}통${n.urgent ? `(긴급 ${n.urgent}통)` : ''}`);
    if (n.meetings) parts.push(`정리 안 한 회의록 ${n.meetings}건`);
    if (n.late) parts.push(`기한 지난 할 일 ${n.late}건`);
    return `안녕하세요, ${ME.slice(1)}님. 업무 비서 누리예요. 오늘은 ${E.fmt(TODAY)}이에요.\n` +
      (parts.length ? `${parts.join(', ')}이 있어요. 무엇부터 할까요?` : '지금은 급한 일이 없어요. 무엇을 도와드릴까요?');
  }
  const context = () => `[상황] 오늘: ${E.fmt(TODAY)} (${TODAY}) · 나: ${ME} (${TEAM}) · 팀원 명단: ${MEMBERS.join(', ')} · 팀원 메일: ${MEMBERS.map(m => `${m} ${MEMBER_EMAIL[m]}`).join(', ')} · 메일함: ${live() ? 'Gmail 실제 받은편지함' : '가상 메일함(예시 주소)'}`;
  function reset() { S = fresh(); changed(); }

  // ---- 녹화 · 재생 ----
  // 화면에 나온 장면(대화 기록 한 칸)과 그때의 작업 공간 상태를 시간과 함께 남긴다
  const snapshot = () => JSON.parse(JSON.stringify({tasks: S.tasks, closed: S.closed, drafts: S.drafts, sent: S.sent}));
  function record(kind, idx) {
    if (replaying) return;
    if (S.rec.length >= 400) return; // shortcut: 한 대화 400장면까지만 녹화, 더 길면 '새 대화'로 끊어서 녹화
    S.rec.push({t: Date.now(), kind, idx, entry: JSON.parse(JSON.stringify(S.chat[idx])), state: snapshot()});
    save();
  }
  function recording() {
    if (!S.rec.length) return null;
    const t0 = S.rec[0].t;
    return {version: 1, real: true, recordedAt: new Date(t0).toISOString(), events: S.rec.map(e => ({...e, t: e.t - t0}))};
  }
  // 재생: 저장된 내 상태는 건드리지 않고 메모리에서만 녹화본 상태로 바꾼다(재생을 마치면 새로고침으로 돌아감)
  function replayState(state) {
    replaying = true;
    S = {...fresh(), ...JSON.parse(JSON.stringify(state))};
    listeners.forEach(f => f());
  }

  g.Store = {
    E, TODAY, ME, TEAM, MEMBERS, MEMBER_EMAIL,
    get S() { return S; }, save, changed, onChange: f => listeners.push(f), record, recording, replayState, get replaying() { return replaying; },
    mails, meetings, byId, titleOf, classify, live,
    addTask, completeTask, setDraft, markDone, recordSent, counts, greeting, context, reset,
  };
})(typeof window !== 'undefined' ? window : globalThis);
