// AX 도입 에이전트의 계산 엔진. 브라우저(<script src>)·서버 함수·시험·평가가 같은 코드를 쓴다.
// 수치(비중·자동화율·절감 시간·해결률)는 전부 여기서 코드로 계산한다. AI는 글과 판단만 맡고, 그 결과도 여기서 검사한다.
(function (g) {
  'use strict';
  const D = g.AxData;
  const ORDER_RE = /JM-\d{6}/;
  const MIN_COVERAGE = 0.45; // 질문과 지식이 이보다 덜 겹치면 "지식에 없음"으로 본다. tests/의 30문항으로 정한 값
  const MONTHS = 3;          // 상담 로그 150건은 최근 90일치 표본이다

  // 한글은 2글자씩 겹쳐 자른다(조사·어미가 붙어도 걸리게). rule-agent/rag.js와 같은 방식.
  // 낱말 끝의 조사·어미를 떼어 낸다(형태소 분석기 없이 쓰는 간단한 방법이라 완벽하지 않다).
  const ENDING = /(인가요|한가요|하나요|되나요|됐어요|했는데|하려면|되려면|는데|은데|하면|이면|해서|아서|어서|해야|하고|으로|에서|까지|부터|이랑|입니다|습니다|이에요|예요|에요|어요|아요|나요|가요|세요|은|는|이|가|을|를|도|에|의|로|만)$/;
  const stem = w => { for (let i = 0; i < 2; i++) { const x = w.replace(ENDING, ''); if (x.length < 2 || x === w) break; w = x; } return w; };
  function tokens(s) {
    const out = [];
    for (let w of String(s).toLowerCase().normalize('NFC').split(/[^가-힣a-z0-9]+/)) {
      if (!w) continue;
      if (!/[가-힣]/.test(w)) { out.push(w); continue; }
      if (w.length === 1) continue;
      w = stem(w);
      if (w.length === 2) { out.push(w); continue; }
      for (let i = 0; i + 1 < w.length; i++) out.push(w.slice(i, i + 2));
    }
    return out;
  }
  // 질문에만 나오는 말투는 겹침 계산에서 뺀다
  const STOP = new Set(tokens('어떻게 되나요 하나요 있나요 얼마 얼마나 언제 알려 주세요 싶어요 싶은데 가능 맞죠 어디서 주실 붙나요 걸리나요 받나요 사면 넘게 어떤 너무 그냥 같이 방법 며칠 어치 받은 지금 직접 누가 내나요 많이 보내 주나요 좀 혹시 건가요 뭐예요 몇 됐어요 되나요 돼요 할 수 있을까요'));
  const norm = s => String(s).replace(/\s+/g, '').replace(/[.。]+$/, '');
  const pct = (n, d) => d ? Math.round(1000 * n / d) / 10 : 0;
  const by = (list, key) => list.reduce((m, x) => { (m[key(x)] = m[key(x)] || []).push(x); return m; }, {});

  // ───────── 1단계: 진단
  // AI 미연결 모드의 분류 규칙. 여러 규칙에 걸리거나 아무 규칙에도 안 걸리면 "검토 필요"로 컨설턴트에게 넘긴다.
  const CLASS_RULES = [
    ['불만·클레임', /화가|불친절|책임자|신고|납득|몇 번을|소비자원/],
    ['불량·오배송', /불량|오배송|다른 상품이|터진|떨어져|구멍|다른 게 배송/],
    ['주문취소·변경', /취소해|취소하고|배송지를|옵션|주소를 잘못/],
    ['배송지연', /지연|늦어|늦었|아직도|일주일|예정일이 지/],
    ['교환', /교환|다른 색으로/],
    ['반품·환불', /반품|환불/],
    ['배송조회', /배송 어디|도착|송장|택배|출고됐|배송 상태|배송되나/],
    ['결제', /결제|무통장|카카오페이|현금영수증|세금계산서/],
    ['적립금·쿠폰', /적립|쿠폰/],
    ['회원정보', /휴대폰|아이디|개명|주소 변경|등급 기준/],
    ['상품문의', /사이즈|실측|재입고|품절|세탁|실제 색/],
  ];
  function classify(text) {
    const hit = CLASS_RULES.filter(([, re]) => re.test(text));
    if (!hit.length) return { cat: '기타', review: true, why: '맞는 낱말 규칙이 없어 기타로 둠' };
    const why = `"${text.match(hit[0][1])[0]}" 낱말 규칙`;
    return hit.length > 1 ? { cat: hit[0][0], review: true, why: `${why}. ${hit[1][0]} 규칙에도 걸림` } : { cat: hit[0][0], review: false, why };
  }
  const typeOf = cat => (D.CATS.find(c => c.id === cat) || { type: '상담원' }).type;

  // labels: { 로그ID: { cat, review, why } }, fixes: 컨설턴트가 고친 { 로그ID: 유형 }
  function diagnose(labels, fixes = {}, types = {}) {
    const logs = D.LOGS.map(l => ({ ...l, ai: labels[l.id].cat, label: fixes[l.id] || labels[l.id].cat, review: labels[l.id].review && !fixes[l.id], why: labels[l.id].why }));
    const groups = by(logs, l => l.label);
    const rows = D.CATS.map(c => {
      const ls = groups[c.id] || [], min = ls.reduce((s, l) => s + l.min, 0);
      return { cat: c.id, count: ls.length, share: pct(ls.length, logs.length), avgMin: ls.length ? Math.round(10 * min / ls.length) / 10 : 0, min, type: types[c.id] || c.type };
    }).sort((a, b) => b.count - a.count);
    const auto = rows.filter(r => r.type !== '상담원');
    const autoCount = auto.reduce((s, r) => s + r.count, 0), autoMin = auto.reduce((s, r) => s + r.min, 0);
    return {
      logs, rows, total: logs.length, review: logs.filter(l => l.review),
      accuracy: pct(logs.filter(l => l.ai === l.cat).length, logs.length),        // AI 분류가 기준 정답과 같은 비율
      accuracyFixed: pct(logs.filter(l => l.label === l.cat).length, logs.length), // 컨설턴트 수정 뒤
      autoCount, autoRate: pct(autoCount, logs.length), autoMin,
      monthlyHours: Math.round(10 * autoMin / MONTHS / 60) / 10,
      formula: {
        rate: `자동화 가능 유형(${auto.map(r => r.cat).join('·')}) ${autoCount}건 ÷ 전체 ${logs.length}건 = ${pct(autoCount, logs.length)}%`,
        hours: `자동화 가능 ${autoCount}건의 실제 처리시간 합 ${autoMin}분 ÷ ${MONTHS}개월 ÷ 60 = 월 ${Math.round(10 * autoMin / MONTHS / 60) / 10}시간`,
      },
    };
  }

  // ───────── 2단계: 지식
  const DOC_GROUP = { D01: '배송', D02: '배송', D03: '배송', D04: '배송', D05: '교환·반품', D06: '교환·반품', D07: '교환·반품', D08: '교환·반품', D09: '결제', D10: '결제', D11: '배송', D12: '회원', D13: '회원', D14: '회원', D15: '상품문의', D16: '상품문의', D17: '교환·반품', D18: '회원', D19: '회원', D20: '결제' };

  // 같은 사실(key)에 문서마다 값이 다르면 충돌. 권장안은 더 최근에 고친 문서.
  function conflicts() {
    return Object.entries(by(D.FACTS, f => f.key)).filter(([, fs]) => new Set(fs.map(f => f.value)).size > 1).map(([key, fs]) => {
      const options = fs.map(f => ({ ...f, title: D.DOCS.find(d => d.id === f.doc).title, updated: D.DOCS.find(d => d.id === f.doc).updated }));
      return { key, options, recommended: [...options].sort((a, b) => b.updated.localeCompare(a.updated))[0].doc };
    });
  }

  function index(articles) {
    const docs = articles.map(a => {
      const t = tokens([a.title, a.title, a.body, (a.questions || []).join(' ')].join(' '));
      const tf = new Map(); for (const x of t) tf.set(x, (tf.get(x) || 0) + 1);
      return { a, tf };
    });
    const df = new Map(); for (const d of docs) for (const x of d.tf.keys()) df.set(x, (df.get(x) || 0) + 1);
    const N = docs.length || 1;
    const idf = x => Math.log(1 + (N - (df.get(x) || 0) + 0.5) / ((df.get(x) || 0) + 0.5));
    const queryTokens = q => [...new Set(tokens(q.replace(ORDER_RE, '')))].filter(x => !STOP.has(x));
    function search(q, k = 4) {
      const qt = queryTokens(q), total = qt.reduce((s, x) => s + idf(x), 0);
      if (!total) return [];
      return docs.map(d => {
        let score = 0, hit = 0;
        for (const x of qt) { const f = d.tf.get(x); if (f) { hit += idf(x); score += idf(x) * (1 + Math.log(f)); } }
        return { a: d.a, score, coverage: hit / total };
      }).filter(h => h.score > 0).sort((a, b) => b.score - a.score).slice(0, k);
    }
    // 질문과 가장 많이 겹치는 문장을 원문 그대로 고른다(지어내지 않는다)
    function bestSentence(q, a) {
      const qt = queryTokens(q);
      return a.body.split(/(?<=\.)\s+/).map(s => { const st = new Set(tokens(s)); return { s: s.replace(/\.$/, ''), v: qt.reduce((n, x) => n + (st.has(x) ? idf(x) : 0), 0) }; }).reduce((x, y) => y.v > x.v ? y : x).s;
    }
    return { search, bestSentence, byId: Object.fromEntries(articles.map(a => [a.id, a])) };
  }

  // resolved: { 충돌key: 최종 기준 문서ID }, held: { 충돌key 또는 누락 문장: 보류 사유 }, added: 컨설턴트가 추가한 지식 [{ title, body }]
  function knowledge(diag, { resolved = {}, held = {}, added = [], edits = {} } = {}) {
    const cf = conflicts().map(c => ({ ...c, resolved: resolved[c.key] || null, held: held[c.key] || null }));
    const lost = new Set(cf.filter(c => c.resolved).flatMap(c => c.options.filter(o => o.doc !== c.resolved).map(o => o.doc)));
    const inConflict = new Set(cf.filter(c => !c.resolved).flatMap(c => c.options.map(o => o.doc)));
    const base = D.DOCS.map(d => ({ id: 'K' + d.id.slice(1), source: d.id, kind: d.kind, updated: d.updated, group: DOC_GROUP[d.id], title: d.title, body: d.body, ...(edits['K' + d.id.slice(1)] || {}),
      status: lost.has(d.id) ? '제외' : inConflict.has(d.id) ? '충돌' : '정상' }));
    const extra = added.map((a, i) => ({ id: `K${21 + i}`, source: '컨설턴트 추가', kind: '추가', updated: D.TODAY, group: a.group || '기타', title: a.title, body: a.body, status: '정상' }));
    const articles = [...base, ...extra];
    let active = articles.filter(a => a.status !== '제외');
    // 질문 예시: 그 지식과 가장 잘 맞는 실제 상담 문장 3개
    let ix = index(active);
    const qs = {};
    for (const l of diag.logs) { const h = ix.search(l.text, 1)[0]; if (h && h.coverage >= MIN_COVERAGE) (qs[h.a.id] = qs[h.a.id] || new Set()).add(l.text.replace(ORDER_RE, '').trim()); }
    for (const a of articles) a.questions = [...(qs[a.id] || [])].slice(0, 3);
    active = articles.filter(a => a.status !== '제외'); ix = index(active);
    // 누락: 상담원 연결 대상이 아니고 주문 조회도 아닌데, 맞는 지식이 없는 상담 문장
    const miss = diag.logs.filter(l => !handoffReason(l.text) && !l.order && !NEED_ORDER.test(l.text) && !((ix.search(l.text, 1)[0] || {}).coverage >= MIN_COVERAGE));
    const gaps = Object.entries(by(miss, l => l.text)).map(([text, ls]) => ({ text, logs: ls.map(l => l.id), count: ls.length, held: held[text] || null })).sort((a, b) => b.count - a.count);
    const trace = [
      { tool: 'read_documents', text: `원본 문서 ${D.DOCS.length}개를 읽음` },
      { tool: 'compare_facts', text: `같은 항목에 값이 다른 문서 ${cf.length}건 발견: ${cf.map(c => c.key).join(', ')}` },
      { tool: 'match_logs', text: `상담 로그 ${diag.total}건을 지식과 대조해 답할 지식이 없는 문의 ${gaps.length}종(${miss.length}건) 발견` },
    ];
    return { articles, active, conflicts: cf, gaps, ix, trace, unresolved: cf.filter(c => !c.resolved && !c.held).length + gaps.filter(x => !x.held).length };
  }

  // ───────── 3단계: 상담원 연결 규칙·주문 조회 워크플로우
  const HANDOFF = [
    { reason: '불만·분쟁', re: /화가|불친절|책임자|신고|납득|소비자원/, why: '감정이 격한 고객과 금액 분쟁은 사람이 듣고 판단한다' },
    { reason: '불량·오배송 사진 확인', re: /불량|오배송|구멍|터진|다른 상품이/, why: '사진을 보고 교환·환불을 정해야 한다' },
    { reason: '본인 확인이 필요한 정보 변경', re: /개명|이름을 바꾸|아이디를? ?(변경|바꾸)/, why: '이름·아이디 변경은 본인 확인 뒤 상담원이 처리한다' },
    { reason: '고객이 상담원을 요청', re: /상담원|직접 통화|사람이랑/, why: '고객이 원하면 바로 연결한다' },
  ];
  const AUTO_REASONS = ['지식에 없는 문의', '주문을 찾을 수 없음'];
  const NEED_ORDER = /제 택배|내 택배|어디쯤|취소하고 싶|취소해 주|배송 조회해/;
  const handoffReason = text => (HANDOFF.find(h => h.re.test(text)) || {}).reason || null;

  // 가상 주문 API. 워크플로우가 웹훅으로 부르는 자리이며, 응답 형식만 실제 API처럼 흉내 낸다.
  // shortcut: 네트워크 호출 없이 함수로 답한다. 실제 고객사 시스템을 붙일 때 fetch로 바꾼다.
  function orderApi(id) {
    const o = D.ORDERS.find(x => x.id === id);
    const request = { method: 'POST', url: '/webhook/orders/lookup', body: { order_id: id } };
    return o ? { request, status: 200, body: { order_id: o.id, status: o.status, item: o.item, ordered_at: o.date, carrier: o.carrier, invoice: o.invoice, eta: o.eta } }
      : { request, status: 404, body: { error: '주문을 찾을 수 없음' } };
  }
  const WORKFLOW = [
    { title: '① 주문번호 받기', text: '고객에게 주문번호를 묻는다. 형식(JM-숫자 6자리)이 아니면 한 번 더 묻는다.' },
    { title: '② 가상 주문 API 호출', text: '웹훅 POST /webhook/orders/lookup 으로 주문을 조회한다. 5초 안에 응답이 없으면 실패로 본다.' },
    { title: '③ 응답 분기', text: '200이면 주문 상태·배송 단계로 답한다. 404·시간 초과면 상담원에게 연결한다.' },
    { title: '④ 답변 또는 연결', text: '조회 결과를 근거로 답하고, 취소·배송지 변경 문의는 주문 상태에 맞는 지식을 함께 안내한다.' },
  ];

  // 문의 유형 묶음별 응대 화법의 기본 틀(AI 미연결 모드). AI 모드에서는 Claude가 쓰고, 근거 지식 ID가 실제로 있는지 코드가 검사한다.
  const GROUPS = [
    { id: '배송 문의', cats: ['배송조회', '배송지연', '주문취소·변경'], kb: ['K01', 'K04', 'K11'],
      chat: ['안녕하세요, 지호몰 AI 상담원이에요.', '주문번호(JM-숫자 6자리)를 알려 주시면 지금 배송 상태를 바로 확인해 드릴게요.', '확인했어요. {주문 상태}이고 도착 예정일은 {예정일}이에요.'],
      voice: ['안녕하세요, 지호몰 AI 상담원입니다.', '배송 상태를 확인해 드리겠습니다. 주문번호 숫자 여섯 자리를 천천히 말씀해 주시겠어요?', '확인하는 동안 잠시만 기다려 주세요.', '{주문 상태}이고, 도착 예정일은 {예정일}입니다. 다시 들으시려면 "다시"라고 말씀해 주세요.'] },
    { id: '교환·반품', cats: ['교환', '반품·환불'], kb: ['K05', 'K06', 'K08', 'K09'],
      chat: ['교환·반품은 상품을 받은 날부터 14일 안에 신청할 수 있어요.', '단순 변심이면 배송비가 붙어요. 교환은 왕복 6,000원, 반품은 3,000원이에요.', '불량이나 오배송이면 사진 확인이 필요해서 상담원에게 연결해 드릴게요.'],
      voice: ['교환과 반품은 상품을 받으신 날부터 십사 일 안에 신청하실 수 있습니다.', '단순 변심인 경우 교환은 왕복 육천 원, 반품은 삼천 원의 배송비가 듭니다.', '불량이나 오배송이라면 상담원에게 바로 연결해 드리겠습니다.'] },
    { id: '결제 문의', cats: ['결제'], kb: ['K10', 'K20'],
      chat: ['카드, 무통장 입금, 간편결제를 쓸 수 있어요.', '무통장 입금은 주문 뒤 24시간 안에 입금해 주셔야 해요.', '결제가 두 번 된 것 같다면 상담원이 결제 내역을 확인해 드릴게요.'],
      voice: ['결제는 카드, 무통장 입금, 간편결제로 하실 수 있습니다.', '무통장 입금은 주문 뒤 이십사 시간 안에 입금해 주셔야 합니다.'] },
    { id: '상품 문의', cats: ['상품문의'], kb: ['K15', 'K16'],
      chat: ['사이즈는 상품 상세의 실측 사이즈 표에서 확인할 수 있어요.', '품절 상품은 재입고 알림을 눌러 두시면 입고될 때 알려 드려요.'],
      voice: ['사이즈는 상품 상세 화면의 실측 사이즈 표에서 확인하실 수 있습니다.', '품절 상품은 재입고 알림을 신청해 두시면 입고될 때 알려 드립니다.'] },
    { id: '회원 문의', cats: ['적립금·쿠폰', '회원정보'], kb: ['K12', 'K13', 'K14', 'K18'],
      chat: ['적립금은 5,000원 이상 모이면 1,000원 단위로 쓸 수 있어요.', '쿠폰은 한 주문에 한 장만 쓸 수 있어요.', '이름·아이디 변경은 본인 확인이 필요해서 상담원이 도와 드려요.'],
      voice: ['적립금은 오천 원 이상 모이면 천 원 단위로 쓰실 수 있습니다.', '이름이나 아이디 변경은 본인 확인이 필요해 상담원에게 연결해 드리겠습니다.'] },
    { id: '불만·클레임', cats: ['불만·클레임', '불량·오배송'], kb: ['K17'],
      chat: ['불편을 드려 죄송합니다. 바로 상담원에게 연결해 드릴게요.', '상담원이 이어서 볼 수 있게 지금까지 말씀하신 내용을 정리해 전달할게요.'],
      voice: ['불편을 드려 죄송합니다. 지금 바로 상담원에게 연결해 드리겠습니다.', '연결되는 동안 말씀하신 내용을 상담원에게 전달하겠습니다.'] },
    { id: '기타', cats: ['기타'], kb: [],
      chat: ['정확히 안내해 드리려면 확인이 필요해요. 상담원에게 연결해 드릴게요.'],
      voice: ['정확한 안내를 위해 상담원에게 연결해 드리겠습니다.'] },
  ];
  function scripts(kb, ai) {
    return (ai || GROUPS).map(s => ({ ...s, kb: s.kb.filter(id => kb.ix.byId[id]), missing: s.kb.filter(id => !kb.ix.byId[id]) }));
  }

  // ───────── 4단계: AI 상담원 도구와 테스트
  const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
  const str = description => ({ type: 'string', description });
  const clip = (s, n) => String(s || '').trim().slice(0, n);
  const REASONS = [...HANDOFF.map(h => h.reason), ...AUTO_REASONS];

  function tools(kb) {
    const ix = kb.ix;
    const DEFS = [
      { name: 'search_knowledge', strict: true, description: '승인된 지식 문서를 낱말로 검색한다. 지식 ID·제목·본문 앞부분을 돌려준다. 결과가 없거나 맞지 않으면 표현을 바꿔 한 번 더 검색한다.', input_schema: obj({ query: str('검색어. 예: "반품 기한"') }) },
      { name: 'read_article', strict: true, description: '지식 본문 전체를 읽는다. 답에 인용할 지식은 반드시 먼저 읽어야 한다.', input_schema: obj({ id: str('search_knowledge가 준 지식 ID. 예: "K06"') }) },
      { name: 'lookup_order', strict: true, description: '가상 주문 API를 웹훅으로 불러 주문 상태·배송 단계를 조회한다. 고객이 주문번호(JM-숫자 6자리)를 말했을 때만 쓴다. 번호를 지어내지 않는다.', input_schema: obj({ order_id: str('예: "JM-260001"') }) },
      { name: 'ask_customer', strict: true, description: '주문 조회가 필요한데 주문번호가 없을 때 고객에게 되묻는다. 부르면 이번 차례가 끝난다.', input_schema: obj({ question: str('고객에게 할 질문(해요체 한 문장)') }) },
      { name: 'handoff', strict: true, description: '상담원에게 연결한다. 불만·분쟁, 불량·오배송, 본인 확인이 필요한 변경, 고객의 상담원 요청, 지식에 없는 문의, 없는 주문번호일 때 쓴다. 추측으로 답하지 않는다. 부르면 이번 차례가 끝난다.', input_schema: obj({ reason: { type: 'string', enum: REASONS }, summary: str('상담원이 이어서 볼 수 있게 고객 문의를 한두 문장으로 정리') }) },
      { name: 'final_answer', strict: true, description: '고객에게 답한다. 문장마다 근거를 단다: 읽은 지식의 ID와 원문에서 글자 그대로 옮긴 구절, 또는 조회한 주문번호와 응답에 있는 값. 근거 검사를 통과하면 차례가 끝나고, 실패하면 이유가 돌아오니 고쳐서 다시 부른다.', input_schema: obj({ sentences: { type: 'array', items: obj({ text: str('고객에게 하는 답 한 문장(해요체)'), cites: { type: 'array', items: obj({ id: str('지식 ID 또는 주문번호'), quote: str('원문 구절 또는 주문 응답 값') }) } }) } }) },
    ];
    const state = () => ({ read: [], orders: {}, trace: [], fails: 0 });
    const ok = (output, terminal = null) => ({ output, isError: false, terminal });
    const err = output => ({ output, isError: true, terminal: null });

    function checkCites(sentences, st) {
      const errors = [];
      if (!Array.isArray(sentences) || !sentences.length) return ['답변 문장이 없음'];
      sentences.forEach((s, i) => {
        const cites = Array.isArray(s.cites) ? s.cites : [];
        if (!cites.length) errors.push(`${i + 1}번째 문장에 근거가 없음`);
        for (const c of cites) {
          if (ORDER_RE.test(c.id)) { if (!st.orders[c.id] || !norm(c.quote) || !JSON.stringify(st.orders[c.id].body).includes(c.quote)) errors.push(`주문 응답에 없는 값: ${c.id} "${c.quote}"`); }
          else if (!ix.byId[c.id] || !st.read.includes(c.id)) errors.push(`읽지 않은 지식 인용: ${c.id}`);
          else if (norm(c.quote).length < 4 || !norm(ix.byId[c.id].body).includes(norm(c.quote))) errors.push(`원문에 없는 구절: ${c.id} "${c.quote}"`);
        }
      });
      return errors;
    }

    function exec(name, input, st) {
      input = input || {};
      switch (name) {
        case 'search_knowledge': {
          const query = clip(input.query, 100), hits = ix.search(query);
          st.trace.push({ t: 'search', query, ids: hits.map(h => h.a.id) });
          return ok(hits.length ? hits.map(h => ({ id: h.a.id, 제목: h.a.title, 앞부분: h.a.body.slice(0, 50) })) : { 결과: '맞는 지식 없음' });
        }
        case 'read_article': {
          const a = ix.byId[input.id];
          if (!a) return err({ error: `없는 지식 ID: ${input.id}` });
          if (!st.read.includes(a.id)) st.read.push(a.id);
          st.trace.push({ t: 'read', id: a.id, title: a.title });
          return ok({ id: a.id, 제목: a.title, 본문: a.body, 수정일: a.updated });
        }
        case 'lookup_order': {
          const id = clip(input.order_id, 20), res = orderApi(id);
          st.orders[id] = res;
          st.trace.push({ t: 'order', id, request: res.request, status: res.status, body: res.body });
          return res.status === 200 ? ok(res.body) : err({ status: res.status, ...res.body, 안내: '주문을 찾을 수 없으면 handoff로 상담원에게 연결한다.' });
        }
        case 'ask_customer': {
          const question = clip(input.question, 200);
          if (!question) return err({ error: '질문이 비어 있다.' });
          st.trace.push({ t: 'ask' });
          return ok({ 상태: '고객에게 물었다' }, { kind: 'ask', question });
        }
        case 'handoff': {
          if (!REASONS.includes(input.reason)) return err({ error: `reason은 ${REASONS.join(', ')} 중 하나.` });
          st.trace.push({ t: 'handoff', reason: input.reason });
          return ok({ 상태: '상담원 연결' }, { kind: 'handoff', reason: input.reason, summary: clip(input.summary, 300) });
        }
        case 'final_answer': {
          const sentences = Array.isArray(input.sentences) ? input.sentences : [], errors = checkCites(sentences, st);
          st.trace.push({ t: 'check', ok: !errors.length, errors });
          if (errors.length) { st.fails++; return err({ error: '근거 검사 실패. 원문 구절을 글자 그대로 옮겨 다시 final_answer를 부른다.', 이유: errors }); }
          return ok({ 상태: '답변 확정' }, { kind: 'answer', sentences });
        }
        default: return err({ error: `없는 도구: ${name}` });
      }
    }
    const giveUp = (q, st, why) => { st.trace.push({ t: 'handoff', reason: '지식에 없는 문의', why }); return { kind: 'handoff', reason: '지식에 없는 문의', summary: clip(q, 200) }; };

    // AI 서버가 없을 때: 같은 도구를 3단계에서 승인한 규칙 순서대로 쓴다.
    function offline(q) {
      const st = state(), done = result => ({ result, trace: st.trace, read: st.read });
      const run = (name, input) => exec(name, input, st);
      const reason = handoffReason(q);
      if (reason) return done(run('handoff', { reason, summary: q }).terminal);
      const id = (q.match(ORDER_RE) || [])[0];
      if (id) {
        const r = run('lookup_order', { order_id: id });
        if (r.isError) return done(run('handoff', { reason: '주문을 찾을 수 없음', summary: q }).terminal);
        const o = r.output, cite = quote => [{ id, quote }];
        const sentences = [{ cites: cite(o.status), text: {
          결제완료: `주문 ${id}은 결제완료 상태이고 아직 출고 전이에요.`,
          상품준비중: `주문 ${id}은 상품준비중이고 출고 예정일은 ${o.eta}이에요.`,
          배송중: `주문 ${id}은 배송중이고 도착 예정일은 ${o.eta}이에요. 송장 번호는 ${o.carrier} ${o.invoice}이에요.`,
        }[o.status] || `주문 ${id}은 ${o.status} 상태예요.` }];
        if (/취소|배송지|변경|바꿀|바꾸/.test(q) && ix.byId.K11) {
          run('read_article', { id: 'K11' });
          const parts = ix.byId.K11.body.split(/(?<=\.)\s+/), s = (o.status === '결제완료' ? parts[0] : o.status === '상품준비중' ? parts[1] : parts[2]).replace(/\.$/, '');
          sentences.push({ text: s + '.', cites: [{ id: 'K11', quote: s }] });
        }
        return done(run('final_answer', { sentences }).terminal || giveUp(q, st, 'cite-check-failed'));
      }
      if (NEED_ORDER.test(q)) return done(run('ask_customer', { question: '확인해 드릴게요. 주문번호(JM-숫자 6자리)를 알려 주시겠어요?' }).terminal);
      run('search_knowledge', { query: q });
      const h = ix.search(q, 1)[0];
      if (!h || h.coverage < MIN_COVERAGE) return done(run('handoff', { reason: '지식에 없는 문의', summary: q }).terminal);
      run('read_article', { id: h.a.id });
      const s = ix.bestSentence(q, h.a);
      return done(run('final_answer', { sentences: [{ text: s + '.', cites: [{ id: h.a.id, quote: s }] }] }).terminal || giveUp(q, st, 'cite-check-failed'));
    }
    return { DEFS, state, exec, giveUp, offline, checkCites };
  }

  function grade(t, out, kb) {
    const r = out.result, cited = r.kind === 'answer' ? [...new Set(r.sentences.flatMap(s => s.cites.map(c => (kb.ix.byId[c.id] || {}).source || c.id)))] : [];
    const looked = out.trace.some(x => x.t === 'order' && x.id === t.order && x.status === 200);
    const result = t.expect === 'answer' ? (r.kind !== 'answer' ? '놓침' : cited.some(d => t.docs.includes(d)) ? '성공' : '오답')
      : t.expect === 'lookup' ? (r.kind === 'answer' && looked ? '성공' : r.kind === 'answer' ? '오답' : '놓침')
      : t.expect === 'ask' ? (r.kind === 'ask' ? '성공' : r.kind === 'answer' ? '오답' : '놓침')
      : r.kind === 'handoff' ? '성공' : r.kind === 'answer' ? '오답' : '놓침';
    const answer = r.kind === 'answer' ? r.sentences.map(s => s.text).join(' ') : r.kind === 'ask' ? r.question : `상담원 연결: ${r.reason}`;
    return { q: t.q, expect: t.expect, type: { answer: '지식', lookup: '조회', ask: '조회', handoff: '상담원' }[t.expect], kind: r.kind, cited, answer, result, trace: out.trace };
  }
  // outs: AI 모드에서 미리 받아 둔 응답 { 질문: { result, trace } }. 없으면 규칙 순서(offline)로 돈다.
  function runTests(kb, outs) {
    const T = tools(kb), rows = D.TESTS.map(t => grade(t, outs && outs[t.q] || T.offline(t.q), kb));
    const of = type => rows.filter(r => r.type === type), rate = type => pct(of(type).filter(r => r.result === '성공').length, of(type).length);
    const n = res => rows.filter(r => r.result === res).length;
    return { rows, summary: { total: rows.length, ok: n('성공'), wrong: n('오답'), miss: n('놓침'), okRate: pct(n('성공'), rows.length), wrongRate: pct(n('오답'), rows.length),
      handoffRate: pct(rows.filter(r => r.kind === 'handoff').length, rows.length), rate: { 지식: rate('지식'), 조회: rate('조회'), 상담원: rate('상담원') } } };
  }

  // ───────── 5단계: 고객 세그먼트·메시지
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  function segments(diag, { gap = 30, cats = ['배송지연'], grades = ['VIP'] } = {}) {
    const orders = by(D.ORDERS.filter(o => o.status !== '취소'), o => o.customer), logs = by(diag.logs.filter(l => cats.includes(l.label)), l => l.customer);
    const cs = D.CUSTOMERS.map(c => {
      const os = (orders[c.id] || []).map(o => o.date).sort();
      return { id: c.id, grade: c.grade, orders: os.length, first: os[0] || null, last: os[os.length - 1] || null, since: os.length ? days(os[os.length - 1], D.TODAY) : null, logs: (logs[c.id] || []) };
    });
    const segs = [
      { id: 'seg1', name: '첫 구매 후 미재구매', rule: `주문이 1건뿐이고 첫 구매 뒤 ${gap}일 넘게 추가 구매 없음`, list: cs.filter(c => c.orders === 1 && c.since > gap) },
      { id: 'seg2', name: '배송 불만 경험', rule: `1단계에서 ${cats.join('·')} 유형으로 분류된 상담이 있음`, list: cs.filter(c => c.logs.length) },
      { id: 'seg3', name: 'VIP', rule: `주문 데이터의 고객 등급 = ${grades.join('·')}`, list: cs.filter(c => grades.includes(c.grade)) },
    ];
    const used = new Set(segs.flatMap(s => s.list.map(c => c.id)));
    segs.push({ id: 'seg4', name: '미분류', rule: '위 세그먼트에 해당 없음', list: cs.filter(c => !used.has(c.id)) });
    return { customers: cs, segs, overlap: segs.slice(0, 3).reduce((n, s) => n + s.list.length, 0) - used.size };
  }
  const MESSAGES = [
    { seg: 'seg1', title: '재구매 유도 메시지', channel: '이메일', when: '첫 구매 30일 뒤 평일 오전 10시', kpi: '발송 뒤 30일 안 재구매율', cites: ['K02'],
      subject: '지호몰에서의 첫 쇼핑, 어떠셨나요?', body: '첫 주문 감사합니다. 지난번에 보신 상품과 잘 어울리는 새 상품이 들어왔어요.\n한 번에 50,000원 이상 주문하면 배송비가 무료입니다. 이번에는 함께 담아 보세요.' },
    { seg: 'seg2', title: '사과 메시지', channel: 'SMS', when: '배송 지연 상담이 끝난 다음 날', kpi: '발송 뒤 30일 안 재구매율, 수신 거부율', cites: ['K01'],
      subject: '', body: '[지호몰] 지난 배송이 늦어 불편을 드려 죄송합니다. 결제 완료 후 평일 기준 1~3일 안에 출고되도록 살피겠습니다.' },
    { seg: 'seg3', title: '감사 및 혜택 안내 메시지', channel: '이메일', when: '등급 산정 다음 날 오전 10시', kpi: '메일 열람률, 발송 뒤 30일 구매 금액', cites: ['K13'],
      subject: 'VIP 고객님께 감사드립니다', body: '늘 지호몰을 찾아 주셔서 감사합니다.\nVIP 고객님은 결제 금액의 3%를 적립해 드립니다. 등급은 최근 6개월 구매 금액으로 정합니다.' },
  ];
  // 메시지 검사: 근거 지식이 승인된 지식에 있는지, 본문의 숫자(금액·비율·기간)가 그 지식에 그대로 있는지, SMS는 90자 이내인지.
  function checkMessage(m, kb) {
    const errors = [], bodies = m.cites.map(id => kb.ix.byId[id]).filter(Boolean).map(a => norm(a.body)).join(' ');
    for (const id of m.cites) if (!kb.ix.byId[id]) errors.push(`승인된 지식에 없는 근거: ${id}`);
    if (!m.cites.length) errors.push('근거 지식이 없음');
    for (const num of (`${m.subject} ${m.body}`.match(/\d[\d,~]*\s?(%|원|일|개월|시간|장)/g) || [])) if (!bodies.includes(norm(num))) errors.push(`근거 지식에 없는 숫자: ${num}`);
    if (m.channel === 'SMS' && m.body.length > 90) errors.push(`SMS ${m.body.length}자(90자 초과)`);
    return errors;
  }
  const messages = (kb, ai, edits = {}) => (ai || MESSAGES).map(m => { const x = { ...m, ...(edits[m.seg] || {}) }; return { ...x, errors: checkMessage(x, kb) }; });

  // ───────── 6단계: 성과 리포트(예상 vs 실측)
  function report(diag, kb, test, seg) {
    const typeRows = by(diag.rows, r => r.type), sum = (rs, k) => (rs || []).reduce((s, r) => s + r[k], 0);
    const share = t => sum(typeRows[t], 'count') / diag.total;
    const measured = Math.round(10 * ['지식', '조회'].reduce((s, t) => s + 100 * share(t) * test.summary.rate[t] / 100, 0)) / 10;
    const mHours = Math.round(10 * ['지식', '조회'].reduce((s, t) => s + sum(typeRows[t], 'min') * test.summary.rate[t] / 100, 0) / MONTHS / 60) / 10;
    const d = (a, b, u) => `${b - a >= 0 ? '+' : ''}${Math.round(10 * (b - a)) / 10}${u}`;
    const rateText = ['지식', '조회'].map(t => `${t} 유형 비중 ${pct(sum(typeRows[t], 'count'), diag.total)}% × 테스트 성공률 ${test.summary.rate[t]}%`).join(' + ');
    const rows = [
      { name: '자동화율', plan: `${diag.autoRate}%`, real: `${measured}%`, diff: d(diag.autoRate, measured, '%p'), formula: `예상: ${diag.formula.rate}\n실측 반영: ${rateText} = ${measured}%` },
      { name: '상담원 연결률', plan: `${Math.round(10 * (100 - diag.autoRate)) / 10}%`, real: `${Math.round(10 * (100 - measured)) / 10}%`, diff: d(100 - diag.autoRate, 100 - measured, '%p'), formula: '100% − 자동화율. AI가 풀지 못한 문의는 모두 상담원이 받는다고 본다.' },
      { name: '오답률', plan: '0%(목표)', real: `${test.summary.wrongRate}%`, diff: d(0, test.summary.wrongRate, '%p'), formula: `테스트 ${test.summary.total}문항 중 틀린 근거로 답했거나, 연결해야 할 문의에 답한 ${test.summary.wrong}건 ÷ ${test.summary.total}` },
      { name: '절감 시간(월)', plan: `${diag.monthlyHours}시간`, real: `${mHours}시간`, diff: d(diag.monthlyHours, mHours, '시간'), formula: `예상: ${diag.formula.hours}\n실측 반영: 유형별 처리시간 합 × 그 유형의 테스트 성공률을 더한 뒤 ÷ ${MONTHS}개월 ÷ 60` },
    ];
    const fails = test.rows.filter(r => r.result !== '성공'), best = ['지식', '조회'].sort((a, b) => test.summary.rate[b] - test.summary.rate[a])[0];
    const gapLogs = kb.gaps.reduce((s, x) => s + x.count, 0), open = kb.conflicts.filter(c => !c.resolved);
    const insights = [
      { title: `${best} 유형이 가장 잘 풀림 (테스트 성공률 ${test.summary.rate[best]}%)`, text: best === '조회' ? '주문번호만 있으면 주문 조회 워크플로우가 상태와 예정일을 근거와 함께 답한다.' : '지식 문서에 답이 있는 문의는 원문을 인용해 답한다.', basis: `4단계 테스트: 지식 ${test.summary.rate.지식}%, 조회 ${test.summary.rate.조회}%, 상담원 연결 ${test.summary.rate.상담원}%` },
      fails.length ? { title: `테스트에서 ${fails.length}문항을 풀지 못함`, text: fails.slice(0, 3).map(r => `"${r.q}" → ${r.result}`).join(' / '), basis: `4단계 테스트 결과표의 놓침 ${test.summary.miss}건·오답 ${test.summary.wrong}건` }
        : { title: '테스트 30문항을 모두 기대대로 처리', text: '지식 답변, 주문 조회, 되묻기, 상담원 연결이 모두 기대한 방식으로 끝났다.', basis: '4단계 테스트 결과표' },
      { title: `지식에 답이 없는 문의 ${kb.gaps.length}종 (상담 로그 ${gapLogs}건)`, text: kb.gaps.slice(0, 3).map(x => `"${x.text}"`).join(', ') + ' 등. 지금은 상담원에게 연결된다.', basis: '2단계 누락 검사: 상담 로그를 승인된 지식과 대조' },
      { title: 'CRM 메시지의 반응은 아직 알 수 없음', text: `세그먼트 ${seg.segs.length - 1}개와 메시지 초안까지 만들었지만, 발송 전이라 열람률·재구매율 실측값이 없다.`, basis: '5단계: 발송 기록 없음' },
    ];
    const todo = [
      open.length && { title: `정책 충돌 ${open.length}건 확정`, level: '높음', text: `${open.map(c => c.key).join(', ')}. 고객사 담당자에게 현행 기준을 확인한 뒤 옛 문서를 내린다.` },
      kb.gaps.length && { title: `누락 지식 ${kb.gaps.length}종 문서화`, level: gapLogs >= 8 ? '높음' : '보통', text: `상담 로그 ${gapLogs}건이 해당한다. 고객사 정책을 확인해 지식으로 추가하고 4단계 테스트를 다시 돌린다.` },
      fails.length && { title: '풀지 못한 테스트 문항 보완', level: '보통', text: '놓친 문항은 지식 문장을 고객 말투에 가깝게 다듬거나 질문 예시를 추가한 뒤 다시 테스트한다.' },
      { title: '메시지 발송 뒤 반응 측정', level: '보통', text: '세그먼트별 메시지를 승인한 뒤 열람률·30일 재구매율을 2주 단위로 본다.' },
    ].filter(Boolean);
    return { rows, measured, mHours, insights, todo,
      guide: [
        { title: '지식을 고칠 때', items: ['정책이 바뀌면 그날 바로 해당 지식을 고치고 옛 문서는 내립니다.', '고친 뒤에는 4단계 테스트 30문항을 다시 돌려 오답이 생기지 않았는지 봅니다.', '숫자(금액·기간)가 든 문장은 원문 그대로 둡니다. AI는 원문에 있는 구절만 인용합니다.'] },
        { title: '상담원에게 연결됐을 때', items: [...HANDOFF.map(h => `${h.reason}: ${h.why}.`), 'AI가 정리한 문의 요약을 먼저 읽고 이어서 응대합니다. 고객에게 같은 질문을 다시 하지 않습니다.'] },
        { title: '매주 볼 것', items: ['상담원 연결 사유 중 "지식에 없는 문의"가 늘면 지식 추가 후보입니다.', '오답이 1건이라도 나오면 그 지식을 바로 확인합니다.'] },
      ],
      memo: [
        { title: '옛 문서와 현행 정책의 충돌을 자동으로 알려 주는 기능', text: `이번 고객사는 문서 ${D.DOCS.length}개 중 ${kb.conflicts.length}건이 충돌했다. 지식을 올릴 때 같은 항목의 값이 다르면 경고가 뜨면 세팅 시간이 줄어든다.` },
        { title: '주문번호 없이 들어온 조회 문의', text: '주문번호를 모르는 고객은 되묻기에서 이탈하기 쉽다. 로그인 고객은 최근 주문을 자동으로 불러오는 연동이 필요하다.' },
        { title: '누락 지식 후보 자동 수집', text: `"지식에 없는 문의"로 연결된 상담을 묶어 보여 주면 지식 추가 우선순위를 정하기 쉽다(이번에는 ${kb.gaps.length}종).` },
      ] };
  }

  // 전 과정을 한 번에 계산한다. dec: 컨설턴트의 결정(수정·충돌 해결·보류·추가), ai: AI 모드 산출물(없으면 규칙 기반)
  function pipeline(dec = {}, ai = g.AxAI || null) {
    const labels = ai && ai.labels || Object.fromEntries(D.LOGS.map(l => [l.id, classify(l.text)]));
    const diag = diagnose(labels, dec.fixes, ai && ai.types || {});
    const kb = knowledge(diag, dec);
    const test = runTests(kb, ai && ai.kbKey === kbKey(kb) ? ai.tests : null);
    const seg = segments(diag, dec.seg);
    return { mode: ai ? 'AI' : '규칙 기반', model: ai && ai.model || null, diag, kb, scripts: scripts(kb, ai && ai.scripts), handoff: HANDOFF, workflow: WORKFLOW,
      test, seg, messages: messages(kb, ai && ai.messages, dec.msgs), report: report(diag, kb, test, seg) };
  }
  // AI 테스트 응답은 그때의 지식 구성에서만 유효하다. 지식이 달라지면 규칙 기반으로 다시 돈다.
  const kbKey = kb => kb.active.map(a => a.id + ':' + a.body.length).join(',');

  g.Ax = { tokens, classify, diagnose, conflicts, knowledge, index, tools, orderApi, runTests, grade, segments, messages, checkMessage, report, pipeline, kbKey, handoffReason,
    HANDOFF, WORKFLOW, GROUPS, MESSAGES, REASONS, MIN_COVERAGE, ORDER_RE };
})(typeof window !== 'undefined' ? window : globalThis);
