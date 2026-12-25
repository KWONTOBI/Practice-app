const { walk } = require('../lib');
walk('04-friends', async (t) => {
  const a = await t.phone('가람'); const b = await t.phone('나리');
  await t.step('두 사람 가입', async () => { await Promise.all([a.signup('가람이'), b.signup('나리나리')]); });
  await t.step('친구 창 + 없는 닉네임', async () => { await a.tap('👥 친구'); await a.shot('친구창'); await a.layout('친구 창'); await a.fill('친구 닉네임 (정확히)', '없는사람'); await a.tap('요청 보내기'); console.log('  ', await a.dlg('확인', { shot: '없는사람' })); });
  await t.step('나에게 요청', async () => { await a.fill('친구 닉네임 (정확히)', '가람이'); await a.tap('요청 보내기'); console.log('  ', await a.dlg('확인')); });
  await t.step('요청 보내기', async () => { await a.fill('친구 닉네임 (정확히)', '나리나리'); await a.tap('요청 보내기'); console.log('  ', await a.dlg('확인')); await a.see('나리나리'); await a.shot('보낸요청'); });
  await t.step('취소 → 다시 요청', async () => { await a.tap('취소'); await a.gone('나리나리', { sheet: true }); await a.fill('친구 닉네임 (정확히)', '나리나리'); await a.tap('요청 보내기'); await a.dlg('확인'); });
  await t.step('받는 쪽: 새로고침 뒤 숫자 표시', async () => { await b.tap('새로고침'); await b.page.waitForTimeout(500); await b.shot('받은표시'); console.log('  ', (await b.labels()).filter((x) => /친구/.test(x)).join(' ; ')); await b.tap(/친구/, { nth: 0 }); await b.see('가람이'); await b.shot('받은요청'); await b.layout('받은 요청'); });
  await t.step('수락 → 친구', async () => { await b.tap('수락'); await b.page.waitForTimeout(500); await b.shot('친구됨'); const r = await t.sql('select count(*) n from public.friendships'); console.log('  ', JSON.stringify(r)); await b.close(); });
  await t.step('친구만 글이 친구에게만 보임', async () => {
    const c = await t.member('다른사람'); await a.close(); await a.goalAdd({ goal: '친구만 볼 목표', vis: '친구만' }); await a.record(1.5); await a.tap('이 연습 응원받기'); await a.tap('📤 올리기'); await a.dlg('확인', { sees: '올렸어요' }); await a.close();
    await b.tap('새로고침'); await b.see('친구만 볼 목표'); await b.tap('친구', { role: 'radio' }); await b.see('친구만 볼 목표'); await b.shot('친구피드'); const f = await c.rpc('get_feed', { p_scope: 'all' }); if (f.length) throw new Error('남에게 보임'); });
  await t.step('친구 글 재생', async () => { await b.inCard('친구만 볼 목표', '녹음 듣기'); await b.waitPlaying(); });
  await t.step('친구 끊기 → 글이 안 보임', async () => { await b.tap(/친구/, { nth: 0 }); await b.see('가람이'); await b.tap(/더 보기|⋯/, { last: true }); await b.shot('친구메뉴'); await b.layout('친구 메뉴'); await b.tap('친구 끊기'); await b.dlg('친구 끊기', { sees: '친구를 끊을까요', shot: '끊기확인' }); await b.gone('가람이', { sheet: true }); await b.close(); await b.page.waitForTimeout(400); await b.shot('끊은뒤피드'); if (await b.has('친구만 볼 목표')) t.note('친구를 끊고 창을 닫은 뒤에도 피드에 친구만 글이 남아 있음 (새로고침 전)'); await b.tap('새로고침'); await b.gone('친구만 볼 목표'); });
  await t.step('친구 창에서 차단 → 상대 요청 막힘', async () => {
    t.expectErr.push(/status of 400|blocked|not_found/); await a.tab('응원'); await a.tap(/친구/, { nth: 0 }); await a.fill('친구 닉네임 (정확히)', '나리나리'); await a.tap('요청 보내기'); await a.dlg('확인'); await b.tap(/친구/, { nth: 0 }); await b.see('가람이'); await b.tap(/더 보기|⋯/, { last: true }); await b.tap('차단'); await b.dlg('차단하기', { sees: '가람이님을 차단할까요' }); await b.dlg('확인', { sees: '차단했어요' }); await b.shot('차단목록'); await b.layout('차단 목록');
    await a.close(); await a.tap(/친구/, { nth: 0 }); await a.page.waitForTimeout(500); if (await a.has('나리나리')) t.note('차단당한 쪽의 보낸 요청에 상대가 아직 보임'); await a.fill('친구 닉네임 (정확히)', '나리나리'); await a.tap('요청 보내기'); console.log('   차단당한 사람이 받는 안내:', await a.dlg('확인', { shot: '차단당함' })); });
  await t.step('차단 풀기', async () => { await b.tap('차단 풀기'); await b.page.waitForTimeout(600); const r = await t.sql('select count(*) n from public.blocks'); if (r[0].n !== '0') throw new Error(JSON.stringify(r)); await b.shot('차단품'); });
});
