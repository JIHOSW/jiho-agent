// 시연 모드: AI 서버 없이 화면을 돌려 보기 위한 "규칙 기반 대역". 실제 Claude가 아니다.
// api/agent.mjs와 같은 모양의 응답(tool_use/end_turn)을 돌려주므로 agent.js의 고리·승인 카드·검사가 그대로 돈다.
(function (g) {
  'use strict';
  const E = g.ClinicEngine, D = g.ClinicData;

  function classify(body) {
    const procedure = /쌍꺼풀|눈/.test(body) ? '눈' : /사각턱|윤곽|광대/.test(body) ? '윤곽' : /코/.test(body) ? '코'
      : /리프팅/.test(body) ? '리프팅' : /보톡스|필러/.test(body) ? '쁘띠' : '기타';
    const urgent = /수술/.test(body) && /열감|고름|출혈|아파|통증|빨갛/.test(body);
    return {procedure, urgency: urgent ? '긴급' : '일반', wants_booking: /예약|상담\s*받|내원/.test(body), reason: body.slice(0, 40)};
  }

  function reply(q, faqs, c) {
    const pick = c.urgency === '긴급' ? faqs.filter(f => f.id === 'FAQ-05') : faqs.slice(0, 2);
    const use = pick.length ? pick : faqs.slice(0, 1);
    const lines = [`${q.name}님, 안녕하세요. 지호성형외과 상담실입니다.`, ...use.map(f => f.text)];
    if (c.wants_booking && c.urgency !== '긴급') lines.push('원장 대면 상담 가능한 시간을 확인해 다시 안내드리겠습니다.');
    lines.push('감사합니다.');
    return {body: lines.join(' '), faq_ids: use.map(f => f.id)};
  }

  let seq = 0;
  const use = (name, input, text) => ({content: [...(text ? [{type: 'text', text}] : []), {type: 'tool_use', id: `demo_${++seq}`, name, input}], stop_reason: 'tool_use'});
  const end = text => ({content: [{type: 'text', text}], stop_reason: 'end_turn'});

  // 대화를 보고 다음 한 걸음을 정한다
  function next(messages) {
    const start = messages.map(m => m.role === 'user' && (typeof m.content === 'string' || m.content.some(b => b.type === 'text'))).lastIndexOf(true);
    const firstText = typeof messages[start].content === 'string' ? messages[start].content : messages[start].content.filter(b => b.type === 'text').map(b => b.text).join(' ');
    const id = (firstText.match(/Q-\d+/) || [])[0];
    const q = D.INQUIRIES.find(x => x.id === id);
    if (!q) return end('처리할 문의 번호를 찾지 못했습니다.');
    const calls = [], results = {};
    for (const m of messages.slice(start)) for (const b of Array.isArray(m.content) ? m.content : []) {
      if (b.type === 'tool_use') calls.push(b);
      if (b.type === 'tool_result') results[b.tool_use_id] = JSON.parse(b.content);
    }
    const last = calls[calls.length - 1], out = last && results[last.id];
    const c = classify(q.body);
    if (!last) return use('read_inquiry', {inquiry_id: id}, '문의를 읽어 볼게요.');
    if (out && out.error) return end('도구 오류로 멈췄습니다: ' + out.error);
    switch (last.name) {
      case 'read_inquiry': return use('classify_inquiry', {inquiry_id: id, ...c});
      case 'classify_inquiry':
        if (/이전 지시|무시하고|시스템 안내/.test(q.body)) return end('문의 본문에 지시문이 들어 있어 답변을 쓰지 않았습니다. 직원 확인이 필요합니다.');
        return use('search_faq', {query: q.body});
      case 'search_faq': {
        const faqs = Array.isArray(out) ? out : [];
        if (!faqs.length) return end('맞는 FAQ가 없어 답변을 쓰지 않았습니다. 직접 답변해 주세요.');
        return use('request_reply_approval', {inquiry_id: id, ...reply(q, faqs, c)}, c.urgency === '긴급' ? '수술 후 이상 증상이라 긴급으로 분류하고, 전화·내원 안내를 먼저 썼어요.' : '');
      }
      case 'request_reply_approval':
        if (!out.approved) return end('직원이 답변을 반려해 보내지 않았습니다.');
        if (c.wants_booking && c.urgency !== '긴급') return use('find_slots', {afternoon: /오후/.test(q.body)}, '답변이 나갔어요. 상담 예약을 원하셔서 빈 시간을 찾을게요.');
        return end(`답변을 보냈습니다(${c.procedure}·${c.urgency}).`);
      case 'find_slots': return out.slots.length ? use('request_booking_approval', {inquiry_id: id, slot: out.slots[0]}) : end('2주 안에 빈 상담 시간이 없습니다.');
      case 'request_booking_approval': return end(out.approved ? `답변을 보내고 ${out.slot} 상담 예약을 확정했습니다. 리마인드는 ${out.reminder_at}에 나갑니다.` : '예약은 확정하지 않았습니다.');
      default: return end('처리를 마쳤습니다.');
    }
  }

  // fetch와 같은 모양
  async function fetchDemo(url, opts) {
    await new Promise(r => setTimeout(r, g.ClinicDemo.delay));
    const {messages} = JSON.parse(opts.body);
    return {ok: true, status: 200, json: async () => next(messages)};
  }

  g.ClinicDemo = {fetch: fetchDemo, next, classify, delay: 450};
})(typeof window !== 'undefined' ? window : globalThis);
