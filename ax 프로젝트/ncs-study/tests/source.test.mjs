import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const FILE = new URL('../data/questions.json', import.meta.url);

// Every question must carry a source so a takedown request can remove it by id.
export function sourceErrors(q) {
  const e = [];
  if (typeof q.source !== 'string' || !q.source.trim()) return [`${q.id}: source missing`];
  if (q.source === 'AI 생성') return e;
  if (!/^https?:\/\//.test(q.sourceUrl || '')) e.push(`${q.id}: non-AI source needs http(s) sourceUrl`);
  if (q.explanationIsAI !== true && q.explanationIsAI !== false) e.push(`${q.id}: explanationIsAI must be boolean`);
  return e;
}

test('validator rejects missing/blank source and URL-less external source', () => {
  assert.ok(sourceErrors({ id: 'a' }).length);
  assert.ok(sourceErrors({ id: 'b', source: ' ' }).length);
  assert.ok(sourceErrors({ id: 'c', source: 'site', explanationIsAI: false }).length);
  assert.equal(sourceErrors({ id: 'd', source: 'AI 생성' }).length, 0);
  assert.equal(sourceErrors({ id: 'e', source: 'site', sourceUrl: 'https://x.kr/1', explanationIsAI: false }).length, 0);
});

test('every question in the public bank has a source', { skip: !existsSync(FILE) }, () => {
  const qs = JSON.parse(readFileSync(FILE, 'utf8'));
  const ids = qs.map(q => q.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate ids');
  assert.deepEqual(qs.flatMap(sourceErrors), []);
});

// Every question has an explanation; an AI-generated question (source 'AI 생성') must flag its explanation as AI.
export function explanationErrors(q) {
  const e = [];
  if (typeof q.explanation !== 'string' || !q.explanation.trim()) e.push(`${q.id}: explanation missing`);
  if (q.source === 'AI 생성' && q.explanationIsAI !== true) e.push(`${q.id}: AI question needs explanationIsAI=true`);
  return e;
}

test('explanation validator flags missing text and unlabeled AI question', () => {
  assert.ok(explanationErrors({ id: 'a', source: 'x', explanation: '' }).length);
  assert.ok(explanationErrors({ id: 'b', source: 'AI 생성', explanation: 'e', explanationIsAI: false }).length);
  assert.equal(explanationErrors({ id: 'c', source: 'AI 생성', explanation: 'e', explanationIsAI: true }).length, 0);
});

test('every question has an original or AI-labeled explanation', { skip: !existsSync(FILE) }, () => {
  const qs = JSON.parse(readFileSync(FILE, 'utf8'));
  assert.deepEqual(qs.flatMap(explanationErrors), []);
});
