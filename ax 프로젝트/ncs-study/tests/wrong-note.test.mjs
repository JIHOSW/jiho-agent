import test from 'node:test';
import assert from 'node:assert/strict';
import { retryPool, recordRetryAnswer, recordPracticeAnswer } from '../logic.js';

const qs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

test('retry pool has only saved questions, minus hidden', () => {
  const note = [{ id: 'a', streak: 0 }, { id: 'c', streak: 1 }];
  assert.deepEqual(retryPool(qs, note).map(q => q.id), ['a', 'c']);
  assert.deepEqual(retryPool(qs, note, ['a']).map(q => q.id), ['c']);
  assert.deepEqual(retryPool(qs, []), []);
});

test('2 correct in a row removes from note', () => {
  let n = [{ id: 'a', streak: 0 }];
  n = recordRetryAnswer(n, 'a', true);
  assert.deepEqual(n, [{ id: 'a', streak: 1 }]);
  n = recordRetryAnswer(n, 'a', true);
  assert.deepEqual(n, []);
});

test('wrong answer in between resets streak to 0', () => {
  let n = [{ id: 'a', streak: 0 }, { id: 'b', streak: 1 }];
  n = recordRetryAnswer(n, 'a', true);
  n = recordRetryAnswer(n, 'a', false);
  assert.deepEqual(n.find(w => w.id === 'a'), { id: 'a', streak: 0 });
  n = recordRetryAnswer(n, 'a', true);
  assert.equal(n.some(w => w.id === 'a'), true);
  assert.deepEqual(n.find(w => w.id === 'b'), { id: 'b', streak: 1 });
});

test('practice wrong answer on a noted question resets its streak', () => {
  const n = recordPracticeAnswer([{ id: 'a', streak: 1 }], { id: 'a' }, false);
  assert.deepEqual(n, [{ id: 'a', streak: 0 }]);
});
