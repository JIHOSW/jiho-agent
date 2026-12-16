import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AREAS, MOCK_SECONDS, pickMockExam, gradeMock, applyMockResult } from '../logic.js';
const qs = JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url), 'utf8'));
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('10 minutes, 9 questions, 3 per area, unique', () => {
  assert.equal(MOCK_SECONDS, 600);
  const e = pickMockExam(qs);
  assert.equal(e.length, 9);
  for (const a of AREAS) assert.equal(e.filter(q => q.area === a).length, 3);
  assert.equal(new Set(e.map(q => q.id)).size, 9);
});

test('hidden questions are skipped', () => {
  const hidden = qs.filter(q => q.area === '수리').slice(0, 20).map(q => q.id);
  for (let i = 0; i < 20; i++) assert.ok(!pickMockExam(qs, hidden).some(q => hidden.includes(q.id)));
});

test('short area gives fewer questions', () => {
  const hidden = qs.filter(q => q.area === '수리').slice(1).map(q => q.id);
  assert.equal(pickMockExam(qs, hidden).filter(q => q.area === '수리').length, 1);
});

test('grading: score, per-area accuracy, unanswered wrong, wrong go to note', () => {
  const e = pickMockExam(qs);
  const ans = {};
  for (const q of e) if (q.area !== '문제해결') ans[q.id] = q.answer; // 문제해결 left blank (time ran out)
  const r = gradeMock(e, ans);
  assert.equal(r.score, 6);
  assert.equal(r.byArea['수리'].accuracy, 1);
  assert.equal(r.byArea['문제해결'].accuracy, 0);
  const note = applyMockResult([{ id: r.wrong[0].id, streak: 1 }], r);
  assert.equal(note.length, 3);
  assert.ok(note.every(w => w.streak === 0));
});

test('index.html wires the mock exam with a timer and auto-submit', () => {
  assert.match(html, /pickMockExam/);
  assert.match(html, /setInterval/);
  assert.match(html, /applyMockResult/);
});
