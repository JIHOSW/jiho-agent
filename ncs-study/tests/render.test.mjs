import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderQuestion, renderTable } from '../render.js';

const qs = JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url)));

test('every table question renders a table with all header cells and rows beside passage and choices', () => {
  const withTable = qs.filter(q => q.table);
  assert.ok(withTable.length > 0);
  for (const q of withTable) {
    const h = renderQuestion(q);
    assert.equal((h.match(/<table/g) || []).length, 1);
    assert.equal((h.match(/<th>/g) || []).length, q.table.header.length);
    assert.equal((h.match(/<tr>/g) || []).length, q.table.rows.length + 1);
    assert.equal((h.match(/<td>/g) || []).length, q.table.rows.reduce((n, r) => n + r.length, 0));
    assert.equal((h.match(/data-choice=/g) || []).length, q.choices.length);
    assert.ok(h.includes('q-passage'));
  }
});

test('questions without a table render no table; cells are escaped', () => {
  const plain = qs.find(q => !q.table);
  assert.ok(!renderQuestion(plain).includes('<table'));
  assert.ok(renderTable({ header: ['<b>'], rows: [['a&b']] }).includes('&lt;b&gt;'));
  assert.ok(renderTable({ header: ['x'], rows: [['a&b']] }).includes('a&amp;b'));
});
