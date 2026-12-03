// 화면: 와이어프레임(Manyfast) 5페이지 — 대시보드, 받은 문의함, 문의 상세, 예약·사후관리, 광고 문구 검사.
(function () {
  'use strict';
  const D = ClinicData, E = ClinicEngine, A = ClinicAgent;
  let storage = null;
  try { storage = window.localStorage; } catch (e) { /* 막힌 브라우저에서도 동작 */ }
  const Store = ClinicStore.createStore(D, E, storage);
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const pending = {}; // 문의 id → 승인 대기 {req, resolve, draft}
  const running = {};
  const TOOL_KO = {read_inquiry: '문의 읽기', classify_inquiry: '자동 분류', search_faq: 'FAQ 검색', request_reply_approval: '답변 승인 요청', find_slots: '빈 시간 찾기', request_booking_approval: '예약 승인 요청'};
  // n8n/ 폴더의 워크플로 정의. 실행 기록은 n8n에 있으므로 여기서는 지어내지 않는다.
  // 실제 도입 구성(계획). 시연은 가상 데이터만 쓰고, 아래 연결은 하지 않았다
  const REAL = [
    ['문의 접수', 'data.js의 가상 문의 8건', '카카오 채널·인스타 DM·홈페이지 문의를 n8n 웹훅으로 모음(채널별 연동은 n8n 노드나 각 API)'],
    ['분류·긴급 알림', '화면 안에서 분류', 'n8n이 연락처를 가린 뒤 Claude로 분류, 긴급이면 상담실 메신저로 즉시 알림'],
    ['문의 저장', '브라우저 localStorage', '병원 CRM이나 구글 시트·DB에 저장하고 이 화면은 그 데이터를 읽음'],
    ['상담 예약', '가상 예약표', '병원 예약 시스템(또는 구글 캘린더)의 빈 시간을 읽고, 승인하면 예약을 실제로 등록'],
    ['답변·리마인드 발송', '발송 예정 목록만 표시', '승인한 답변은 들어온 채널로, 리마인드·사후관리는 카카오 알림톡 API로 발송(병원 비즈니스 채널 필요)'],
    ['FAQ', 'data.js의 FAQ 9개', '원장·실장이 검수한 병원 FAQ와 안내 문구로 교체'],
  ];
  const FLOWS = [
    {name: '문의 접수 → 에이전트 처리', trigger: '웹훅(카카오·인스타·홈페이지 문의)', file: 'n8n/inquiry-intake.json'},
    {name: '리마인드·사후관리 발송', trigger: '매시 정각 스케줄', file: 'n8n/scheduled-messages.json'},
  ];
  const AD_SAMPLE = '강남 최고의 코성형! 다른 병원보다 붓기 적고 부작용 없는 수술, 생생한 후기 확인하고 12월 한정 30% 할인 받으세요.';

  // ── 모드 ──
  const modeSel = $('#mode');
  if (!A.url) { modeSel.querySelector('[value=claude]').disabled = true; }
  const modeNote = () => { $('#modeNote').textContent = modeSel.value === 'demo' ? '실제 Claude 대신 정해진 규칙으로 도구를 고르는 대역입니다. 승인·검사·예약 로직은 실제와 같습니다.' : 'api/agent 서버 함수로 Claude를 부릅니다.'; };
  modeSel.onchange = modeNote; modeNote();
  $('#reset').onclick = () => { if (confirm('처리 기록·예약을 모두 지울까요?')) { Store.reset(); render(); } };

  // ── 공통 조각 ──
  const chip = (t, cls = '') => `<span class="chip ${cls}">${esc(t)}</span>`;
  const statusChip = s => chip(s, {'답변 완료': 'ok', '직접 답변 필요': 'warn', '반려됨': 'mute', '처리 중': 'info', '새 문의': 'new'}[s]);
  const urgChip = c => c ? chip(c.urgency, c.urgency === '긴급' ? 'bad' : 'mute') : '';
  const table = (head, rows, empty) => rows.length
    ? `<table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`
    : `<p class="empty">${empty}</p>`;
  const pendingCount = () => Object.keys(pending).length;

  // ── 대시보드 ──
  function dash() {
    const qs = D.INQUIRIES, urgent = qs.filter(q => Store.cls(q.id)?.urgency === '긴급' && Store.status(q.id) !== '답변 완료');
    const human = qs.filter(q => Store.status(q.id) === '직접 답변 필요'), fresh = qs.filter(q => Store.status(q.id) === '새 문의');
    const queue = Store.queue();
    const prio = [
      ...urgent.map(q => [`긴급 문의 · ${q.name}`, '수술 후 이상 증상 — 즉시 확인', `#q/${q.id}`, '문의 보기']),
      ...Object.values(pending).map(p => [`승인 대기 · ${Store.inquiry(p.req.inquiry_id).name}`, p.req.kind === 'reply' ? '답변 초안이 승인을 기다립니다' : `상담 예약 ${p.req.slot} 확정 대기`, `#q/${p.req.inquiry_id}`, '승인하기']),
      ...human.map(q => [`직접 답변 필요 · ${q.name}`, '에이전트가 넘긴 문의', `#q/${q.id}`, '문의 보기']),
      ...(fresh.length ? [[`새 문의 ${fresh.length}건`, '아직 에이전트에게 맡기지 않았습니다', '#inbox', '문의함']] : []),
    ];
    return `<h1>자동화 현황 대시보드</h1>
    <div class="stats">
      <div><span>시연 기준일 문의</span><b>${qs.length}건</b><small>${D.TODAY}</small></div>
      <div><span>승인 대기</span><b>${pendingCount()}건</b><small>직원 확인 필요</small></div>
      <div><span>확정 상담 예약</span><b>${Store.S.bookings.length}건</b><small>에이전트가 잡은 예약</small></div>
      <div><span>발송 예정 메시지</span><b>${queue.length}건</b><small>리마인드·사후관리</small></div>
    </div>
    <div class="grid2">
      <section class="card"><h2>우선 처리 항목</h2>${prio.length ? prio.map(([t, d, href, b]) => `<div class="prio"><div><b>${esc(t)}</b><small>${esc(d)}</small></div><a class="btn sm" href="${href}">${b}</a></div>`).join('') : '<p class="empty">처리할 항목이 없습니다.</p>'}</section>
      <section class="card"><h2>발송 예정 메시지</h2>${table(['대상', '유형', '발송 시각'], queue.slice(0, 5).map(m => `<tr><td>${esc(m.to)}</td><td>${esc(m.type)}</td><td>${esc(m.at)}</td></tr>`), '예정된 메시지가 없습니다.')}<a class="more" href="#schedule">전체 일정 보기 →</a></section>
      <section class="card"><h2>n8n 워크플로</h2>${FLOWS.map(f => `<div class="prio"><div><b>${esc(f.name)}</b><small>${esc(f.trigger)} · <code>${esc(f.file)}</code></small></div>${chip('정의 포함', 'info')}</div>`).join('')}<p class="note">실행 기록은 n8n 화면에서 확인합니다. 이 화면은 실행 상태를 지어내지 않습니다.</p></section>
      <section class="card"><h2>최근 문의</h2>${table(['접수', '이름', '긴급도', '상태'], [...qs].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5).map(q => `<tr class="link" data-href="#q/${q.id}"><td>${esc(q.at.slice(5))}</td><td>${esc(q.name)}</td><td>${urgChip(Store.cls(q.id))}</td><td>${statusChip(Store.status(q.id))}</td></tr>`), '')}<a class="more" href="#inbox">받은 문의함 전체 보기 →</a></section>
    </div>
    <section class="card" id="real"><h2>실제 병원에 도입할 때 (계획, 이 시연에는 연결하지 않음)</h2>${table(['부분', '이 시연', '실제 도입 시'], REAL.map(r => `<tr><td><b>${esc(r[0])}</b></td><td class="small">${esc(r[1])}</td><td>${esc(r[2])}</td></tr>`), '')}
      <p class="note">환자 정보는 개인정보보호법상 민감정보라 시연에는 가상 데이터만 씁니다. 실제 도입 시 연락처는 n8n 접수 단계에서 가린 뒤 AI에 넘기고, 환자에게 나가는 답변·예약은 지금처럼 직원 승인을 거칩니다.</p></section>`;
  }

  // ── 받은 문의함 ──
  let filter = '전체';
  function inbox() {
    const F = {'전체': () => true, '긴급': q => Store.cls(q.id)?.urgency === '긴급', '새 문의': q => Store.status(q.id) === '새 문의', '직접 답변 필요': q => Store.status(q.id) === '직접 답변 필요', '답변 완료': q => Store.status(q.id) === '답변 완료'};
    const rows = D.INQUIRIES.filter(F[filter]).sort((a, b) => (Store.cls(b.id)?.urgency === '긴급') - (Store.cls(a.id)?.urgency === '긴급') || b.at.localeCompare(a.at));
    return `<h1>받은 문의함</h1>
    <div class="toolbar">${Object.keys(F).map(k => `<button class="chip btnchip ${k === filter ? 'on' : ''}" data-filter="${k}">${k}</button>`).join('')}</div>
    <section class="card">${table(['접수', '채널', '이름', '문의 내용', '시술', '긴급도', '상태'], rows.map(q => {
      const c = Store.cls(q.id);
      return `<tr class="link" data-href="#q/${q.id}"><td>${esc(q.at.slice(5))}</td><td>${esc(q.channel)}</td><td>${esc(q.name)}</td><td class="clip">${esc(q.body)}</td><td>${c ? chip(c.procedure) : '—'}</td><td>${urgChip(c) || '—'}</td><td>${statusChip(Store.status(q.id))}</td></tr>`;
    }), '이 조건의 문의가 없습니다.')}</section>`;
  }

  // ── 문의 상세 ──
  function detail(id) {
    const q = Store.inquiry(id), c = Store.cls(id), p = pending[id], r = Store.S.replies[id], st = Store.status(id);
    const booking = Store.S.bookings.find(b => b.inquiry === id);
    let mid = '';
    if (p && p.req.kind === 'reply') {
      const warn = E.checkReply(p.draft, {faqIds: p.req.faq_ids, readFaq: Store.readFaq(id), urgent: c?.urgency === '긴급'});
      mid += `<section class="card approve"><h2>답변 초안 승인</h2><p class="to">받는 사람: <b>${esc(q.name)}</b> (${esc(q.channel)})</p>
        <textarea id="draft" rows="8" aria-label="답변 초안">${esc(p.draft)}</textarea>
        <div class="warn" id="warn" ${warn.length ? '' : 'hidden'}>${warn.map(esc).join('<br>')}</div>
        <details><summary>인용한 FAQ ${p.req.faq_ids.length}개</summary>${p.req.faq_ids.map(fid => { const f = D.FAQ.find(x => x.id === fid); return f ? `<p class="faq"><b>${f.id} ${esc(f.title)}</b> ${esc(f.text)}</p>` : ''; }).join('')}</details>
        <div class="row"><button class="btn primary" data-approve="1">승인하고 보내기</button><button class="btn ghost" data-approve="0">반려</button></div></section>`;
    } else if (r) {
      mid += `<section class="card"><h2>답변 ${r.status === 'sent' ? '보냄' : '반려됨'}</h2><p class="sent">${esc(r.body)}</p></section>`;
    } else if (st === '직접 답변 필요') {
      mid += `<section class="card"><h2>직접 답변 필요</h2><p class="empty">에이전트의 초안이 금지 표현 검사를 두 번 넘지 못해 직원에게 넘겼습니다. 작업 기록에서 이유를 확인하세요.</p></section>`;
    } else {
      mid += `<section class="card"><h2>답변 초안</h2><p class="empty">${running[id] ? '에이전트가 FAQ를 찾아 초안을 쓰는 중입니다…' : '에이전트에게 맡기면 FAQ를 근거로 초안을 써서 승인을 요청합니다.'}</p></section>`;
    }
    if (p && p.req.kind === 'booking') {
      const opts = [...new Set([p.req.slot, ...E.freeSlots(Store.booked(), D.TODAY, {count: 5})])];
      mid += `<section class="card approve"><h2>상담 예약 승인</h2><p class="to">${esc(q.name)} · 원장 대면 상담 30분</p>
        <select id="slot" aria-label="예약 시간">${opts.map(s => `<option ${s === p.draft ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <p class="note">승인하면 예약이 확정되고 전날 18시에 리마인드가 예약됩니다.</p>
        <div class="row"><button class="btn primary" data-approve="1">예약 확정</button><button class="btn ghost" data-approve="0">예약 안 함</button></div></section>`;
    } else if (booking) {
      mid += `<section class="card"><h2>상담 예약 확정</h2><p><b>${booking.slot}</b> · 리마인드 ${esc(booking.reminder.at)}</p></section>`;
    } else if (c?.wants_booking) {
      mid += `<section class="card"><h2>예약 제안</h2><p class="empty">답변이 승인되면 에이전트가 빈 시간을 찾아 제안합니다.</p></section>`;
    }
    const log = Store.log(id);
    return `<div class="crumb"><a href="#inbox">받은 문의함</a> / ${esc(q.id)}</div>
    <div class="head"><h1>${esc(q.name)}님 문의</h1>${statusChip(st)}
      <button class="btn primary" id="runAgent" ${running[id] || st === '답변 완료' ? 'disabled' : ''}>${running[id] ? '에이전트 작업 중…' : st === '새 문의' ? '에이전트에게 맡기기' : '다시 맡기기'}</button></div>
    <div class="cols3">
      <div>
        <section class="card"><h2>문의 원문</h2><dl><dt>채널</dt><dd>${esc(q.channel)}</dd><dt>수신</dt><dd>${esc(q.at)}</dd></dl><p class="body">${esc(q.body)}</p></section>
        <section class="card"><h2>AI 자동 분류</h2>${c ? `<dl><dt>시술</dt><dd>${chip(c.procedure)}</dd><dt>긴급도</dt><dd>${urgChip(c)}</dd><dt>예약 의사</dt><dd>${chip(c.wants_booking ? '있음' : '없음', 'mute')}</dd><dt>근거</dt><dd class="small">${esc(c.reason)}</dd></dl>` : '<p class="empty">아직 분류하지 않았습니다.</p>'}</section>
      </div>
      <div>${mid}</div>
      <section class="card timeline"><h2>에이전트 작업 기록</h2>${log.length ? `<ol>${log.map(e => `<li class="${e.kind}${e.isError ? ' err' : ''}"><time>${esc(e.t)}</time>${e.kind === 'step' ? `<b>${esc(TOOL_KO[e.name] || e.name)}</b><code>${esc(e.name)}</code><small>${esc(e.summary || '')}</small>` : `<span>${esc(e.text)}</span>`}</li>`).join('')}</ol>` : '<p class="empty">아직 기록이 없습니다.</p>'}</section>
    </div>`;
  }

  // ── 예약·사후관리 ──
  function schedule() {
    const queue = Store.queue();
    return `<h1>예약·사후관리 일정</h1>
    <div class="stats"><div><span>확정 상담 예약</span><b>${Store.S.bookings.length}건</b></div><div><span>예약 리마인드</span><b>${queue.filter(m => m.type === '예약 리마인드').length}건</b></div><div><span>사후관리 안내</span><b>${queue.filter(m => m.type !== '예약 리마인드').length}건</b></div></div>
    <section class="card"><h2>에이전트가 잡은 상담 예약</h2>${table(['시간', '이름', '문의', ''], Store.S.bookings.map(b => `<tr><td>${b.slot}</td><td>${esc(b.name)}</td><td><a href="#q/${b.inquiry}">${b.inquiry}</a></td><td><button class="btn ghost sm" data-cancel="${b.slot}">취소</button></td></tr>`), '아직 확정한 예약이 없습니다.')}</section>
    <section class="card"><h2>발송 예정 메시지</h2><p class="note">병원이 미리 승인한 문구(템플릿)라 건별 승인 없이 n8n 스케줄 워크플로가 보냅니다. 예약을 취소하면 리마인드도 함께 취소됩니다.</p>${table(['발송 시각', '대상', '유형', '내용'], queue.map(m => `<tr><td>${esc(m.at)}</td><td>${esc(m.to)}</td><td>${chip(m.type, m.type === '예약 리마인드' ? 'info' : 'mute')}</td><td class="clip">${esc(m.text)}</td></tr>`), '예정된 메시지가 없습니다.')}</section>`;
  }

  // ── 광고 문구 검사 ──
  let adText = AD_SAMPLE, adHits = null;
  function ad() {
    let marked = '';
    if (adHits) { let i = 0; for (const h of adHits) { if (h.index < i) continue; marked += esc(adText.slice(i, h.index)) + `<mark class="${h.level === '금지' ? 'bad' : 'warn'}" title="${esc(h.label)}">${esc(h.text)}</mark>`; i = h.index + h.text.length; } marked += esc(adText.slice(i)); }
    return `<h1>광고 문구 검사</h1>
    <div class="grid2">
      <section class="card"><h2>문구 붙여넣기</h2><textarea id="adText" rows="9" aria-label="광고 문구">${esc(adText)}</textarea><div class="row"><button class="btn primary" id="adCheck">검사</button><button class="btn ghost" id="adSample">예시 문구</button></div></section>
      <section class="card"><h2>검사 결과</h2>${adHits == null ? '<p class="empty">문구를 넣고 검사를 누르세요.</p>' : adHits.length
        ? `<p class="marked">${marked}</p><ul class="hits">${adHits.map(h => `<li>${chip(h.level, h.level === '금지' ? 'bad' : 'warn')} <b>"${esc(h.text)}"</b> ${esc(h.label)}<small>${esc(h.basis)}</small></li>`).join('')}</ul>`
        : '<p class="okmsg">발견된 금지 표현이 없습니다.</p>'}
        <p class="note">규칙 목록에 있는 표현만 찾습니다. 법률 검토나 의료광고 사전심의를 대체하지 않으며, 근거 조문은 <a href="https://www.law.go.kr/법령/의료법" target="_blank" rel="noopener">국가법령정보센터</a>에서 확인하세요.</p></section>
    </div>`;
  }

  // ── 에이전트 실행 ──
  const now = () => new Date().toTimeString().slice(0, 5);
  const summary = (name, input, out, isError) => {
    if (isError) return out.error;
    if (name === 'classify_inquiry') return `${input.procedure} · ${input.urgency} · 예약 ${input.wants_booking ? '있음' : '없음'}`;
    if (name === 'search_faq') return Array.isArray(out) ? `"${String(input.query).slice(0, 20)}…" → ${out.map(f => f.id).join(', ')}` : '맞는 FAQ 없음';
    if (name === 'request_reply_approval') return out.approved ? (out.edited ? '직원이 고쳐서 승인' : '직원 승인 → 보냄') : '직원이 반려';
    if (name === 'find_slots') return out.slots.join(', ');
    if (name === 'request_booking_approval') return out.approved ? `${out.slot} 확정` : out.note;
    return '';
  };
  async function runAgent(id) {
    if (running[id]) return;
    running[id] = true; delete Store.S.fails[id]; render(); // 다시 맡기면 검사 실패 횟수는 새로 센다
    const log = Store.log(id);
    const ui = {
      say: text => { log.push({t: now(), kind: 'say', text}); Store.save(); render(); },
      error: text => { log.push({t: now(), kind: 'error', text, isError: true}); Store.save(); render(); },
      step: (name, input) => { const e = {t: now(), kind: 'step', name, summary: '진행 중…'}; log.push(e); render(); return {done: (out, isError) => { e.summary = summary(name, input, out, isError); e.isError = isError; Store.save(); render(); }}; },
      approval: req => new Promise(resolve => { pending[id] = {req, resolve, draft: req.kind === 'reply' ? req.body : req.slot}; render(); }),
    };
    const demo = modeSel.value === 'demo', use = {calls: 0, tokens: 0, model: ''};
    ui.usage = b => { use.calls++; use.tokens += (b.usage?.input_tokens || 0) + (b.usage?.output_tokens || 0); use.model = b.model || use.model; };
    ui.say(demo ? '두뇌: 시연 대역 — 정해진 규칙이 도구를 고릅니다(AI 호출 없음).' : '두뇌: Claude — 서버를 거쳐 실제 AI가 도구를 고르고 답변을 씁니다.');
    try { await A.run(id, `문의 ${id}를 처리해 주세요.`, {url: demo ? 'demo' : A.url, Store, ui, fetchImpl: demo ? ClinicDemo.fetch : null}); }
    finally {
      if (!demo && use.calls) ui.say(`Claude 호출 ${use.calls}번 · 토큰 ${use.tokens.toLocaleString()}개 · 모델 ${use.model}`);
      running[id] = false; render();
    }
  }
  function decide(id, ok) {
    const p = pending[id]; if (!p) return;
    delete pending[id];
    const v = p.req.kind === 'reply' ? {body: p.draft} : {slot: p.draft};
    p.resolve(ok ? {approved: true, ...v} : {approved: false, note: prompt('반려 이유(에이전트에게 전달됩니다)', '') || ''});
  }

  // ── 라우팅·이벤트 ──
  function render() {
    const h = location.hash || '#dash', v = h.split('/')[0].slice(1);
    let html;
    try { html = v === 'q' ? detail(h.split('/')[1]) : ({dash, inbox, schedule, ad}[v] || dash)(); } catch (e) { html = `<p class="empty">${esc(e.message)}</p>`; }
    const banner = '<div class="demo-banner"><b>시연용 가상 데이터</b><span>가상 의원·가상 문의로 만든 시연입니다. 실제 병원에서는 채널 문의·예약 시스템·알림톡에 연결합니다.</span><a href="#real">실제 도입 구성 보기 →</a></div>';
    $('#view').innerHTML = banner + html;
    if (v === 'real') document.getElementById('real')?.scrollIntoView({block: 'start'});
    document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.v === (v === 'q' ? 'inbox' : v === 'real' ? 'dash' : v)));
    const n = pendingCount(); $('#navCount').textContent = n ? n : '';
  }
  window.addEventListener('hashchange', () => { render(); $('#view').focus(); });
  $('#view').addEventListener('click', e => {
    const t = e.target, id = (location.hash.match(/^#q\/(.+)/) || [])[1];
    const tr = t.closest('tr.link'); if (tr && !t.closest('a,button')) { location.hash = tr.dataset.href; return; }
    if (t.id === 'runAgent') runAgent(id);
    else if (t.dataset.approve) decide(id, t.dataset.approve === '1');
    else if (t.dataset.filter) { filter = t.dataset.filter; render(); }
    else if (t.dataset.cancel) { Store.cancel(t.dataset.cancel); render(); }
    else if (t.id === 'adCheck') { adText = $('#adText').value; adHits = E.checkAd(adText); render(); }
    else if (t.id === 'adSample') { adText = AD_SAMPLE; adHits = null; render(); }
  });
  $('#view').addEventListener('input', e => {
    const id = (location.hash.match(/^#q\/(.+)/) || [])[1], p = pending[id];
    if (e.target.id === 'draft' && p) {
      p.draft = e.target.value;
      const w = E.checkReply(p.draft, {faqIds: p.req.faq_ids, readFaq: Store.readFaq(id), urgent: Store.cls(id)?.urgency === '긴급'});
      const box = $('#warn'); box.hidden = !w.length; box.innerHTML = w.map(esc).join('<br>');
    }
    if (e.target.id === 'adText') adText = e.target.value;
  });
  $('#view').addEventListener('change', e => { const id = (location.hash.match(/^#q\/(.+)/) || [])[1]; if (e.target.id === 'slot' && pending[id]) pending[id].draft = e.target.value; });
  render();
})();
