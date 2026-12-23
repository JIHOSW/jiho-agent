// Pure practice-mode logic (no DOM, no storage access). Works in browser (window.NCS) and node (ESM import).
export const AREAS = ['의사소통', '수리', '문제해결'];

// area: one of AREAS or '전체'. hiddenIds/rng optional.
export function pickQuestion(questions, area, hiddenIds = [], rng = Math.random) {
  const pool = questions.filter(q => (area === '전체' || q.area === area) && !hiddenIds.includes(q.id));
  return pool.length ? pool[Math.floor(rng() * pool.length)] : null;
}

// Returns {correct, explanation, source, sourceUrl, aiExplanation}
export function grade(question, choiceIndex) {
  return {
    correct: choiceIndex === question.answer,
    explanation: question.explanation,
    aiExplanation: !!question.explanationIsAI,
    source: question.source,
    sourceUrl: question.sourceUrl
  };
}

// Wrong answer -> add to note (no duplicates, streak 0). Correct -> note unchanged. Pure: returns new array.
export function recordPracticeAnswer(wrongNote, question, correct) {
  if (correct) return wrongNote;
  const rest = wrongNote.filter(w => w.id !== question.id);
  return [...rest, { id: question.id, streak: 0 }];
}

// Reporting an error hides the question on this device only; returns a new id list (no duplicates). Question JSON is never touched.
export function hideQuestion(hiddenIds, id) {
  return hiddenIds.includes(id) ? hiddenIds : [...hiddenIds, id];
}

// Questions eligible for practice and mock exams (shared filter so every mode excludes hidden ones).
export function visibleQuestions(questions, hiddenIds = []) {
  return questions.filter(q => !hiddenIds.includes(q.id));
}

// Wrong-note retry: only saved (and non-hidden) questions.
export function retryPool(questions, wrongNote, hiddenIds = []) {
  const ids = new Set(wrongNote.map(w => w.id));
  return questions.filter(q => ids.has(q.id) && !hiddenIds.includes(q.id));
}

// Retry answer: correct -> streak+1, removed at 2; wrong -> streak 0. Pure.
export function recordRetryAnswer(wrongNote, id, correct) {
  return wrongNote.flatMap(w => {
    if (w.id !== id) return [w];
    const streak = correct ? w.streak + 1 : 0;
    return streak >= 2 ? [] : [{ id, streak }];
  });
}

export const MOCK_SECONDS = 600;

// Mock exam: 3 random non-hidden questions per area (fewer if an area runs short), in shuffled order.
export function pickMockExam(questions, hiddenIds = [], rng = Math.random) {
  const vis = visibleQuestions(questions, hiddenIds);
  const out = [];
  for (const area of AREAS) {
    const pool = vis.filter(q => q.area === area);
    for (let i = 0; i < 3 && pool.length; i++) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  }
  return out;
}

// answers: {questionId: choiceIndex}; unanswered counts wrong. Returns score, per-area accuracy and wrong questions.
export function gradeMock(exam, answers) {
  const byArea = {}; const wrong = []; let score = 0;
  for (const q of exam) {
    const a = byArea[q.area] ||= { correct: 0, total: 0, accuracy: 0 };
    a.total++;
    if (answers[q.id] === q.answer) { a.correct++; score++; } else wrong.push(q);
  }
  for (const a of Object.values(byArea)) a.accuracy = a.correct / a.total;
  return { score, total: exam.length, byArea, wrong };
}

// Submitted mock: wrong questions go into the wrong-answer note (streak 0).
export function applyMockResult(wrongNote, result) {
  return result.wrong.reduce((n, q) => recordPracticeAnswer(n, q, false), wrongNote);
}
