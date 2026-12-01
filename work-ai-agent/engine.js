// 업무 자동화 에이전트 규칙 엔진: 회의록 → 할 일, 메일 → 분류·회신 초안, 할 일 → 주간보고.
// 브라우저(<script src>)와 node:test 양쪽에서 쓰려고 모듈이 아닌 일반 스크립트로 둔다(file:// 로 열어도 동작).
(function (g) {
  'use strict';
  const UNKNOWN = '확인 필요';
  const DAYS = ['일', '월', '화', '수', '목', '금', '토'];

  // ---- 날짜 (ISO 'YYYY-MM-DD' 문자열, UTC 기준으로만 계산해 시간대 영향 없음) ----
  const toDate = iso => new Date(iso + 'T00:00:00Z');
  const toIso = d => d.toISOString().slice(0, 10);
  const addDays = (iso, n) => { const d = toDate(iso); d.setUTCDate(d.getUTCDate() + n); return toIso(d); };
  const weekday = iso => toDate(iso).getUTCDay();
  const mondayOf = iso => addDays(iso, -((weekday(iso) + 6) % 7));
  const fmt = iso => { const d = toDate(iso); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${DAYS[d.getUTCDay()]})`; };

  // 문장 속 기한 표현을 ISO 날짜로. 못 읽으면 null (지어내지 않음).
  // '3.5%'·'버전 2.1' 같은 숫자는 날짜가 아니다: 앞뒤에 숫자·점·%가 붙으면 제외하고, 점 표기(11.26)는 뒤에 '까지·(·일'이 올 때만 날짜로 본다
  // (lookbehind는 구형 Safari에서 안 돼서 앞쪽은 문자 하나로 확인)
  const MD = '(\\d{1,2})\\s*(?:\\/\\s*(\\d{1,2})(?![\\d%.])|\\.\\s*(\\d{1,2})(?=\\s*(?:까지|\\(|일)))';
  const NUM_DATE = new RegExp('(?:^|[^\\d.])' + MD);
  function parseDue(text, today) {
    let m = text.match(NUM_DATE);
    if (m) m = [m[0], m[1], m[2] || m[3]];
    else m = text.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
    if (m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31) {
      const y = Number(today.slice(0, 4));
      let iso = `${y}-${String(m[1]).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
      if (iso < addDays(today, -180)) iso = `${y + 1}` + iso.slice(4); // 12월에 적은 '1/5'는 다음 해
      return iso;
    }
    if (/오늘/.test(text)) return today;
    if (/내일/.test(text)) return addDays(today, 1);
    m = text.match(/(이번\s*주|금주|다음\s*주|차주)\s*([월화수목금토일])요일/);
    if (m) {
      const base = /다음|차주/.test(m[1]) ? addDays(mondayOf(today), 7) : mondayOf(today);
      return addDays(base, (DAYS.indexOf(m[2]) + 6) % 7);
    }
    // "수요일까지"처럼 요일만 있으면 기준일 다음 날부터 가장 가까운 그 요일
    m = text.match(/([월화수목금토일])요일/);
    if (m) return addDays(today, ((DAYS.indexOf(m[1]) - weekday(today) + 7) % 7) || 7);
    return null;
  }

  // ---- 1. 회의록 → 결정사항·할 일 ----
  const DECISION = /(확정|결정|하기로|합의)/;
  // 할 일 문장에서 기한 표현을 떼어 내 기한 칸에만 남긴다 (parseDue가 읽는 표현과 같은 범위)
  const DUE_TEXT = new RegExp('(^|[^\\d.])\\s*(' + MD + '|\\d{1,2}\\s*월\\s*\\d{1,2}\\s*일|오늘|내일|(이번\\s*주|금주|다음\\s*주|차주)\\s*[월화수목금토일]요일|[월화수목금토일]요일)\\s*(까지|중)?');
  const ACTION = /(작성|보내|발송|공유|준비|요청|정리|검토|예약|수정|재산정|확인|제출|전달|진행|연락|등록|업데이트)/;
  // '@' 없이 쓴 담당자: 명단의 전체 이름("박준호"), 또는 이름+호칭("준호 씨", "서연 매니저")
  const HONOR = '\\s*(?:씨|님|매니저|대리|과장|차장|부장|팀장|책임|선임|주임)';
  const given = n => n.length === 3 ? n.slice(1) : n;
  function findMember(line, members) {
    for (const m of members) {
      const re = new RegExp(`(?:${m}|${given(m)}${HONOR})(?:${HONOR})?\\s*(?:께서|이가|가|이|는|은)?\\s*`);
      const hit = line.match(re);
      if (hit) return { name: m, said: hit[0] };
    }
    return null;
  }

  function extractActions(memo, opts) {
    const { members = [], today } = opts;
    const lines = memo.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const header = /^\[.*\]/.test(lines[0] || '') ? lines.shift() : '';
    const title = header.replace(/^\[|\].*$/g, '') || '회의';
    const decisions = [], actions = [];
    for (const raw of lines) {
      const line = raw.replace(/^[-*•·]\s*/, '');
      if (/^참석/.test(line)) continue;
      const at = line.match(/@([가-힣A-Za-z]+)/);
      const named = at ? null : findMember(line, members);
      const assignee = at ? at[1] : named ? named.name : null;
      const due = parseDue(line, today);
      // 담당자가 없으면 '결정' 표현이 우선: "다음 회의는 12/1로 결정"은 할 일이 아니다
      const isAction = assignee || (!DECISION.test(line) && (due || ACTION.test(line)));
      if (!isAction) { if (DECISION.test(line)) decisions.push(line); continue; }
      let text = named ? line.replace(named.said, '') : line.replace(/@[가-힣A-Za-z]+\s*/, '');
      if (due) text = text.replace(DUE_TEXT, '$1 ');
      text = text.replace(/\s{2,}/g, ' ').trim();
      const missing = [];
      if (!assignee) missing.push('담당자');
      else if (members.length && !members.includes(assignee)) missing.push('담당자(팀원 명단에 없음)');
      if (!due) missing.push('기한');
      actions.push({ text, assignee: assignee || UNKNOWN, due, missing, source: title });
    }
    return { title, decisions, actions };
  }

  // AI(서버의 Claude)가 돌려준 결과를 extractActions와 같은 모양으로 바꾸고 검증한다.
  // 모델 출력은 믿지 않는다: 없는 날짜·빈 할 일은 버리고, 명단 밖 담당자는 '확인 필요'로 표시한다.
  function fromAI(out, opts) {
    const { members = [], title = '회의' } = opts;
    const realDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(toDate(d)) && toIso(toDate(d)) === d;
    const actions = (Array.isArray(out && out.actions) ? out.actions : []).map(a => {
      const assignee = typeof a.assignee === 'string' && a.assignee.trim() ? a.assignee.trim() : null;
      const due = realDate(a.due) ? a.due : null;
      const missing = [];
      if (!assignee) missing.push('담당자');
      else if (members.length && !members.includes(assignee)) missing.push('담당자(팀원 명단에 없음)');
      if (!due) missing.push('기한');
      return { text: String(a.task || '').trim(), assignee: assignee || UNKNOWN, due, missing, evidence: String(a.evidence || ''), source: title };
    }).filter(a => a.text);
    const decisions = (Array.isArray(out && out.decisions) ? out.decisions : []).map(d => String(d).trim()).filter(Boolean);
    return { title, decisions, actions, by: 'ai' };
  }

  function meetingShareDraft(result, sender) {
    const ln = [`제목: [회의 결과 공유] ${result.title}`, '', '안녕하세요, 회의 내용 공유드립니다.', '', '■ 결정사항'];
    (result.decisions.length ? result.decisions : ['(없음)']).forEach(d => ln.push(`- ${d}`));
    ln.push('', '■ 할 일');
    result.actions.forEach(a => ln.push(`- ${a.text} / 담당: ${a.assignee} / 기한: ${a.due ? fmt(a.due) : UNKNOWN}`));
    const holes = result.actions.filter(a => a.missing.length);
    if (holes.length) ln.push('', `※ 담당자나 기한이 정해지지 않은 항목이 ${holes.length}건 있습니다. 회신으로 정해 주세요.`);
    ln.push('', `${sender} 드림`);
    return ln.join('\n');
  }

  // ---- 2. 메일 → 유형·긴급도·회신 초안 ----
  const TYPES = [
    ['광고', /(\(광고\)|수신\s*거부|무료\s*체험|프로모션|할인\s*이벤트)/],
    ['일정', /(미팅|회의\s*일정|일정\s*조율|시간\s*괜찮|참석\s*가능|뵙)/],
    ['요청', /((?<!참고\s*)부탁|요청|보내\s*주|회신\s*주|검토해\s*주|가능할까요|있을까요|해\s*주실\s*수|필요합니다)/],
    ['보고', /(보고드립니다|공유드립니다|완료했습니다|완료되었습니다|결과\s*안내)/],
  ];
  const URGENT = /(긴급|급히|ASAP|오늘\s*중|오늘까지|장애|중단|즉시)/i;

  function classifyMail(mail, opts) {
    const { vip = [], today } = opts;
    const text = `${mail.subject}\n${mail.body}`;
    const hit = TYPES.find(([, re]) => re.test(text));
    const type = hit ? hit[0] : '참조';
    // 유형 근거와 긴급도 근거를 따로 둔다: 유형 표현이 없을 때 긴급 근거가 유형 근거 자리에 오지 않게
    const typeReason = hit ? `'${text.match(hit[1])[0]}' 표현 → ${type}` : null;
    const reasons = [];
    let priority = type === '광고' || type === '참조' ? '낮음' : '보통';
    const urgent = text.match(URGENT);
    if (type !== '광고' && urgent) { priority = '긴급'; reasons.push(`'${urgent[0]}' 표현 → 긴급`); }
    if (type !== '광고' && vip.includes(mail.org)) {
      if (priority !== '긴급') priority = '높음';
      reasons.push(`${mail.org}는 주요 고객사`);
    }
    const due = type === '광고' ? null : parseDue(text, today);
    const missing = type === '요청' && !due ? ['희망 기한'] : [];
    const task = type === '요청' ? { text: `[${mail.org}] ${mail.subject}`, assignee: null, due, missing, source: '메일' } : null;
    return { type, typeReason, priority, reasons, due, missing, task, needsReply: type === '요청' || type === '일정' };
  }

  function replyDraft(mail, cls, sender) {
    if (!cls.needsReply) return '';
    const hi = `${mail.fromName}님, 안녕하세요.\n${sender}입니다.`;
    const bye = `\n\n감사합니다.\n${sender} 드림`;
    if (cls.type === '일정') return `${hi}\n\n일정 제안 감사합니다. 내부 일정 확인 후 가능한 시간을 정리해 다시 회신드리겠습니다.${bye}`;
    const fast = cls.priority === '긴급' ? '급한 건으로 보고 바로 확인하고 있습니다. ' : '';
    const when = cls.due ? `${fmt(cls.due)}까지 처리해 회신드리겠습니다.` : '혹시 언제까지 필요하신지 알려 주시면 일정에 맞춰 처리하겠습니다.';
    return `${hi}\n\n요청 주신 "${mail.subject}" 건 잘 받았습니다. ${fast}${when}${bye}`;
  }

  // ---- 3. 할 일 → 주간업무보고 ----
  // 담당자·기한이 비었거나, 명단에 없는 담당자처럼 추출 때 '확인 필요'로 남은 할 일
  const isUnsettled = t => !t.done && (!t.assignee || t.assignee === UNKNOWN || !t.due || (t.missing || []).length > 0);

  function buildWeeklyReport(tasks, opts) {
    const { today, team } = opts;
    const mon = mondayOf(today), fri = addDays(mon, 4);
    const done = [], doing = [], late = [], next = [];
    for (const t of tasks) {
      if (t.done) { if (!t.doneAt || t.doneAt >= mon) done.push(t); continue; }
      if (t.due && t.due < today) late.push(t);
      else if (t.due && t.due > fri) next.push(t);
      else doing.push(t);
    }
    const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999');
    [doing, late, next].forEach(arr => arr.sort(byDue));
    const unassigned = tasks.filter(isUnsettled);
    return { team, range: `${fmt(mon)} ~ ${fmt(fri)}`, done, doing, late, next, unassigned };
  }

  function reportText(r) {
    const line = t => `- ${t.text} (${t.assignee || UNKNOWN}${t.due ? ', ' + fmt(t.due) : ''})`;
    const sec = (h, arr) => [`■ ${h} ${arr.length}건`, ...(arr.length ? arr.map(line) : ['- 없음'])].join('\n');
    const out = [`[${r.team} 주간업무보고] ${r.range}`, '', sec('이번 주 완료', r.done), '', sec('진행 중', r.doing), '', sec('기한 지남', r.late), '', sec('다음 주 예정', r.next)];
    if (r.unassigned.length) out.push('', `※ 담당자·기한 미정 ${r.unassigned.length}건: 팀 회의에서 정해야 합니다.`);
    return out.join('\n');
  }

  g.WorkEngine = { UNKNOWN, isUnsettled, fromAI, parseDue, fmt, addDays, mondayOf, extractActions, meetingShareDraft, classifyMail, replyDraft, buildWeeklyReport, reportText };
})(typeof window !== 'undefined' ? window : globalThis);
