// 여러 페이지가 함께 쓰는 것: 가상 데이터, 저장 상태, 승인 처리, 처리 화면 그리기, 내비게이션·푸터.
// 규칙(분류·추출·보고서)은 engine.js, 이 파일은 화면과 상태만 다룬다.
(function () {
  'use strict';
  const g = window;
  const E = window.WorkEngine;
  const TODAY = '2026-11-27', ME = '이서연', TEAM = '사업지원팀';
  const MEMBERS = ['김민수', '이서연', '박준호', '최유나'];
  const VIP = ['한빛물류', '세움건설'];
  // 가상 메일 주소(.example은 실제로 쓰이지 않는 예시용 도메인)
  const MEMBER_EMAIL = {'김민수': 'minsu.kim@nuriworks.example', '이서연': 'seoyeon.lee@nuriworks.example', '박준호': 'junho.park@nuriworks.example', '최유나': 'yuna.choi@nuriworks.example'};

  const ITEMS = [
    {id:'m1', kind:'회의록', date:'2026-11-24', memo:`[11/24 주간 영업회의] 참석: 김민수, 이서연, 박준호
- 4분기 신규 고객 목표 12곳으로 확정
- 한빛물류 제안서 수정본 @이서연 11/26까지
- 세움건설 견적 재산정 @박준호 이번 주 금요일까지
- 전시회 부스 예약 진행
- 다음 회의는 12/1 오전 10시로 결정`},
    {id:'m2', kind:'회의록', date:'2026-11-25', memo:`[11/25 고객 교육 준비 회의] 참석: 이서연, 최유나
- 교육 장소는 본사 3층 대회의실로 결정
- 교육 자료 초안 @최유나 다음 주 화요일까지
- 실습 계정 10개 생성 @이서연 다음 주 월요일까지
- 만족도 설문지 양식 검토`},
    {id:'m3', kind:'회의록', date:'2026-11-26', memo:`[11/26 월간 운영 점검] 참석: 김민수, 이서연, 박준호, 최유나
- 서버 점검 공지 메일 발송 @김민수 내일까지
- 비용 절감안 정리 @정우성 12/3까지
- 업무 툴 교체는 내년에 다시 논의하기로 함`},
    {id:'e1', kind:'메일', org:'세움건설', fromName:'최현우 과장', fromEmail:'hyunwoo.choi@seum.example', subject:'수정 견적서 긴급 요청', body:'오늘 중으로 수정 견적서 보내 주실 수 있을까요? 내일 오전에 내부 보고가 있습니다.'},
    {id:'e2', kind:'메일', org:'한빛물류', fromName:'정다은 대리', fromEmail:'daeun.jung@hanbit.example', subject:'사용자 교육 자료 요청', body:'지난번 말씀하신 사용자 교육 자료 보내 주세요.'},
    {id:'e3', kind:'메일', org:'그린푸드', fromName:'한지민 팀장', fromEmail:'jimin.han@greenfood.example', subject:'다음 주 미팅 일정 조율', body:'다음 주 화요일이나 수요일 오후에 미팅 가능할까요?'},
    {id:'e4', kind:'메일', org:'경영지원팀', fromName:'오민지 매니저', fromEmail:'minji.oh@nuriworks.example', subject:'11월 법인카드 사용 내역 제출', body:'12월 3일까지 영수증과 함께 제출 부탁드립니다.'},
    {id:'e5', kind:'메일', org:'클라우드툴', fromName:'클라우드툴', fromEmail:'promo@cloudtool.example', subject:'(광고) 오늘까지 연간 구독 40% 할인', body:'지금 가입하면 할인 혜택! 수신거부는 하단 링크.'},
    {id:'e6', kind:'메일', org:'모노랩', fromName:'윤도현 책임', fromEmail:'dohyun.yoon@monolab.example', subject:'서비스 도입 결과 공유드립니다', body:'지난달 도입한 문서관리 서비스 사용 결과를 공유드립니다. 참고 부탁드립니다.'},
  ];
  // 이번 주 초에 이미 있던 할 일
  const SEED_TASKS = [
    {text:'10월 매출 집계 제출', assignee:'최유나', due:'2026-11-24', done:true, doneAt:'2026-11-24', source:'기존'},
    {text:'그린푸드 계약서 날인본 발송', assignee:'박준호', due:'2026-11-25', done:true, doneAt:'2026-11-25', source:'기존'},
    {text:'신규 입사자 계정 발급 요청', assignee:'이서연', due:'2026-11-26', source:'기존'},
  ];

  // ---- 상태: 승인 기록·할 일·직접 넣은 회의록 ----
  // shortcut: 보는 사람 브라우저(localStorage)에만 저장, 팀이 함께 쓰려면 서버 저장소로 옮겨야 함
  const KEY = 'work-agent:v2';
  const fresh = () => ({closed: {}, tasks: SEED_TASKS.map(t => ({...t})), userItems: [], hidden: [], drafts: {}});
  let S;
  try { S = JSON.parse(localStorage.getItem(KEY)); } catch (e) { S = null; }
  if (!S || !Array.isArray(S.tasks) || !S.closed || !Array.isArray(S.userItems)) S = fresh();
  if (!Array.isArray(S.hidden)) S.hidden = []; // 삭제 기능 전에 저장된 상태도 그대로 쓴다
  if (!S.drafts || typeof S.drafts !== 'object') S.drafts = {}; // 에이전트가 쓴 회신 초안(mail id → {body, at})
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* 저장이 막힌 브라우저: 이 페이지 안에서만 유지 */ } };
  const reset = () => { S = fresh(); save(); };

  // Gmail을 연결했으면 메일함은 실제 받은편지함(gmail.js가 이 탭에 둔 목록), 아니면 가상 메일
  const live = () => (g.Gmail && g.Gmail.cached()) || null;
  const items = () => {
    const keep = ITEMS.filter(i => !S.hidden.includes(i.id)), inbox = live();
    return [...S.userItems, ...keep.filter(i => i.kind === '회의록'), ...(inbox ? inbox.items : keep.filter(i => i.kind === '메일'))];
  };
  const byId = id => items().find(i => i.id === id);
  const meetings = () => items().filter(i => i.kind === '회의록');
  const mails = () => items().filter(i => i.kind === '메일');
  const closed = id => S.closed[id] || null;

  // ---- AI(회의록 추출) 서버 주소 ----
  // Vercel에서 열면 같은 서버의 api/extract, GitHub Pages에서 열면 VERCEL_URL의 API를 부른다.
  // Vercel 배포 주소가 정해지면 VERCEL_URL을 채운다. 예: 'https://work-agent.vercel.app/'
  const VERCEL_URL = '';
  const MAX_MEMO = 6000; // 서버(api/extract.mjs)의 MAX_MEMO와 같게 둔다
  const onPages = location.hostname.endsWith('github.io');
  const apiUrl = path => !location.protocol.startsWith('http') ? '' : onPages ? (VERCEL_URL && VERCEL_URL + path) : path;
  const AI_URL = apiUrl('api/extract'), AGENT_URL = apiUrl('api/agent');

  // 직접 넣은 회의록만 AI로 읽는다(예시 3건은 규칙으로 처리해 호출 비용이 들지 않게).
  // 실패하면 이유를 it.aiError에 남기고 규칙으로 처리한다.
  async function aiExtract(it) {
    if (!AI_URL) { it.aiError = 'AI 서버가 연결되지 않은 주소입니다'; return; }
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 60000);
    try {
      const res = await fetch(AI_URL, {method: 'POST', headers: {'Content-Type': 'application/json'}, signal: ctl.signal,
        body: JSON.stringify({memo: it.memo, date: it.date || TODAY, members: MEMBERS})});
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `AI 서버 오류 (${res.status})`);
      it.ai = E.fromAI(body, {members: MEMBERS, title: titleOf(it)});
      delete it.aiError;
    } catch (e) {
      it.aiError = e.name === 'AbortError' ? 'AI 응답이 60초 안에 오지 않았습니다' : (e.message === 'Failed to fetch' ? 'AI 서버에 연결하지 못했습니다' : e.message);
    } finally { clearTimeout(timer); save(); }
  }

  function analyze(it) {
    if (it.kind === '회의록') {
      const r = it.ai || E.extractActions(it.memo, {members: MEMBERS, today: it.date || TODAY});
      return {r, draft: E.meetingShareDraft(r, ME)};
    }
    const c = E.classifyMail(it, {vip: VIP, today: TODAY});
    return {c, draft: E.replyDraft(it, c, ME)};
  }

  // 승인: 할 일 등록 + 받는 사람·초안 기록(실제 발송 없음). note는 사용자가 고친 초안(없으면 원래 초안)
  // ---- 받는 사람 · 메일 앱으로 보내기 ----
  // 실제 발송은 하지 않는다. 승인하면 받는 사람·제목·본문을 채운 mailto 링크로 사용자의 메일 앱을 연다.
  const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
  const splitEmails = v => String(v || '').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
  function defaultRcpt(it) {
    if (it.kind !== '회의록') return {to: it.fromEmail ? [it.fromEmail] : [], cc: []};
    const m = it.memo.match(/참석\s*[:：]\s*([^\n]+)/);
    const names = m ? m[1].split(/[,、·\s]+/).filter(n => MEMBER_EMAIL[n]) : MEMBERS;
    return {to: (names.length ? names : MEMBERS).filter(n => n !== ME).map(n => MEMBER_EMAIL[n]), cc: []};
  }
  function mailParts(it, note) {
    if (it.kind !== '회의록') return {subject: 'RE: ' + it.subject, body: note};
    const lines = note.split('\n');
    return /^제목\s*:/.test(lines[0]) ? {subject: lines[0].replace(/^제목\s*:\s*/, ''), body: lines.slice(1).join('\n').trim()} : {subject: `[회의 결과 공유] ${titleOf(it)}`, body: note};
  }
  const mailtoHref = (r, p) => `mailto:${r.to.map(encodeURIComponent).join(',')}?` + [r.cc.length ? 'cc=' + r.cc.map(encodeURIComponent).join(',') : '', 'subject=' + encodeURIComponent(p.subject), 'body=' + encodeURIComponent(p.body)].filter(Boolean).join('&');

  function approve(id, note, rcpt) {
    const it = byId(id);
    if (!it || S.closed[id]) return null;
    const a = analyze(it);
    let msg;
    if (it.kind === '회의록') {
      S.tasks.push(...a.r.actions.map(x => ({...x, addedAt: Date.now()})));
      msg = `할 일 ${a.r.actions.length}건을 팀 할 일 보드에 등록했습니다. 공유 메일은 아래 버튼으로 메일 앱에서 보내세요.`;
    } else if (a.c.task) {
      S.tasks.push({...a.c.task, assignee: ME, addedAt: Date.now()});
      msg = '내 할 일로 등록했습니다. 회신은 아래 버튼으로 메일 앱에서 보내세요.';
    } else msg = a.draft ? '회신 준비가 끝났습니다. 아래 버튼으로 메일 앱에서 보내세요.' : a.c.type === '광고' ? '광고함으로 옮겼습니다.' : '읽음 처리했습니다.';
    S.closed[id] = {note: note == null ? (S.drafts[id] ? S.drafts[id].body : a.draft) : note, msg, ...(a.draft ? rcpt || defaultRcpt(it) : {})};
    save();
    return msg;
  }
  const processAll = () => items().forEach(it => approve(it.id));
  async function addMemo(memo) {
    const it = {id: 'u' + Date.now(), kind: '회의록', date: TODAY, memo: /^\[/.test(memo) ? memo : `[직접 입력한 회의]\n${memo}`};
    S.userItems.unshift(it); save();
    await aiExtract(it);
    return it;
  }
  // 삭제: 직접 넣은 회의록은 지우고, 예시 데이터는 숨긴다('시연 초기화'로 되돌림).
  // 이미 승인해 보드에 올라간 할 일은 남긴다(할 일 보드에서 따로 지운다).
  // ---- 에이전트가 쓰는 기능 (agent.js의 도구가 부른다) ----
  // 할 일 등록: 회의록 AI 결과와 같은 검증(fromAI)을 거쳐 'AI 등록'으로 표시. 사람이 보드에서 지울 수 있다
  function addTaskAI({task, assignee, due, source_id, evidence}) {
    const src = byId(source_id);
    const [t] = E.fromAI({actions: [{task, assignee, due, evidence}]}, {members: MEMBERS, title: src ? titleOf(src) : 'AI 에이전트'}).actions;
    if (!t) throw new Error('할 일 내용이 비어 있습니다');
    const added = {...t, by: 'ai', addedAt: Date.now()};
    S.tasks.push(added); save();
    return added;
  }
  // 회신 초안만 저장한다(보내지 않음). 메일함에서 열면 초안 칸에 채워진다
  function setDraft(id, body) {
    const it = byId(id);
    if (!it || it.kind !== '메일') throw new Error('그런 메일이 없습니다: ' + id);
    if (closed(id)) throw new Error('이미 처리한 메일입니다');
    S.drafts[id] = {body: String(body).slice(0, 4000), at: Date.now()}; save();
  }
  function markDone(id, summary) {
    if (!byId(id)) throw new Error('그런 항목이 없습니다: ' + id);
    if (closed(id)) return false;
    S.closed[id] = {msg: 'AI 에이전트: ' + String(summary).slice(0, 200), by: 'ai'}; save();
    return true;
  }
  const draftOf = id => S.drafts[id] || null;

  function deleteItem(id) {
    const u = S.userItems.findIndex(i => i.id === id);
    if (u >= 0) S.userItems.splice(u, 1);
    else if (ITEMS.some(i => i.id === id) && !S.hidden.includes(id)) S.hidden.push(id);
    else return false;
    delete S.closed[id]; save();
    return true;
  }
  function deleteTask(i) {
    if (!S.tasks[i]) return false;
    S.tasks.splice(i, 1); save();
    return true;
  }
  function setDone(i, done) {
    const t = S.tasks[i]; if (!t) return;
    t.done = done; t.doneAt = done ? TODAY : undefined; save();
  }
  const counts = () => ({
    meetings: meetings().filter(i => !closed(i.id)).length,
    mails: mails().filter(i => !closed(i.id)).length,
    open: S.tasks.filter(t => !t.done).length,
    late: S.tasks.filter(t => !t.done && t.due && t.due < TODAY).length,
    unsettled: S.tasks.filter(E.isUnsettled).length,
  });

  // ---- 화면 도우미 ----
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const $ = id => document.getElementById(id);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const prBadge = p => `<span class="badge ${{긴급:'b-red',높음:'b-amber',보통:'b-blue',낮음:''}[p]}">${p}</span>`;
  const titleOf = it => it.kind === '회의록' ? it.memo.split('\n')[0].replace(/^\[|\].*$/g, '') : it.subject;

  function steps(it, a) {
    if (it.kind === '회의록') {
      const holes = a.r.actions.filter(x => x.missing.length).length;
      const ai = a.r.by === 'ai';
      const read = ai ? ['AI(Claude)가 회의 메모 읽기', `${it.memo.split('\n').length - 1}줄, 기준일 ${E.fmt(it.date || TODAY)} · 자연스러운 문장에서 담당자·기한을 찾습니다`]
        : it.aiError ? ['규칙으로 회의 메모 읽기', `AI를 쓰지 못했습니다: ${it.aiError.replace(/\.$/, '')}. 규칙은 '@이름'과 '11/30까지' 같은 표현만 읽습니다`]
        : ['회의 메모 읽기 (규칙)', `${it.memo.split('\n').length - 1}줄, 기준일 ${E.fmt(it.date || TODAY)}`];
      return [
        read,
        [`결정사항 ${a.r.decisions.length}건`, ai ? '정해진 사실, 누가 해야 할 일이 아닌 것' : "'확정·결정·하기로' 표현이 있고 담당자가 없는 줄"],
        [`할 일 ${a.r.actions.length}건`, ai ? '누군가 해야 하는 일 · 표 아래에 원문 근거' : "'@이름'이나 기한이 있거나, '작성·발송·검토' 같은 행동 표현이 있는 줄"],
        [holes ? `빈 항목 ${holes}건 → '${E.UNKNOWN}'` : '담당자·기한 모두 확인', holes ? '담당자나 기한을 추측하지 않고 비워 둡니다' : '모든 할 일에 담당자와 기한이 있습니다'],
        ['공유 메일 초안 작성', '받는 사람을 정하고 승인하면 할 일이 등록되고, 메일 앱으로 보냅니다'],
      ];
    }
    const c = a.c, s = [['유형 판단: ' + c.type, c.typeReason || '눈에 띄는 표현이 없어 참조로 분류'], ['긴급도: ' + c.priority, c.reasons.join(' · ') || (c.priority === '낮음' ? '회신이 필요 없는 메일' : '긴급 표현·주요 고객사 아님')]];
    if (c.type === '요청') s.push(c.due ? ['기한: ' + E.fmt(c.due), '본문에서 읽은 날짜'] : ['기한: 없음 → 회신에서 묻기', '기한을 추측하지 않습니다']);
    s.push(c.needsReply ? ['회신 초안 작성', c.task ? '승인하면 할 일로 등록되고, 회신은 메일 앱으로 보냅니다' : '승인하면 회신을 메일 앱으로 보냅니다'] : ['회신 불필요', c.type === '광고' ? '광고함으로 옮깁니다' : '읽음 처리만 합니다']);
    return s;
  }

  // 상세 영역(box): 처리 단계(한 줄 칩) → 결과 → 아래에 붙는 승인 바.
  // 회의록은 결과를 탭(할 일·결정사항·공유 메일 초안·원문)으로 나눠 길이를 줄인다.
  // box.dataset.id로 "지금 열린 항목"을 기억해, 재생 중 다른 항목을 누르면 앞의 그리기를 멈추고 초안을 섞지 않는다.
  async function showItem(box, id, {fast = false, onChange} = {}) {
    const it = byId(id); if (!it) return;
    if (box.dataset.id !== id) box.dataset.tab = 'acts'; // 다른 항목을 열면 첫 탭부터
    box.dataset.id = id;
    // 좁은 화면은 상세가 목록 아래에 있으니 그쪽으로 이동
    if (matchMedia('(max-width:1100px)').matches) box.closest('.col').scrollIntoView({behavior: 'smooth', block: 'start'});
    const a = analyze(it);
    box.innerHTML = `<ol class="pipe" aria-label="처리 단계"></ol><div class="out"></div>`;
    const ol = box.querySelector('.pipe');
    const all = steps(it, a);
    for (const [i, [h, d]] of all.entries()) {
      if (box.dataset.id !== id) return;
      const warn = /확인 필요|규칙으로|없음 →/.test(h);
      ol.insertAdjacentHTML('beforeend', `<li class="${warn ? 'pc-warn' : ''}" title="${esc(d)}"><span class="ic">${warn ? '!' : '✓'}</span>${esc(h)}</li>${i < all.length - 1 ? '<li class="sep" aria-hidden="true">›</li>' : ''}`);
      if (!fast && !closed(id)) await wait(220);
    }
    if (box.dataset.id !== id) return;
    renderResult(box, it, a, onChange);
  }

  const srcBlock = src => {
    // 긴 원문은 접어 두고 '더보기'로 펼친다 (기준: 8줄 또는 400자 넘음)
    const long = src.split('\n').length > 8 || src.length > 400;
    return `<div class="src ${long ? 'clip' : ''}">${esc(src)}</div>${long ? '<button class="more-btn" aria-expanded="false">더보기 ▾</button>' : ''}`;
  };
  const actCard = x => {
    const noWho = x.missing.some(m => m.startsWith('담당')), outside = x.missing.includes('담당자(팀원 명단에 없음)');
    return `<li class="act"><b>${esc(x.text)}</b><div class="tags"><span class="tag ${noWho ? 'miss' : ''}">👤 ${esc(x.assignee)}${outside ? ' · 명단에 없음' : ''}</span><span class="tag ${x.due ? '' : 'miss'}">📅 ${x.due ? E.fmt(x.due) : '기한 ' + E.UNKNOWN}</span></div>${x.evidence ? `<p class="ev" title="${esc(x.evidence)}">“${esc(x.evidence)}”</p>` : ''}</li>`;
  };

  function renderResult(box, it, a, onChange) {
    const st = closed(it.id);
    const rc = st && st.to ? {to: st.to, cc: st.cc || []} : defaultRcpt(it);
    // 받는 사람·본문은 실제로 보내기 전까지 고칠 수 있다(승인 뒤에도)
    const lock = st && st.sentAt ? 'readonly' : '';
    const rcpt = a.draft ? `<div class="rcpt"><label><span>받는 사람</span><input class="to" ${lock} value="${esc(rc.to.join(', '))}" placeholder="name@company.com, 쉼표로 여러 명" aria-label="받는 사람"></label><label><span>참조</span><input class="cc" ${lock} value="${esc(rc.cc.join(', '))}" placeholder="(선택)" aria-label="참조"></label><p class="rcpt-err" role="alert" hidden></p></div>` : '';
    const aiDraft = !st && draftOf(it.id);
    const draft = a.draft ? `<textarea class="draft" ${lock} aria-label="초안">${esc(st ? st.note : aiDraft ? aiDraft.body : a.draft)}</textarea>` : '';
    let html = '';
    if (it.kind === '회의록') {
      const r = a.r, holes = r.actions.filter(x => x.missing.length).length;
      const by = r.by === 'ai' ? '<span class="badge b-ac">AI 추출 · Claude</span>' : '<span class="badge">규칙으로 추출</span>';
      const warn = it.aiError ? `<p class="warnline">AI를 쓰지 못해 규칙으로 읽었습니다: ${esc(it.aiError.replace(/\.$/, ''))}. 규칙은 '@이름'·'11/30까지' 같은 표현만 읽습니다.</p>` : '';
      const tabs = [['acts', `할 일 <b>${r.actions.length}</b>`], ['dec', `결정사항 <b>${r.decisions.length}</b>`], ['mail', '공유 메일 초안'], ['src', '원문']];
      const cur = box.dataset.tab && tabs.some(t => t[0] === box.dataset.tab) ? box.dataset.tab : 'acts';
      html += warn + `<div class="tabbar"><div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${k === cur}">${l}</button>`).join('')}</div>${by}</div>`
        + `<section class="panel" data-panel="acts" ${cur === 'acts' ? '' : 'hidden'}>${holes ? `<p class="hint">담당자나 기한을 알 수 없는 ${holes}건은 추측하지 않고 <span class="miss">${E.UNKNOWN}</span>으로 남겼습니다.</p>` : ''}<ul class="acts">${r.actions.map(actCard).join('') || '<li class="none">뽑은 할 일이 없습니다</li>'}</ul></section>`
        + `<section class="panel" data-panel="dec" ${cur === 'dec' ? '' : 'hidden'}><ul class="decs">${r.decisions.map(d => `<li>${esc(d)}</li>`).join('') || '<li class="none">결정사항이 없습니다</li>'}</ul></section>`
        + `<section class="panel" data-panel="mail" ${cur === 'mail' ? '' : 'hidden'}><p class="hint">위 할 일·결정사항으로 <b>정해진 양식에 맞춰 자동으로 채운 초안</b>입니다(AI가 쓴 글이 아님). 받는 사람과 내용을 고친 뒤 승인하세요.</p>${rcpt}${draft}</section>`
        + `<section class="panel" data-panel="src" ${cur === 'src' ? '' : 'hidden'}>${srcBlock(it.memo)}</section>`;
    } else {
      const why = [a.c.typeReason, ...a.c.reasons].filter(Boolean);
      if (why.length) html += `<p class="hint">판단 근거: ${why.map(esc).join(' · ')}</p>`;
      html += srcBlock(`보낸 사람: ${it.fromName} (${it.org})\n제목: ${it.subject}\n\n${it.body}`);
      if (draft) html += `<p class="sec">${aiDraft ? '회신 초안 · <b>AI 에이전트가 쓴 초안</b>' : '회신 초안 · 정해진 양식으로 자동 작성'} (고칠 수 있음)</p>${rcpt}${draft}`;
    }
    const label = a.draft ? (it.kind === '회의록' ? `승인: 할 일 ${a.r.actions.length}건 등록 + 메일 준비` : '승인: 회신 준비' + (a.c.task ? ' + 할 일 등록' : '')) : (a.c.type === '광고' ? '광고함으로 이동' : '읽음 처리');
    const addsTask = it.kind === '회의록' ? a.r.actions.length : a.c.task;
    html += `<div class="approvebar">${st
      ? `<p class="ok">✓ ${esc(st.msg)}</p>${st.sentAt ? `<p class="ok">✓ Gmail로 보냈습니다 (${new Date(st.sentAt).toLocaleTimeString('ko-KR', {hour: '2-digit', minute: '2-digit'})})</p>` : st.to ? `${g.Gmail && g.Gmail.configured ? '<button class="btn pri gsend">📨 Gmail로 보내기</button>' : ''}<a class="btn mailto ${g.Gmail && g.Gmail.configured ? '' : 'pri'}" href="${esc(mailtoHref(rc, mailParts(it, st.note)))}">✉ 메일 앱에서 보내기</a><button class="btn sm copyMail">메일 내용 복사</button><p class="rcpt-err gerr" role="alert" hidden></p>` : ''}${addsTask ? '<a class="btn sm" href="tasks.html">할 일 보드에서 보기 →</a>' : ''}${st.to ? (st.sentAt ? `<span class="d">받는 사람: ${esc(st.to.join(', '))}${st.cc && st.cc.length ? ' · 참조: ' + esc(st.cc.join(', ')) : ''}</span>` : `<span class="d">받는 사람·본문은 ${it.kind === '회의록' ? "'공유 메일 초안' 탭에서 " : '위에서 '}보내기 전까지 고칠 수 있습니다</span>`) : ''}`
      : `<button class="btn pri approve">${label}</button><span class="d">${a.draft ? '승인하면 할 일이 등록되고, 메일은 내 메일 앱에서 직접 확인하고 보냅니다' : '승인 전에는 아무것도 바뀌지 않습니다'}</span>`}</div>`;
    const out = box.querySelector('.out');
    out.innerHTML = html;
    out.querySelectorAll('[role=tab]').forEach(t => t.onclick = () => {
      box.dataset.tab = t.dataset.tab;
      out.querySelectorAll('[role=tab]').forEach(x => x.setAttribute('aria-selected', x === t));
      out.querySelectorAll('.panel').forEach(p => { p.hidden = p.dataset.panel !== t.dataset.tab; });
    });
    out.querySelectorAll('.more-btn').forEach(more => more.onclick = () => { const o = more.previousElementSibling.classList.toggle('clip') === false; more.textContent = o ? '접기 ▴' : '더보기 ▾'; more.setAttribute('aria-expanded', o); });
    const btn = out.querySelector('.approve');
    if (btn) btn.onclick = () => approveShown(box, it.id, onChange);
    // 보내기 버튼을 누르는 순간의 받는 사람·본문 칸 값을 검사하고 저장한다. real이면 예시 주소(.example)도 막는다
    const take = real => {
      const r = readRcpt(box, real); if (!r) return null;
      const ta = box.querySelector('textarea.draft');
      st.to = r.to; st.cc = r.cc; if (ta) st.note = ta.value; save();
      return r;
    };
    const mt = out.querySelector('.mailto');
    if (mt) mt.onclick = e => { const r = take(true); if (!r) return e.preventDefault(); mt.href = mailtoHref(r, mailParts(it, st.note)); };
    const gs = out.querySelector('.gsend');
    if (gs) gs.onclick = async () => {
      const err = out.querySelector('.gerr');
      if (!take(true)) return;
      const p = mailParts(it, st.note);
      if (!confirm(`Gmail로 실제로 보냅니다.\n\n받는 사람: ${st.to.join(', ')}${st.cc && st.cc.length ? '\n참조: ' + st.cc.join(', ') : ''}\n제목: ${p.subject}`)) return;
      gs.disabled = true; gs.textContent = '보내는 중…'; err.hidden = true;
      try {
        await g.Gmail.send({to: st.to, cc: st.cc || [], subject: p.subject, body: p.body, ...(it.live ? {inReplyTo: it.messageId, threadId: it.threadId} : {})});
        st.sentAt = Date.now(); save();
        renderResult(box, it, a, onChange);
      } catch (e) { err.textContent = '보내지 못했습니다: ' + e.message; err.hidden = false; gs.disabled = false; gs.textContent = '📨 Gmail로 보내기'; }
    };
    const cp = out.querySelector('.copyMail');
    if (cp) cp.onclick = () => { if (!take(false)) return; const p = mailParts(it, st.note); navigator.clipboard.writeText(`받는 사람: ${st.to.join(', ')}${st.cc && st.cc.length ? '\n참조: ' + st.cc.join(', ') : ''}\n제목: ${p.subject}\n\n${p.body}`).then(() => cp.textContent = '복사했습니다', () => cp.textContent = '복사 실패'); };
  }

  // 받는 사람 칸을 읽어 검사한다. 문제가 있으면 칸 아래에 알리고 그 칸으로 옮겨 null.
  // real이면 시연용 예시 주소(.example)도 막는다(실제로 보낼 때만, 승인·복사는 허용)
  function readRcpt(box, real) {
    const to = splitEmails(box.querySelector('input.to').value), cc = splitEmails(box.querySelector('input.cc').value);
    const bad = [...to, ...cc].filter(x => !EMAIL.test(x));
    const fake = real ? [...to, ...cc].filter(x => /\.example$/i.test(x)) : [];
    const err = !to.length ? '받는 사람을 한 명 이상 적어 주세요.'
      : bad.length ? `메일 주소 형식이 아닙니다: ${bad.join(', ')}`
      : fake.length ? `${fake.join(', ')}은(는) 시연용 예시 주소라 실제로 보낼 수 없습니다. 받는 사람 칸을 실제 메일 주소(예: 내 Gmail)로 바꾼 뒤 다시 눌러 주세요.` : '';
    const e = box.querySelector('.rcpt-err');
    if (!err) { e.hidden = true; return {to, cc}; }
    const tab = box.querySelector('[data-tab=mail]'); if (tab) tab.click();
    e.textContent = err; e.hidden = false;
    const inTo = x => to.includes(x);
    const field = box.querySelector(!to.length || bad.some(inTo) || fake.some(inTo) ? 'input.to' : 'input.cc');
    field.focus(); field.select();
    return null;
  }

  // 화면에 열린 항목일 때만 고친 초안을 가져와 승인
  function approveShown(box, id, onChange) {
    const shown = box.dataset.id === id;
    const ta = shown ? box.querySelector('textarea.draft') : null;
    let rcpt = null;
    if (shown && box.querySelector('.rcpt')) { rcpt = readRcpt(box, false); if (!rcpt) return; }
    approve(id, ta ? ta.value : null, rcpt);
    if (box.dataset.id === id) renderResult(box, byId(id), analyze(byId(id)), onChange);
    renderNav();
    if (onChange) onChange();
  }

  // ---- 내비게이션 · 푸터 ----
  const PAGES = [['index.html', '홈'], ['agent.html', 'AI 에이전트'], ['meeting.html', '회의록', 'meetings'], ['mail.html', '메일함', 'mails'], ['tasks.html', '할 일', 'late'], ['report.html', '주간보고']];
  const here = () => (location.pathname.split('/').pop() || 'index.html');
  function renderNav() {
    const n = counts(), el = $('nav'); if (!el) return;
    el.innerHTML = `<div class="wrap"><a class="brand" href="index.html"><span class="logo">AI</span>업무 자동화 에이전트</a><div class="menu">${PAGES.map(([href, name, k]) => {
      const c = k && n[k] ? `<span class="cnt ${k === 'late' ? 'red' : ''}" title="${k === 'late' ? '기한 지남' : '처리 대기'}">${n[k]}</span>` : '';
      return `<a href="${href}" ${here() === href ? 'aria-current="page"' : ''}>${name}${c}</a>`;
    }).join('')}</div></div>`;
  }
  function renderFoot() {
    const el = $('foot'); if (!el) return;
    el.innerHTML = `<div class="wrap"><span>시나리오 재생: <a href="meeting.html?play=1">1. 회의록 → 할 일</a> · <a href="mail.html?play=2">2. 긴급 메일 회신</a> · <a href="report.html?play=3">3. 한 주 업무 → 주간보고</a> · <a href="docs/PRD.md">PRD</a> · <a href="docs/wireframe.html">와이어프레임</a></span><span>가상 데이터 · 규칙 + AI(Claude) · <button class="reset" id="resetBtn">시연 초기화</button></span></div>`;
    $('resetBtn').onclick = () => { reset(); location.href = location.pathname; };
  }
  // ?play=N 은 항상 처음 상태에서 시작
  const play = new URLSearchParams(location.search).get('play');
  if (play) reset();
  document.addEventListener('DOMContentLoaded', () => { renderNav(); renderFoot(); });

  window.App = {E, TODAY, ME, TEAM, MEMBERS, MAX_MEMO, AI_URL, AGENT_URL, addTaskAI, setDraft, markDone, draftOf, get tasks() { return S.tasks; }, items, byId, meetings, mails, closed, analyze, approve, processAll, addMemo, setDone, deleteItem, deleteTask, counts, reset, esc, $, wait, prBadge, titleOf, showItem, renderNav, play};
})();
