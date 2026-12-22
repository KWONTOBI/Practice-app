const { walk } = require('../lib');
// 좁은 폰·큰 폰·아이패드 너비와 긴 닉네임, 다른 언어에서 화면이 잘리지 않는지. 기준 화면은 이미 로그인한 상태(저장된 로그인)로 바로 엶
const NICK = '열두글자닉네임입니다요';
const visit = async (t, p, tag, tabs) => {
  const head = async (w) => { const bad = await p.page.evaluate(() => { const W = innerWidth; return [...document.querySelectorAll('[role=button],[role=tab],[role=radio]')].map((e) => ({ r: e.getBoundingClientRect(), n: (e.getAttribute('aria-label') || e.innerText).replace(/\n/g, ' ').slice(0, 30), e })).filter(({ r, e }) => { if (!r.width || (r.left >= -0.5 && r.right <= W + 0.5)) return false; for (let q = e.parentElement; q; q = q.parentElement) if (/auto|scroll/.test(getComputedStyle(q).overflowX) && q.scrollWidth > q.clientWidth + 1) return false; return true; }).map(({ r, n }) => `[${n}] ${Math.round(r.left)}..${Math.round(r.right)} / ${W}`); }); if (bad.length) t.note(`${tag} ${w}: 단추가 화면 밖 ${bad.join(' ; ')}`); await p.layout(`${tag} ${w}`); };
  await p.page.getByRole('tab').first().click(); await p.page.waitForTimeout(400); await p.shot(`${tag}-목표`); await head('목표');
  await p.page.getByRole('tab').last().click(); await p.page.waitForTimeout(600); await p.shot(`${tag}-함께`); await head('함께');
  for (const [i, n] of tabs) { await p.page.getByRole('button').filter({ visible: true }).nth(i).click(); await p.page.waitForTimeout(500); await p.shot(`${tag}-${n}`); await head(n); const d = p.sheet(); await d.getByRole('button').filter({ visible: true }).first().click(); await p.page.waitForTimeout(400); }
};
walk('10-layout', async (t) => {
  let state; let m;
  await t.step('긴 닉네임 회원 + 긴 제목 글 + 친구 요청 + 팀', async () => {
    m = await t.member('가나다라마바사아자차카타'); await m.post('아주 길고 긴 제목을 가진 연습 목표를 적어 봐요 아주 길고 긴 제목을 가진 연습 목표를 적어 봐요'.slice(0, 60));
    const p = await t.phone('기준'); await p.signup(NICK); await m.rpc('send_friend_request', { p_nickname: NICK }); await p.tap('🎺 팀'); await p.fill('팀 이름 (2~20자)', '스무글자짜리아주긴팀이름을지어봅시다요'); await p.tap('만들기'); await p.see('📨 코드 보내기'); await p.close();
    await p.goalAdd({ goal: '나눌 목표', vis: '모두' }); await p.record(1.2);
    state = await p.page.evaluate(() => ({ ...localStorage })); });
  for (const w of [320, 375, 390, 430, 820]) await t.step(`한국어 ${w}`, async () => { const p = await t.phone(`${w}`, { width: w, height: w < 350 ? 568 : w > 800 ? 1180 : 844, storage: state }); await visit(t, p, `${w}`, [[0, '친구창'], [1, '팀창']]); await p.ctx.close(); }, { optional: true });
  for (const [loc, w] of [['en-US', 375], ['de-DE', 375], ['ru-RU', 375], ['th-TH', 375], ['hi-IN', 375], ['ja-JP', 375], ['de-DE', 320]]) await t.step(`${loc} ${w}`, async () => { const p = await t.phone(`${loc}${w}`, { width: w, locale: loc, storage: state }); await visit(t, p, `${loc}${w}`, [[0, '친구창'], [1, '팀창']]); await p.ctx.close(); }, { optional: true });
});
// 가입 단계 화면을 작은 폰·다른 언어로
walk('10b-gate', async (t) => {
  for (const [loc, w] of [['ko-KR', 320], ['de-DE', 375], ['ru-RU', 320], ['th-TH', 375]]) await t.step(`가입 단계 ${loc} ${w}`, async () => {
    const p = await t.phone(`${loc}${w}`, { width: w, height: 667, locale: loc }); await p.page.getByRole('tab').last().click(); await p.page.waitForTimeout(400); await p.shot(`${loc}${w}-나이`); await p.layout(`${loc}${w} 나이`);
    const y = p.page.locator('input').filter({ visible: true }).last(); await y.fill(String(new Date().getFullYear() - 9)); await p.page.getByRole('radio', { name: '2', exact: true }).filter({ visible: true }).click(); await p.page.getByRole('button').filter({ visible: true }).first().click(); await p.page.waitForTimeout(400); await p.shot(`${loc}${w}-보호자안내`); await p.layout(`${loc}${w} 보호자안내`);
    await p.page.getByRole('button').filter({ visible: true }).first().click(); await p.page.waitForTimeout(400); const g = p.page.locator('input').filter({ visible: true }).last(); await g.fill(`p${w}${loc}@example.com`.toLowerCase()); await g.press('Enter'); await p.page.waitForTimeout(700); await p.page.locator('input').filter({ visible: true }).last().scrollIntoViewIfNeeded(); await p.shot(`${loc}${w}-보호자코드`); await p.layout(`${loc}${w} 보호자코드`); await p.ctx.close();
  }, { optional: true });
});
