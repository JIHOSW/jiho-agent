// 규정 검색·인용 검사·발췌 답변. 브라우저(<script src>)·서버 함수·시험·평가가 같은 코드를 쓴다(file:// 로 열어도 동작).
(function (g) {
  'use strict';
  const HEAD = /^제(\d+)조(?:의(\d+))?\((.+?)\)\s*(.*)$/;
  const K1 = 1.2, B = 0.75, TOP_K = 6;
  // 발췌 모드에서 이 값보다 질문과 덜 겹치면 "찾지 못함"으로 답한다. 평가셋(eval/questions.json)으로 정한 값.
  const MIN_COVERAGE = 0.4;

  // 한글은 낱말을 2글자씩 겹쳐 자른다(조사·어미가 붙어도 앞부분이 맞으면 걸리게). 영문·숫자는 낱말 그대로.
  function tokens(s) {
    const out = [];
    for (const w of String(s).toLowerCase().normalize('NFC').split(/[^가-힣a-z0-9]+/)) {
      if (!w) continue;
      if (!/[가-힣]/.test(w)) { out.push(w); continue; }
      for (let i = 0; i + 1 < w.length; i++) out.push(w.slice(i, i + 2));
    }
    return out;
  }
  // 질문에만 나오는 말투(되나요·얼마 등)는 검색 점수와 겹침 계산에서 뺀다.
  const STOP = new Set(tokens('어떻게 되나요 돼요 해요 하나요 인가요 있나요 있어요 얼마 얼마나 언제 무엇 뭐예요 알려 주세요 궁금 해도 써도 되는 가능한가요 할수 나요 까지 인지 맞죠 맞나요 회사 우리 지호IT 하면 하려면 해야 는데 으로 에서 받아요 받을 나오나요 필요해요 할때'));

  const norm = s => String(s).replace(/\s+/g, '').replace(/[.。]+$/, '');

  function parse(RULES, today) {
    const all = [];
    for (const r of RULES) {
      let cur = null;
      for (const line of r.body.trim().split('\n')) {
        const m = line.match(HEAD);
        if (m) {
          const tags = m[4], eff = tags.match(/\[시행 (\d{4}-\d{2}-\d{2})(?: ~ (\d{4}-\d{2}-\d{2}))?\]/), syn = tags.match(/\[동의어: ([^\]]+)\]/);
          const no = `제${m[1]}조${m[2] ? '의' + m[2] : ''}`;
          cur = { id: `${r.id}-${no}`, rule: r.id, ruleName: r.name, dept: r.dept, contact: r.contact, no, title: m[3],
            start: eff ? eff[1] : '0000-01-01', end: eff && eff[2] || null, synonyms: syn ? syn[1].split(',').map(s => s.trim()) : [], lines: [] };
          all.push(cur);
        } else if (cur && line.trim()) cur.lines.push(line.trim());
      }
    }
    for (const c of all) { c.text = c.lines.join('\n'); delete c.lines; c.current = c.start <= today && (!c.end || c.end >= today); }
    const current = all.filter(c => c.current);
    for (const c of current) {
      // 같은 조의 개정 전 조항 중 가장 최근 것
      c.prev = all.filter(o => o.id === c.id && o.end && o.end < today).sort((a, b) => b.end.localeCompare(a.end))[0] || null;
    }
    return { all, current };
  }

  function build(RULES, today) {
    const { all, current } = parse(RULES, today);
    const byId = Object.fromEntries(current.map(c => [c.id, c]));
    const docs = current.map(c => {
      const t = tokens([c.ruleName, c.title, c.title, c.synonyms.join(' '), c.text].join(' '));
      const tf = new Map(); for (const x of t) tf.set(x, (tf.get(x) || 0) + 1);
      return { c, tf, len: t.length };
    });
    const df = new Map(); for (const d of docs) for (const x of d.tf.keys()) df.set(x, (df.get(x) || 0) + 1);
    const N = docs.length, avg = docs.reduce((s, d) => s + d.len, 0) / N;
    const idf = x => Math.log(1 + (N - (df.get(x) || 0) + 0.5) / ((df.get(x) || 0) + 0.5));
    const maxIdf = idf('\u0000');
    // 규정 어디에도 없는 낱말(예: "주차")은 가장 드문 낱말만큼 무겁게 쳐서, 그런 낱말이 많을수록 겹침이 낮아지게 한다.
    const weight = x => df.has(x) ? idf(x) : maxIdf;
    const queryTokens = q => [...new Set(tokens(q))].filter(x => !STOP.has(x));

    function search(q, k = TOP_K) {
      const qt = queryTokens(q);
      const total = qt.reduce((s, x) => s + weight(x), 0);
      if (!total) return [];
      return docs.map(d => {
        let score = 0, hit = 0;
        for (const x of qt) {
          const f = d.tf.get(x); if (!f) continue;
          hit += weight(x);
          score += idf(x) * f * (K1 + 1) / (f + K1 * (1 - B + B * d.len / avg));
        }
        return { clause: d.c, score, coverage: hit / total };
      }).filter(h => h.score > 0).sort((a, b) => b.score - a.score).slice(0, k);
    }

    // 답변의 인용이 진짜인지 검사: 검색된 조항인지, 인용 문구가 원문에 그대로 있는지, 문장마다 인용이 있는지.
    function checkCites(answer, retrievedIds) {
      const errors = [];
      if (!answer || typeof answer.found !== 'boolean') return { ok: false, errors: ['답변 형식이 올바르지 않음'] };
      if (!answer.found) return { ok: true, errors };
      const sents = Array.isArray(answer.sentences) ? answer.sentences : [];
      if (!sents.length) errors.push('답변 문장이 없음');
      sents.forEach((s, i) => {
        const cites = Array.isArray(s.cites) ? s.cites : [];
        if (!cites.length) errors.push(`${i + 1}번째 문장에 인용이 없음`);
        for (const c of cites) {
          const cl = byId[c.id];
          if (!cl || !retrievedIds.includes(c.id)) errors.push(`근거로 받지 않은 조항 인용: ${c.id}`);
          else if (norm(c.quote).length < 4 || !norm(cl.text).includes(norm(c.quote))) errors.push(`원문에 없는 인용 문구: ${c.id} "${c.quote}"`);
        }
      });
      return { ok: !errors.length, errors };
    }

    function guessDept(q) {
      const d = g.RuleData.DEPTS.find(d => d.words.some(w => q.includes(w)));
      return d ? { dept: d.dept, contact: d.contact } : g.RuleData.FALLBACK_DEPT;
    }
    const refusal = q => ({ found: false, sentences: [], dept: guessDept(q) });

    // AI 없이 답하기: 질문과 가장 많이 겹치는 조항의 문장을 그대로 인용한다(지어낼 수 없으니 틀린 내용을 만들지 않는다).
    function extractive(q, hits) {
      if (!hits.length || hits[0].coverage < MIN_COVERAGE) return refusal(q);
      const picked = [hits[0]];
      const h2 = hits[1];
      if (h2 && h2.clause.rule !== hits[0].clause.rule && h2.coverage >= MIN_COVERAGE && h2.score >= 0.6 * hits[0].score) picked.push(h2);
      const qt = queryTokens(q);
      const sentences = picked.map(({ clause }) => {
        const parts = clause.text.split('\n').flatMap(l => l.replace(/^[①-⑩]\s*/, '').split(/\.\s+/).map((s, i, a) => i < a.length - 1 ? s + '.' : s)).filter(Boolean);
        const scored = parts.map(s => { const st = new Set(tokens(s)); return { s, v: qt.reduce((n, x) => n + (st.has(x) ? weight(x) : 0), 0) }; });
        const best = scored.reduce((a, b) => b.v > a.v ? b : a);
        return { text: best.s, cites: [{ id: clause.id, quote: best.s }] };
      });
      return { found: true, sentences };
    }

    // 답변에 쓴 조항 중 개정된 것이 있으면 "언제부터 바뀌었는지"를 알려 준다.
    function changes(answer) {
      const ids = [...new Set((answer.sentences || []).flatMap(s => (s.cites || []).map(c => c.id)))];
      return ids.map(id => byId[id]).filter(c => c && c.prev).map(c => ({ id: c.id, since: c.start, before: c.prev.text }));
    }

    return { all, clauses: current, byId, search, checkCites, extractive, refusal, changes, guessDept };
  }

  g.RuleRag = { build, tokens, TOP_K, MIN_COVERAGE };
})(typeof window !== 'undefined' ? window : globalThis);
