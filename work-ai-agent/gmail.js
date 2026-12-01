// Gmail 연동: 브라우저가 Google 로그인(Google Identity Services)으로 받은 토큰으로 Gmail API를 직접 부른다.
// 서버를 거치지 않아 메일 내용이 다른 곳에 저장되지 않는다. 토큰은 메모리에만 두고(약 1시간), 받은 메일 목록만
// 이 탭의 sessionStorage에 둔다(탭을 닫으면 사라짐).
// 브라우저(<script src>)와 node:test 양쪽에서 쓰려고 모듈이 아닌 일반 스크립트로 둔다.
(function (g) {
  'use strict';
  // Google Cloud Console에서 만든 OAuth 클라이언트 ID(웹 애플리케이션). 비밀 값이 아니라 코드에 넣어도 된다.
  // 비어 있으면 Gmail 연결 버튼 대신 설정 방법을 보여 준다. 예: '1234-abc.apps.googleusercontent.com'
  const GOOGLE_CLIENT_ID = '986083934366-2evuu2nr75qsjhpn33mqd0mjfhan71t9.apps.googleusercontent.com';
  const SCOPES = 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send';
  const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
  const MAX_BODY = 3000; // 화면과 분류에 쓰는 본문 길이

  // ---- 순수 함수 (node:test로 시험) ----
  const b64urlToBytes = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const utf8b64 = s => { const b = new TextEncoder().encode(s); let x = ''; for (let i = 0; i < b.length; i += 0x8000) x += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(x); };
  const header = (msg, name) => ((msg.payload && msg.payload.headers) || []).find(h => h.name.toLowerCase() === name.toLowerCase())?.value || '';

  // "홍길동 <hong@a.com>" → {name, email}
  function parseFrom(v) {
    const m = String(v).match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
    if (m) return {name: m[1].trim() || m[2].trim(), email: m[2].trim()};
    const e = String(v).trim();
    return {name: e, email: e};
  }

  // HTML 메일만 있을 때 글자만 남긴다.
  // shortcut: 정규식으로 태그를 지우는 단순 변환, 표·인용이 복잡한 메일은 줄바꿈이 어색할 수 있음 → 필요하면 DOMParser로
  function htmlToText(h) {
    return String(h).replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n').replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
      .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // 메시지 본문: text/plain을 먼저, 없으면 text/html을 글자로. 둘 다 없으면 snippet
  function bodyOf(msg) {
    const find = (part, type) => {
      if (!part) return null;
      if (part.mimeType === type && part.body && part.body.data) return part.body.data;
      for (const p of part.parts || []) { const r = find(p, type); if (r) return r; }
      return null;
    };
    const dec = d => new TextDecoder('utf-8').decode(b64urlToBytes(d));
    const plain = find(msg.payload, 'text/plain');
    const html = plain ? null : find(msg.payload, 'text/html');
    const text = plain ? dec(plain) : html ? htmlToText(dec(html)) : '';
    return (text || msg.snippet || '').replace(/\r\n/g, '\n').trim().slice(0, MAX_BODY);
  }

  // Gmail 메시지 → 화면이 쓰는 메일 항목(가상 메일과 같은 모양)
  function toItem(msg) {
    const from = parseFrom(header(msg, 'From'));
    const domain = (from.email.split('@')[1] || '').split('.')[0];
    return {
      id: 'g_' + msg.id, kind: '메일', live: true,
      gmailId: msg.id, threadId: msg.threadId, messageId: header(msg, 'Message-ID'),
      org: domain || from.name, fromName: from.name, fromEmail: from.email,
      subject: header(msg, 'Subject') || '(제목 없음)', body: bodyOf(msg),
      date: msg.internalDate ? new Date(Number(msg.internalDate)).toISOString().slice(0, 10) : '',
    };
  }

  // 보낼 메일(RFC 2822) → Gmail API의 raw(base64url). 제목·본문은 UTF-8, 답장이면 같은 스레드로 묶는 헤더를 붙인다.
  function buildRaw({to, cc = [], subject, body, inReplyTo}) {
    const clean = s => String(s).replace(/[\r\n]+/g, ' '); // 헤더 줄바꿈 주입 막기
    const lines = [
      `To: ${to.map(clean).join(', ')}`,
      ...(cc.length ? [`Cc: ${cc.map(clean).join(', ')}`] : []),
      `Subject: =?UTF-8?B?${utf8b64(clean(subject))}?=`,
      ...(inReplyTo ? [`In-Reply-To: ${clean(inReplyTo)}`, `References: ${clean(inReplyTo)}`] : []),
      'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '',
      utf8b64(String(body)).replace(/.{76}/g, '$&\r\n'),
    ];
    return utf8b64(lines.join('\r\n')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  // ---- 브라우저 전용: 로그인 · API 호출 ----
  let token = null, tokenUntil = 0;
  const KEY = 'work-ai-agent:gmail';
  const loadGis = () => new Promise((ok, fail) => {
    if (g.google && g.google.accounts && g.google.accounts.oauth2) return ok();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => ok(); s.onerror = () => fail(new Error('Google 로그인 스크립트를 불러오지 못했습니다'));
    document.head.appendChild(s);
  });
  // 버튼 클릭 안에서 불러야 팝업이 막히지 않는다
  async function signIn() {
    if (token && Date.now() < tokenUntil) return token;
    if (!GOOGLE_CLIENT_ID) throw new Error('Google 클라이언트 ID가 설정되지 않았습니다');
    await loadGis();
    return new Promise((ok, fail) => {
      const client = g.google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID, scope: SCOPES,
        callback: r => {
          if (r.error) return fail(new Error(r.error === 'access_denied' ? '권한을 허용하지 않았거나, 이 계정이 시연용 테스트 사용자로 등록되어 있지 않습니다' : 'Google 로그인 실패: ' + r.error));
          token = r.access_token; tokenUntil = Date.now() + (Number(r.expires_in) - 60) * 1000;
          ok(token);
        },
        error_callback: e => fail(new Error(e && e.type === 'popup_closed' ? '로그인 창을 닫았습니다' : '로그인 창을 열지 못했습니다(팝업 차단 확인)')),
      });
      client.requestAccessToken();
    });
  }
  async function api(path, init = {}) {
    const res = await fetch(API + path, {...init, headers: {Authorization: 'Bearer ' + token, ...(init.headers || {})}});
    if (res.status === 401) { token = null; throw new Error('Google 로그인이 만료되었습니다. 다시 연결해 주세요'); }
    if (!res.ok) { const b = await res.json().catch(() => ({})); throw new Error((b.error && b.error.message) || `Gmail API 오류 (${res.status})`); }
    return res.json();
  }
  // 최근 받은편지함(기본 14일, 20통)을 읽어 sessionStorage에 둔다
  async function fetchInbox({days = 14, max = 20} = {}) {
    await signIn();
    const q = `in:inbox newer_than:${days}d -category:promotions -category:social`;
    const [profile, list] = await Promise.all([api('/profile'), api(`/messages?maxResults=${max}&q=${encodeURIComponent(q)}`)]);
    const msgs = await Promise.all((list.messages || []).map(m => api(`/messages/${m.id}?format=full`)));
    const data = {email: profile.emailAddress, at: Date.now(), items: msgs.map(toItem)};
    try { sessionStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* 저장 막힘: 이 페이지에서만 */ }
    return data;
  }
  function cached() { try { return JSON.parse(sessionStorage.getItem(KEY)); } catch (e) { return null; } }
  function disconnect() {
    try { sessionStorage.removeItem(KEY); } catch (e) { /* 무시 */ }
    if (token && g.google && g.google.accounts) g.google.accounts.oauth2.revoke(token, () => {});
    token = null;
  }
  async function send(mail) {
    await signIn();
    return api('/messages/send', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({raw: buildRaw(mail), ...(mail.threadId ? {threadId: mail.threadId} : {})})});
  }

  g.Gmail = {configured: !!GOOGLE_CLIENT_ID, parseFrom, htmlToText, bodyOf, toItem, buildRaw, signIn, fetchInbox, cached, disconnect, send};
})(typeof window !== 'undefined' ? window : globalThis);
