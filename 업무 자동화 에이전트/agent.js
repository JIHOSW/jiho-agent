// AI 업무 에이전트(브라우저 쪽): Claude가 다음 행동(도구)을 고르면 여기서 실행하고 결과를 돌려주기를 목표를 마칠 때까지 되풀이한다.
// Claude 호출은 서버(api/agent.mjs)가 하고, 도구는 브라우저에 있는 메일·회의록·할 일을 다룬다. 메일을 보내는 도구는 없다.
(function (g) {
  'use strict';
  const MAX_TURNS = 20; // Claude에게 묻는 횟수 상한(무한 반복 방지)

  // 도구: Claude가 보낸 입력은 믿지 않고 여기서 다시 확인한다(없는 id면 오류로 돌려줌)
  function toolsFor(App) {
    const mail = id => { const m = App.byId(id); if (!m || m.kind !== '메일') throw new Error('그런 메일이 없습니다: ' + id); return m; };
    const meeting = id => { const m = App.byId(id); if (!m || m.kind !== '회의록') throw new Error('그런 회의록이 없습니다: ' + id); return m; };
    return {
      list_inbox: () => App.mails().map(m => ({id: m.id, from: `${m.fromName}${m.fromEmail ? ` <${m.fromEmail}>` : ''}`, org: m.org, subject: m.subject,
        preview: String(m.body).slice(0, 120), handled: !!App.closed(m.id), has_draft: !!App.draftOf(m.id)})),
      read_mail: ({mail_id}) => { const m = mail(mail_id); return {id: m.id, from: `${m.fromName} <${m.fromEmail || ''}>`, org: m.org, subject: m.subject, body: m.body}; },
      list_meetings: () => App.meetings().map(m => ({id: m.id, title: App.titleOf(m), date: m.date || App.TODAY, handled: !!App.closed(m.id)})),
      read_meeting: ({meeting_id}) => { const m = meeting(meeting_id); return {id: m.id, title: App.titleOf(m), date: m.date || App.TODAY, memo: m.memo}; },
      list_tasks: () => App.tasks.map(t => ({task: t.text, assignee: t.assignee, due: t.due, done: !!t.done, source: t.source})),
      add_task: input => { const t = App.addTaskAI(input); return {ok: true, task: t.text, assignee: t.assignee, due: t.due, needs_check: t.missing}; },
      draft_reply: ({mail_id, body}) => { mail(mail_id); App.setDraft(mail_id, body); return {ok: true, note: '초안을 저장했습니다. 보내기는 사람이 메일함에서 받는 사람을 확인하고 합니다.'}; },
      mark_done: ({item_id, summary}) => ({ok: true, changed: App.markDone(item_id, summary)}),
    };
  }

  // 한 번 실행. onEvent로 화면에 단계를 알린다: think(글), tool(도구 호출), result(결과), final(끝), error, usage
  async function run({goal, context, url, App, onEvent, signal, fetchImpl}) {
    const doFetch = fetchImpl || g.fetch.bind(g);
    const tools = toolsFor(App);
    const messages = [{role: 'user', content: `${context}\n\n목표: ${goal}`}];
    const usage = {input: 0, output: 0, cached: 0, turns: 0};
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      if (signal && signal.aborted) return onEvent({type: 'error', message: '사용자가 멈췄습니다'});
      let res, body;
      try {
        res = await doFetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({messages}), signal});
        body = await res.json().catch(() => ({}));
      } catch (e) {
        return onEvent({type: 'error', message: e.name === 'AbortError' ? '사용자가 멈췄습니다' : '에이전트 서버에 연결하지 못했습니다'});
      }
      if (!res.ok) return onEvent({type: 'error', message: body.error || `에이전트 서버 오류 (${res.status})`});
      const u = body.usage || {};
      usage.input += u.input_tokens || 0; usage.output += u.output_tokens || 0; usage.cached += u.cache_read_input_tokens || 0; usage.turns++;
      onEvent({type: 'usage', usage: {...usage}});
      if (body.stop_reason === 'refusal') return onEvent({type: 'error', message: 'AI가 이 요청을 처리하지 않겠다고 했습니다'});
      const content = Array.isArray(body.content) ? body.content : [];
      // 생각 블록까지 받은 그대로 대화에 붙인다(고치거나 빼면 다음 요청이 거절될 수 있음)
      messages.push({role: 'assistant', content});
      for (const b of content) if (b.type === 'text' && b.text.trim()) onEvent({type: 'think', text: b.text.trim(), final: body.stop_reason !== 'tool_use'});
      const uses = content.filter(b => b.type === 'tool_use');
      if (body.stop_reason !== 'tool_use' || !uses.length) {
        if (body.stop_reason === 'max_tokens') return onEvent({type: 'error', message: 'AI 답이 너무 길어 중간에 끊겼습니다'});
        return onEvent({type: 'final'});
      }
      // 한 번에 여러 도구를 고르면 모두 실행하고 결과를 한 메시지로 돌려준다
      const results = [];
      for (const call of uses) {
        onEvent({type: 'tool', id: call.id, name: call.name, input: call.input});
        let out, isError = false;
        try {
          if (!tools[call.name]) throw new Error('없는 도구입니다: ' + call.name);
          out = tools[call.name](call.input || {});
        } catch (e) { out = {error: e.message}; isError = true; }
        onEvent({type: 'result', id: call.id, name: call.name, output: out, error: isError});
        results.push({type: 'tool_result', tool_use_id: call.id, content: JSON.stringify(out), ...(isError ? {is_error: true} : {})});
      }
      messages.push({role: 'user', content: results});
    }
    onEvent({type: 'error', message: `${MAX_TURNS}번 안에 끝내지 못해 멈췄습니다. 지금까지 한 일은 저장되어 있습니다.`});
  }

  g.WorkAgent = {run, toolsFor, MAX_TURNS};
})(typeof window !== 'undefined' ? window : globalThis);
