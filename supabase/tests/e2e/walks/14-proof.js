const { walk } = require('../lib');
const must = (c, m) => { if (!c) throw new Error(m); };
walk('14a-agebypass', async (t) => {
  const mom = await t.member('엄마'); const p = await t.phone('가족폰');
  await t.step('이미 가입한 엄마가 새 폰에서 나이(어른) → 로그인 → 로그아웃', async () => { await p.tab('함께'); await p.age(1985, 5); await p.login(mom.email); await p.btn('새로고침').first().waitFor(); console.log('   폰의 나이 답:', await p.page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => /age/i.test(k))))); await p.logout(); });
  await t.step('같은 폰에서 9살 동생이 새 이메일로 → 나이를 다시 물음', async () => { await p.tab('함께'); await p.page.waitForTimeout(400); await p.shot('로그아웃뒤함께'); const year = p.input('태어난 해 (예: 2010)');
    must(await year.count() === 1, '로그아웃 뒤 나이를 안 물음'); must(!(await p.input('이메일').count()), '나이보다 먼저 이메일 칸이 보임');
    await p.page.reload(); await p.tab('함께'); await p.page.waitForTimeout(600); must(await year.count() === 1, '앱을 다시 켠 뒤 나이를 안 물음');
    await p.age(new Date().getFullYear() - 9, 5); await p.page.waitForTimeout(400); await p.shot('아홉살'); must(await p.has('보호자'), '9살인데 보호자 안내가 없음'); });
});
walk('14d-expired', async (t) => {
  const m = await t.member('글쓴이'); await m.post('주소가 만료될 글'); const p = await t.phone('듣는이'); await p.signup('듣는이');
  await t.step('첫 소리 요청만 400 (주소 만료) → 새 주소로 다시', async () => { await p.see('주소가 만료될 글'); t.fault({ method: 'GET', path: /object\/sign\/recordings/, status: 400, body: { error: 'InvalidJWT', message: '"exp" claim timestamp check failed' } }); const n = t.server.log.length; await p.inCard('주소가 만료될 글', '녹음 듣기'); await p.page.waitForTimeout(2500); console.log('  ', JSON.stringify(t.server.log.slice(n).map((x) => (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 110)).filter((x) => /sign/.test(x)))); console.log('   소리', JSON.stringify(await p.page.evaluate(() => window.__audios.map((a) => ({ t: a.currentTime, paused: a.paused, err: a.error?.code }))))); const al = p.page.getByRole('alert').filter({ visible: true }).filter({ has: p.page.getByRole('button') }); await p.shot('만료'); const had = await al.count(); console.log('   알림창:', (await al.count()) ? (await al.last().innerText()).replace(/\n+/g, ' / ') : '없음'); if (had) { await p.dlg('확인'); await p.inCard('주소가 만료될 글', '녹음 듣기'); await p.waitPlaying().then((x) => console.log('   한 번 더 누르면 재생', x.t), (e) => console.log('   한 번 더 눌러도', e.message.slice(0, 80))); } });
});
