// 아이콘 시안 3개를 1024px PNG로 그리고, 홈 화면 미리보기 한 장을 만든다.
const { chromium } = require('playwright') // 실행: node store/icon-drafts/render.cjs (결과 PNG는 이 폴더에 생김);
const fs = require('fs');
const dir = __dirname;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 1 });
  await p.goto('file://' + dir + '/icons.html');
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(300);
  for (const id of ['A', 'B', 'C']) {
    await p.locator('#' + id).screenshot({ path: `${dir}/icon-${id}.png` });
  }
  const img = (id) => 'data:image/png;base64,' + fs.readFileSync(`${dir}/icon-${id}.png`).toString('base64');
  const names = { A: 'A · 공책+도장', B: 'B · P&P 손글씨', C: 'C · 기타 피크' };
  const cell = (id) => `<div class="c"><img class="big" src="${img(id)}"><div class="row"><img class="mid" src="${img(id)}"><img class="sm" src="${img(id)}"></div><div class="n">${names[id]}</div><div class="lbl">Practice&amp;P's</div></div>`;
  const html = `<html><head><meta charset="utf-8"><style>
    body{margin:0;background:linear-gradient(160deg,#2b3a67,#6b4f8a);font-family:-apple-system,sans-serif;color:#fff}
    .w{display:flex;gap:40px;padding:50px 40px;justify-content:center}
    .c{display:flex;flex-direction:column;align-items:center;gap:14px}
    .big{width:300px;height:300px;border-radius:66px}
    .row{display:flex;gap:24px;align-items:center}
    .mid{width:120px;height:120px;border-radius:27px}.sm{width:60px;height:60px;border-radius:14px}
    .n{font-size:26px;font-weight:700}.lbl{font-size:18px;opacity:.85}
  </style></head><body><div class="w">${['A', 'B', 'C'].map(cell).join('')}</div></body></html>`;
  const q = await b.newPage({ viewport: { width: 1100, height: 640 }, deviceScaleFactor: 2 });
  await q.setContent(html);
  await q.screenshot({ path: `${dir}/icon-preview.png` });
  await b.close();
})();
