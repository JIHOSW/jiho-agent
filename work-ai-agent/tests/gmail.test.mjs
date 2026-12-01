// Gmail 연동의 순수 함수 시험: 실제 Google 로그인·API는 부르지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
createRequire(import.meta.url)('../gmail.js');
const G = globalThis.Gmail;

const b64url = s => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = s => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
const msg = (payload, extra = {}) => ({ id: 'abc', threadId: 't1', internalDate: String(Date.UTC(2026, 11, 1)), snippet: '미리보기', ...extra, payload });
const headers = [
  { name: 'From', value: '"최현우" <hyunwoo@seum.co.kr>' },
  { name: 'Subject', value: '견적서 요청' },
  { name: 'Message-ID', value: '<m1@seum.co.kr>' },
];

test('보낸 사람 파싱', () => {
  assert.deepEqual(G.parseFrom('"최현우" <hyunwoo@seum.co.kr>'), { name: '최현우', email: 'hyunwoo@seum.co.kr' });
  assert.deepEqual(G.parseFrom('<a@b.com>'), { name: 'a@b.com', email: 'a@b.com' });
  assert.deepEqual(G.parseFrom('a@b.com'), { name: 'a@b.com', email: 'a@b.com' });
});

test('메시지 → 메일 항목: 머리글·본문·회사명', () => {
  const it = G.toItem(msg({ mimeType: 'multipart/alternative', headers, parts: [
    { mimeType: 'text/plain', body: { data: b64url('오늘 중으로 견적서 부탁드립니다.\r\n감사합니다.') } },
    { mimeType: 'text/html', body: { data: b64url('<p>무시</p>') } },
  ] }));
  assert.equal(it.id, 'g_abc'); assert.equal(it.kind, '메일'); assert.equal(it.live, true);
  assert.equal(it.fromName, '최현우'); assert.equal(it.fromEmail, 'hyunwoo@seum.co.kr'); assert.equal(it.org, 'seum');
  assert.equal(it.subject, '견적서 요청'); assert.equal(it.messageId, '<m1@seum.co.kr>'); assert.equal(it.threadId, 't1');
  assert.equal(it.body, '오늘 중으로 견적서 부탁드립니다.\n감사합니다.');
  assert.equal(it.date, '2026-12-01');
});

test('본문: HTML만 있으면 글자만, 중첩 파트도 찾고, 없으면 snippet', () => {
  const html = msg({ mimeType: 'text/html', headers, body: { data: b64url('<style>x{}</style><div>안녕하세요&nbsp;<b>견적</b></div><br>A &amp; B') } });
  assert.equal(G.bodyOf(html), '안녕하세요 견적\n\nA & B');
  const nested = msg({ mimeType: 'multipart/mixed', headers, parts: [{ mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/plain', body: { data: b64url('안쪽 본문') } }] }] });
  assert.equal(G.bodyOf(nested), '안쪽 본문');
  assert.equal(G.bodyOf(msg({ mimeType: 'multipart/mixed', headers, parts: [] })), '미리보기');
  assert.equal(G.toItem(msg({ headers: [] })).subject, '(제목 없음)');
});

test('보낼 메일: UTF-8 제목·본문, 참조, 답장 헤더, 줄바꿈 주입 차단', () => {
  const raw = fromB64url(G.buildRaw({ to: ['a@x.com', 'b@x.com'], cc: ['c@x.com'], subject: 'RE: 견적서 요청', body: '안녕하세요.\n보내드립니다.', inReplyTo: '<m1@seum.co.kr>' }));
  const [head, body] = raw.split('\r\n\r\n');
  assert.match(head, /^To: a@x\.com, b@x\.com\r\nCc: c@x\.com\r\n/);
  const subj = head.match(/Subject: =\?UTF-8\?B\?([^?]+)\?=/)[1];
  assert.equal(Buffer.from(subj, 'base64').toString('utf8'), 'RE: 견적서 요청');
  assert.match(head, /In-Reply-To: <m1@seum\.co\.kr>\r\nReferences: <m1@seum\.co\.kr>/);
  assert.match(head, /Content-Type: text\/plain; charset=UTF-8/);
  assert.equal(Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8'), '안녕하세요.\n보내드립니다.');
  const evil = fromB64url(G.buildRaw({ to: ['a@x.com\r\nBcc: spy@evil.com'], subject: 'x', body: 'y' }));
  assert.doesNotMatch(evil, /\r\nBcc:/);
  assert.doesNotMatch(fromB64url(G.buildRaw({ to: ['a@x.com'], subject: 's', body: 'b' })), /Cc:|In-Reply-To/);
});
