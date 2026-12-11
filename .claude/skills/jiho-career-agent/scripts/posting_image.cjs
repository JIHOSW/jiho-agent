// 채용공고 이미지 생성: node posting_image.cjs <posting.json>  → posting.png(기본형) + posting-brand.png(회사 톤·캐릭터형)
// assets/posting.html 틀에 JSON을 넣어 잡코리아·사람인 상세용 세로형 PNG(860px, 2배 해상도)를 만든다.
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path'); const assert = require('assert');
(async () => {
  const src = path.resolve(process.argv[2]);
  const A = path.join(__dirname, '..', 'assets'); const D = JSON.parse(fs.readFileSync(src, 'utf8'));
  for (const k of ['company', 'title', 'lead']) assert(D[k], `posting.json에 ${k}가 없음`);
  const font = 'data:font/woff2;base64,' + fs.readFileSync(path.join(A, 'fonts', 'PretendardVariable.woff2')).toString('base64');
  const b = await chromium.launch();
  for (const tpl of ['posting', 'posting-brand']) { const out = path.join(path.dirname(src), tpl + '.png');
  const html = fs.readFileSync(path.join(A, tpl + '.html'), 'utf8').replace('/*FONT*/', font).replace('/*DATA*/null', () => JSON.stringify(D).replace(/</g, '\\u003c'));
  const p = await b.newPage({ viewport: { width: 860, height: 1000 }, deviceScaleFactor: 2 });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.setContent(html); await p.evaluate(() => document.fonts.ready);
  const r = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight, sections: document.querySelectorAll('section').length, text: document.body.innerText,
    svgs: document.querySelectorAll('svg.p').length,
    over: [...document.querySelectorAll('.facts b,.steps li,h1,.bubble')].filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.textContent.slice(0, 20)) }));
  assert.deepStrictEqual(errs, [], '스크립트 오류'); assert(r.sw <= 860, `가로 넘침 ${r.sw}`); assert.deepStrictEqual(r.over, [], '칸을 넘치는 글자');
  for (const s of [...(D.must || []), ...(D.plus || []), ...(D.steps || []), ...(D.jobs || []).flatMap(j => j.items)]) assert(r.text.includes(s), `빠진 항목: ${s}`);
  if (tpl === 'posting-brand') assert(r.svgs >= 3, '캐릭터가 그려지지 않음');
  await p.screenshot({ path: out, fullPage: true }); await p.close();
  console.log(`${out}  860x${r.h} @2x, 섹션 ${r.sections}개, 검사 통과`); }
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
