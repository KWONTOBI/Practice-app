// 마지막 고침 확인: 답을 잃은 바꾸기(VC-1), 재생 재시도(E2E-4), 사라진 글·사람(E2E-10, VC-3), 오류 줄 자리(E2E-5), 머리 단추·달 칸 배치
const { walk } = require('../lib');
const must = (c, m) => { if (!c) throw new Error(m); };
const EXP = /finish_post|my_post_for_goal|ERR_|not_found|status of 4|status of 5|http: 4|http: 5/;
const posts = (t) => t.sql('select id, status, visibility, audio_path from public.posts order by created_at');
const share = (p) => p.page.evaluate(() => { for (const k of Object.keys(localStorage)) { try { const v = JSON.parse(localStorage.getItem(k)); if (Array.isArray(v) && v[0]?.title) return v[0].share ?? null; } catch { /* */ } } return undefined; });
const alerts = async (p) => { let n = 0; while (await p.page.getByRole('alert').filter({ visible: true }).filter({ has: p.page.getByRole('button') }).count()) { n++; console.log('   알림', n, await p.dlg('확인')); if (n > 5) break; } return n; };

const setup = async (t) => {
  const p = await t.phone('나'); await p.signup('토비'); t.expectErr.push(EXP);
  await p.goalAdd({ vis: '모두' }); await p.record(1.5); await p.tap('이 연습 응원받기'); await p.tap('📤 올리기'); await p.dlg('확인', { sees: '올렸어요' }); await p.close();
  const old = (await posts(t))[0].id;
  await p.tap('녹음하기'); await p.dlg('다시 녹음'); await p.btn('녹음 멈추기').first().waitFor({ timeout: 15000 }); await p.page.waitForTimeout(1300); await p.tap('녹음 멈추기'); await p.page.waitForTimeout(700);
  return { p, old };
};
const swap = async (p) => { await p.tap(/녹음을 새로 했어요/); await p.tap('🔄 새 녹음으로 바꾸기'); await p.dlg('🔄 새 녹음으로 바꾸기'); return p.dlg('확인'); };

walk('15a-lost-answer-ok', async (t) => {
  const { p, old } = await setup(t);
  await t.step('바꾸기: 끝내기 답만 잃음 → 서버에 물어보고 성공으로', async () => {
    t.fault({ method: 'POST', path: 'rpc/finish_post', after: true, times: 1 }); const m = await swap(p); console.log('  ', m); must(/올렸어요/.test(m), m);
    const r = await posts(t); must(r.length === 1 && r[0].id !== old && r[0].status === 'ready', JSON.stringify(r)); const s = await share(p); must(s.postId === r[0].id && s.status === 'ready', JSON.stringify(s)); await p.close(); must(await p.hasBtn(/올린 목표예요/), '카드가 나눈 상태가 아님'); });
});
for (const how of ['목표지우기', '그만하기', '다시보기']) walk(`15b-lost-${{ 목표지우기: 'delete', 그만하기: 'stop', 다시보기: 'relink' }[how]}`, async (t) => {
  const { p, old } = await setup(t); let now;
  await t.step('바꾸기: 끝내기 답도, 물어보기도 잃음 → 폰은 옛 글만 앎', async () => {
    t.fault({ method: 'POST', path: 'rpc/finish_post', after: true, times: 9 }); t.fault({ method: 'POST', path: 'rpc/my_post_for_goal', drop: true, times: 99 }); const m = await swap(p); console.log('  ', m); must(/올리지 못했어요/.test(m), m);
    const r = await posts(t); now = r[0].id; must(r.length === 1 && now !== old && r[0].status === 'ready', JSON.stringify(r)); must((await share(p)).postId === old, '폰이 옛 글을 앎'); });
  if (how === '목표지우기') await t.step('못 물어보면 지운 척 안 함 → 인터넷이 돌아온 뒤 목표 지우기(글까지) → 서버 글도 없음', async () => {
    await p.close(); await p.tap('목표 지우기'); await p.dlg('올린 글까지 지우기'); console.log('   안 될 때:', await p.dlg('확인')); must((await posts(t)).length === 1 && await p.has('천천히 정확하게'), '목표만 사라짐');
    t.server.faults.length = 0; await p.tap('목표 지우기'); await p.dlg('올린 글까지 지우기'); await p.gone('천천히 정확하게'); must((await posts(t)).length === 0, '공개 글이 남음 ' + JSON.stringify(await posts(t))); const nf = async () => (await t.sql('select name from storage.objects')).map((x) => x.name.split('/')[1].slice(0, 8)); console.log('   남은 파일(옛 녹음, 답을 잃어 경로를 모름):', await nf()); await p.page.reload(); await p.tab('응원'); await p.page.waitForTimeout(1500); must((await nf()).length === 0, '주인 없는 파일이 안 치워짐 ' + (await nf())); });
  if (how === '그만하기') await t.step('응원 그만받기 → 서버 글도 없음', async () => {
    t.server.faults.length = 0; await p.close(); await p.tap(/녹음을 새로 했어요|올린 목표예요/); await p.tap('🗑 응원 그만받기'); await p.dlg('그만하기'); await p.page.waitForTimeout(1200); await alerts(p); must((await posts(t)).length === 0, '공개 글이 남음'); must((await share(p)) === null, '폰 기록 ' + JSON.stringify(await share(p))); });
  if (how === '다시보기') await t.step('탭을 갔다 오면 새 글로 다시 이어짐 → 지우면 글도 지워짐', async () => {
    t.server.faults.length = 0; await p.close(); await p.tab('튜너'); await p.tab('응원'); await p.tab('목표'); await p.page.waitForTimeout(1500); const s = await share(p); console.log('   폰', JSON.stringify(s)); must(s?.postId === now && s.status === 'ready', '안 이어짐'); must(await p.hasBtn(/녹음을 새로 했어요/), '새 녹음으로 바꾸기가 안 보임'); await p.shot('이어진카드');
    await p.tap('목표 지우기'); await p.dlg('올린 글까지 지우기'); await p.gone('천천히 정확하게'); must((await posts(t)).length === 0, '공개 글이 남음'); });
});

