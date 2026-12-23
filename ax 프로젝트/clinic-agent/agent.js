// 상담 에이전트의 일하는 고리(브라우저 쪽). work-ai-agent/agent.js와 같은 방식:
// Claude에게 묻고(서버 api/agent.mjs) → 도구를 고르면 여기서 실행해 결과를 돌려주기를 Claude가 말로 답할 때까지 되풀이한다.
// 환자에게 나가는 답변과 예약 확정은 사람이 승인 카드에서 승인해야만 일어난다.
(function (g) {
  'use strict';
  const E = g.ClinicEngine; // engine.js를 먼저 불러야 한다
  const VERCEL_URL = 'https://jiho-agent-clinic-agent.vercel.app/'; // Vercel 프로젝트 jiho-agent-clinic-agent (Root Directory: clinic-agent)
  const URL_ = !g.location || !g.location.protocol.startsWith('http') ? ''
    : g.location.hostname.endsWith('github.io') ? (VERCEL_URL && VERCEL_URL + 'api/agent') : 'api/agent';
  const MAX_STEPS = 12;
  const MAX_REPLY_FAILS = 2; // 금지 표현 검사를 이만큼 못 넘으면 직원이 직접 답하도록 넘긴다
  const SLOT = /^\d{4}-\d{2}-\d{2} \d{2}:00$/;

  // Claude가 보낸 입력은 믿지 않고 여기서 다시 확인한다
  function toolsFor(Store, ui, id) {
    const q = qid => { if (qid !== id) throw new Error(`지금 처리 중인 문의는 ${id}입니다.`); return Store.inquiry(id); };
    return {
      read_inquiry: ({inquiry_id}) => { const x = q(inquiry_id); return {id: x.id, name: x.name, channel: x.channel, at: x.at, body: x.body, past_bookings: Store.bookingsOf(x.name)}; },
      classify_inquiry: input => { q(input.inquiry_id); Store.classify(id, input); return {ok: true}; },
      search_faq: ({query}) => { const hits = E.searchFaq(query, Store.faq()); Store.noteFaq(id, hits.map(f => f.id)); return hits.length ? hits : {found: 0, note: '맞는 FAQ가 없습니다. 내원 상담으로 안내하세요.'}; },
      request_reply_approval: async ({inquiry_id, body, faq_ids}) => {
        q(inquiry_id);
        const errors = E.checkReply(body, {faqIds: faq_ids, readFaq: Store.readFaq(id), urgent: Store.cls(id)?.urgency === '긴급'});
        if (errors.length) {
          if (Store.failReply(id) >= MAX_REPLY_FAILS) { Store.needsHuman(id); throw new Error('검사를 두 번 넘지 못해 직원이 직접 답하도록 넘겼습니다. 더 쓰지 말고 이 사실을 보고하세요. ' + errors.join(' ')); }
          throw new Error('보내기 전 검사에서 걸렸습니다. 고쳐서 다시 요청하세요. ' + errors.join(' '));
        }
        const r = await ui.approval({kind: 'reply', inquiry_id: id, body, faq_ids});
        Store.recordReply(id, r.approved ? {status: 'sent', body: r.body, faq_ids} : {status: 'rejected', body, note: r.note});
        return r.approved ? {approved: true, sent_body: r.body, edited: r.body !== body} : {approved: false, note: r.note || '직원이 보내지 않기로 했습니다.'};
      },
      find_slots: ({afternoon}) => ({slots: E.freeSlots(Store.booked(), Store.today(), {afternoon: !!afternoon})}),
      request_booking_approval: async ({inquiry_id, slot}) => {
        const x = q(inquiry_id);
        if (!SLOT.test(slot)) throw new Error('slot은 find_slots가 준 "YYYY-MM-DD HH:00" 형식이어야 합니다.');
        if (Store.booked().includes(slot)) throw new Error('이미 찬 시간입니다. find_slots로 다시 찾으세요.');
        const r = await ui.approval({kind: 'booking', inquiry_id: id, slot});
        if (!r.approved) return {approved: false, note: r.note || '직원이 예약하지 않기로 했습니다.'};
        if (Store.booked().includes(r.slot)) return {approved: false, note: '승인하는 사이에 그 시간이 찼습니다. 다른 시간을 제안하세요.'};
        const reminder = Store.book(r.slot, x.name, id);
        return {approved: true, slot: r.slot, reminder_at: reminder.at};
      },
    };
  }

  function repair(messages) {
    const last = messages[messages.length - 1];
    if (last && last.role === 'assistant' && Array.isArray(last.content) && last.content.some(b => b.type === 'tool_use')) messages.pop();
  }

  // 문의 하나를 맡긴다. ui: say(text), step(name, input)→{done(out, isError)}, approval(req)→Promise, error(msg)
  async function run(id, text, {url, Store, ui, signal, fetchImpl}) {
    const doFetch = fetchImpl || g.fetch.bind(g);
    const messages = Store.chat(id), tools = toolsFor(Store, ui, id);
    repair(messages);
    const last = messages[messages.length - 1];
    if (last && last.role === 'user') last.content = Array.isArray(last.content) ? [...last.content, {type: 'text', text}] : `${last.content}\n${text}`;
    else messages.push({role: 'user', content: text});
    Store.save();
    for (let i = 0; i < MAX_STEPS; i++) {
      if (signal && signal.aborted) return ui.error('멈췄습니다.');
      let res, body;
      try {
        res = await doFetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({messages}), signal});
        body = await res.json().catch(() => ({}));
      } catch (e) { return ui.error(e.name === 'AbortError' ? '멈췄습니다.' : 'AI 서버에 연결하지 못했습니다.'); }
      if (!res.ok) return ui.error(body.error || `AI 서버 오류 (${res.status})`);
      if (ui.usage) ui.usage(body); // 화면에 호출 수·토큰·모델 표시
      if (body.stop_reason === 'refusal') return ui.error('AI가 이 요청을 처리하지 않겠다고 했습니다. 직접 답해 주세요.');
      const content = Array.isArray(body.content) ? body.content : [];
      messages.push({role: 'assistant', content}); // 받은 그대로 붙인다(생각 블록을 고치면 다음 요청이 거절될 수 있음)
      Store.save();
      for (const b of content) if (b.type === 'text' && b.text.trim()) ui.say(b.text.trim());
      const uses = content.filter(b => b.type === 'tool_use');
      if (body.stop_reason !== 'tool_use' || !uses.length) return;
      const results = [];
      for (const call of uses) {
        const st = ui.step(call.name, call.input || {});
        let out, isError = false;
        try {
          if (!tools[call.name]) throw new Error('없는 도구입니다: ' + call.name);
          out = await tools[call.name](call.input || {});
        } catch (e) { out = {error: e.message}; isError = true; }
        st.done(out, isError);
        results.push({type: 'tool_result', tool_use_id: call.id, content: JSON.stringify(out), ...(isError ? {is_error: true} : {})});
      }
      messages.push({role: 'user', content: results});
      Store.save();
    }
    ui.error(`한 번에 ${MAX_STEPS}단계까지만 진행합니다.`);
  }

  g.ClinicAgent = {run, toolsFor, repair, MAX_STEPS, MAX_REPLY_FAILS, url: URL_};
})(typeof window !== 'undefined' ? window : globalThis);
