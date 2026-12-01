// 규정 에이전트의 도구: 정의(Claude에 보내는 JSON 스키마)와 실행 코드.
// 서버 에이전트 루프(api/agent.mjs), 화면의 예시 시나리오 재생·AI 미연결 모드(app.js), 시험이 같은 코드를 쓴다.
(function (g) {
  'use strict';
  const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
  const str = description => ({ type: 'string', description });

  function create(ix) {
    const { DEPTS, FALLBACK_DEPT } = g.RuleData;
    const depts = [...DEPTS, FALLBACK_DEPT];
    const DEFS = [
      { name: 'search_rules', strict: true,
        description: '사내 규정 조항을 낱말로 검색한다. 조항 ID·제목·시행일·본문 앞부분을 최대 6개 돌려준다. 결과가 없거나 맞지 않으면 표현을 바꿔 다시 검색한다.',
        input_schema: obj({ query: str('검색어. 예: "출장 숙박비"') }) },
      { name: 'read_clause', strict: true,
        description: '조항 본문 전체와 시행일, 개정 전 내용을 읽는다. 답에 인용할 조항은 반드시 이 도구로 먼저 읽어야 한다.',
        input_schema: obj({ id: str('search_rules가 준 조항 ID. 예: "여비-제5조"') }) },
      { name: 'calculate', strict: true,
        description: '금액·일수를 계산한다. 숫자, + - * /, 괄호만 쓴다. 암산하지 말고 이 도구를 쓴다.',
        input_schema: obj({ expression: str('예: "90000*2 + 25000*3"'), label: str('무엇을 계산하는지. 예: "2박 3일 숙박비+일비"') }) },
      { name: 'ask_user', strict: true,
        description: '질문이 모호해서 어떤 조항을 봐야 할지 정할 수 없을 때만 직원에게 되묻는다. 부르면 이번 차례가 끝난다.',
        input_schema: obj({ question: str('직원에게 할 질문(존댓말 한 문장)'), options: { type: 'array', items: { type: 'string' }, description: '직원이 고를 수 있는 짧은 보기 2~4개' } }) },
      { name: 'draft_inquiry', strict: true,
        description: '검색을 해 봐도 규정에 답이 없을 때, 추측으로 답하지 말고 담당 부서에 보낼 문의 초안을 쓴다. 직원이 승인해야 보내진다. 부르면 이번 차례가 끝난다.',
        input_schema: obj({ dept: { type: 'string', enum: depts.map(d => d.dept), description: '문의할 부서' }, title: str('문의 제목(30자 안팎)'), body: str('문의 본문. 직원이 무엇을 알고 싶은지, 규정에서 찾지 못했다는 점') }) },
      { name: 'final_answer', strict: true,
        description: '읽은 조항으로 답을 낸다. 문장마다 read_clause로 읽은 조항의 ID와, 그 조항 원문에서 글자 그대로 옮긴 구절(10~60자)을 단다. 인용 검사를 통과하면 차례가 끝나고, 실패하면 이유가 돌아오니 고쳐서 다시 부른다.',
        input_schema: obj({ sentences: { type: 'array', items: obj({ text: str('직원에게 하는 답 한 문장(존댓말)'), cites: { type: 'array', items: obj({ id: str('조항 ID'), quote: str('조항 원문에서 그대로 옮긴 구절') }) } }) } }) },
    ];

    const state = () => ({ read: [], trace: [], fails: 0 });
    const ok = (output, terminal = null) => ({ output, isError: false, terminal });
    const err = output => ({ output, isError: true, terminal: null });
    const clip = (s, n) => String(s || '').trim().slice(0, n);

    function exec(name, input, st) {
      input = input || {};
      switch (name) {
        case 'search_rules': {
          const query = clip(input.query, 100);
          const hits = ix.search(query);
          st.trace.push({ t: 'search', query, ids: hits.map(h => h.clause.id) });
          return ok(hits.length ? hits.map(({ clause: c }) => ({ id: c.id, 규정: c.ruleName, 제목: c.title, 시행: c.start, 개정됨: !!c.prev, 앞부분: c.text.slice(0, 60) })) : { 결과: '맞는 조항 없음' });
        }
        case 'read_clause': {
          const c = ix.byId[input.id];
          if (!c) { st.trace.push({ t: 'read', id: String(input.id), missing: true }); return err({ error: `없는 조항 ID: ${input.id}. search_rules가 준 ID를 쓴다.` }); }
          if (!st.read.includes(c.id)) st.read.push(c.id);
          st.trace.push({ t: 'read', id: c.id });
          return ok({ id: c.id, 규정: c.ruleName, 조: `${c.no}(${c.title})`, 시행: c.start, 담당: `${c.dept} ${c.contact}`, 본문: c.text,
            개정전: c.prev ? { 기간: `${c.prev.start} ~ ${c.prev.end}`, 본문: c.prev.text } : null });
        }
        case 'calculate': {
          const expression = clip(input.expression, 120), label = clip(input.label, 60);
          // 숫자·사칙연산·괄호만 허용한 뒤 계산한다(그 밖의 글자가 있으면 실행하지 않음).
          if (!/^[\d\s+\-*/().,]+$/.test(expression)) return err({ error: '숫자, + - * /, 괄호만 쓸 수 있다.' });
          let value;
          try { value = Function(`"use strict";return (${expression.replace(/,/g, '')})`)(); } catch { value = NaN; }
          if (typeof value !== 'number' || !isFinite(value)) return err({ error: '계산식이 올바르지 않다.' });
          value = Math.round(value * 100) / 100;
          st.trace.push({ t: 'calc', expression, label, value });
          return ok({ value });
        }
        case 'ask_user': {
          const question = clip(input.question, 200);
          const options = (Array.isArray(input.options) ? input.options : []).map(o => clip(o, 30)).filter(Boolean).slice(0, 4);
          if (!question) return err({ error: '질문이 비어 있다.' });
          st.trace.push({ t: 'ask' });
          return ok({ 상태: '직원에게 물었다' }, { kind: 'ask', question, options });
        }
        case 'draft_inquiry': {
          const d = depts.find(x => x.dept === input.dept);
          if (!d) return err({ error: `dept는 ${depts.map(x => x.dept).join(', ')} 중 하나.` });
          st.trace.push({ t: 'inquiry', dept: d.dept });
          return ok({ 상태: '직원 승인 대기' }, { kind: 'inquiry', dept: d.dept, contact: d.contact, title: clip(input.title, 60) || '규정 문의', body: clip(input.body, 600) });
        }
        case 'final_answer': {
          const answer = { found: true, sentences: Array.isArray(input.sentences) ? input.sentences : [] };
          const check = ix.checkCites(answer, st.read);
          st.trace.push({ t: 'check', ok: check.ok, errors: check.errors });
          if (!check.ok) { st.fails++; return err({ error: '인용 검사 실패. 읽은 조항의 원문 구절을 글자 그대로 옮겨 다시 final_answer를 부른다.', 이유: check.errors }); }
          return ok({ 상태: '답변 확정' }, { kind: 'answer', answer: { ...answer, changes: ix.changes(answer) } });
        }
        default:
          return err({ error: `없는 도구: ${name}` });
      }
    }

    // 에이전트가 끝내 답을 내지 못했을 때(거절·한도·인용 검사 반복 실패) 쓰는 문의 초안.
    function giveUp(q, st, reason) {
      const d = ix.guessDept(q);
      st.trace.push({ t: 'giveup', reason });
      return { kind: 'inquiry', dept: d.dept, contact: d.contact, title: `규정 문의: ${clip(q, 30)}`,
        body: `규정 에이전트가 아래 질문의 근거 조항을 찾지 못했습니다. 답변 부탁드립니다.\n\n질문: ${clip(q, 200)}` };
    }

    // AI 서버가 없을 때: 같은 도구를 정해진 순서로 쓴다(검색 → 조항 읽기 → 원문 발췌 답 → 인용 검사, 없으면 문의 초안).
    function offline(q) {
      const st = state();
      exec('search_rules', { query: q }, st);
      const a = ix.extractive(q, ix.search(q));
      if (!a.found) return { result: giveUp(q, st, 'no-match'), trace: st.trace, read: st.read };
      for (const s of a.sentences) for (const c of s.cites) exec('read_clause', { id: c.id }, st);
      const r = exec('final_answer', { sentences: a.sentences }, st);
      return { result: r.terminal || giveUp(q, st, 'cite-check-failed'), trace: st.trace, read: st.read };
    }

    return { DEFS, state, exec, giveUp, offline };
  }

  g.RuleTools = { create };
})(typeof window !== 'undefined' ? window : globalThis);
