import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AREAS, pickQuestion, grade, recordPracticeAnswer } from '../logic.js';

const qs = JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url)));

test('area pick only returns questions of that area', () => {
  for (const a of AREAS) for (let i = 0; i < 200; i++) assert.equal(pickQuestion(qs, a).area, a);
});

test('전체 draws from every area', () => {
  const seen = new Set();
  for (let i = 0; i < 500; i++) seen.add(pickQuestion(qs, '전체').area);
  assert.deepEqual([...seen].sort(), [...AREAS].sort());
});

test('pick is deterministic with rng and skips hidden; null if none', () => {
  const pool = qs.filter(q => q.area === '수리');
  assert.equal(pickQuestion(qs, '수리', [], () => 0).id, pool[0].id);
  assert.notEqual(pickQuestion(qs, '수리', [pool[0].id], () => 0).id, pool[0].id);
  assert.equal(pickQuestion(qs, '수리', pool.map(q => q.id)), null);
});

test('grade shows right/wrong, explanation and source', () => {
  const q = qs[0];
  const ok = grade(q, q.answer);
  assert.equal(ok.correct, true);
  assert.equal(ok.explanation, q.explanation);
  assert.equal(ok.source, q.source);
  const bad = grade(q, (q.answer + 1) % q.choices.length);
  assert.equal(bad.correct, false);
  assert.ok(bad.explanation && bad.source);
});

test('wrong answer auto-saved once with streak 0; correct leaves note alone', () => {
  const q = qs[0];
  let note = recordPracticeAnswer([], q, false);
  assert.deepEqual(note, [{ id: q.id, streak: 0 }]);
  assert.equal(recordPracticeAnswer(note, q, false).length, 1);
  assert.equal(recordPracticeAnswer([], q, true).length, 0);
});
