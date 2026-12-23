// 규칙 엔진: AI가 아닌 코드로 확인하는 것들(FAQ 검색, 답변 금지 표현, 광고 금지 표현, 빈 시간, 사후관리 일정).
// 브라우저와 Node 시험이 같이 쓴다.
(function (g) {
  'use strict';

  // 한글 2글자 단위 + 낱말로 쪼갠다(형태소 분석기 없이 조사가 붙어도 걸리게)
  function tokens(s) {
    const out = [];
    for (const w of String(s).toLowerCase().match(/[가-힣a-z0-9]+/g) || []) {
      out.push(w);
      if (/[가-힣]/.test(w)) for (let i = 0; i + 2 <= w.length; i++) out.push(w.slice(i, i + 2));
    }
    return out;
  }

  // shortcut: 겹치는 토큰 수로만 순위를 매김, FAQ가 수백 개로 늘면 BM25나 임베딩 검색으로
  function searchFaq(query, faqs, k = 3) {
    const q = new Set(tokens(query));
    return faqs.map(f => ({f, score: tokens(f.title + ' ' + f.text).filter(t => q.has(t)).length + tokens(f.title).filter(t => q.has(t)).length}))
      .filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, k).map(x => x.f);
  }

  // 환자에게 나가는 답변에 들어가면 안 되는 표현: 진단·시술 권유·결과 장담·가격·할인 약속
  const REPLY_BANNED = [
    [/추천(드립|해\s*드립|합니다|드려요)/, '시술 권유'],
    [/(하시는|받으시는)\s*(게|것이)\s*(좋|낫)/, '시술 권유'],
    [/적합(합니다|해\s*보|하실)/, '시술 권유'],
    [/(으로|로)\s*보입니다/, '진단'],
    [/진단(입니다|됩니다|드립니다|드려요)/, '진단'],
    [/괜찮(을|으실)\s*거/, '증상에 대한 단정'],
    [/(걱정|문제)\s*(없|안\s*하셔도)/, '증상에 대한 단정'],
    [/\d[\d,]*\s*만?\s*원/, '가격 안내(대면 상담에서만 안내)'],
    [/할인|쿠폰|무료\s*시술/, '할인·혜택 약속'],
  ];

  // 답변 초안 검사. readFaq: 이번 대화에서 search_faq로 실제로 받은 FAQ id 목록
  function checkReply(body, {faqIds = [], readFaq = [], urgent = false} = {}) {
    const errors = [];
    for (const [re, why] of REPLY_BANNED) { const m = String(body).match(re); if (m) errors.push(`"${m[0]}" — ${why} 표현은 쓸 수 없습니다.`); }
    for (const id of faqIds) if (!readFaq.includes(id)) errors.push(`${id}는 search_faq로 찾은 FAQ가 아닙니다. 찾은 FAQ만 근거로 인용하세요.`);
    if (!faqIds.length) errors.push('근거 FAQ가 없습니다. search_faq로 찾은 FAQ를 faq_ids에 넣으세요.');
    if (urgent && !/02-000-0000|전화|내원/.test(body)) errors.push('긴급 문의 답변에는 병원 전화번호나 내원 안내가 있어야 합니다.');
    return errors;
  }

  // 의료광고 검사 규칙. 근거는 의료법 조문 번호이며, 법률 검토를 대체하지 않는다.
  const AD_RULES = [
    {id: 'exaggerate', level: '금지', re: /최고|최초|유일|1위|넘버\s*원|no\.?\s*1|독보적/gi, label: '객관적 사실을 과장하는 표현', basis: '의료법 제56조 제2항 제8호'},
    {id: 'compare', level: '금지', re: /(타|다른|어느)\s*병원(보다|과\s*달리)|타사\s*대비/g, label: '다른 의료기관과 비교하는 표현', basis: '의료법 제56조 제2항 제4호'},
    {id: 'guarantee', level: '금지', re: /부작용\s*(없|제로|0)|100\s*%|완벽(한|하게)?|통증\s*(없|제로)|흉터\s*(없|제로)|평생\s*유지/g, label: '효과를 장담하거나 부작용을 부정하는 거짓·오인 표현', basis: '의료법 제56조 제2항 제3호'},
    {id: 'testimonial', level: '금지', re: /후기|경험담|생생한|비포\s*애프터|before\s*&?\s*after|전후\s*사진/gi, label: '치료경험담 등 소비자를 오인하게 할 우려가 있는 표현', basis: '의료법 제56조 제2항 제2호'},
    {id: 'inducement', level: '주의', re: /할인|무료|공짜|이벤트가|선착순|\d+\s*%\s*(off|할인)/gi, label: '비용 할인·금품 제공으로 환자를 유인할 소지가 있는 표현', basis: '의료법 제27조 제3항 (심의기준 확인 필요)'},
  ];

  function checkAd(text) {
    const hits = [];
    for (const r of AD_RULES) for (const m of String(text).matchAll(r.re)) hits.push({rule: r.id, level: r.level, text: m[0], index: m.index, label: r.label, basis: r.basis});
    return hits.sort((a, b) => a.index - b.index);
  }

  // 날짜는 시간대 영향을 받지 않게 UTC로만 계산한다
  const addDays = (ymd, n) => { const d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const weekday = ymd => new Date(ymd + 'T00:00:00Z').getUTCDay();

  // 오늘 다음 날부터 평일 10~17시 정각 중 빈 시간. afternoon이면 13시 이후만
  function freeSlots(booked, today, {afternoon = false, count = 3, days = 14} = {}) {
    const taken = new Set(booked), out = [];
    for (let i = 1; i <= days && out.length < count; i++) {
      const d = addDays(today, i), w = weekday(d);
      if (w === 0 || w === 6) continue;
      for (let h = afternoon ? 13 : 10; h <= 17 && out.length < count; h++) {
        const s = `${d} ${String(h).padStart(2, '0')}:00`;
        if (!taken.has(s)) out.push(s);
      }
    }
    return out;
  }

  const reminderFor = (slot, name) => ({at: `${addDays(slot.slice(0, 10), -1)} 18:00`, to: name, type: '예약 리마인드', text: `${name}님, 내일 ${slot.slice(11)} 원장 상담 예약이 있습니다. 변경이 필요하시면 02-000-0000으로 연락 주세요.`});

  const AFTERCARE = [
    [1, '수술 다음 날', '어제 수술 받으시느라 고생 많으셨습니다. 냉찜질과 처방약 복용을 지켜 주시고, 심한 통증·출혈·열감이 있으면 바로 02-000-0000으로 연락 주세요.'],
    [7, '수술 1주', '수술 후 1주가 지났습니다. 실밥 제거·경과 확인 내원 일정을 확인해 주세요.'],
    [30, '수술 1개월', '수술 후 한 달이 지났습니다. 불편한 점이 있으면 경과 상담을 예약해 주세요.'],
  ];
  const aftercarePlan = s => AFTERCARE.map(([n, type, text]) => ({at: `${addDays(s.date, n)} 10:00`, to: s.name, type, text: `${s.name}님, ${text}`}));

  g.ClinicEngine = {tokens, searchFaq, checkReply, REPLY_BANNED, AD_RULES, checkAd, addDays, freeSlots, reminderFor, aftercarePlan};
})(typeof window !== 'undefined' ? window : globalThis);
