const { walk } = require('../lib');
walk('02-share', async (t) => {
  const p = await t.phone('나'); const post = async (w = '') => t.sql(`select id, title, visibility, status, audio_path, audio_ext, duration_sec, replaces_post_id from public.posts ${w} order by created_at`);
  const files = () => t.sql('select name from storage.objects order by name');
  await t.step('가입', () => p.signup('나누는사람'));
  await t.step('목표 쓰고 녹음', async () => { await p.goalAdd({ song: '첫 곡', vis: '모두' }); await p.shot('목표'); await p.record(2); await p.shot('녹음뒤'); await p.layout('목표 카드'); });
  await t.step('나누기 창 → 모두에게 올리기', async () => { await p.tap('이 연습 응원받기'); await p.shot('나누기창'); await p.layout('나누기 창'); await p.tap('📤 올리기'); await p.dlg('확인', { sees: '올렸어요', shot: '올렸어요' }); });
  await t.step('DB·파일 확인', async () => { const r = await post(); const f = await files(); console.log(JSON.stringify(r), JSON.stringify(f)); if (r.length !== 1 || r[0].status !== 'ready' || r[0].visibility !== 'public' || f[0]?.name !== r[0].audio_path) throw new Error('글/파일이 다름'); if (!(Number(r[0].duration_sec) >= 1)) throw new Error('길이 ' + r[0].duration_sec); });
  await t.step('카드가 나눈 상태로', async () => { await p.btn(/올린 목표예요/).first().waitFor(); await p.shot('나눈카드'); await p.layout('나눈 카드'); });
  await t.step('피드에 보이고 재생됨', async () => {
    await p.close(); await p.tab('응원'); await p.see('천천히 정확하게'); await p.shot('피드'); await p.layout('피드'); await p.inCard('천천히 정확하게', '녹음 듣기');
    const a = await p.waitPlaying(); console.log('   재생', JSON.stringify(a)); await p.shot('재생'); await p.layout('재생 중 카드');
    const g = t.server.log.filter((l) => l.m === 'GET' && /object\/sign/.test(l.p)); if (!g.length || a.src.startsWith('blob')) throw new Error('서버 파일을 안 들음'); console.log('   GET', JSON.stringify(g.map((l) => [l.st, l.range]))); });
  await t.step('목표 탭에서 공개 범위 → 우리팀만', async () => {
    await p.tab('목표'); await p.tap(/올린 목표예요/); await p.see('올린 연습 관리'); await p.tap('🌏 공개 범위 바꾸기'); await p.shot('범위바꾸기'); await p.layout('범위 바꾸기');
    if (await p.btn(/친구만/, { role: 'radio' }).count()) throw new Error('친구만이 아직 보임'); await p.tap('🎺 우리팀만', { role: 'radio' }); await p.see('아직 팀이 없어요'); await p.shot('팀없음'); if ((await p.btn('저장').last().getAttribute('aria-disabled')) !== 'true') throw new Error('저장이 켜져 있음'); await p.tap('취소'); await p.close();
    await p.tab('응원'); await p.tap(/팀/, { nth: 0 }); await p.fill('팀 이름 (2~20자)', '우리 밴드'); await p.tap('만들기'); await p.see('우리 밴드'); await p.close(); await p.tab('목표'); await p.tap(/올린 목표예요/); await p.tap('🌏 공개 범위 바꾸기');
    await p.tap('🎺 우리팀만', { role: 'radio' }); await p.tap('저장'); await p.see('공개 범위: 🎺 우리팀만'); const r = await post(); if (r[0].visibility !== 'team') throw new Error(r[0].visibility); await p.shot('우리팀만됨'); });
  await t.step('나만으로 바꾸기 → 물어보고, 취소하면 그대로', async () => { await p.tap('🌏 공개 범위 바꾸기'); await p.tap('🔒 나만', { role: 'radio' }); await p.shot('나만고름'); await p.layout('나만 고름'); await p.tap('저장'); await p.dlg('취소', { shot: '나만확인', sees: '응원을 그만 받을까요?' }); const r = await post(); if (r[0]?.visibility !== 'team') throw new Error(JSON.stringify(r)); await p.close(); });
  await t.step('다시 녹음 → 새 녹음으로 바꾸기', async () => {
    const before = (await post())[0]; await p.tap('녹음하기'); await p.dlg('다시 녹음', { shot: '다시녹음' }); await p.btn('녹음 멈추기').first().waitFor({ timeout: 15000 }); await p.page.waitForTimeout(3000); await p.tap('녹음 멈추기'); await p.btn('녹음 듣기').first().waitFor();
    await p.shot('바뀐카드'); await p.layout('녹음 바뀐 카드'); console.log((await p.labels()).filter((x) => /녹음|올린/.test(x)).join('\n'));
    await p.tap(/녹음을 새로 했어요/); await p.shot('바꾸기창'); await p.tap('🔄 새 녹음으로 바꾸기'); await p.dlg('🔄 새 녹음으로 바꾸기', { shot: '바꾸기확인' }); await p.dlg('확인', { sees: '올렸어요' });
    const r = await post(); const f = await files(); if (r.length !== 1 || r[0].id === before.id || r[0].status !== 'ready' || r[0].visibility !== 'team') throw new Error(JSON.stringify(r)); if (f.length !== 1 || f[0].name !== r[0].audio_path) throw new Error('옛 파일이 남음 ' + JSON.stringify(f)); await p.close(); });
  await t.step('나만으로 바꾸기 = 응원 그만받기 → 글·파일 삭제', async () => {
    await p.tap(/올린 목표예요/); await p.tap('🌏 공개 범위 바꾸기'); await p.tap('🔒 나만', { role: 'radio' }); await p.tap('저장'); await p.dlg('그만하기', { shot: '그만하기', sees: '응원을 그만 받을까요?' }); await p.btn('이 연습 응원받기').first().waitFor(); const r = await post(); const f = await files(); if (r.length || f.length) throw new Error(JSON.stringify([r, f])); await p.shot('그만한뒤'); });
  await t.step('서버 오류 뒤 이어서 올리기 (업로드 중 끊김)', async () => {
    t.expectErr.push(/ERR_EMPTY_RESPONSE|ERR_CONNECTION|requestfailed: POST \/storage/); t.fault({ method: 'POST', path: '^/storage/v1/object/recordings/', drop: true, times: 20 });
    await p.tap('이 연습 응원받기'); await p.see('응원을 받으려면 들려줄 사람을 골라 주세요'); await p.shot('나만이면못올림'); await p.layout('나만이면 못 올림'); if ((await p.btn('📤 올리기').last().getAttribute('aria-disabled')) !== 'true') throw new Error('나만인데 올리기가 켜져 있음');
    await p.tap('🌏 모두에게', { role: 'radio', sheet: true }); await p.tap('📤 올리기'); await p.dlg('확인', { sees: '올리지 못했어요', shot: '업로드끊김' }); await p.shot('끊긴뒤창'); t.server.faults.length = 0; await p.close(); await p.shot('끊긴뒤카드'); let r = await post(); if (r[0]?.status !== 'uploading') throw new Error(JSON.stringify(r));
    await p.tap(/이어서 올리기/); await p.see('올리지 못했어요').catch(() => {}); await p.tap('⚠️ 이어서 올리기', { last: true }); await p.dlg('확인', { sees: '올렸어요' }); r = await post(); if (r.length !== 1 || r[0].status !== 'ready') throw new Error(JSON.stringify(r)); await p.close(); });
  await t.step('끝내기(finish) 응답만 잃어버림 → 다시 눌러도 하나만', async () => {
    await p.goalAdd({ song: '둘째 곡', goal: '둘째 목표', vis: '모두' }); await p.record(1.5); t.fault({ method: 'POST', path: 'rpc/finish_post', status: 504, body: { message: 'gateway timeout' } }); t.expectErr.push(/504/);
    await p.tap('이 연습 응원받기'); await p.tap('📤 올리기'); await p.dlg('확인', { sees: '올리지 못했어요', shot: '끝내기실패' }); await p.tap('⚠️ 이어서 올리기', { last: true }); t.expectErr.push(/409|Duplicate|status of 400/); await p.dlg('확인', { sees: '올렸어요' }); await p.close();
    const r = await post("where title = '둘째 목표'"); if (r.length !== 1 || r[0].status !== 'ready') throw new Error(JSON.stringify(r)); });
  await t.step('내 글 탭 + 카드에서 그만하기', async () => { await p.tab('응원'); await p.tap('내 글', { role: 'radio' }); await p.see('둘째 목표'); await p.shot('내글'); await p.layout('내 글'); await p.inCard('둘째 목표', '더 보기'); await p.shot('내글메뉴'); await p.layout('내 글 메뉴'); await p.inCard('둘째 목표', '🗑 응원 그만받기'); await p.dlg('그만하기', { shot: '피드그만' }); await p.gone('둘째 목표'); });
  await t.step('목표 탭도 나눔 표시가 사라짐', async () => { await p.tab('목표'); await p.page.waitForTimeout(800); const n = await p.btn(/올린 목표예요/).count(); if (n !== 1) throw new Error('나눈 카드 ' + n); });
});
