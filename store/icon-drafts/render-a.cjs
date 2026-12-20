// 고른 아이콘 A를 앱에 쓰는 크기들로 그려서 assets/ 에 저장.
// 실행: NODE_PATH=$(npm root -g) node store/icon-drafts/render-a.cjs
const { chromium } = require('playwright');
const path = require('path');
const assets = path.join(__dirname, '../../assets');
const out = { icon: 'icon.png', fg: 'android-icon-foreground.png', bg: 'android-icon-background.png', mono: 'android-icon-monochrome.png', splash: 'splash-icon.png', fav: 'favicon.png' };
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1100, height: 1100 }, deviceScaleFactor: 1 });
  await p.goto('file://' + path.join(__dirname, 'icon-a.html'));
  await p.waitForTimeout(300);
  for (const [id, file] of Object.entries(out)) {
    await p.locator('#' + id).screenshot({ path: path.join(assets, file), omitBackground: true });
  }
  await b.close();
})();
