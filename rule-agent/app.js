// 사내 규정 RAG 에이전트 화면: 내비·챗봇·규정·관리·성능 페이지. 검색·인용 검사는 rag.js, 규정은 rules.js.
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const wait = ms => new Promise(r => setTimeout(r, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms));
  const TODAY = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10); // 한국 날짜
  const ix = RuleRag.build(RuleData.RULES, TODAY);
  const PAGE = document.body.dataset.page;
  const MAX_QUESTION = 200; // 서버(api/answer.mjs)의 MAX_QUESTION과 같게 둔다

  // ---- AI 서버 주소: Vercel에서 열면 같은 서버의 api/answer, GitHub Pages에서 열면 VERCEL_URL의 API ----
  // Vercel 배포 주소가 정해지면 VERCEL_URL을 채운다. 예: 'https://rule-agent.vercel.app/'. 비어 있으면 발췌 모드로 답한다.
  const VERCEL_URL = '';
  const onPages = location.hostname.endsWith('github.io');
  const AI_URL = !location.protocol.startsWith('http') ? '' : onPages ? (VERCEL_URL && VERCEL_URL + 'api/answer') : 'api/answer';

  const I = {
    logo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="m9 9.5 2 2 4-4"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10v12M15 5.9 14 10h5.8a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.4 22H7V10l4-8a3 3 0 0 1 4 3.9z"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 14V2M9 18.1 10 14H4.2a2 2 0 0 1-2-2.3l1.4-8A2 2 0 0 1 5.6 2H17v12l-4 8a3 3 0 0 1-4-3.9z"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H2zM22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8z"/></svg>',
    calc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h8"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2-3 3M12 16h.01"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/></svg>',
    gh: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 .5a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 0-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.2.5-2.3 1.3-3.1-.2-.4-.6-1.6 0-3.2 0 0 1-.3 3.4 1.2a11.5 11.5 0 0 1 6 0C17.3 4.6 18.3 5 18.3 5c.6 1.6.2 2.8 0 3.2.9.8 1.3 1.9 1.3 3.2 0 4.6-2.8 5.6-5.5 5.9.5.4.9 1.1.9 2.2v3.3c0 .3.1.7.8.6A12 12 0 0 0 12 .5z"/></svg>',
  };

  // ---- 저장 (보는 사람 브라우저에만. 저장이 막혀도 페이지 안에서는 동작) ----
  const KEY = 'rule-agent-v2'; // v2: 에이전트 대화 형식
  const blank = () => ({ chat: [], log: [] });
  let S = blank();
  try { S = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY)) || {}); } catch { /* 저장소를 못 쓰면 빈 상태로 */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* 저장 실패는 화면 동작에 영향 없음 */ } };

  // 관리 페이지가 비어 보이지 않게 넣은 예시 기록(화면에 '예시'로 표시).
  const SAMPLE = [
    { q: '회사 주차 등록은 어떻게 해요?', kind: 'inquiry', dept: '경영지원팀(총무)', status: 'sent', title: '직원 주차 등록 방법 문의', at: '2026-11-27T09:12', cites: [], steps: 3 },
    { q: '사내 동호회 지원금 있나요?', kind: 'inquiry', dept: '인사팀', status: 'sent', title: '동호회 지원금 문의', at: '2026-11-26T13:40', cites: [], steps: 3 },
    { q: '노트북 고장 나면 어디로 가요?', kind: 'inquiry', dept: 'IT팀', status: 'canceled', title: '노트북 수리 절차 문의', at: '2026-11-25T10:05', cites: [], steps: 2 },
    { q: '출장 숙박비 한도 얼마예요?', kind: 'answer', found: true, at: '2026-11-27T08:51', cites: ['여비-제5조'], steps: 3, fb: { v: 'down', reason: '오래된 내용' } },
    { q: '반차는 몇 시까지예요?', kind: 'answer', found: true, at: '2026-11-26T17:20', cites: ['휴가-제4조'], steps: 3 },
    { q: '휴가 중 법카 사용 되나요?', kind: 'answer', found: true, at: '2026-11-25T15:33', cites: ['법인카드-제4조'], steps: 4 },
    { q: '대전 출장 2박이면 숙박비 총 얼마?', kind: 'answer', found: true, at: '2026-11-24T11:02', cites: ['여비-제5조'], steps: 5 },
  ].map(x => ({ ...x, sample: true }));
  const logAll = () => [...S.log, ...SAMPLE];

  const DEMO = window.RuleDemo;

  // ---- 공통: 내비·푸터 ----
  function chrome() {
    const missing = S.log.filter(l => l.kind === 'inquiry' && l.status === 'pending').length; // 승인 대기 중인 문의 초안
    const links = [['index.html', '챗봇', 'chat'], ['rules.html', '규정', 'rules'], ['admin.html', '관리', 'admin'], ['eval.html', '성능', 'eval']];
    $('#nav').innerHTML = `<header class="nav"><a class="brand" href="index.html"><span class="logo">${I.logo}</span><span>누리웍스 <span class="long">규정 에이전트</span></span></a>
      <nav aria-label="메뉴">${links.map(([h, t, p]) => `<a href="${h}"${p === PAGE ? ' aria-current="page"' : ''}>${t}${p === 'admin' && missing ? `<span class="badge" aria-label="승인 대기 문의 ${missing}건">${missing}</span>` : ''}</a>`).join('')}</nav>
      <a class="gh" href="https://github.com/JIHOSW/jiho-agent/tree/main/%EC%82%AC%EB%82%B4%20%EA%B7%9C%EC%A0%95%20RAG%20%EC%97%90%EC%9D%B4%EC%A0%84%ED%8A%B8" aria-label="GitHub 폴더">${I.gh}</a></header>`;
    $('#foot').innerHTML = `<footer class="foot"><span>예시 질문</span>${DEMO.map((d, i) => `<a href="index.html?play=${i + 1}">▶ ${i + 1}. ${esc(d.t)}</a>`).join('')}
      <span class="sp"></span><a href="docs/PRD.md">PRD</a><a href="docs/wireframe.html">와이어프레임</a><button class="linkbtn" id="reset">시연 초기화</button>
      <span>가상 회사 · 가상 규정입니다</span></footer>`;
    $('#reset').onclick = () => { if (confirm('대화와 관리 기록을 모두 지울까요?')) { S = blank(); save(); location.href = 'index.html'; } };
  }

  const clauseLabel = c => `${c.ruleName} ${c.no}(${c.title})`;
  function markQuote(text, quote) {
    const t = esc(text);
    for (const q of [quote, quote && quote.replace(/[.。]$/, '')]) {
      if (q && text.includes(q)) { const e = esc(q); return t.replace(e, `<mark>${e}</mark>`); }
    }
    return t;
  }

  // ================= 챗봇(에이전트) =================
  function chatPage() {
    const log = $('#log'), form = $('#composer'), ta = $('#q'), panel = $('#panel'), scrim = $('#scrim');
    const T = RuleTools.create(ix);
    let busy = false;
    const ev = window.EVAL_RESULT && window.EVAL_RESULT.summary;
    const MODE = { demo: '예시 시나리오 · 도구 실행·인용 검사는 실시간', AI: 'AI 에이전트', rule: 'AI 미연결 · 정해진 순서로 도구 실행' };

    function empty() {
      return `<div class="hero"><span class="pill">${I.spark} AI 에이전트 · 도구 6개 · 규정 8종</span>
        <h1>규정을 찾아 읽고, 계산하고,<br><span class="grad-text">없으면 부서에 물어봐요</span></h1>
        <p>출장비·휴가·법인카드를 물어보세요. 에이전트가 스스로 조항을 검색해 읽고, 필요하면 계산하거나 되묻고, 규정에 없으면 담당 부서 문의 초안을 만들어 승인을 받습니다.</p>
        <div class="rules3"><span class="pill mute">① 조항을 직접 찾아 읽고 답해요</span><span class="pill mute">② 읽은 조항만 인용(코드로 검사)</span><span class="pill mute">③ 보내는 일은 사람이 승인</span></div></div>
        <div class="examples">${DEMO.map((d, i) => `<button class="ex" data-play="${i + 1}"><span class="t">${I.play} 예시 ${i + 1} · ${esc(d.t)}</span><span class="q">${esc(d.q)}</span><span class="d">${esc(d.d)}</span></button>`).join('')}</div>
        ${ev ? `<div class="hero-stats"><span>평가 ${ev.total}문항(AI 미연결 순서)</span><span>검색 적중 <b>${ev.retrievalTopK}%</b></span><span>모르는 질문 거절 <b>${ev.refusal}</b></span><span>잘못된 확답 <b>${ev.wrongConfident}건</b></span><a href="eval.html">자세히 →</a></div>` : ''}`;
    }

    // ---- 작업 기록(trace) 한 줄 ----
    function stepHTML(s) {
      const c = s.id && ix.byId[s.id];
      switch (s.t) {
        case 'search': return `<li><span class="ic">${I.search}</span><span class="grow">규정 검색 <b>“${esc(s.query)}”</b><small>${s.ids.length ? s.ids.slice(0, 3).map(id => esc(ix.byId[id] ? ix.byId[id].ruleName + ' ' + ix.byId[id].no : id)).join(' · ') : '맞는 조항 없음'}</small></span><span class="n">${s.ids.length}건</span></li>`;
        case 'read': return c ? `<li><span class="ic">${I.book}</span><button class="grow link" data-id="${esc(s.id)}">조항 읽기 <b>${esc(clauseLabel(c))}</b>${c.prev ? '<small>개정된 조항 · 이전 내용도 함께 읽음</small>' : ''}</button></li>` : `<li class="bad"><span class="ic">${I.warn}</span><span class="grow">없는 조항 ${esc(s.id)}</span></li>`;
        case 'calc': return `<li><span class="ic">${I.calc}</span><span class="grow">계산 <b>${esc(s.label)}</b><small class="mono">${esc(s.expression)} = ${Number(s.value).toLocaleString('ko-KR')}</small></span></li>`;
        case 'check': return s.ok ? `<li class="ok"><span class="ic">${I.check}</span><span class="grow">인용 검사 통과<small>읽은 조항 · 원문 구절 일치</small></span></li>`
          : `<li class="bad"><span class="ic">${I.warn}</span><span class="grow">인용 검사 실패 → 고쳐 다시 작성<small>${esc(s.errors.join(' / '))}</small></span></li>`;
        case 'ask': return `<li><span class="ic">${I.chat}</span><span class="grow">질문이 모호해 직원에게 되묻기</span></li>`;
        case 'inquiry': return `<li><span class="ic">${I.mail}</span><span class="grow">규정에 없음 → <b>${esc(s.dept)}</b> 문의 초안 작성</span></li>`;
        case 'giveup': return `<li class="bad"><span class="ic">${I.mail}</span><span class="grow">답을 정하지 못해 문의 초안으로 넘김<small>${esc({ 'no-match': '맞는 조항 없음', 'cite-check-failed': '인용 검사 반복 실패', 'model-refused': '모델이 답하지 않음', 'step-limit': '단계 한도', 'max-tokens': '길이 한도' }[s.reason] || s.reason)}</small></span></li>`;
        default: return '';
      }
    }
    function traceHTML(it) {
      const steps = it.trace.map(stepHTML).join('') + (it.running ? `<li class="on"><span class="ic"><i class="dot"></i></span><span class="grow">${it.thinking ? esc(it.thinking) : '다음에 할 일을 정하는 중'}</span></li>` : '');
      return `<details class="trace" open><summary><span class="ic">${I.spark}</span>에이전트 작업 <b>${it.trace.length}단계</b>${it.mode ? `<span class="pill mute">${esc(MODE[it.mode])}</span>` : ''}</summary><ol>${steps}</ol></details>`;
    }

    function answerHTML(it, a) {
      const ids = [];
      for (const s of a.sentences) for (const c of s.cites) if (!ids.includes(c.id)) ids.push(c.id);
      const quoteOf = id => (a.sentences.flatMap(s => s.cites).find(c => c.id === id) || {}).quote;
      const change = (a.changes || []).map(ch => { const c = ix.byId[ch.id]; return `<div class="change">${I.warn}<span><b>${esc(c.ruleName)} ${esc(c.no)}</b>는 ${esc(ch.since)}부터 바뀐 기준입니다. 이전: ${esc(ch.before)}</span></div>`; }).join('');
      return `${change}<div class="text">${a.sentences.map((s, i) => `<p style="--d:${i * 0.3}s">${esc(s.text)}${[...new Set(s.cites.map(c => c.id))].map(id => `<button class="cite" data-id="${esc(id)}" data-quote="${esc(s.cites.find(c => c.id === id).quote)}" aria-label="근거 ${ids.indexOf(id) + 1}: ${esc(id)}">${ids.indexOf(id) + 1}</button>`).join('')}</p>`).join('')}</div>
        <div class="sources">${ids.map((id, n) => { const c = ix.byId[id]; return c ? `<button class="src" data-id="${esc(id)}" data-quote="${esc(quoteOf(id))}"><span class="n">${n + 1}</span><b>${esc(c.ruleName)} ${esc(c.no)}</b><span class="x">${esc(c.title)} · 시행 ${esc(c.start)}</span></button>` : ''; }).join('')}</div>`;
    }
    function inquiryHTML(it, r) {
      const st = it.inquiry || 'pending', locked = st !== 'pending';
      return `<div class="inq card"><div class="inq-h">${I.mail}<b>담당 부서 문의 초안</b><span class="pill ${st === 'sent' ? 'ok' : st === 'canceled' ? 'mute' : 'warn'}">${st === 'sent' ? '보냄(시연)' : st === 'canceled' ? '취소함' : '승인 필요'}</span></div>
        <p class="muted" style="margin:6px 0 10px;font-size:13.5px">규정 8종에서 답을 찾지 못해, 추측으로 답하지 않고 문의 초안을 만들었어요. 보내기 전에 확인해 주세요.</p>
        <div class="field"><span>받는 곳</span><b>${esc(r.dept)} · ${esc(r.contact)} (가상)</b></div>
        <label class="field"><span>제목</span><input data-f="title" value="${esc(it.edit ? it.edit.title : r.title)}" ${locked ? 'readonly' : ''}></label>
        <label class="field"><span>본문</span><textarea data-f="body" rows="5" ${locked ? 'readonly' : ''}>${esc(it.edit ? it.edit.body : r.body)}</textarea></label>
        ${locked ? (st === 'sent' ? '<p class="muted" style="font-size:13px;margin:8px 0 0">시연이라 실제로 보내지 않고 관리 페이지에 기록했어요.</p>' : '') : `<div class="inq-b"><button class="btn" data-inq="cancel">취소</button><button class="btn primary" data-inq="send">${I.check} 승인하고 보내기</button></div>`}</div>`;
    }

    function agentHTML(it) {
      const r = it.result;
      let body = '';
      if (r && r.kind === 'answer') body = answerHTML(it, r.answer);
      else if (r && r.kind === 'ask') body = `<div class="text"><p>${esc(r.question)}</p></div><div class="replies">${r.options.map(o => `<button data-reply="${esc(o)}"${it.replied ? ' disabled' : ''}>${esc(o)}</button>`).join('')}</div>`;
      else if (r && r.kind === 'inquiry') body = inquiryHTML(it, r);
      const fb = r && r.kind !== 'ask' ? `<span class="sp"></span><button class="fb" data-fb="up" aria-label="도움이 됐어요" aria-pressed="${!!(it.fb && it.fb.v === 'up')}">${I.up}</button><button class="fb" data-fb="down" aria-label="도움이 안 됐어요" aria-pressed="${!!(it.fb && it.fb.v === 'down')}">${I.down}</button>` : '';
      const reasons = it.fb && it.fb.v === 'down' ? `<div class="reasons" aria-label="이유">${['틀림', '오래된 내용', '질문과 다름'].map(x => `<button data-reason="${x}" aria-pressed="${it.fb.reason === x}">${x}</button>`).join('')}</div>` : '';
      const meta = r ? `<div class="meta">${r.kind === 'answer' ? `<span class="pill ok">${I.check} 인용 확인 통과</span>` : ''}${it.note ? `<span>${esc(it.note)}</span>` : ''}${fb}</div>${reasons}` : '';
      return traceHTML(it) + `<div class="result${it.fresh ? ' fresh' : ''}">${body}${meta}</div>`;
    }

    function render() {
      if (!S.chat.length) { log.innerHTML = empty(); return; }
      log.innerHTML = S.chat.map(m => m.role === 'user'
        ? `<div class="msg me"><div class="bubble-me">${esc(m.text)}</div></div>`
        : `<div class="msg" data-id="${m.id}"><span class="avatar" aria-hidden="true">${I.spark}</span><div class="ans">${agentHTML(m)}</div></div>`).join('');
      S.chat.forEach(m => { delete m.fresh; });
    }
    const scrollEnd = () => requestAnimationFrame(() => scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }));

    function showClause(id, quote, btn) {
      const c = ix.byId[id]; if (!c) return;
      document.querySelectorAll('.cite.on,.src.on').forEach(b => b.classList.remove('on'));
      if (btn) document.querySelectorAll(`[data-id="${CSS.escape(id)}"]`).forEach(b => b.closest('.msg') === btn.closest('.msg') && b.classList.add('on'));
      const inText = quote && c.text.replace(/\s+/g, '').includes(quote.replace(/\s+/g, '').replace(/[.。]$/, ''));
      panel.innerHTML = `<button class="sheet-close" aria-label="닫기"></button><span class="pill">${I.book} 근거 조항</span>
        <h3>${esc(c.ruleName)} ${esc(c.no)}(${esc(c.title)})</h3><div class="muted" style="font-size:13px">시행 ${esc(c.start)} · ${esc(c.dept)} ${esc(c.contact)}</div>
        <div class="clause">${markQuote(c.text, quote)}</div>
        ${quote ? `<div class="check"><span class="pill ${inText ? 'ok' : 'bad'}">${inText ? I.check + ' 인용 문구가 원문과 일치' : '인용 문구 불일치'}</span></div>` : ''}
        ${c.prev ? `<details><summary>이전 조항 보기 (${esc(c.prev.start)} ~ ${esc(c.prev.end)})</summary><div>${esc(c.prev.text)}</div></details>` : ''}
        <p><a class="btn" href="rules.html?id=${encodeURIComponent(id)}${quote ? '&mark=' + encodeURIComponent(quote) : ''}">규정 원문에서 보기 →</a></p>`;
      panel.classList.add('open'); scrim.classList.add('open');
      $('.sheet-close', panel).onclick = closeSheet;
    }
    function closeSheet() { panel.classList.remove('open'); scrim.classList.remove('open'); }
    scrim.onclick = closeSheet;
    addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
    function panelEmpty() { panel.innerHTML = `<div class="panel-empty">${I.book}<p>답변의 번호나 작업 기록의 '조항 읽기'를 누르면<br>근거 조항 원문이 여기에 뜹니다.</p></div>`; }

    // ---- 에이전트 실행: 예시 계획 재생 / AI 서버 / 정해진 순서 ----
    async function replay(it, steps) {
      const st = T.state();
      for (const [name, input] of steps) {
        it.thinking = { search_rules: '검색어를 정하는 중', read_clause: '읽을 조항을 고르는 중', calculate: '계산식을 세우는 중', final_answer: '답을 쓰는 중', ask_user: '질문을 다시 읽는 중', draft_inquiry: '문의 초안을 쓰는 중' }[name];
        render(); scrollEnd(); await wait(650);
        const r = T.exec(name, input, st);
        it.trace = st.trace.slice(); render();
        if (r.terminal) return { result: r.terminal, read: st.read };
      }
      return { result: T.giveUp(it.q, st, 'step-limit'), read: st.read };
    }
    async function animate(it, trace) {
      for (let i = 0; i < trace.length; i++) { it.trace = trace.slice(0, i + 1); render(); scrollEnd(); await wait(420); }
    }
    function context() {
      // 마지막으로 끝난(되묻기가 아닌) 답 이후의 대화만 이어서 보낸다
      const out = [];
      for (let i = S.chat.length - 1; i >= 0; i--) {
        const m = S.chat[i];
        if (m.role === 'agent' && (!m.result || m.result.kind !== 'ask')) break;
        out.unshift(m.role === 'user' ? { role: 'user', text: m.text } : { role: 'agent', text: m.result.question });
      }
      return out;
    }

    async function ask(text, demo) {
      text = text.trim();
      if (!text || busy) return;
      if (text.length > MAX_QUESTION) { alert(`질문은 ${MAX_QUESTION}자까지 받습니다.`); return; }
      busy = true; ta.value = ''; sync();
      const prev = S.chat[S.chat.length - 1];
      const followup = prev && prev.role === 'agent' && prev.result && prev.result.kind === 'ask' ? prev : null;
      if (followup) followup.replied = true;
      const ctx = followup ? context() : [];
      const rootQ = followup ? followup.q : text;
      S.chat.push({ role: 'user', text });
      const it = { role: 'agent', id: Date.now().toString(36), q: rootQ, trace: [], running: true, at: new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 16) };
      S.chat.push(it); render(); scrollEnd();

      // 어떤 방식으로 돌릴지: 예시 계획 → AI 서버 → 정해진 순서
      if (!demo && followup && followup.demo) {
        const d = DEMO[followup.demo.n - 1], next = d && d.turns[followup.demo.turn + 1];
        if (next && next.reply === text) demo = { n: followup.demo.n, turn: followup.demo.turn + 1 };
      }
      if (!demo && !followup) { const n = DEMO.findIndex(d => d.q === text); if (n >= 0) demo = { n: n + 1, turn: 0 }; }
      let out;
      if (demo) {
        it.mode = 'demo'; it.demo = demo;
        out = await replay(it, DEMO[demo.n - 1].turns[demo.turn].steps);
      } else if (AI_URL) {
        it.mode = 'AI'; it.thinking = 'AI 에이전트가 일하는 중'; render();
        try {
          const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 58_000);
          const res = await fetch(AI_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: text, context: ctx }), signal: ctl.signal });
          clearTimeout(timer);
          const body = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(body.error || `AI 서버 오류(${res.status})`);
          await animate(it, body.trace || []);
          out = { result: body, read: body.read || [] };
        } catch (e) {
          it.mode = 'rule'; it.note = (e && e.name === 'AbortError' ? 'AI 서버가 늦어' : 'AI 서버에 연결하지 못해') + ' 정해진 순서로 처리했어요';
          const o = T.offline(followup ? `${rootQ} ${text}` : text); await animate(it, o.trace); out = o;
        }
      } else {
        it.mode = 'rule';
        const o = T.offline(followup ? `${rootQ} ${text}` : text); await animate(it, o.trace); out = o;
      }
      let r = out.result;
      // 서버가 검사했더라도 화면에서 한 번 더: 에이전트가 읽은 조항만, 원문 그대로 인용했는지
      if (r.kind === 'answer' && !ix.checkCites(r.answer, out.read).ok) { const st = T.state(); st.trace = it.trace; r = T.giveUp(rootQ, st, 'cite-check-failed'); it.trace = st.trace.slice(); }
      if (r.kind === 'answer') r = { kind: 'answer', answer: { ...r.answer, changes: ix.changes(r.answer) } };
      Object.assign(it, { result: r, running: false, fresh: true }); delete it.thinking;
      if (r.kind !== 'ask') S.log.unshift({ id: it.id, q: rootQ, at: it.at, kind: r.kind, found: r.kind === 'answer', dept: r.kind === 'inquiry' ? r.dept : null, status: r.kind === 'inquiry' ? 'pending' : null,
        cites: r.kind === 'answer' ? [...new Set(r.answer.sentences.flatMap(s => s.cites.map(c => c.id)))] : [], steps: it.trace.length, mode: it.mode });
      save(); render(); chrome(); scrollEnd();
      busy = false; sync();
      const first = r.kind === 'answer' && r.answer.sentences[0].cites[0];
      if (first && matchMedia('(min-width: 1024px)').matches) showClause(first.id, first.quote, $(`.msg[data-id="${it.id}"] .cite`));
      // 예시 2: 되묻기 다음 차례가 있으면 직원 답을 대신 입력해 이어 간다
      if (demo && r.kind === 'ask') { const next = DEMO[demo.n - 1].turns[demo.turn + 1]; if (next && next.reply) { await wait(900); await typeIn(next.reply); ask(next.reply, { n: demo.n, turn: demo.turn + 1 }); } }
    }

    function sync() {
      ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px';
      $('#cnt').textContent = `${ta.value.length}/${MAX_QUESTION}`;
      $('#send').disabled = busy || !ta.value.trim();
    }
    async function typeIn(s) { for (let i = 1; i <= s.length; i++) { ta.value = s.slice(0, i); sync(); await wait(26); } await wait(200); }
    ta.maxLength = MAX_QUESTION;
    ta.addEventListener('input', sync);
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
    form.onsubmit = e => { e.preventDefault(); ask(ta.value); };
    $('#mode').textContent = AI_URL ? 'AI 에이전트 · 인용은 매번 코드로 검사 · 보내는 일은 사람이 승인' : 'AI 서버 미연결: 같은 도구를 정해진 순서로 실행해요 · 예시 3개는 에이전트 계획 재생';
    $('#newchat').onclick = () => { if (busy) return; S.chat = []; save(); render(); panelEmpty(); closeSheet(); };

    log.addEventListener('input', e => {
      const f = e.target.dataset.f; if (!f) return;
      const it = S.chat.find(x => x.id === (e.target.closest('.msg') || {}).dataset?.id); if (!it) return;
      it.edit = it.edit || { title: it.result.title, body: it.result.body }; it.edit[f] = e.target.value; save();
    });
    log.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.dataset.play) return play(+b.dataset.play);
      if (b.dataset.id) return showClause(b.dataset.id, b.dataset.quote, b);
      if (b.dataset.reply) return ask(b.dataset.reply);
      const it = S.chat.find(x => x.id === (b.closest('.msg') || {}).dataset?.id); if (!it) return;
      const entry = S.log.find(l => l.id === it.id);
      if (b.dataset.inq) {
        it.inquiry = b.dataset.inq === 'send' ? 'sent' : 'canceled';
        if (entry) Object.assign(entry, { status: it.inquiry, title: (it.edit || it.result).title });
      }
      if (b.dataset.fb) it.fb = it.fb && it.fb.v === b.dataset.fb ? null : { v: b.dataset.fb, reason: null };
      if (b.dataset.reason) it.fb.reason = b.dataset.reason;
      if (entry) entry.fb = it.fb;
      save(); render(); chrome();
    });

    async function play(n) {
      const d = DEMO[n - 1]; if (!d || busy) return;
      S.chat = []; render(); panelEmpty();
      await typeIn(d.q); ask(d.q, { n, turn: 0 });
    }

    // 새로고침 등으로 멈춘 채 저장된 항목은 버린다
    S.chat = S.chat.filter(m => m.role === 'user' || !m.running);
    render(); panelEmpty(); sync();
    const p = +new URLSearchParams(location.search).get('play');
    if (p) { history.replaceState(null, '', 'index.html'); play(p); }
  }

  // ================= 규정 =================
  function rulesPage() {
    const params = new URLSearchParams(location.search);
    const target = params.get('id'), mark = params.get('mark') || '';
    let rule = (target && ix.byId[target] && ix.byId[target].rule) || RuleData.RULES[0].id;
    const side = $('#side'), doc = $('#doc');
    const lastRevised = r => ix.all.filter(c => c.rule === r.id).map(c => c.start).sort().pop();
    function draw() {
      side.innerHTML = `<label class="sr" for="find">조항 검색</label><input id="find" type="search" placeholder="조항 검색 (예: 숙박비)">
        <div id="results" class="results"></div>
        ${RuleData.RULES.map(r => `<a href="?id=${encodeURIComponent(ix.clauses.find(c => c.rule === r.id).id)}" data-rule="${r.id}" aria-current="${r.id === rule}">${esc(r.name)}<small>개정 ${esc(lastRevised(r))}</small></a>`).join('')}`;
      const r = RuleData.RULES.find(x => x.id === rule);
      doc.innerHTML = `<span class="pill">${esc(r.dept)} · ${esc(r.contact)} (가상)</span><h1>${esc(r.name)}</h1><p class="muted">현행 조항 기준(${TODAY}). 개정된 조항은 이전 내용을 접어 두었습니다.</p>
        ${ix.clauses.filter(c => c.rule === rule).map(c => `<article class="art${c.id === target ? ' hit' : ''}" id="${esc(c.id)}"><h3>${esc(c.no)}(${esc(c.title)}) <span class="pill mute">시행 ${esc(c.start)}</span>${c.prev ? '<span class="pill warn">개정</span>' : ''}<button class="copy" data-copy="${esc(c.id)}">주소 복사</button></h3>
          <div class="body">${c.id === target ? markQuote(c.text, mark) : esc(c.text)}</div>
          ${c.prev ? `<details class="muted" style="margin-top:8px;font-size:13.5px"><summary>이전 조항 (${esc(c.prev.start)} ~ ${esc(c.prev.end)})</summary><div class="body">${esc(c.prev.text)}</div></details>` : ''}</article>`).join('')}`;
      $('#find').oninput = e => {
        const hits = e.target.value.trim() ? ix.search(e.target.value, 5) : [];
        $('#results').innerHTML = hits.map(h => `<a href="?id=${encodeURIComponent(h.clause.id)}">${esc(clauseLabel(h.clause))}</a>`).join('');
      };
    }
    draw();
    doc.addEventListener('click', e => {
      const b = e.target.closest('[data-copy]'); if (!b) return;
      const url = location.href.split('?')[0] + '?id=' + encodeURIComponent(b.dataset.copy);
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => { b.textContent = '복사됨'; }, () => prompt('주소를 복사하세요', url));
    });
    if (target) requestAnimationFrame(() => { const el = document.getElementById(target); if (el) el.scrollIntoView({ block: 'start' }); });
  }

  // ================= 관리 =================
  function adminPage() {
    const all = logAll(), inq = all.filter(l => l.kind === 'inquiry'), downs = all.filter(l => l.fb && l.fb.v === 'down');
    const answered = all.filter(l => l.kind === 'answer').length, rate = all.length ? Math.round(100 * answered / all.length) : 0;
    const avgSteps = all.length ? (all.reduce((n, l) => n + (l.steps || 0), 0) / all.length).toFixed(1) : 0;
    const sent = inq.filter(l => l.status === 'sent').length, pending = inq.filter(l => l.status === 'pending').length;
    const count = {}; for (const l of all) for (const id of l.cites || []) count[id] = (count[id] || 0) + 1;
    const top = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 6), max = top.length ? top[0][1] : 1;
    const when = s => s.slice(5, 16).replace('T', ' ');
    const tag = l => l.sample ? '<span class="pill mute">예시</span>' : '';
    const status = l => `<span class="pill ${l.status === 'sent' ? 'ok' : l.status === 'canceled' ? 'mute' : 'warn'}">${l.status === 'sent' ? '보냄' : l.status === 'canceled' ? '취소' : '승인 대기'}</span>`;
    $('#admin').innerHTML = `<div class="head"><div><h1>관리</h1><p>에이전트가 규정에서 답을 찾지 못해 넘긴 문의와 나쁜 평가가 규정 보완 거리가 됩니다. '예시' 표시는 시연용 기록입니다.</p></div></div>
      <div class="bento">
        <div class="card stat"><div class="k">처리한 질문</div><div class="v">${all.length}</div><div class="s">내 기록 ${S.log.length} · 예시 ${SAMPLE.length}</div></div>
        <div class="card stat"><div class="k">조항으로 바로 답함</div><div class="v">${rate}%</div><div class="s">나머지는 문의 초안으로</div></div>
        <div class="card stat"><div class="k">평균 작업 단계</div><div class="v">${avgSteps}</div><div class="s">검색·읽기·계산·검사</div></div>
        <div class="card stat hl"><div class="k">담당 부서 문의</div><div class="v">${inq.length}</div><div class="s">보냄 ${sent} · 승인 대기 ${pending}</div></div></div>
      <div class="two">
        <section class="card box"><h2>에이전트가 넘긴 문의</h2><div class="items">${inq.map((l, i) => `<div class="item"><div class="grow">${esc(l.q)} ${tag(l)}<small>${when(l.at)} · ${esc(l.dept || '-')} · ${esc(l.title || '')}</small></div>${status(l)}<button class="btn" data-req="${i}">보완 요청 복사</button></div>`).join('') || '<p class="muted">아직 없습니다.</p>'}</div></section>
        <section class="card box"><h2>도움이 안 된 답변</h2><div class="items">${downs.map(l => `<div class="item"><div class="grow">${esc(l.q)} ${tag(l)}<small>사유: ${esc(l.fb.reason || '선택 안 함')} · 인용 ${esc((l.cites || []).join(', ') || '-')}</small></div></div>`).join('') || '<p class="muted">아직 없습니다. 답변의 👎를 누르면 여기에 모입니다.</p>'}</div></section></div>
      <section class="card box" style="margin-top:12px"><h2>많이 인용된 조항</h2><div class="bars">${top.map(([id, n]) => { const c = ix.byId[id]; return `<div class="bar"><a href="rules.html?id=${encodeURIComponent(id)}">${esc(c ? c.ruleName + ' ' + c.no : id)}</a><i style="width:${Math.max(6, 100 * n / max)}%"></i><span>${n}</span></div>`; }).join('') || '<p class="muted">아직 없습니다.</p>'}</div></section>`;
    $('#admin').addEventListener('click', e => {
      const b = e.target.closest('[data-req]'); if (!b) return;
      const l = inq[+b.dataset.req];
      const text = `[규정 보완 요청]\n질문: ${l.q}\n받은 때: ${when(l.at)}\n담당: ${l.dept || '-'}\n내용: 규정 에이전트가 이 질문에 답할 조항을 찾지 못해 문의로 넘겼습니다. 규정에 넣거나 안내 문서를 만들어 주세요.`;
      (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => { b.textContent = '복사됨'; }, () => prompt('복사하세요', text));
    });
  }

  // ================= 성능 =================
  function evalPage() {
    const R = window.EVAL_RESULT, el = $('#eval');
    if (!R) { el.innerHTML = '<p>평가 결과 파일(eval/result.js)이 없습니다. <code>npm run eval</code>을 실행하세요.</p>'; return; }
    const s = R.summary;
    const cls = { 정답: 'ok', '거절 정답': 'ok', '놓침(거절)': 'warn', '잘못된 확답': 'bad' };
    let filter = '전체';
    const kinds = ['전체', '정답', '거절 정답', '놓침(거절)', '잘못된 확답'];
    function draw() {
      const rows = R.rows.filter(r => filter === '전체' || r.result === filter);
      el.innerHTML = `<div class="head"><div><h1>성능</h1><p>직접 만든 질문 ${s.total}개(규정에 답 있음 ${s.answerable} · 없음 ${s.unanswerable}, 개정 전후가 갈리는 질문 포함)로 측정했습니다. 측정일 ${esc(s.measuredAt)} · ${esc(s.mode)} 모드</p></div></div>
        <div class="bento">
          <div class="card stat"><div class="k">검색 적중률</div><div class="v">${s.retrievalTopK}%</div><div class="s">정답 조항이 상위 ${s.topK}개 안에</div></div>
          <div class="card stat"><div class="k">정답률</div><div class="v">${s.correct}%</div><div class="s">답 있는 ${s.answerable}문항 · 개정 ${esc(s.revisionCorrect)}</div></div>
          <div class="card stat"><div class="k">모르는 질문 거절</div><div class="v">${esc(s.refusal)}</div><div class="s">규정에 없는 질문</div></div>
          <div class="card stat hl"><div class="k">잘못된 확답</div><div class="v">${s.wrongConfident}건</div><div class="s">틀린 조항으로 답하거나 없는 답을 지어냄</div></div></div>
        <div class="note"><b>읽는 법</b> — 가장 중요한 숫자는 <b>잘못된 확답</b>입니다. '놓침'은 답이 있는데 담당 부서로 넘긴 경우로, 불편하지만 틀린 정보를 주지는 않습니다.
          ${s.mode === '발췌' ? `지금 숫자는 <b>AI 없이</b> 같은 도구를 정해진 순서(검색 → 조항 읽기 → 원문 발췌 답, 없으면 문의 초안)로 실행한 결과입니다(겹침 기준 ${s.minCoverage}). 낱말이 겹치는 정도만 보므로 일부러 보수적으로 문의로 넘깁니다. <b>AI 에이전트 모드는 아직 측정하지 않았습니다</b>. API 키를 넣고 <code>npm run eval:ai</code>로 같은 질문을 측정합니다.` : ''}</div>
        <div class="tabs" role="group" aria-label="결과 거르기">${kinds.map(k => `<button data-k="${k}" aria-pressed="${k === filter}">${k} ${k === '전체' ? R.rows.length : R.rows.filter(r => r.result === k).length}</button>`).join('')}</div>
        <div class="card scroll"><table class="table"><thead><tr><th>질문</th><th>기대 조항</th><th>검색 상위 3</th><th>결과</th></tr></thead><tbody>
          ${rows.map(r => `<tr><td>${esc(r.q)}${r.revision ? ' <span class="pill warn">개정</span>' : ''}${r.answer ? `<details><summary>답변 보기</summary>${esc(r.answer)}<br><small class="muted">인용: ${esc(r.cited.join(', '))}</small></details>` : ''}</td>
            <td class="mono">${esc(r.expect.join(', ') || '(규정에 없음)')}</td><td class="mono">${esc(r.retrieved.join(', ') || '-')}</td><td><span class="pill ${cls[r.result]}">${esc(r.result)}</span></td></tr>`).join('')}</tbody></table></div>`;
      el.querySelectorAll('[data-k]').forEach(b => { b.onclick = () => { filter = b.dataset.k; draw(); }; });
    }
    draw();
  }

  chrome();
  ({ chat: chatPage, rules: rulesPage, admin: adminPage, eval: evalPage })[PAGE]();
})();
