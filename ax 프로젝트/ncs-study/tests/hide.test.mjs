import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pickQuestion, hideQuestion, visibleQuestions, AREAS } from '../logic.js';

const path = new URL('../data/questions.json', import.meta.url);
const raw = readFileSync(path, 'utf8');
const data = JSON.parse(raw);
const questions = Array.isArray(data) ? data : data.questions;

test('hideQuestion adds id once and does not mutate input', () => {
  const a = [];
  const b = hideQuestion(a, 'x');
  assert.deepEqual(a, []);
  assert.deepEqual(hideQuestion(b, 'x'), ['x']);
});

test('hidden question never appears in practice or mock pool; JSON unchanged', () => {
  const target = questions[0];
  const hidden = hideQuestion([], target.id);
  for (const area of [...AREAS, '전체']) {
    for (let i = 0; i < 200; i++) {
      const q = pickQuestion(questions, area, hidden, Math.random);
      assert.ok(!q || q.id !== target.id);
    }
  }
  const pool = visibleQuestions(questions, hidden);
  assert.equal(pool.length, questions.length - 1);
  assert.ok(!pool.some(q => q.id === target.id));
  assert.equal(readFileSync(path, 'utf8'), raw);
  assert.ok(questions.some(q => q.id === target.id));
});
