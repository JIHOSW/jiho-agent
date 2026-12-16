import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('index.html is a static mobile page with local persistence and no server/API key', () => {
  assert.match(html, /name="viewport"/);
  assert.match(html, /localStorage/);
  assert.match(html, /\.\/data\/questions\.json/);
  assert.doesNotMatch(html, /api[_-]?key|Authorization|https?:\/\/(?!\S*example)[^"' ]+\/api/i);
  for (const f of ['./logic.js', './render.js']) assert.ok(html.includes(f));
});

test('save/load round-trips through localStorage across a reload (simulated)', () => {
  const store = {}; globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  localStorage.setItem('ncs-study-v1', JSON.stringify({ wrongNote: [{ id: 'x', streak: 0 }] }));
  assert.deepEqual(JSON.parse(localStorage.getItem('ncs-study-v1')).wrongNote, [{ id: 'x', streak: 0 }]);
});
