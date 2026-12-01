// AI 비서 '누리'의 대화 처리(브라우저 쪽).
// 사람이 한 말마다: Claude에게 묻고(서버 api/agent.mjs) → 도구를 고르면 여기서 실행해 결과를 돌려주기를 Claude가 말로 답할 때까지 되풀이.
// 메일 보내기(request_send)는 사람이 승인 카드에서 받는 사람·내용을 확인하고 승인해야만 실제로 보낸다.
(function (g) {
  'use strict';
  // AI 서버 주소: Vercel에서 열면 같은 서버의 api/agent, GitHub Pages에서 열면 VERCEL_URL의 API.
  // Vercel 배포 주소가 정해지면 채운다. 예: 'https://work-ai-agent.vercel.app/'
  const VERCEL_URL = 'https://jiho-agent-work-ai-agent.vercel.app/';
  const URL_ = !g.location || !g.location.protocol.startsWith('http') ? ''
    : g.location.hostname.endsWith('github.io') ? (VERCEL_URL && VERCEL_URL + 'api/agent') : 'api/agent';
  const MAX_STEPS = 15; // 사람 말 하나에 Claude에게 묻는 횟수 상한(무한 반복 방지)
  const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

  // 도구: Claude가 보낸 입력은 믿지 않고 여기서 다시 확인한다(없는 id면 오류로 돌려줌)
  function toolsFor(Store, ui) {
    const S = () => Store.S;
    const mail = id => { const m = Store.byId(id); if (!m || m.kind !== '메일') throw new Error('그런 메일이 없습니다: ' + id); return m; };
    const meeting = id => { const m = Store.byId(id); if (!m || m.kind !== '회의록') throw new Error('그런 회의록이 없습니다: ' + id); return m; };
    return {
      list_inbox: () => Store.mails().map(m => ({id: m.id, from: `${m.fromName}${m.fromEmail ? ` <${m.fromEmail}>` : ''}`, subject: m.subject,
        preview: String(m.body).slice(0, 120), handled: !!S().closed[m.id], has_draft: !!S().drafts[m.id], sent: !!S().sent[m.id]})),
      read_mail: ({mail_id}) => { const m = mail(mail_id); return {id: m.id, from: `${m.fromName} <${m.fromEmail || ''}>`, subject: m.subject, body: m.body, draft: S().drafts[m.id] ? S().drafts[m.id].body : null}; },
      list_meetings: () => Store.meetings().map(m => ({id: m.id, title: Store.titleOf(m), date: m.date, handled: !!S().closed[m.id]})),
      read_meeting: ({meeting_id}) => { const m = meeting(meeting_id); return {id: m.id, title: Store.titleOf(m), date: m.date, memo: m.memo}; },
      list_tasks: () => S().tasks.map((t, i) => ({no: i + 1, task: t.text, assignee: t.assignee, due: t.due, done: !!t.done, source: t.source})),
      add_task: input => { const t = Store.addTask(input); return {ok: true, task: t.text, assignee: t.assignee, due: t.due, needs_check: t.missing}; },
      complete_task: ({task_no}) => { const t = Store.completeTask(task_no); return {ok: true, task: t.text}; },
      draft_reply: ({mail_id, body}) => { mail(mail_id); Store.setDraft(mail_id, body); return {ok: true, note: '초안을 저장했습니다(보내지 않음).'}; },
      mark_done: ({item_id, summary}) => ({ok: true, changed: Store.markDone(item_id, summary)}),
      // 사람 승인을 기다린다. ui.approval이 카드에서 수정·검사·발송까지 하고 결과를 돌려준다
      request_send: async input => {
        const orig = input.mail_id ? mail(input.mail_id) : null;
        const req = {
          mail_id: orig ? orig.id : null,
          to: (input.to && input.to.length ? input.to : orig && orig.fromEmail ? [orig.fromEmail] : []),
          cc: input.cc || [], subject: input.subject || (orig ? 'RE: ' + orig.subject : ''), body: input.body || '',
          threadId: orig && orig.live ? orig.threadId : null, inReplyTo: orig && orig.live ? orig.messageId : null,
        };
        const r = await ui.approval(req);
        if (!r.approved) return {approved: false, note: r.note || '사람이 보내지 않기로 했습니다.'};
        Store.recordSent(req.mail_id, {to: r.to, cc: r.cc, subject: r.subject, via: r.via});
        return {approved: true, via: r.via, to: r.to, cc: r.cc, subject: r.subject,
          note: r.via === 'gmail' ? 'Gmail로 보냈습니다.' : '사람의 메일 앱을 열었습니다. 실제 발송은 사람이 메일 앱에서 합니다.'};
      },
    };
  }

  // 중간에 끊긴 대화 정리: 도구 결과를 못 받은 마지막 Claude 답은 빼야 다음 요청이 올바른 순서가 된다
  function repair(messages) {
    const last = messages[messages.length - 1];
    if (last && last.role === 'assistant' && Array.isArray(last.content) && last.content.some(b => b.type === 'tool_use')) messages.pop();
  }

  // 사람의 말 하나를 처리한다. ui: nuri(text), step(name, input)→{done(out, isError)}, approval(req)→Promise, usage(u), error(msg)
  async function say(text, {url, Store, ui, signal, fetchImpl}) {
    const doFetch = fetchImpl || g.fetch.bind(g);
    const messages = Store.S.messages, tools = toolsFor(Store, ui);
    repair(messages);
    const last = messages[messages.length - 1];
    if (!messages.length) messages.push({role: 'user', content: `${Store.context()}\n[누리가 먼저 보낸 인사] ${Store.greeting()}\n\n${text}`});
    else if (last.role === 'user') last.content = Array.isArray(last.content) ? [...last.content, {type: 'text', text}] : `${last.content}\n${text}`; // 끊긴 도구 결과 뒤에 이어 붙임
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
      ui.usage(body.usage || {});
      if (body.stop_reason === 'refusal') return ui.error('이 요청은 처리하지 않겠다고 했어요. 다르게 말해 주세요.');
      const content = Array.isArray(body.content) ? body.content : [];
      messages.push({role: 'assistant', content}); // 생각 블록까지 받은 그대로(고치거나 빼면 다음 요청이 거절될 수 있음)
      Store.save();
      for (const b of content) if (b.type === 'text' && b.text.trim()) ui.nuri(b.text.trim());
      const uses = content.filter(b => b.type === 'tool_use');
      if (body.stop_reason !== 'tool_use' || !uses.length) {
        if (body.stop_reason === 'max_tokens') ui.error('답이 너무 길어 중간에 끊겼어요.');
        return;
      }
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
    ui.error(`한 번에 ${MAX_STEPS}단계까지만 진행해요. "계속해 줘"라고 하면 이어서 할게요.`);
  }

  g.WorkAgent = {say, toolsFor, repair, EMAIL, MAX_STEPS, url: URL_};
})(typeof window !== 'undefined' ? window : globalThis);
