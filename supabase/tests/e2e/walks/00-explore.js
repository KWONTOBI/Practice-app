const { walk } = require('../lib');
// 화면을 둘러보기만 (문제 찾을 때 씀): 'explore' 를 적었을 때만 돎
if (process.argv.includes('explore')) walk('explore', async (t) => {
  const p = await t.phone('a');
  await p.tab('함께'); await p.age(1990, 5); await p.fill('이메일 주소', 'a@example.com'); await p.tap('인증번호 받기');
  const v = async (n) => console.log(n, JSON.stringify(await p.input('인증번호').inputValue()));
  await p.fill('인증번호', '999999'); await v('1'); await p.tap('확인'); await p.see('로그인하지 못했어요'); await v('2');
  await p.page.evaluate(() => { const e = document.querySelector('input[aria-label="인증번호"]'); for (const k of ['input', 'focus', 'blur', 'beforeinput']) e.addEventListener(k, (x) => console.log('EV', k, e.value, x.data ?? '')); });
  p.page.on('console', (m) => m.text().startsWith('EV') && console.log(m.text()));
  await p.tap('확인', { last: true }); await v('3');
  await p.fill('인증번호', '123456'); await v('5'); await p.page.waitForTimeout(300); await v('6'); await p.page.waitForTimeout(500); await v('7');
  await p.shot('x');
});
