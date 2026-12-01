// 평가: eval/questions.json 40문항을 돌려 결과를 eval/result.js(성능 페이지가 읽음)에 쓴다.
//   node eval/run.mjs        발췌 모드(AI 없이 검색 + 문장 인용)
//   node eval/run.mjs --ai   AI 모드(api/answer.mjs와 같은 경로, ANTHROPIC_API_KEY 필요)
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('../rules.js'); require('../rag.js');
const { items, today } = JSON.parse(readFileSync(new URL('./questions.json', import.meta.url), 'utf8'));
const useAI = process.argv.includes('--ai');
const ix = globalThis.RuleRag.build(globalThis.RuleData.RULES, today);
const { answer } = useAI ? await import('../api/answer.mjs') : {};

export function grade(item, res, hitIds) {
  const cited = [...new Set((res.sentences || []).flatMap(s => s.cites.map(c => c.id)))];
  const answerable = item.expect.length > 0;
  const result = !answerable ? (res.found ? '잘못된 확답' : '거절 정답')
    : !res.found ? '놓침(거절)'
    : cited.some(id => item.expect.includes(id)) ? '정답' : '잘못된 확답';
  return { q: item.q, expect: item.expect, revision: !!item.revision, retrieved: hitIds.slice(0, 3), inTopK: answerable ? item.expect.some(id => hitIds.includes(id)) : null, cited, found: res.found, answer: (res.sentences || []).map(s => s.text).join(' '), result };
}

const rows = [];
let ms = 0;
for (const item of items) {
  const t0 = Date.now();
  const hits = ix.search(item.q);
  let res;
  if (useAI) { const [status, body] = await answer({ question: item.q }, process.env); if (status !== 200) throw new Error(`${status} ${body.error}`); res = body; }
  else res = ix.extractive(item.q, hits);
  ms += Date.now() - t0;
  rows.push(grade(item, res, hits.map(h => h.clause.id)));
}
const ans = rows.filter(r => r.expect.length), no = rows.filter(r => !r.expect.length);
const pct = (n, d) => Math.round(1000 * n / d) / 10;
const summary = {
  mode: useAI ? 'AI' : '발췌', measuredAt: new Date().toISOString().slice(0, 10), total: rows.length,
  answerable: ans.length, unanswerable: no.length,
  retrievalTopK: pct(ans.filter(r => r.inTopK).length, ans.length),
  correct: pct(ans.filter(r => r.result === '정답').length, ans.length),
  refusal: `${no.filter(r => r.result === '거절 정답').length}/${no.length}`,
  wrongConfident: rows.filter(r => r.result === '잘못된 확답').length,
  revisionCorrect: `${ans.filter(r => r.revision && r.result === '정답').length}/${ans.filter(r => r.revision).length}`,
  avgMs: Math.round(ms / rows.length), minCoverage: globalThis.RuleRag.MIN_COVERAGE, topK: globalThis.RuleRag.TOP_K,
};
writeFileSync(new URL('./result.js', import.meta.url), `// node eval/run.mjs 가 만든 파일. 손으로 고치지 않는다.\nwindow.EVAL_RESULT = ${JSON.stringify({ summary, rows }, null, 1)};\n`);
console.log(summary);
for (const r of rows) if (!['정답', '거절 정답'].includes(r.result)) console.log(r.result, '|', r.q, '| 검색', r.retrieved.join(','), '| 인용', r.cited.join(','));
