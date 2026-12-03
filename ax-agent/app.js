// AX 도입 에이전트 화면. 계산은 전부 engine.js(Ax.pipeline)가 하고, 여기서는 컨설턴트의 결정(S.dec)을 모아 다시 계산해 그린다.
(function () {
  'use strict';
  const D = window.AxData, Ax = window.Ax;
  // AI 서버 주소: Vercel에 배포하면 주소를 채운다. 비어 있으면 4단계 대화는 규칙 기반(AI 미연결)으로 답한다.
  const VERCEL_URL = 'https://ax-agent-sooty.vercel.app';
  const AI_URL = location.hostname.endsWith('.vercel.app') ? '/api/agent' : VERCEL_URL ? VERCEL_URL.replace(/\/$/, '') + '/api/agent' : '';
  const STEPS = ['진단', '지식 문서', '시나리오·워크플로우', 'AI 상담 테스트', '세그먼트·메시지', '성과 리포트'];
  const TYPE_TONE = { 지식: 'blue', 조회: 'cobalt', 상담원: 'pink' };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const S = {
    route: 'start', loaded: false, ran: {}, approved: {}, busy: null, modal: null, replay: null,
    dec: { fixes: {}, resolved: {}, held: {}, added: [], edits: {}, seg: {}, msgs: {} },
    pend: {}, f: { q: '', cat: '', st: '검토 필요', kb: '전체', msg: '전체' }, tab3: 0, grp: '배송 문의', voice: false, reviewed: {}, scr: {},
    chat: [], testN: 0, seg: 'seg1', msgOk: {}, tab6: 0, wf: null,
  };
  let P = Ax.pipeline(S.dec), EV = [];
  const recompute = () => { P = Ax.pipeline(S.dec); };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const sleep = ms => new Promise(r => setTimeout(r, reduced ? Math.min(ms, 60) : ms));
  const chip = (text, tone = '') => `<span class="chip ${tone}">${esc(text)}</span>`;
  const btn = (label, a, v = '', cls = '', more = '') => `<button class="btn ${cls}" data-a="${a}" data-v="${esc(v)}" ${more}>${esc(label)}</button>`;
  // [근거 보기]: 제목과 내용을 등록해 두고 번호로 연다
  const ev = (title, html, label = '근거 보기') => `<button class="chip" data-a="ev" data-v="${EV.push({ title, html }) - 1}">${esc(label)}</button>`;
  const tile = (label, value, sub = '', evid = '') => `<div class="tile"><span>${esc(label)}</span><strong>${esc(value)}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}${evid}</div>`;
  const table = (heads, rows, empty = '해당하는 항목이 없습니다.') => `<div class="tw"><table><thead><tr>${heads.map(h => `<th${/건수|비중|시간|고객 수|경과|주문$/.test(h) ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.join('') : `<tr><td colspan="${heads.length}" class="muted">${esc(empty)}</td></tr>`}</tbody></table></div>`;
  const tr = (cells, attr = '') => `<tr ${attr}>${cells.map(c => typeof c === 'object' ? `<td class="num">${c.n}</td>` : `<td>${c}</td>`).join('')}</tr>`;
  const traceList = steps => `<ol class="trace">${steps.map(s => `<li${s.bad ? ' class="bad"' : ''}><span><code>${esc(s.tool)}</code> ${esc(s.text)}${s.pre ? `<pre>${esc(s.pre)}</pre>` : ''}</span></li>`).join('')}</ol>`;
  // 무엇이 실제 Claude 결과인지 그대로 적는다: 전부(build:ai) / 상담 테스트·대화 / 대화만 / 없음
  const aiLabel = () => P.mode === 'AI' ? (window.AxAI.labels ? 'AI 모드' : 'AI 연결(상담 테스트·대화)') : AI_URL ? 'AI 연결(대화)' : '규칙 기반(AI 미연결)';
  const modeChip = () => chip(`${S.replay ? '녹화본 모드' : '실시간 모드'} · ${aiLabel()}`, P.mode === 'AI' || AI_URL ? 'green' : '');

  // 4단계 대화의 작업 기록을 사람이 읽는 줄로 바꾼다
  const chatTrace = trace => trace.map(x => x.t === 'search' ? { tool: 'search_knowledge', text: `"${x.query}" → ${x.ids.length ? x.ids.join(', ') : '맞는 지식 없음'}` }
    : x.t === 'read' ? { tool: 'read_article', text: `${x.id} ${x.title || ''} 본문을 읽음` }
    : x.t === 'order' ? { tool: 'lookup_order', text: `가상 주문 API 웹훅 호출 → 응답 ${x.status}`, bad: x.status !== 200, pre: `${x.request.method} ${x.request.url} ${JSON.stringify(x.request.body)}\n${x.status} ${JSON.stringify(x.body)}` }
    : x.t === 'ask' ? { tool: 'ask_customer', text: '주문번호가 없어 고객에게 되물음' }
    : x.t === 'handoff' ? { tool: 'handoff', text: `상담원 연결: ${x.reason}` }
    : { tool: 'final_answer', text: x.ok ? '근거 검사 통과(인용 구절이 원문·주문 응답에 그대로 있음)' : `근거 검사 실패: ${x.errors.join(' / ')}`, bad: !x.ok });

  const stageTrace = n => [
    null,
    [{ tool: 'read_logs', text: `상담 로그 ${P.diag.total}건을 읽음` }, { tool: 'classify', text: `문의 유형 ${D.CATS.length}종으로 분류. 확신이 낮은 ${P.diag.logs.filter(l => l.review || S.dec.fixes[l.id]).length}건은 "검토 필요"로 표시` },
      { tool: 'assess', text: '유형마다 처리 방식을 판정: 지식으로 답변 / 주문 조회 필요 / 상담원 필요' }, { tool: 'calculate', text: P.diag.formula.rate }, { tool: 'calculate', text: P.diag.formula.hours }],
    P.kb.trace,
    [{ tool: 'read_knowledge', text: `승인된 지식 ${P.kb.active.length}개를 읽음` }, { tool: 'draft_scripts', text: `문의 유형 ${P.scripts.length}개의 채팅·전화 화법 작성. 근거 지식 ID가 승인된 지식에 있는지 검사: ${P.scripts.some(s => s.missing.length) ? '없는 ID 제외함' : '모두 있음'}` },
      { tool: 'design_workflow', text: `주문·배송 조회 워크플로우 ${P.workflow.length}단계 설계` }, { tool: 'draft_handoff_rules', text: `상담원 연결 규칙 ${P.handoff.length + 2}개 작성` }],
    null,
    [{ tool: 'join_orders_logs', text: `고객 ${D.CUSTOMERS.length}명의 주문 ${D.ORDERS.length}건과 1단계 분류 결과를 묶음` }, { tool: 'segment', text: P.seg.segs.map(s => `${s.name} ${s.list.length}명`).join(', ') + ` (중복 ${P.seg.overlap}명)` },
      { tool: 'draft_messages', text: `세그먼트별 메시지 초안 ${P.messages.length}개 작성` }, { tool: 'check_messages', text: `근거 지식·숫자·글자 수 검사: ${P.messages.every(m => !m.errors.length) ? '모두 통과' : '문제 있음'}` }],
    [{ tool: 'compare', text: `1단계 예상치와 4단계 실측치 비교: 자동화율 ${P.diag.autoRate}% → ${P.report.measured}%` }, { tool: 'write_insights', text: `CX 인사이트 ${P.report.insights.length}개, 개선 제안 ${P.report.todo.length}개 작성` },
      { tool: 'write_guide', text: '고객사 직원용 운영 가이드와 제품팀 전달 메모 작성' }],
  ][n];

  // ───────── 화면 조각
  function shell(n, body) {
    const max = Math.max(0, ...Object.keys(S.approved).map(Number)) + 1;
    return `<header class="top"><div class="in"><button class="brand" data-a="go" data-v="start"><i>AX</i>AX 도입 에이전트</button>${chip('지호몰 · 가상 고객사')}<span class="sp"></span>${modeChip()}</div></header>
<main class="wrap">${n == null ? '' : `<p class="notice">⚠ 이 화면의 모든 데이터는 시연용 가상 데이터입니다.</p>
<ol class="steps" aria-label="6단계 진행 표시">${STEPS.map((s, i) => `<li class="${i + 1 === n ? 'now' : ''} ${S.approved[i + 1] ? 'done' : ''}"><button data-a="go" data-v="${i + 1}" ${i + 1 > max && i + 1 !== n ? 'disabled' : ''} ${i + 1 === n ? 'aria-current="step"' : ''}><b>${i + 1}단계</b>${s}</button></li>`).join('')}</ol>`}
${body}
<footer>채널톡 공식 제품이 아닌 개인 포트폴리오입니다. 색·글꼴·모서리·움직임은 채널톡이 공개한 디자인 시스템 Bezier(Apache-2.0)의 토큰을 참고했습니다.<br>모든 회사·고객·주문·상담 데이터는 지어낸 가상 데이터입니다.</footer></main>`;
  }
  const running = n => S.busy && S.busy.n === n ? `<section class="run" aria-live="polite"><h2>에이전트 작업 중…</h2><div class="mt">${traceList(S.busy.steps.slice(0, S.busy.i))}</div></section>` : '';
  const notRun = (title, text, button) => `<section class="card empty"><h2 style="justify-content:center">${esc(title)}</h2><p class="mt">${esc(text)}</p><p class="mt">${button}</p></section>`;

  function vStart() {
    const six = [['진단', '상담 로그 분류·자동화율 예측'], ['지식 설계', '지식 문서 재구성·충돌 검사'], ['상담 설계', '화법·워크플로우·연결 규칙'], ['테스트', '30문항 자동 테스트·결과 분석'], ['CRM 제안', '고객 세그먼트·메시지 초안'], ['리포트', '성과 비교·운영 가이드·개선 메모']];
    const real = [
      ['준비', '준비된 가상 데이터(상담 150건·문서 20개·주문 50건)를 불러옵니다.', '고객사가 준 상담 로그(CSV)와 FAQ·정책 문서를 올립니다. 필요한 열은 문의 내용, 날짜, 처리 시간, 고객 ID입니다.'],
      ['1 진단', '쇼핑몰용 문의 유형 12개로 분류하고, 기준 정답과 비교해 정확도를 냅니다.', '유형을 고객사 업종에 맞게 다시 정합니다. 기준 정답이 없으므로 컨설턴트가 표본을 검수해 정확도를 확인합니다.'],
      ['2 지식', '문서 20개의 충돌 3건을 찾아 최근 문서를 권장합니다.', '어느 문서가 현행인지 고객사 담당자에게 확인받고, 승인된 지식만 상담에 씁니다.'],
      ['3 시나리오', '주문 조회는 같은 형식의 응답을 돌려주는 가상 API입니다.', '고객사 주문 시스템의 실제 API 주소와 인증을 워크플로우에 연결합니다.'],
      ['4 테스트', '지호몰용 30문항으로 성공·오답·놓침을 잽니다.', '고객사의 실제 문의에서 문항을 뽑고 기대 결과를 함께 정합니다. 오답이 0이 될 때까지 지식을 고치고 다시 돌립니다.'],
      ['5 CRM', '가상 고객 30명을 세그먼트로 나누고 메시지 초안을 씁니다.', '고객사 주문·회원 데이터로 나누고, 발송은 고객사 승인과 수신 동의 확인 뒤에 합니다.'],
      ['6 리포트', '실측은 테스트 30문항 기준입니다.', '운영을 시작한 뒤 실제 상담의 자동 처리 비율, 상담원 연결 사유, 오답 신고로 다시 잽니다.'],
    ];
    return shell(null, `<section class="hero"><span class="pill a">AX CONSULTANT PORTFOLIO</span><span class="pill b">가상 데이터 시연</span>
<h1>AX 도입 에이전트 시연</h1><p><b>지호몰 AI 상담 도입 전 과정</b><br>AX 컨설턴트가 가상 쇼핑몰 '지호몰'에 AI 상담을 도입하는 전 과정을 AI 에이전트가 수행하고, 단계마다 컨설턴트가 검토·승인하는 과정을 직접 체험합니다.</p>
<div class="row" style="justify-content:center">${btn('▶ 녹화본 보기 (약 2분)', 'replay', '', 'w lg')}${btn('직접 해 보기', 'go', 'data', 'g lg')}</div></section>
<p class="notice">⚠ 이 화면의 모든 데이터는 시연용 가상 데이터입니다. 본 시연은 채널톡과 무관한 개인 포트폴리오 프로젝트입니다.</p>
<section class="card"><h2>6단계 도입 프로세스</h2><div class="six">${six.map(([a, b], i) => `<div class="item"><b>${i + 1}단계</b><h3>${a}</h3><p class="q">${b}</p></div>`).join('')}</div></section>
<section class="card"><h2>시연 시작</h2><div class="grid g2">
<div class="item"><h3>데이터 준비부터 시작</h3><p class="q">가상 주문·상담 데이터를 불러온 뒤 1단계 진단으로 이어지는 전체 흐름을 순서대로 체험합니다.</p><p class="mt">${btn('데이터 준비 시작', 'go', 'data', 'pri')}</p></div>
<div class="item"><h3>1단계 진단으로 바로 이동</h3><p class="q">데이터 준비가 완료된 상태로 1단계 진단 대시보드에서 시연을 시작합니다.</p><p class="mt">${btn('1단계 진단 대시보드로', 'skip')}</p></div></div></section>
<section class="card"><h2>시연 대상 안내</h2><div class="grid g2">
<div class="item"><h3>AX 컨설턴트 (지원자)</h3><p class="q">고객사 데이터를 입력하고 에이전트 결과를 검토·수정·승인하는 주 사용자 역할입니다.</p></div>
<div class="item"><h3>채용 담당자 · AX팀 리더</h3><p class="q">설치 없이 브라우저에서 3분 안에 전 과정을 확인하고 AX 컨설팅 역량을 직접 검증합니다.</p></div></div></section>
<section class="card"><h2>실제 도입이라면 이렇게 씁니다 ${chip('시연과 다른 점', 'blue')}</h2>
<p class="q">이 화면은 가상 데이터로 과정을 보여 주는 시연입니다. 실제 고객사에 쓸 때는 단계마다 아래가 달라집니다.</p>
<div class="tw mt"><table><thead><tr><th>단계</th><th>이 시연에서는</th><th>실제 도입이라면</th></tr></thead><tbody>${real.map(([a, b, c]) => `<tr><td style="white-space:nowrap"><b>${a}</b></td><td>${b}</td><td>${c}</td></tr>`).join('')}</tbody></table></div>
<div class="grid g2 mt">
<div class="item warn"><h3>개인정보</h3><p class="q">실제 상담 로그에는 이름·연락처·주소가 들어 있습니다. 가림 처리와 고객사 동의를 먼저 받고, 공개 주소가 아닌 고객사 전용 환경에서 돌립니다.</p></div>
<div class="item"><h3>세팅은 컨설턴트가 직접</h3><p class="q">에이전트는 초안과 근거를 만들 뿐입니다. 승인한 지식·화법·워크플로우를 상담 도구에 넣고 켜는 일은 컨설턴트가 합니다.</p></div></div></section>`);
  }

  function vData() {
    const st = S.loaded ? '불러오기 완료' : '불러오기 전', n = v => S.loaded ? v : '—';
    const how = ev('가상 데이터를 만든 방법', `<p>실제 회사·고객 데이터가 아닙니다. 문의 유형별 문장 틀에 고정된 난수 씨앗으로 주문번호·날짜·처리시간을 넣어 만들었습니다. 그래서 언제 열어도 같은 데이터가 나옵니다.</p>${table(['문의 유형', '건수', '기준 처리 방식'], D.CATS.map(c => tr([c.id, { n: c.n + '건' }, chip(c.type, TYPE_TONE[c.type])])))}<p class="muted mt">상담 로그는 최근 90일치, 문서 20개 중 2개는 일부러 넣은 옛 문서(현행 정책과 충돌)입니다.</p>`);
    return shell(null, `<div class="head" style="margin-top:20px"><h1>데이터 준비</h1>${chip('이 화면의 모든 데이터는 시연용 가상 데이터입니다', 'orange')}</div>
<div class="tiles">${tile('상담 로그', n('150건'), st, how)}${tile('지식 문서', n('20개'), st, how)}${tile('주문 데이터', n('50건'), st, how)}</div>
${S.loaded ? `<div class="grid g2"><section class="card"><h2>상담 로그 샘플</h2>${table(['로그 ID', '문의 내용 요약', '채널', '처리시간'], D.LOGS.slice(0, 8).map(l => tr([l.id, esc(l.text), l.channel, { n: l.min + '분' }])))}</section>
<section class="card"><h2>주문 데이터 샘플</h2>${table(['주문번호', '고객 등급', '주문 상태', '주문일'], D.ORDERS.slice(0, 8).map(o => tr([o.id, D.CUSTOMERS.find(c => c.id === o.customer).grade, o.status, o.date])))}</section></div>
<section class="card"><h2>지식 문서 목록</h2>${table(['문서 ID', '제목', '유형', '최종 수정일'], D.DOCS.map(d => tr([d.id, esc(d.title), d.kind, d.updated])))}</section>`
      : `<section class="card empty"><p>고객사에서 받은 상담 로그, FAQ·정책 문서, 주문 데이터를 불러옵니다.</p></section>`}
<div class="foot-row">${btn('데이터 전체 불러오기', 'load', '', S.loaded ? '' : 'pri')}${btn('1단계 진단 시작하기', 'go', '1', 'pri', S.loaded ? '' : 'disabled')}</div>`);
  }

  function v1() {
    const d = P.diag;
    if (!S.ran[1]) return shell(1, `<div class="head"><h1>1단계 — 상담 데이터 진단</h1><span class="sp"></span>${btn('진단 시작', 'run', '1', 'pri')}</div>${running(1) || notRun('아직 진단 전입니다', '상담 로그 150건을 유형별로 나누고, 유형마다 AI로 해결할 수 있는지 판정합니다.', btn('진단 시작', 'run', '1', 'pri'))}`);
    const cats = D.CATS.map(c => c.id), pendN = Object.keys(S.pend).length;
    const list = d.logs.filter(l => (!S.f.cat || l.label === S.f.cat) && (!S.f.q || l.text.includes(S.f.q) || l.label.includes(S.f.q)) && (S.f.st === '전체' || (S.f.st === '검토 필요' ? l.review : S.f.st === '수정함' ? S.dec.fixes[l.id] : !l.review)));
    return shell(1, `<div class="head"><h1>1단계 — 상담 데이터 진단</h1><span class="sp"></span>${ev('에이전트 작업 기록', traceList(stageTrace(1)), '작업 기록 보기')}${btn('다시 진단', 'run', '1')}</div>
<div class="tiles">${tile('총 상담 건수', d.total + '건', '최근 90일', ev('총 상담 건수', '<p>데이터 준비 화면에서 불러온 상담 로그 전체 건수입니다. 채팅과 전화 상담을 합쳤습니다.</p>'))}
${tile('예상 자동화율', d.autoRate + '%', 'AI가 맡을 수 있는 비중', ev('예상 자동화율 계산 근거', `<p>${esc(d.formula.rate)}</p><p class="muted">출처: 1단계 처리 방식 판정 결과. 이 값은 "유형으로 보면 맡을 수 있다"는 예상치이고, 실제로 얼마나 푸는지는 4단계 테스트로 잽니다.</p>`))}
${tile('절감 예상 시간', `월 ${d.monthlyHours}시간`, '상담원 처리시간 기준', ev('절감 예상 시간 계산 근거', `<p>${esc(d.formula.hours)}</p><p class="muted">출처: 상담 로그에 기록된 건별 처리시간(가상 데이터). 표본이 150건이라 값이 작습니다. 실제 고객사는 월 상담량으로 다시 계산합니다.</p>`))}
${tile('검토 필요 항목', d.review.length + '건', '컨설턴트가 직접 지정', ev('검토 필요 기준', '<p>한 문장이 두 유형의 규칙에 함께 걸리거나, 어느 규칙에도 걸리지 않으면 에이전트가 확정하지 않고 "검토 필요"로 넘깁니다.</p>'))}</div>
<div class="grid g23"><section class="card"><h2>유형별 분류 비중</h2><div class="bars" role="img" aria-label="문의 유형별 비중 막대 차트">${d.rows.map(r => `<div class="bar"><span>${r.cat}</span><span><i class="${r.type}" style="width:${Math.max(2, r.share / d.rows[0].share * 100)}%"></i></span><b>${r.share}%</b></div>`).join('')}</div>
<div class="legend"><span><i style="background:var(--blue)"></i>지식으로 답변</span><span><i style="background:var(--cobalt)"></i>주문 조회 필요</span><span><i style="background:var(--pink)"></i>상담원 필요</span></div></section>
<section class="card"><h2>유형별 분류 결과</h2>${table(['문의 유형', '건수', '비중', '평균 처리시간', '처리 방식'], d.rows.map(r => tr([r.cat, { n: r.count + '건' }, { n: r.share + '%' }, { n: r.avgMin + '분' }, chip(r.type, TYPE_TONE[r.type])])))}</section></div>
<section class="card" id="review"><h2>분류 결과 상세 — 검토 필요 항목</h2>
<div class="row" style="margin-bottom:10px"><label class="sr" for="fq">유형·키워드 검색</label><input type="text" id="fq" data-in="q" value="${esc(S.f.q)}" placeholder="유형·키워드 검색" style="max-width:220px">
<label class="sr" for="fc">유형 필터</label><select id="fc" data-in="cat"><option value="">전체 유형</option>${cats.map(c => `<option ${S.f.cat === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
<label class="sr" for="fs">상태 필터</label><select id="fs" data-in="st">${['검토 필요', '수정함', '완료', '전체'].map(c => `<option ${S.f.st === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
<span class="sp"></span><span class="muted">${list.length}건</span>${btn(`수정 내역 저장${pendN ? ` (${pendN})` : ''}`, 'saveFix', '', pendN ? 'pri' : '', pendN ? '' : 'disabled')}</div>
${table(['로그 ID', '상담 요약', 'AI 분류 유형', '분류 근거', '수정 유형', '상태'], list.slice(0, 60).map(l => tr([l.id, esc(l.text), l.ai, `<span class="q">${esc(l.why)}</span>`,
      `<label class="sr" for="fx${l.id}">${l.id} 수정 유형</label><select id="fx${l.id}" data-fix="${l.id}"><option value="">유형 선택</option>${cats.map(c => `<option ${(S.pend[l.id] || S.dec.fixes[l.id]) === c ? 'selected' : ''}>${c}</option>`).join('')}</select>`,
      S.dec.fixes[l.id] ? chip('수정함', 'green') : l.review ? chip('검토 필요', 'orange') : chip('완료')])))}
${list.length > 60 ? `<p class="muted mt">처음 60건만 표시합니다. 검색이나 필터로 좁혀 보세요.</p>` : ''}</section>
<section class="card"><h2>AI 에이전트 분류 근거 요약 ${ev('에이전트 작업 기록', traceList(stageTrace(1)))}</h2>
<p>분류 기준: 고정 유형 목록 ${D.CATS.length}종(${cats.join('·')}) 사용</p>
<p>확신이 낮은 ${d.review.length}건 → "검토 필요" 표시, 컨설턴트 직접 지정 필요</p>
<p>기준 정답과 비교한 분류 정확도: 에이전트 ${d.accuracy}% → 컨설턴트 수정 뒤 ${d.accuracyFixed}% <span class="muted">(가상 데이터에는 유형별 기준 정답이 있어 채점할 수 있습니다)</span></p></section>
<div class="foot-row"><span class="muted">${d.review.length ? `검토 필요 ${d.review.length}건이 남아 있습니다. 그대로 승인하면 에이전트 분류를 따릅니다.` : '검토 필요 항목을 모두 확인했습니다.'}</span>${btn('승인하고 2단계로 이동', 'approve', '1', 'pri lg')}</div>`);
  }

  function v2() {
    const kb = P.kb, back = btn('1단계 진단으로', 'go', '1');
    if (!S.ran[2]) return shell(2, `<div class="head"><h1>2단계 지식 문서 변환·승인</h1><span class="sp"></span>${back}</div>${running(2) || notRun('아직 변환 전입니다', `원본 문서 ${D.DOCS.length}개를 상담용 지식 항목으로 재구성하고 충돌·누락을 검사합니다.`, btn('지식 변환 시작', 'modal', 'convert', 'pri'))}`);
    const src = id => D.DOCS.find(x => x.id === id);
    const cfCard = c => `<div class="item ${c.resolved ? '' : 'warn'}"><h3>${c.resolved ? chip('해결됨', 'green') : c.held ? chip('보류', '') : chip('충돌', 'orange')} ${esc(c.key)}</h3>
${c.options.map(o => `<blockquote><b>${o.doc} ${esc(o.title)}</b> (${o.kind || src(o.doc).kind}, ${o.updated} 수정): "${esc(o.quote)}" → <b>${esc(o.value)}</b>${c.resolved === o.doc ? ' ' + chip('최종 기준', 'green') : c.resolved ? ' ' + chip('지식에서 제외') : ''}</blockquote>`).join('')}
${c.held ? `<p class="q">보류 사유: ${esc(c.held)}</p>` : ''}<p class="row end mt">${btn(c.resolved ? '다시 정하기' : '해결 처리', 'modal', 'resolve:' + c.key)}</p></div>`;
    const gapCard = x => `<div class="item ${x.held ? '' : 'warn'}"><h3>${x.held ? chip('보류') : chip('누락', 'red')} ${esc(x.text)}</h3><p class="q">상담 로그 ${x.count}건에서 나왔지만 지식 문서에 답이 없습니다. 관련 로그: ${x.logs.slice(0, 4).join(', ')}${x.logs.length > 4 ? ` 외 ${x.logs.length - 4}건` : ''}</p>${x.held ? `<p class="q">보류 사유: ${esc(x.held)}</p>` : ''}<p class="row end mt">${btn('문서 추가', 'modal', 'add:' + x.text)}</p></div>`;
    const artCard = a => `<div class="item"><h3>${a.status === '충돌' ? chip('충돌', 'orange') : a.kind === '추가' ? chip('추가', 'green') : ''} ${a.id} ${esc(a.title)}</h3><p>${esc(a.body)}</p>
${a.questions.length ? `<p class="q mt">질문 예시: ${a.questions.map(q => `"${esc(q)}"`).join(' · ')}</p>` : ''}
<p class="row mt"><span class="q">참조: ${esc(a.source)}${src(a.source) ? ` ${esc(src(a.source).title)} (${a.updated} 수정)` : ''}</span><span class="sp"></span>${src(a.source) ? ev(`${a.id}의 원본 문서`, `<p><b>${a.source} ${esc(src(a.source).title)}</b> · ${src(a.source).kind} · ${src(a.source).updated} 수정</p><blockquote>${esc(src(a.source).body)}</blockquote><p class="muted">질문 예시는 이 지식과 가장 잘 맞는 실제 상담 문장입니다.</p>`) : ''}${btn('수정', 'modal', 'edit:' + a.id)}</p></div>`;
    const groups = ['전체', '배송', '교환·반품', '결제', '상품문의', '회원', '충돌·누락'];
    const arts = kb.active.filter(a => S.f.kb === '전체' || a.group === S.f.kb);
    const openCf = kb.conflicts.filter(c => !c.resolved).length;
    return shell(2, `<div class="head"><h1>2단계 지식 문서 변환·승인</h1><span class="sp"></span>${ev('에이전트 작업 기록', traceList(stageTrace(2)), '작업 기록 보기')}${back}</div>
<div class="tiles">${tile('원본 문서', D.DOCS.length + '건', '불러오기 완료')}${tile('변환 완료', kb.active.length + '개 항목', '상담에 쓰는 지식', ev('변환 완료 항목', `<p>원본 문서 ${D.DOCS.length}개 중 충돌 해결로 제외한 ${kb.articles.filter(a => a.status === '제외').length}개를 빼고, 컨설턴트가 추가한 ${S.dec.added.length}개를 더한 수입니다.</p>`))}
${tile('충돌 항목', kb.conflicts.length + '건', `미해결 ${openCf}건`, ev('충돌 검사 방법', '<p>문서마다 같은 항목(무료배송 기준, 반품 기한 등)의 값을 뽑아 서로 다르면 충돌로 표시합니다. 더 최근에 고친 문서를 권장안으로 내지만, 최종 기준은 컨설턴트가 고객사에 확인해 정합니다.</p>'))}
${tile('누락 항목', kb.gaps.length + '종', `상담 로그 ${kb.gaps.reduce((s, x) => s + x.count, 0)}건`, ev('누락 검사 방법', '<p>상담 로그의 문장을 승인된 지식과 대조해, 상담원 연결 대상도 주문 조회도 아닌데 맞는 지식이 없는 문의를 모읍니다.</p><p class="muted">규칙 기반 모드는 낱말이 겹치는 정도만 보므로, 표현이 많이 다른 문의는 지식이 있어도 누락으로 잡힐 수 있습니다.</p>'))}</div>
<div class="grid g13"><section class="card"><h2>원본 지식 문서</h2><p style="margin-bottom:10px">${btn('지식 다시 변환', 'modal', 'convert')}</p>
${kb.articles.filter(a => a.kind !== '추가').map(a => `<div class="item" style="padding:8px 12px"><h3 style="font-weight:400;margin:0">${a.status === '제외' ? chip('제외') : a.status === '충돌' ? chip('충돌', 'orange') : chip('변환 완료', 'green')} <span>${a.source} ${esc(a.title)}</span></h3></div>`).join('')}</section>
<section class="card"><h2>AI 재구성 지식 구조 ${chip(`충돌 ${kb.conflicts.length}건`, 'orange')}${chip(`누락 ${kb.gaps.length}종`, 'red')}</h2>
<div class="tabs" role="group" aria-label="지식 분류 필터">${groups.map(x => `<button class="chip ${S.f.kb === x ? 'on' : 'off'}" data-a="f" data-v="kb:${x}" aria-pressed="${S.f.kb === x}">${x}</button>`).join('')}</div>
${S.f.kb === '전체' || S.f.kb === '충돌·누락' ? kb.conflicts.map(cfCard).join('') : ''}${S.f.kb === '충돌·누락' ? kb.gaps.map(gapCard).join('') : ''}
${S.f.kb === '전체' ? `<div class="item"><h3>${chip('누락', 'red')} 지식에 답이 없는 문의 ${kb.gaps.length}종</h3><p class="q">${kb.gaps.slice(0, 3).map(x => `"${esc(x.text)}"`).join(', ')} 등</p><p class="row end mt">${btn('누락 항목 보기', 'f', 'kb:충돌·누락')}</p></div>` : ''}
${S.f.kb === '충돌·누락' ? '' : arts.map(artCard).join('')}</section></div>
<div class="foot-row"><span class="muted">미해결 ${kb.unresolved}건</span>${btn('미해결 항목 보기', 'modal', 'unresolved')}${btn('2단계 승인 후 3단계로', 'modal', 'approve2', 'pri lg')}</div>`);
  }

  function v3() {
    if (!S.ran[3]) return shell(3, `<div class="head"><h1>3단계 시나리오·워크플로우 설계</h1></div>${running(3) || notRun('아직 설계 전입니다', '승인된 지식으로 문의 유형별 화법과 주문 조회 워크플로우, 상담원 연결 규칙을 만듭니다.', btn('설계 시작', 'run', '3', 'pri'))}`);
    const g = P.scripts.find(s => s.id === S.grp), lines = k => (S.scr[g.id] && S.scr[g.id][k] || g[k]);
    const done = P.scripts.filter(s => S.reviewed[s.id]).length;
    const kbEv = ev(`근거 보기 — ${g.id} 화법`, g.kb.length ? g.kb.map(id => `<div class="item"><h3>${id} ${esc(P.kb.ix.byId[id].title)}</h3><p>${esc(P.kb.ix.byId[id].body)}</p></div>`).join('') : '<p>이 유형은 지식으로 답하지 않고 상담원에게 연결합니다.</p>');
    const tabs = ['채팅·전화 화법', '주문 조회 워크플로우', '상담원 연결 규칙'];
    const body = S.tab3 === 0 ? `<div class="grid g13"><section class="card"><h2>문의 유형 목록</h2>${P.scripts.map(s => `<button class="item ${s.id === g.id ? 'sel' : ''}" data-a="grp" data-v="${s.id}" aria-pressed="${s.id === g.id}"><h3 style="margin:0">${esc(s.id)}<span class="sp"></span>${S.reviewed[s.id] ? chip('완료', 'green') : s.id === g.id ? chip('검토 중', 'blue') : chip('미검토')}</h3><span class="q">${s.cats.join(' · ')}</span></button>`).join('')}</section>
<section class="card"><h2>${esc(g.id)} — 응대 화법</h2><div class="grid g2">
<div class="item"><h3>채팅 응대 스크립트</h3>${lines('chat').map(l => `<p>${esc(l)}</p>`).join('')}</div>
<div class="item"><h3>전화 응대 스크립트</h3>${lines('voice').map(l => `<p>${esc(l)}</p>`).join('')}<p class="q mt">전화는 숫자를 한글로 읽고, 한 번에 한 가지만 묻습니다.</p></div></div>
<p class="row mt"><span class="q">근거 지식: ${g.kb.length ? g.kb.join(', ') : '없음(상담원 연결)'}</span>${kbEv}<span class="sp"></span>${btn('수정', 'modal', 'script')}${btn(S.reviewed[g.id] ? '검토 완료됨' : '이 유형 검토 완료', 'review', g.id, 'pri', S.reviewed[g.id] ? 'disabled' : '')}</p></section></div>`
      : S.tab3 === 1 ? `<section class="card"><h2>주문·배송 조회 워크플로우</h2><p>고객이 주문·배송 상태를 문의하면 가상 주문 API를 호출해 답변합니다.</p>
<div class="flow mt" role="img" aria-label="주문번호 받기, API 호출, 응답 분기, 답변 또는 연결 순서도">${P.workflow.map(w => `<div class="item"><h3>${esc(w.title)}</h3><p class="q">${esc(w.text)}</p></div>`).join('')}</div>
<p class="row end mt">${ev('응답 대기 5초의 근거', '<p>채팅 고객이 답을 기다리다 이탈하지 않도록 정한 설계 기준입니다. 실제 값은 고객사 주문 시스템의 응답 속도를 재서 정합니다.</p>', '5초 기준 근거')}${btn('테스트 호출', 'modal', 'wf', 'pri')}</p></section>`
      : `<section class="card"><h2>상담원 연결 규칙</h2>${table(['연결 사유', '이런 표현이 나오면', '이유'], [...P.handoff.map(h => tr([`<b>${esc(h.reason)}</b>`, `<span class="q">${esc(h.re.source.replace(/\|/g, ', ').replace(/[\\?()]/g, ''))}</span>`, esc(h.why)])),
        tr(['<b>지식에 없는 문의</b>', '<span class="q">승인된 지식과 겹침이 기준보다 낮을 때</span>', '추측으로 답하지 않고 넘긴다']), tr(['<b>주문을 찾을 수 없음</b>', '<span class="q">주문 API가 404를 돌려줄 때</span>', '번호 오류인지 상담원이 확인한다'])])}
<p class="muted mt">연결할 때는 AI가 고객 문의를 한두 문장으로 정리해 상담원에게 넘깁니다.</p></section>`;
    return shell(3, `<div class="head"><h1>3단계 시나리오·워크플로우 설계</h1><span class="sp"></span>${ev('에이전트 작업 기록', traceList(stageTrace(3)), '작업 기록 보기')}</div>
<section class="card"><h2>AI 에이전트 작업 완료 ${chip('초안 생성됨', 'green')}</h2><p>${P.scripts.length}개 문의 유형에 대한 채팅·전화 응대 화법, 주문 조회 워크플로우, 상담원 연결 규칙 초안이 생성되었습니다.${P.mode === 'AI' ? '' : ' <span class="muted">(규칙 기반 모드에서는 기본 화법 틀을 씁니다)</span>'}</p></section>
<div class="tabs mt" role="tablist">${tabs.map((t, i) => `<button class="chip ${S.tab3 === i ? 'on' : 'off'}" role="tab" aria-selected="${S.tab3 === i}" data-a="tab3" data-v="${i}">${t}</button>`).join('')}</div>${body}
<div class="foot-row"><span class="muted">${P.scripts.length}개 유형 중 ${done}개 완료 · ${P.scripts.length - done}개 미검토</span>${btn('승인하고 4단계로 이동', 'approve', '3', 'pri lg')}</div>`);
  }

  const RES_TONE = { 성공: 'green', 오답: 'red', 놓침: 'orange' };
  function v4() {
    const t = P.test, rows = t.rows, n = S.testN, shown = rows.slice(0, n), c = r => shown.filter(x => x.result === r).length;
    const bubble = (m, i) => {
      if (m.who === 'user') return `<div class="msg user"><div class="b">${esc(m.text)}</div><div class="who">고객</div></div>`;
      if (m.pending) return `<div class="msg ai"><div class="b"><span class="dots" aria-label="에이전트 작업 중"><i></i><i></i><i></i></span> 에이전트 작업 중…</div><div class="who">AI 상담원</div></div>`;
      const r = m.out.result, text = r.kind === 'answer' ? r.sentences.map(s => esc(s.text)).join(' ') : r.kind === 'ask' ? esc(r.question) : `상담원에게 연결해 드릴게요. <span class="q">(사유: ${esc(r.reason)})</span>`;
      const cites = r.kind === 'answer' ? `<h3 class="mt">답변의 근거</h3>${r.sentences.map(s => `<div class="item"><p>${esc(s.text)}</p>${s.cites.map(x => `<blockquote><b>${esc(x.id)}</b>${P.kb.ix.byId[x.id] ? ' ' + esc(P.kb.ix.byId[x.id].title) : ' 주문 조회 응답'}: "${esc(x.quote)}"</blockquote>`).join('')}</div>`).join('')}` : r.kind === 'handoff' ? `<h3 class="mt">상담원에게 넘긴 요약</h3><blockquote>${esc(r.summary)}</blockquote>` : '';
      return `<div class="msg ai ${r.kind === 'handoff' ? 'hand' : ''}"><div class="b">${text}</div><div class="who">AI 상담원 · ${esc(m.mode)} ${ev('근거 보기 — 작업 기록', traceList(chatTrace(m.out.trace)) + cites)}</div></div>`;
    };
    const samples = ['반품은 며칠 안에 해야 하나요?', `${D.ORDERS[2].id} 배송 어디쯤 왔어요?`, '주문 취소하고 싶어요', '받은 옷에 구멍이 나 있어요'];
    return shell(4, `<div class="head"><h1>AI 상담원 대화 테스트</h1><span class="sp"></span>${btn('3단계로 돌아가기', 'go', '3')}</div>
<div class="tiles">${tile('총 테스트 문항', t.summary.total + '문항')}${tile('성공', n ? c('성공') + '건' : '—', '기대한 방식으로 처리')}${tile('오답', n ? c('오답') + '건' : '—', '틀린 근거·잘못된 확답')}${tile('놓침', n ? c('놓침') + '건' : '—', '답할 수 있었는데 연결')}${tile('성공률', n === rows.length ? t.summary.okRate + '%' : '—', n === rows.length ? `${t.summary.ok} ÷ ${t.summary.total}` : '일괄 실행 뒤 표시')}</div>
<div class="grid g2"><section class="card"><h2>AI 상담원 대화</h2>
<div class="chat" id="chat" aria-live="polite">${S.chat.length ? S.chat.map(bubble).join('') : `<p class="empty">승인된 지식 ${P.kb.active.length}개와 주문 조회 워크플로우로 답합니다.<br>아래 예시를 누르거나 직접 물어보세요.</p>`}</div>
<div class="row mt">${samples.map(q => `<button class="chip off" data-a="ask" data-v="${esc(q)}">${esc(q)}</button>`).join('')}</div>
<form class="send" data-form="ask"><label class="sr" for="q">질문 입력</label><input type="text" id="q" maxlength="200" placeholder="질문을 입력하세요" autocomplete="off">${btn('전송', '', '', 'pri', 'type="submit"')}</form>
<p class="muted mt">${AI_URL ? 'AI 서버에 연결해 답합니다. 연결이 안 되면 규칙 기반으로 답합니다.' : '지금은 AI 서버 없이 규칙 기반으로 답합니다(3단계에서 승인한 규칙 순서대로 같은 도구를 씁니다).'}</p></section>
<section class="card"><h2>30문항 일괄 테스트</h2><p class="row"><span>전체 30문항을 순서대로 자동 실행합니다.</span><span class="sp"></span>${btn(n ? '다시 실행' : '일괄 실행', 'batch', '', 'pri', n && n < rows.length ? 'disabled' : '')}</p>
<div class="mt" style="max-height:430px;overflow-y:auto">${table(['문항', '유형', '응답 상태', '성공 여부'], rows.map((r, i) => tr([esc(r.q), r.type, i < n ? chip('완료') : i === n && n ? chip('진행 중', 'blue') : chip('대기'), i < n ? chip(r.result, RES_TONE[r.result]) : '—'], i < n ? `class="click" tabindex="0" data-a="modal" data-v="row:${i}"` : '')))}</div>
<p class="row end mt">${btn('테스트 결과 상세 보기', 'modal', 'tests', '', n === rows.length ? '' : 'disabled')}</p></section></div>
<div class="foot-row"><span class="muted">${n === rows.length ? `해결률: 지식 ${t.summary.rate.지식}% · 조회 ${t.summary.rate.조회}% · 상담원 연결 ${t.summary.rate.상담원}%` : '일괄 테스트를 실행하면 6단계 리포트의 실측치가 됩니다.'}</span>${btn('5단계 세그먼트·메시지로 이동', 'approve', '4', 'pri lg')}</div>`);
  }

  function v5() {
    const sg = P.seg, run = btn(S.ran[5] ? '다시 분류' : '세그먼트 분류 실행', 'modal', 'segrun', S.ran[5] ? '' : 'pri');
    if (!S.ran[5]) return shell(5, `<div class="head"><h1>5단계 — 세그먼트·메시지</h1><span class="sp"></span>${run}</div>${running(5) || notRun('아직 분류 전입니다', `주문 데이터 ${D.ORDERS.length}건과 1단계 상담 분류 결과로 고객을 나누고 세그먼트별 메시지 초안을 만듭니다.`, run)}`);
    const gap = S.dec.seg.gap || 30, cur = sg.segs.find(s => s.id === S.seg);
    const rowsOf = s => s.id === 'seg1' ? [['고객 ID', '첫 구매일', '마지막 구매일', '경과일', '근거'], s.list.map(c => tr([c.id, c.first, c.last, { n: c.since + '일' }, '주문 1건']))]
      : s.id === 'seg2' ? [['고객 ID', '관련 상담 ID', '불만 유형', '분류 근거'], s.list.map(c => tr([c.id, c.logs.map(l => l.id).join(', '), [...new Set(c.logs.map(l => l.label))].join(', '), `<span class="q">${esc(c.logs[0].text)}</span>`]))]
      : s.id === 'seg3' ? [['고객 ID', '고객 등급', '누적 주문', '근거'], s.list.map(c => tr([c.id, c.grade, { n: c.orders + '건' }, '주문 데이터 등급']))]
      : [['고객 ID', '첫 구매일', '주문 건수', '비고'], s.list.map(c => tr([c.id, c.first || '—', { n: c.orders + '건' }, c.orders ? `등급 ${c.grade}` : '취소 외 주문 없음']))];
    const [heads, rows] = rowsOf(cur), msgs = P.messages.filter(m => S.f.msg === '전체' || m.seg === S.f.msg);
    const segName = id => sg.segs.find(s => s.id === id).name;
    return shell(5, `<div class="head"><h1>5단계 — 세그먼트·메시지</h1><span class="sp"></span>${ev('에이전트 작업 기록', traceList(stageTrace(5)), '작업 기록 보기')}${run}</div>
<div class="tiles">${tile('전체 고객', D.CUSTOMERS.length + '명', '주문 데이터 기준')}${tile('분류 완료 세그먼트', '3개', `중복 ${sg.overlap}명`, ev('중복 허용', '<p>한 고객이 여러 세그먼트에 들어갈 수 있습니다. 예: VIP이면서 배송 불만을 겪은 고객. 메시지가 겹치지 않게 발송 시점을 다르게 잡았습니다.</p>'))}
${sg.segs.slice(0, 3).map((s, i) => tile(i ? s.name : `미재구매(${gap}일)`, s.list.length + '명', '', ev(`${s.name} 분류 근거`, `<p>조건: ${esc(s.rule)}</p><p class="muted">조건에 맞는 고객을 코드로 셉니다. 고객 목록은 아래 표에서 볼 수 있습니다.</p>`))).join('')}</div>
<section class="card"><h2>세그먼트 분류 결과</h2><div class="grid g23"><div>${sg.segs.map(s => `<div class="item ${s.id === cur.id ? 'sel' : ''}"><h3>${esc(s.name)}<span class="sp"></span>${chip(s.list.length + '명', 'blue')}</h3><p class="q">조건: ${esc(s.rule)}</p>
<p class="row end mt">${s.id === 'seg4' ? '' : btn('조건 수정', 'modal', 'segedit:' + s.id)}${btn('상세 보기', 'seg', s.id)}</p></div>`).join('')}</div>
<div><h3 style="margin-bottom:8px">${esc(cur.name)} — 고객 목록 및 근거 데이터</h3><div style="max-height:420px;overflow-y:auto">${table(heads, rows, '조건에 맞는 고객이 없습니다.')}</div></div></div></section>
<section class="card"><h2>세그먼트별 메시지 초안</h2><div class="tabs" role="group" aria-label="세그먼트 필터">${[['전체', '전체'], ...sg.segs.slice(0, 3).map(s => [s.id, s.name])].map(([id, name]) => `<button class="chip ${S.f.msg === id ? 'on' : 'off'}" data-a="f" data-v="msg:${id}" aria-pressed="${S.f.msg === id}">${esc(name)}</button>`).join('')}</div>
${msgs.map(m => `<div class="item ${m.errors.length ? 'warn' : ''}"><h3>${esc(segName(m.seg))} — ${esc(m.title)}<span class="sp"></span>${S.msgOk[m.seg] ? chip('승인됨', 'green') : chip('초안 완료', 'blue')}</h3>
<p class="q">채널: ${m.channel} · 발송 시점: ${esc(m.when)} · 목표 지표: ${esc(m.kpi)}</p><blockquote>${m.subject ? `<b>${esc(m.subject)}</b><br>` : ''}${esc(m.body).replace(/\n/g, '<br>')}</blockquote>
<p class="row"><span class="q">근거 지식: ${m.cites.join(', ')}${m.channel === 'SMS' ? ` · ${m.body.length}자` : ''}</span>${m.errors.length ? chip('검사 실패: ' + m.errors[0], 'red') : chip('근거·숫자 검사 통과', 'green')}<span class="sp"></span>${btn('초안 보기·수정', 'modal', 'msg:' + m.seg)}${btn('승인', 'modal', 'msgok:' + m.seg, 'pri', m.errors.length || S.msgOk[m.seg] ? 'disabled' : '')}</p></div>`).join('')}</section>
<div class="foot-row"><span class="muted">메시지 ${P.messages.length}개 중 ${P.messages.filter(m => S.msgOk[m.seg]).length}개 승인</span>${btn('승인하고 6단계로 이동', 'approve', '5', 'pri lg')}</div>`);
  }

  function v6() {
    const r = P.report, d = P.diag, gen = btn(S.ran[6] ? '리포트 다시 생성' : '리포트 생성', 'modal', 'gen', S.ran[6] ? '' : 'pri');
    if (!S.ran[6]) return shell(6, `<div class="head"><h1>6단계 성과 리포트</h1><span class="sp"></span>${gen}</div>${running(6) || notRun('아직 리포트 생성 전입니다', '1단계 진단 예상치와 4단계 테스트 실측치를 비교해 리포트를 만듭니다.', gen)}`);
    const tabs = ['성과 리포트', '운영 가이드', '개선 요청 메모'];
    const body = S.tab6 === 0 ? `<div class="tiles">${tile('총 상담 건수', d.total + '건', '1단계 진단 기준')}${tile('예상 자동화율', d.autoRate + '%', '1단계 진단 예상치', ev('계산식', `<pre>${esc(r.rows[0].formula)}</pre>`))}${tile('실측 반영 자동화율', r.measured + '%', '4단계 테스트 실측치', ev('계산식', `<pre>${esc(r.rows[0].formula)}</pre>`))}${tile('오답률', P.test.summary.wrongRate + '%', '4단계 테스트 실측치', ev('계산식', `<pre>${esc(r.rows[2].formula)}</pre>`))}${tile('절감 시간(실측 반영)', `월 ${r.mHours}시간`, `예상 월 ${d.monthlyHours}시간`, ev('계산식', `<pre>${esc(r.rows[3].formula)}</pre>`))}</div>
<section class="card"><h2>예상 vs 실측 지표 비교</h2>${table(['지표명', '예상치(1단계)', '실측치(4단계)', '차이', '출처 단계', '계산식'], r.rows.map(x => tr([`<b>${x.name}</b>`, x.plan, x.real, x.diff, '<span class="q">1단계 진단 / 4단계 테스트</span>', ev(`${x.name} 계산식`, `<pre>${esc(x.formula)}</pre>`, '계산식 보기')])))}
<p class="muted mt">실측치는 테스트 30문항의 유형별 성공률을 상담 로그의 유형 비중에 곱한 값입니다. 실제 고객 상담이 아니라 테스트 문항 기준입니다.</p></section>
<div class="grid g2"><section class="card"><h2>CX 인사이트</h2>${r.insights.map(x => `<div class="item"><h3>${esc(x.title)}</h3><p>${esc(x.text)}</p><p class="row end mt">${ev('인사이트의 근거', `<p>${esc(x.basis)}</p>`)}</p></div>`).join('')}</section>
<section class="card"><h2>다음 개선 제안</h2>${r.todo.map(x => `<div class="item"><h3>${esc(x.title)}<span class="sp"></span>${chip('영향도 ' + x.level, x.level === '높음' ? 'red' : 'orange')}</h3><p>${esc(x.text)}</p></div>`).join('')}</section></div>`
      : S.tab6 === 1 ? `<section class="card"><h2>지호몰 상담팀 운영 가이드 ${chip('고객사 직원용 1장', 'blue')}</h2>${r.guide.map(x => `<div class="item"><h3>${esc(x.title)}</h3><ul style="margin:6px 0 0;padding-left:18px">${x.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('')}</section>`
      : `<section class="card"><h2>개선 요청 메모 ${chip('제품팀 전달용', 'pink')}</h2><p class="muted" style="margin-bottom:10px">현장에서 세팅하며 발견한 제품의 한계를 제품팀에 전하는 메모입니다.</p>${r.memo.map(x => `<div class="item"><h3>${esc(x.title)}</h3><p>${esc(x.text)}</p></div>`).join('')}</section>`;
    return shell(6, `<div class="head"><h1>6단계 성과 리포트</h1><span class="sp"></span>${ev('에이전트 작업 기록', traceList(stageTrace(6)), '작업 기록 보기')}${gen}</div>
<div class="tabs" role="tablist">${tabs.map((t, i) => `<button class="chip ${S.tab6 === i ? 'on' : 'off'}" role="tab" aria-selected="${S.tab6 === i}" data-a="tab6" data-v="${i}">${t}</button>`).join('')}</div>${body}
<div class="foot-row"><span>리포트 승인 상태</span>${S.approved[6] ? chip('승인 완료', 'green') : chip('승인 대기', 'orange')}${S.approved[6] ? btn('처음으로', 'go', 'start') : btn('리포트 승인', 'modal', 'approve6', 'pri lg')}</div>`);
  }

  // ───────── 모달
  const dlg = (title, body, foot, wide) => `<div class="scrim" data-a="close"><div class="dlg ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="dt"><h2 id="dt">${esc(title)}</h2>${body}<div class="foot-row">${foot}</div></div></div>`;
  const cancel = (label = '취소') => btn(label, 'close');
  function vModal() {
    const m = S.modal; if (!m) return '';
    const [k, ...rest] = String(m).split(':'), v = rest.join(':');
    if (k === 'ev') return dlg(EV[v].title, EV[v].html, cancel('닫기'));
    if (k === 'convert') return dlg('지식 변환 시작', `<p>AI 에이전트가 ${D.DOCS.length}개 원본 문서를 분석해 상담용 지식 항목으로 재구성합니다.</p><p>변환 완료 후 충돌·누락 검사가 자동으로 실행됩니다.</p>`, cancel() + btn('변환 시작', 'run', '2', 'pri'));
    if (k === 'resolve') { const c = P.kb.conflicts.find(x => x.key === v);
      return dlg('충돌 해결 처리', `<p><b>${esc(c.key)}</b></p><p>어느 문서의 규정을 최종 기준으로 사용할지 선택하세요.</p><label class="f" for="rs">최종 적용 규정 선택</label><select id="rs">${c.options.map(o => `<option value="${o.doc}" ${(c.resolved || c.recommended) === o.doc ? 'selected' : ''}>${o.doc} ${esc(o.title)} — ${esc(o.value)} (${o.updated} 수정)${o.doc === c.recommended ? ' · 권장' : ''}</option>`).join('')}</select>
<p class="muted mt">권장안은 더 최근에 고친 문서입니다. 선택하지 않은 문서는 지식에서 제외됩니다.</p><label class="f" for="rm">해결 메모</label><textarea id="rm" placeholder="예: 고객사 CS 팀장에게 현행 기준 확인"></textarea>`, cancel() + btn('해결 완료', 'resolve', v, 'pri')); }
    if (k === 'edit' || k === 'add') { const a = k === 'edit' ? P.kb.articles.find(x => x.id === v) : { title: v, body: '', source: '컨설턴트 추가' };
      return dlg(k === 'edit' ? '지식 항목 수정' : '지식 문서 추가', `<label class="f" for="et">항목 제목</label><input type="text" id="et" value="${esc(a.title)}"><label class="f" for="eb">스크립트 본문</label><textarea id="eb" placeholder="고객사에 확인한 내용을 문장으로 적습니다.">${esc(a.body)}</textarea><label class="f" for="es">참조 문서</label><input type="text" id="es" value="${esc(a.source)}" disabled>`, cancel() + btn('저장', k === 'edit' ? 'saveEdit' : 'saveAdd', v, 'pri')); }
    if (k === 'unresolved') return dlg('미해결 항목 목록', table(['유형', '항목명', '관련 문서', '상태'], [...P.kb.conflicts.filter(c => !c.resolved).map(c => tr([chip('충돌', 'orange'), esc(c.key), c.options.map(o => o.doc).join(', '), c.held ? '보류' : '미해결'])), ...P.kb.gaps.map(x => tr([chip('누락', 'red'), esc(x.text), `로그 ${x.count}건`, x.held ? '보류' : '미해결']))], '미해결 항목이 없습니다.'), cancel('닫기'), true);
    if (k === 'approve2') { const cf = P.kb.conflicts.filter(c => !c.resolved && !c.held).length, gp = P.kb.gaps.filter(x => !x.held).length;
      return dlg('2단계 승인 확인', cf + gp ? `<p>미해결 충돌 ${cf}건·누락 ${gp}종이 남아 있습니다. 보류 사유를 기록하면 승인할 수 있어요.</p><label class="f" for="hr">보류 사유</label><textarea id="hr" placeholder="예: 고객사 정책 확인 요청함, 회신 전까지 상담원 연결로 운영"></textarea>` : '<p>충돌과 누락을 모두 처리했습니다. 지식을 확정하고 3단계로 넘어갑니다.</p>', cancel() + btn('승인하고 3단계로', 'approve2', '', 'pri')); }
    if (k === 'script') { const g = P.scripts.find(s => s.id === S.grp), e = S.scr[g.id] || g;
      return dlg(`화법 수정 — ${g.id}`, `<label class="f" for="sc">채팅 응대 스크립트 (한 줄에 한 문장)</label><textarea id="sc" rows="5">${esc(e.chat.join('\n'))}</textarea><label class="f" for="sv">전화 응대 스크립트</label><textarea id="sv" rows="5">${esc(e.voice.join('\n'))}</textarea>`, cancel() + btn('저장', 'saveScript', '', 'pri')); }
    if (k === 'wf') { const w = S.wf;
      return dlg('워크플로우 테스트 호출', `<p>가상 주문 API를 호출해 응답을 확인합니다.</p><label class="f" for="wi">주문번호 입력 (예: ${D.ORDERS[2].id})</label><input type="text" id="wi" value="${esc(w ? w.id : D.ORDERS[2].id)}">
${w ? `<h3 class="mt">호출 결과</h3><pre>${esc(`${w.res.request.method} ${w.res.request.url}\n${JSON.stringify(w.res.request.body)}\n\n응답 코드: ${w.res.status}\n${JSON.stringify(w.res.body, null, 1)}`)}</pre><p class="mt">${w.res.status === 200 ? chip('성공 → 상태·배송 단계로 답변', 'green') : chip('실패 → 상담원 연결', 'pink')}</p>` : ''}`, cancel('닫기') + btn(w ? '다시 호출' : '호출', 'wfcall', '', 'pri')); }
    if (k === 'row' || k === 'tests') { const rows = k === 'row' ? [P.test.rows[v]] : P.test.rows;
      return dlg(k === 'row' ? '테스트 문항 상세' : '테스트 결과 상세', rows.map(r => `<div class="item"><h3>${chip(r.result, RES_TONE[r.result])} ${esc(r.q)}</h3><p class="q">기대: ${{ answer: '지식으로 답변', lookup: '주문 조회 뒤 답변', ask: '주문번호 되묻기', handoff: '상담원 연결' }[r.expect]}</p><p>${esc(r.answer)}</p>${k === 'row' ? `<div class="mt">${traceList(chatTrace(r.trace))}</div>` : r.cited.length ? `<p class="q">근거: ${r.cited.join(', ')}</p>` : ''}</div>`).join(''), cancel('닫기'), k === 'tests'); }
    if (k === 'segrun') return dlg('세그먼트 분류 실행', `<p>주문 데이터 ${D.ORDERS.length}건과 1단계 상담 분류 결과를 바탕으로 AI 에이전트가 세그먼트를 분류합니다.</p><p>분류 기준: 첫 구매 후 미재구매(${S.dec.seg.gap || 30}일) / 배송 불만 경험 / VIP (중복 허용)</p>`, cancel() + btn('분류 실행', 'run', '5', 'pri'));
    if (k === 'segedit') { const o = S.dec.seg, s = P.seg.segs.find(x => x.id === v);
      const sel = (label, opts, curv) => `<label class="f" for="se">${label}</label><select id="se">${opts.map(([val, t]) => `<option value="${val}" ${curv === val ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
      return dlg(`조건 수정 — ${s.name}`, v === 'seg1' ? sel('미재구매 기간 기준 (일)', [['30', '30일'], ['60', '60일'], ['90', '90일']], String(o.gap || 30))
        : v === 'seg2' ? sel('대상 상담 유형', [['배송지연', '배송지연'], ['배송지연,불만·클레임', '배송지연 + 불만·클레임']], (o.cats || ['배송지연']).join(','))
        : sel('판단 기준', [['VIP', '고객 등급 = VIP'], ['VIP,골드', '고객 등급 = VIP 또는 골드']], (o.grades || ['VIP']).join(',')), cancel() + btn('조건 저장', 'saveSeg', v, 'pri')); }
    if (k === 'msg') { const x = P.messages.find(y => y.seg === v);
      return dlg(`메시지 초안 — ${P.seg.segs.find(s => s.id === v).name}`, `<p>채널: ${x.channel}</p>${x.channel === 'SMS' ? '' : `<label class="f" for="ms">제목</label><input type="text" id="ms" value="${esc(x.subject)}">`}<label class="f" for="mb">본문${x.channel === 'SMS' ? ' (90자 이내)' : ''}</label><textarea id="mb" rows="5">${esc(x.body)}</textarea>
<p class="q mt">근거 지식: ${x.cites.map(id => `${id} ${esc((P.kb.ix.byId[id] || { title: '(승인된 지식에 없음)' }).title)}`).join(', ')}</p>${x.errors.length ? `<p class="mt">${x.errors.map(e => chip(e, 'red')).join(' ')}</p>` : ''}<p class="muted mt">저장하면 본문의 숫자(금액·비율·기간)가 근거 지식에 그대로 있는지 다시 검사합니다.</p>`, cancel() + btn('수정 저장', 'saveMsg', v, 'pri')); }
    if (k === 'msgok') return dlg('메시지 초안 승인', `<p>${esc(P.seg.segs.find(s => s.id === v).name)} 세그먼트의 메시지 초안을 승인하시겠습니까?</p>`, cancel() + btn('승인', 'msgok', v, 'pri'));
    if (k === 'gen') return dlg('성과 리포트 생성', '<p>1단계 진단 예상치와 4단계 테스트 실측치를 비교해 리포트를 생성합니다.</p><p>AI 에이전트가 CX 인사이트와 개선 제안을 함께 작성합니다.</p>', cancel() + btn('생성 시작', 'run', '6', 'pri'));
    if (k === 'approve6') return dlg('리포트 최종 승인', '<p>승인하면 성과 리포트가 확정되고 운영 가이드를 고객사에 전달할 수 있습니다.</p><p>승인 후에는 수치 수정이 불가합니다.</p>', cancel() + btn('승인 확정', 'approve', '6', 'pri'));
    return '';
  }

  // ───────── 그리기·동작
  const VIEWS = { start: vStart, data: vData, 1: v1, 2: v2, 3: v3, 4: v4, 5: v5, 6: v6 };
  let lastRoute = null;
  function render() {
    EV = [];
    const keep = document.activeElement && document.activeElement.id, y = scrollY;
    document.getElementById('app').innerHTML = VIEWS[S.route]();
    document.getElementById('modal').innerHTML = vModal();
    if (lastRoute !== S.route) { lastRoute = S.route; scrollTo(0, 0); } else scrollTo(0, y);
    const chat = document.getElementById('chat'); if (chat) chat.scrollTop = chat.scrollHeight;
    const dl = document.querySelector('.dlg');
    if (dl) { if (!dl.contains(document.activeElement)) (dl.querySelector('input:not([disabled]), select, textarea') || dl.querySelector('.btn.pri') || dl.querySelector('button')).focus(); }
    else if (keep && document.getElementById(keep)) { const el = document.getElementById(keep); el.focus(); if (el.setSelectionRange && el.type === 'text') el.setSelectionRange(el.value.length, el.value.length); }
  }
  const val = id => (document.getElementById(id) || {}).value || '';

  async function runStage(n) {
    S.modal = null; S.ran[n] = false; recompute();
    S.busy = { n, steps: stageTrace(n), i: 0 }; render();
    while (S.busy && S.busy.i < S.busy.steps.length) { await sleep(420); if (!S.busy) return; S.busy.i++; render(); }
    await sleep(350); S.busy = null; S.ran[n] = true; render();
  }
  async function ask(q) {
    q = String(q || '').trim().slice(0, 200); if (!q) return;
    const m = { who: 'ai', pending: true };
    const context = S.chat.filter(x => !x.pending).slice(-6).map(x => ({ role: x.who === 'user' ? 'user' : 'agent', text: x.who === 'user' ? x.text : x.out.result.kind === 'answer' ? x.out.result.sentences.map(s => s.text).join(' ') : x.out.result.question || '상담원 연결' }));
    S.chat.push({ who: 'user', text: q }, m); render();
    let out = null;
    if (AI_URL) try {
      const res = await fetch(AI_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q, context, resolved: S.dec.resolved }), signal: AbortSignal.timeout(45000) });
      if (res.ok) { const b = await res.json(); out = { result: b.result, trace: b.trace }; m.mode = 'AI'; }
    } catch { /* 서버에 닿지 않으면 아래 규칙 기반으로 답한다 */ }
    if (!out) { await sleep(600); out = Ax.tools(P.kb).offline(q); m.mode = '규칙 기반'; }
    m.pending = false; m.out = out; render();
  }
  async function batch() {
    S.testN = 0; render();
    for (let i = 1; i <= P.test.rows.length; i++) { await sleep(90); S.testN = i; render(); }
  }

  const A = {
    go(v) { if (v === 'start') stopReplay(); S.route = v; if (v === '3' && !S.ran[3] && !S.busy) return runStage(3); },
    skip() { S.loaded = true; S.route = '1'; },
    load() { S.loaded = true; },
    run(v) { return runStage(+v); },
    approve(v) { S.modal = null; S.approved[v] = true; if (+v < 6) return A.go(String(+v + 1)); },
    modal(v) { S.modal = v; }, ev(v) { S.modal = 'ev:' + v; }, close() { S.modal = null; },
    f(v) { const [k, x] = v.split(':'); S.f[k] = x; },
    saveFix() { Object.assign(S.dec.fixes, S.pend); S.pend = {}; recompute(); },
    resolve(v) { S.dec.resolved[v] = val('rs'); delete S.dec.held[v]; S.modal = null; recompute(); },
    saveEdit(v) { S.dec.edits[v] = { title: val('et').trim() || v, body: val('eb').trim() }; S.modal = null; recompute(); },
    saveAdd() { if (!val('eb').trim()) return; S.dec.added.push({ title: val('et').trim(), body: val('eb').trim() }); S.modal = null; recompute(); },
    approve2() { const why = val('hr').trim(), cf = P.kb.conflicts.filter(c => !c.resolved && !c.held), gp = P.kb.gaps.filter(x => !x.held);
      if (cf.length + gp.length) { if (!why) return document.getElementById('hr').focus(); for (const c of cf) S.dec.held[c.key] = why; for (const x of gp) S.dec.held[x.text] = why; recompute(); }
      return A.approve('2'); },
    tab3(v) { S.tab3 = +v; }, tab6(v) { S.tab6 = +v; }, grp(v) { S.grp = v; }, review(v) { S.reviewed[v] = true; }, seg(v) { S.seg = v; },
    saveScript() { const sp = id => val(id).split('\n').map(s => s.trim()).filter(Boolean); S.scr[S.grp] = { chat: sp('sc'), voice: sp('sv') }; S.modal = null; },
    wfcall() { const id = val('wi').trim(); S.wf = { id, res: Ax.orderApi(id) }; },
    ask(v) { return ask(v); }, batch() { return batch(); },
    saveSeg(v) { const x = val('se'); if (v === 'seg1') S.dec.seg.gap = +x; else if (v === 'seg2') S.dec.seg.cats = x.split(','); else S.dec.seg.grades = x.split(','); S.modal = null; recompute(); },
    saveMsg(v) { S.dec.msgs[v] = { body: val('mb').trim(), ...(document.getElementById('ms') ? { subject: val('ms').trim() } : {}) }; delete S.msgOk[v]; recompute(); },
    msgok(v) { S.msgOk[v] = true; S.modal = null; },
    replay() { return startReplay(); }, pause() { S.replay.paused = !S.replay.paused; renderBar(); }, stop() { stopReplay(); },
  };
  async function act(a, v) { const r = A[a] && A[a](v); render(); await r; }

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-a]'); if (!el || el.disabled) return;
    if (el.dataset.a === 'close' && el.classList.contains('scrim') && e.target !== el) return; // 모달 안쪽을 누른 것은 닫기가 아니다
    if (S.replay && !el.closest('#bar') && e.isTrusted) stopReplay(); // 녹화본 재생 중에 직접 누르면 재생을 멈추고 넘겨준다
    act(el.dataset.a, el.dataset.v);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && S.modal) { S.modal = null; render(); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[data-a]')) { e.preventDefault(); e.target.click(); }
  });
  document.addEventListener('input', e => { const k = e.target.dataset.in; if (k === 'q') { S.f.q = e.target.value; render(); } });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.in && t.dataset.in !== 'q') { S.f[t.dataset.in] = t.value; render(); }
    if (t.dataset.fix) { if (t.value) S.pend[t.dataset.fix] = t.value; else delete S.pend[t.dataset.fix]; render(); }
  });
  document.addEventListener('submit', e => { e.preventDefault(); if (e.target.dataset.form === 'ask') { const q = val('q'); document.getElementById('q').value = ''; act('ask', q); } });

  // ───────── 녹화본 보기: 같은 계산을 정해진 순서로 자동 실행한다(미리 찍어 둔 영상이 아니라 실제 코드가 돈다)
  const rec = () => Object.fromEntries(P.kb.conflicts.map(c => [c.key, c.recommended]));
  const SCRIPT = [
    ['고객사 지호몰에서 받은 상담 로그 150건, 문서 20개, 주문 50건을 불러옵니다.', () => { A.go('data'); A.load(); }, 3500],
    ['1단계. 에이전트가 상담 로그를 유형별로 나누고, AI가 맡을 수 있는지 판정합니다.', () => { A.go('1'); return runStage(1); }, 4500],
    ['예상 자동화율은 코드가 계산합니다. 계산식을 그대로 보여 줍니다.', () => { S.modal = 'ev:' + EV.findIndex(x => x.title === '예상 자동화율 계산 근거'); }, 4500],
    ['에이전트가 확신하지 못한 문의는 컨설턴트가 직접 유형을 정합니다.', () => { S.modal = null; const l = P.diag.review.find(x => x.ai !== x.cat) || P.diag.review[0]; if (l) { S.pend[l.id] = l.cat; } }, 3500, '#review'],
    ['수정 내역을 저장하고 1단계를 승인합니다.', () => { A.saveFix(); }, 3000, '#review'],
    ['2단계. 문서를 상담용 지식으로 바꾸고, 문서끼리 어긋나는 곳을 찾습니다.', () => { A.approve('1'); return runStage(2); }, 4500],
    ['옛 FAQ와 현행 정책이 충돌합니다. 무료배송 기준이 3만 원과 5만 원으로 다릅니다.', () => { S.modal = 'resolve:' + P.kb.conflicts[0].key; }, 5000],
    ['컨설턴트가 현행 정책을 최종 기준으로 정합니다. 옛 문서는 지식에서 빠집니다.', () => { S.modal = null; Object.assign(S.dec.resolved, rec()); recompute(); }, 4500],
    ['지식에 답이 없는 문의도 찾았습니다. 고객사 확인이 필요해 사유를 남기고 보류합니다.', () => { S.f.kb = '충돌·누락'; }, 4500],
    ['2단계를 승인합니다.', () => { for (const x of P.kb.gaps) S.dec.held[x.text] = '고객사 정책 확인 요청. 회신 전까지 상담원 연결로 운영'; recompute(); S.f.kb = '전체'; S.approved[2] = true; S.route = '3'; return runStage(3); }, 4500],
    ['3단계. 문의 유형마다 채팅용과 전화용 화법을 따로 만듭니다.', () => { S.tab3 = 0; S.reviewed['배송 문의'] = true; S.grp = '교환·반품'; }, 4500],
    ['주문·배송 문의는 주문 API를 웹훅으로 불러 답합니다. 실제로 호출해 봅니다.', () => { S.tab3 = 1; S.wf = { id: D.ORDERS[2].id, res: Ax.orderApi(D.ORDERS[2].id) }; S.modal = 'wf'; }, 5000],
    ['사람이 받아야 할 문의는 규칙으로 정해 상담원에게 넘깁니다.', () => { S.modal = null; S.tab3 = 2; for (const s of P.scripts) S.reviewed[s.id] = true; }, 4500],
    ['4단계. 승인된 지식으로 AI 상담원이 답합니다. 답마다 근거를 인용합니다.', () => { A.approve('3'); return ask('반품은 며칠 안에 해야 하나요?'); }, 4500],
    ['주문번호를 말하면 주문을 조회해 답합니다.', () => ask(`${D.ORDERS[2].id} 배송 어디쯤 왔어요?`), 4500],
    ['불량 신고처럼 사람이 봐야 하는 문의는 답하지 않고 연결합니다.', () => ask('받은 옷에 구멍이 나 있어요'), 4500],
    ['테스트 30문항을 한 번에 돌려 해결률과 오답률을 잽니다.', () => batch(), 5000],
    ['5단계. 주문과 상담 기록으로 고객을 나누고 세그먼트별 메시지를 만듭니다.', () => { A.approve('4'); return runStage(5); }, 5000],
    ['메시지의 숫자가 승인된 지식에 실제로 있는지 코드가 검사합니다. 통과한 것만 승인합니다.', () => { for (const m of P.messages) if (!m.errors.length) S.msgOk[m.seg] = true; }, 4500, '.card:last-of-type'],
    ['6단계. 1단계 예상치와 4단계 실측치를 비교합니다.', () => { A.approve('5'); return runStage(6); }, 6000],
    ['고객사 직원이 볼 운영 가이드입니다.', () => { S.tab6 = 1; }, 4000],
    ['현장에서 찾은 제품의 한계는 제품팀에 메모로 전합니다.', () => { S.tab6 = 2; }, 4000],
    ['리포트를 승인하면 도입 과정이 끝납니다. 직접 눌러 보셔도 됩니다.', () => { S.tab6 = 0; S.approved[6] = true; }, 6000],
  ];
  function renderBar() {
    const r = S.replay;
    document.getElementById('bar').innerHTML = r ? `<p>${esc(r.cap)}</p><small>${r.i + 1} / ${SCRIPT.length}</small><button class="btn" data-a="pause">${r.paused ? '계속' : '일시정지'}</button><button class="btn" data-a="stop">그만 보기</button>` : '';
  }
  function stopReplay() { if (S.replay) { S.replay.dead = true; S.replay = null; renderBar(); render(); } }
  async function startReplay() {
    stopReplay();
    Object.assign(S, { loaded: false, ran: {}, approved: {}, busy: null, modal: null, pend: {}, chat: [], testN: 0, reviewed: {}, msgOk: {}, tab3: 0, tab6: 0, wf: null, scr: {}, dec: { fixes: {}, resolved: {}, held: {}, added: [], edits: {}, seg: {}, msgs: {} } });
    S.f.kb = '전체'; S.f.st = '검토 필요'; recompute();
    const r = S.replay = { i: 0, cap: '', paused: false };
    for (let i = 0; i < SCRIPT.length && !r.dead; i++) {
      const [cap, fn, ms, at] = SCRIPT[i];
      r.i = i; r.cap = cap; renderBar();
      const p = fn(); render(); await p; if (r.dead) return; render();
      if (at) { const el = document.querySelector(at); if (el) el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' }); }
      for (let t = 0; t < ms && !r.dead; t += 100) { await new Promise(x => setTimeout(x, 100)); while (r.paused && !r.dead) await new Promise(x => setTimeout(x, 150)); }
    }
    if (!r.dead) { r.cap = '녹화본이 끝났습니다. 이제 직접 눌러 보세요.'; renderBar(); await sleep(4000); stopReplay(); }
  }

  render();
  if (new URLSearchParams(location.search).has('replay')) startReplay();
  window.AxApp = { S, get P() { return P; }, SCRIPT };
})();
