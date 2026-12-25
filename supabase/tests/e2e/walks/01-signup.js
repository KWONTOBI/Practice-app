const { walk } = require('../lib');
walk('01-signup', async (t) => {
  const p = await t.phone('어른');
  await t.step('안내: 응원 탭 → 나이 묻기', async () => { await p.tab('응원'); await p.see('태어난 해와 달을 알려 주세요'); await p.shot('나이'); await p.layout('나이'); });
  await t.step('나이 빈칸 → 안내', async () => { await p.tap('다음'); await p.dlg('확인', { sees: '태어난', shot: '나이-빈칸' }); });
  await t.step('어른 나이 → 이메일', async () => { await p.age(1990, 5); await p.see('이메일로 로그인'); await p.shot('이메일'); await p.layout('이메일'); });
  await t.step('잘못된 이메일 → 안내', async () => { await p.fill('이메일 주소', 'abc'); await p.tap('인증번호 받기'); await p.dlg('확인', { sees: '이메일 주소를 다시 확인해 주세요' }); });
  await t.step('인증번호 받기', async () => { await p.fill('이메일 주소', 'Adult@Example.com '); await p.tap('인증번호 받기'); await p.see('인증번호 입력'); await p.see('adult@example.com'); await p.shot('인증번호'); await p.layout('인증번호'); });
  await t.step('틀린 번호 → 안내', async () => { t.expectErr.push(/otp_expired/, /status of 403/); await p.fill('인증번호', '999999'); await p.tap('확인'); await p.dlg('확인', { sees: '로그인하지 못했어요', shot: '틀린번호' }); });
  await t.step('맞는 번호 → 응원 약속', async () => { await p.fill('인증번호', '123456'); await p.tap('확인'); await p.see('응원 약속'); await p.shot('약속'); await p.layout('약속'); });
  await t.step('새로고침해도 약속 화면 유지', async () => { await p.page.reload(); await p.tab('응원'); await p.see('응원 약속'); });
  await t.step('약속 → 프로필', async () => { await p.tap('약속할게요'); await p.see('반가워요! 프로필을 만들어요'); await p.shot('프로필'); await p.layout('프로필'); });
  await t.step('닉네임 겹침 → 안내', async () => { await t.member('같은이름'); t.expectErr.push(/profiles_nickname_unique|status of 409/); await p.profile('같은이름'); console.log(await p.dlg('확인', { sees: /이미|다른/, shot: '닉네임겹침' })); });
  await t.step('프로필 저장 → 피드', async () => { await p.profile('토비_베이스', '드럼'); await p.btn('새로고침').first().waitFor(); await p.shot('피드-빈'); await p.layout('빈 피드'); });
  await t.step('목표 탭 계정 단추에 닉네임', async () => { await p.tab('목표'); await p.see('토비_베이스'); await p.tap('내 계정'); await p.see('adult@example.com'); await p.shot('계정창'); await p.layout('계정창'); console.log((await p.labels()).join('\n')); });
  await t.step('DB 확인', async () => { const r = await t.sql("select u.email, p.nickname, p.instrument from auth.users u join public.profiles p using (id) where nickname='토비_베이스'"); if (r[0]?.email !== 'adult@example.com' || r[0].instrument !== '드럼') throw new Error(JSON.stringify(r)); });
});