walk('15c-play-errors', async (t) => {
  const m = await t.member('글쓴이'); const a = await m.post('첫 글'); const b = await m.post('둘째 글'); const p = await t.phone('듣는이'); await p.signup('듣는이'); t.expectErr.push(EXP, /ORB/);
  await t.step('새 주소로도 안 됨 → 안내는 딱 한 번, 단추는 다시 [듣기]', async () => { t.fault({ method: 'GET', path: 'object/sign/recordings', status: 400, times: 99, body: { message: 'bad' } }); await p.inCard('둘째 글', '녹음 듣기'); await p.page.waitForTimeout(3500); await p.shot('재생실패'); const n = await alerts(p); must(n === 1, '알림 ' + n); must(await p.card('둘째 글').getByRole('button', { name: '녹음 듣기', exact: true }).count(), '단추가 안 돌아옴'); must(await p.has('둘째 글'), '글이 사라짐'); });
  await t.step('그다음 다시 누르면 재생됨', async () => { t.server.faults.length = 0; await p.inCard('둘째 글', '녹음 듣기'); const s = await p.waitPlaying(); console.log('  ', JSON.stringify(s)); must((await alerts(p)) === 0, '알림이 뜸'); });
  await t.step('주소가 만료됐는데 그사이 지워진 글 → 지워졌다고 한 번 알리고 목록에서 빠짐', async () => { const path = (await t.sql('select audio_path from public.posts where id = $1', [a]))[0].audio_path;
    await p.page.route(/object\/sign\/recordings.*token=/, async (r) => { await m.rpc('delete_post', { p_post_id: a }).catch(() => {}); await m.c.storage.from('recordings').remove([path]); await r.fulfill({ status: 400, body: '{}' }); }); await p.inCard('첫 글', '녹음 듣기'); console.log('  ', await p.dlg('확인', { sees: '지워졌거나 볼 수 없는' })); must((await alerts(p)) === 0, '알림이 또 뜸'); await p.gone('첫 글', { timeout: 2000 }); must(await p.has('둘째 글'), '다른 글까지 사라짐'); });
  void b;
});

