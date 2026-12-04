// 웹사이트형 포트폴리오(site.html) 화면 검수: node check_site.cjs <패킷 폴더>
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
(async () => {
  const dir = path.resolve(process.argv[2]); const url = 'file://' + path.join(dir, 'site.html'); const out = path.join(dir, 'checks'); fs.mkdirSync(out, { recursive: true });
  const res = []; const rec = (n, ok, d = '') => { res.push(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? ' - ' + d : ''}`); };
  const b = await chromium.launch();
  for (const [name, w, h] of [['pc', 1440, 900], ['mobile', 390, 800]]) {
    const p = await b.newPage({ viewport: { width: w, height: h } }); const errs = [], ext = [];
    p.on('pageerror', e => errs.push(e.message)); p.on('request', r => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:')) ext.push(r.url()); });
    await p.emulateMedia({ reducedMotion: 'reduce' }); await p.goto(url); await p.waitForTimeout(400);
    const sw = await p.evaluate(() => document.documentElement.scrollWidth);
    rec(`${name} ${w}px 가로 넘침 없음`, sw <= w, `scrollWidth=${sw}`);
    rec(`${name} 스크립트 오류 없음`, errs.length === 0, errs.join('; '));
    rec(`${name} 외부 요청 없음`, ext.length === 0, ext.slice(0, 3).join(', '));
    const tabs = await p.$$('[role=tab]');
    if (tabs.length > 1) { const before = await p.textContent('#pin h3'); await tabs[1].click(); const after = await p.textContent('#pin h3');
      rec(`${name} 프로젝트 탭 전환`, before !== after && (await tabs[1].getAttribute('aria-selected')) === 'true'); await tabs[0].click(); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(500); }
    const noShot = []; for (let k = 0; k < tabs.length; k++) { await tabs[k].click(); await p.waitForTimeout(80);
      if (!(await p.evaluate(() => { const i = document.querySelector('#pin .shots img'); return !!i && i.complete && i.naturalWidth > 0; }))) noShot.push(k + 1); }
    if (tabs.length) await tabs[0].click();
    rec(`${name} 프로젝트마다 화면 사진`, noShot.length === 0, noShot.length ? `사진 없는 탭: ${noShot.join(', ')}` : `${tabs.length}개`);
    rec(`${name} 필수 섹션`, await p.evaluate(() => ['why', 'work', 'career', 'stack'].every(id => document.getElementById(id))));
    rec(`${name} 제목·타이핑 문구 표시`, (await p.textContent('h1')).trim().length > 0 && (await p.textContent('#ty')).trim().length > 0);
    await p.screenshot({ path: path.join(out, `site-${name}-first.png`) }); await p.screenshot({ path: path.join(out, `site-${name}-full.png`), fullPage: true });
    await p.close();
  }
  await b.close(); const fail = res.filter(r => r.startsWith('FAIL')).length;
  fs.writeFileSync(path.join(out, 'site-검수.txt'), res.join('\n') + `\n\n${res.length}개 중 ${res.length - fail}개 통과\n`);
  console.log(res.join('\n')); console.log(`\n${res.length}개 중 ${res.length - fail}개 통과`); process.exit(fail ? 1 : 0);
})();