walk('15d-people', async (t) => {
  const m = await t.member('드러머'); const p = await t.phone('나'); await p.signup('토비'); t.expectErr.push(EXP);
  await t.step('받은 요청을 보는 사이 취소 → 수락하면 "연습" 이 아닌 안내 + 줄이 사라짐', async () => { await m.rpc('send_friend_request', { p_nickname: '토비' }); await p.tap(/👥 친구/); await p.see('받은 요청'); const me = (await t.sql("select id from public.profiles where nickname='토비'"))[0].id; await m.rpc('cancel_friend_request', { p_to: me }); await p.tap('수락'); console.log('  ', await p.dlg('확인', { sees: '취소된 요청이거나' })); await p.gone('드러머', { sheet: true, timeout: 2500 }); await p.close(); });
  await t.step('탈퇴한 사람 차단·신고 → 안내 + 줄이 사라짐', async () => { await m.rpc('send_friend_request', { p_nickname: '토비' }); await p.tap(/👥 친구/); await p.see('받은 요청'); await m.rpc('delete_my_account'); await p.tap('더 보기 (신고·차단)'); await p.tap('차단', { sheet: true }); await p.dlg('차단하기'); console.log('  ', await p.dlg('확인', { sees: '찾을 수 없는 사람' })); await p.gone('드러머', { sheet: true, timeout: 2500 }); await p.close(); });
  await t.step('피드에서 탈퇴한 사람 차단 → 그 사람 글이 빠짐', async () => { const g = await t.member('떠난이'); await g.post('떠난 글 하나'); await g.post('떠난 글 둘'); await p.tap('새로고침'); await p.see('떠난 글 둘'); await g.rpc('delete_my_account'); await p.inCard('떠난 글 둘', '더 보기 (신고·차단)'); await p.tap('🚫 차단'); await p.dlg('차단하기'); console.log('  ', await p.dlg('확인', { sees: '찾을 수 없는 사람' })); await p.gone(/떠난 글/, { timeout: 2500 }); });
  await t.step('팀장이 아니게 된 뒤 [내보내기] → 안내 + 팀 목록 새로', async () => { const x = await t.member('팀친구'); await p.tap('🎺 팀', { nth: 0 }); await p.fill('팀 이름 (2~20자)', '토요일 밴드'); await p.tap('만들기'); await p.page.waitForTimeout(700); if (await p.page.getByRole('alert').filter({ visible: true }).count()) await p.dlg('확인'); const tm = (await t.sql('select id from public.teams'))[0].id; await t.sql('insert into public.team_members(team_id, user_id) values ($1,$2)', [tm, x.id]); await p.close(); await p.tap('🎺 팀', { nth: 0 }); if (!(await p.hasBtn('내보내기'))) await p.tapText('토요일 밴드'); await p.btn('내보내기').first().waitFor();
    await t.sql('update public.teams set owner_id = $1 where id = $2', [x.id, tm]); await p.tap('내보내기'); await p.dlg('내보내기'); console.log('  ', await p.dlg('확인')); await p.page.waitForTimeout(800); await p.shot('팀장아님'); must(!(await p.hasBtn('내보내기')), '내보내기가 남음'); });
});

walk('15e-layout', async (t) => {
  for (const [nick, w, loc] of [['토비기타', 390], ['토비베이스맨', 390], ['가나다라마바사아자차카타', 320], ['가나다라마바사아자차카타', 375], ['jazz_bassist', 390], ['토비베이스맨', 430]]) await t.step(`머리 단추 ${nick} ${w}`, async () => {
    await t.sql('delete from auth.users'); const p = await t.phone(`${w}`, { width: w }); const before = JSON.stringify(await p.layout(`로그인전${w}`)); await p.signup(nick); await p.tab('목표'); await p.page.waitForTimeout(400);
    const r = await p.page.evaluate(() => [...document.querySelectorAll('[role=button]')].filter((e) => /연습 기록|👤|Rig|⚙️/.test(e.innerText) && e.getBoundingClientRect().width && e.getBoundingClientRect().top < 260).map((e) => { const q = e.getBoundingClientRect(); return [e.innerText.replace(/\n/g, ' '), Math.round(q.left), Math.round(q.right)]; })); console.log('  ', w, before, JSON.stringify(r)); must(r.length >= 4 && r.every(([, a, b]) => a >= 0 && b <= w), '화면 밖'); await p.tap('연습 기록 보기'); await p.page.waitForTimeout(300); await p.shot(`머리${w}`); await p.ctx.close(); }, { optional: true });
  for (const w of [320, 360, 375, 390, 430]) await t.step(`태어난 달 ${w}`, async () => { const p = await t.phone(`달${w}`, { width: w }); await p.tab('응원'); await p.page.waitForTimeout(300); const r = await p.page.evaluate(() => [...document.querySelectorAll('[role=radio]')].filter((e) => /^\d+$/.test(e.innerText.trim()) && e.getBoundingClientRect().width).map((e) => e.getBoundingClientRect()).filter((b) => b.left >= 0 && b.right <= innerWidth - 8).length); must(r === 12, `다 보이는 달 ${r}/12`); await p.ctx.close(); }, { optional: true });
});
