const { walk, OTP } = require('../lib');
const REPO = process.env.REPO ?? require('path').resolve(__dirname, '../../../..');
// 말·너비·글자 크기별로 나눔 화면을 전부 돌며 그림과 잘림·겹침 검사
const CFG = { en: ['en-US', 'en'], ja: ['ja-JP', 'ja'], ru: ['ru-RU', 'ru'], ko: ['ko-KR', null] };
const NICK = { en: 'AnnaBassKwon', ja: 'Sakura_Bass1', ru: 'AnnaBassMeow', ko: '가나다라마바사아자차카타' };
const scaleText = (p, k) => p.page.evaluate((f) => { for (const e of document.querySelectorAll('*')) { if (e.dataset.sc) continue; const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()); if (!own && !/INPUT|TEXTAREA/.test(e.tagName)) continue; if (e.closest('[data-sc]')) continue; const s = getComputedStyle(e); e.dataset.sc = '1'; const fs = parseFloat(s.fontSize); const lh = parseFloat(s.lineHeight); e.style.setProperty('font-size', `${fs * f}px`, 'important'); if (lh) e.style.setProperty('line-height', `${lh * f}px`, 'important'); } }, k);
/** 글자끼리 겹침, 단추 밖으로 넘친 글자, 화면 밖 단추 */
const overlap = (p) => p.page.evaluate(() => {
  const out = []; const dlg = [...document.querySelectorAll('[role=dialog],[aria-modal=true]')].filter((d) => d.getBoundingClientRect().width).pop(); const root = dlg ?? document.body; const items = [];
  const seen = (e) => { for (let q = e; q && q !== document.body; q = q.parentElement) { const s = getComputedStyle(q); if (s.visibility === 'hidden' || s.opacity === '0' || s.display === 'none') return false; } return true; };
  for (const e of root.querySelectorAll('*')) { const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()); if (!own.length || !seen(e)) continue; const rg = document.createRange(); rg.selectNodeContents(e); const r = rg.getBoundingClientRect(); if (!r.width) continue; const b = e.closest('[role=button],[role=radio],[role=tab],[role=checkbox]'); items.push({ e, r, x: e.innerText.slice(0, 24).replace(/\n/g, ' ') });
    if (b) { const q = b.getBoundingClientRect(); if (r.left < q.left - 1.5 || r.right > q.right + 1.5 || r.top < q.top - 3 || r.bottom > q.bottom + 3) out.push(`단추 밖 글자 [${e.innerText.slice(0, 24)}] ${Math.round(r.left)}..${Math.round(r.right)} / ${Math.round(q.left)}..${Math.round(q.right)} h ${Math.round(r.height)}/${Math.round(q.height)}`); } }
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) { const a = items[i]; const b = items[j]; if (a.e.contains(b.e) || b.e.contains(a.e) || !!a.e.closest('[role=tab]') !== !!b.e.closest('[role=tab]')) continue; const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left); const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top); if (w > 3 && h > 5) out.push(`겹침 [${a.x}] × [${b.x}] ${Math.round(w)}x${Math.round(h)}`); }
  return [...new Set(out)].slice(0, 8);
});
const run = (lang, width, k = 1) => walk(`13-${lang}${k > 1 ? 'BIG' : width}`, async (t) => {
  const dict = CFG[lang][1] ? (await import(`${REPO}/src/i18n/locales/${CFG[lang][1]}.ts`))[CFG[lang][1]] : {}; const missing = new Set();
  const L = (s) => { if (CFG[lang][1] && !dict[s]) missing.add(s); return dict[s] ?? s; }; const F = (s, v) => L(s).replace(/\{(\w+)\}/g, (_, x) => v[x]);
  const height = 1000; const o = { width, height, locale: CFG[lang][0] };
  const snap = async (p, n) => { await p.page.waitForTimeout(250); if (k > 1) await scaleText(p, k); await p.shot(n); const keep = t.notes.length; const lay = await p.layout(n); t.notes.length = keep; const T = (x) => tabs.some((y) => x.includes(`[${y}]`)); const l2 = lay.filter((x) => first || !T(x)); if (l2.length) t.note(`배치 ${n}: ${l2.join(' ; ')}`); const ov = (await overlap(p)).filter((x) => first || !T(x)); first = false; if (ov.length) t.note(`겹침 ${n}: ${ov.join(' ; ')}`); };
  const tabs = ['목표', '튜너', '메트로놈', '플레이어', '응원'].map(L); let first = true; const close = async (p) => { await p.page.getByRole('dialog').filter({ visible: true }).last().getByRole('button', { name: L('닫기'), exact: true }).last().click(); await p.page.waitForTimeout(400); };
  const age = async (p, y) => { await p.fill(L('태어난 해 (예: 2010)'), String(y)); await p.tap('5', { role: 'radio' }); await p.tap(L('다음')); };
  const m = await t.member('드럼소라'); const other = await t.member('다른사람'); 
  await m.post('Autumn Leaves — slow, relaxed bass line with a metronome 🎶 틀리지 않기'.slice(0, 60)); const my = await other.post('Etude No. 3');
  await t.step('아이: 나이 → 보호자', async () => {
    const g = await t.phone('아이', o); await g.tab(L('응원')); await snap(g, '나이'); await age(g, new Date().getFullYear() - 9); await snap(g, '보호자안내');
    await g.tap(L('보호자가 왔어요')); await snap(g, '보호자1'); await g.fill(L('보호자 이메일'), `par${width}${lang}${k * 10}@example.com`); await g.tap(L('인증번호 받기')); await snap(g, '보호자2'); await g.input(L('인증번호')).fill(OTP);
    for (const c of ['위 내용을 읽고 자녀의 개인정보 수집·이용에 동의해요', '저는 이 자녀의 법정대리인(부모님 등)이에요']) await g.tap(L(c), { role: 'checkbox' });
    await g.page.evaluate(() => { for (const e of document.querySelectorAll('*')) if (e.scrollHeight > e.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(e).overflowY)) e.scrollTop = e.scrollHeight; }); await snap(g, '보호자3끝'); await g.tap(L('동의하기')); await g.see(L('✅ 동의가 끝났어요. 이제 폰을 자녀에게 돌려주세요.')); await snap(g, '동의끝'); await g.tap(L('자녀에게 돌려주기')); await snap(g, '아이로그인'); await g.ctx.close(); }, { optional: true });
  const p = await t.phone('어른', o);
  await t.step('어른: 로그인 → 약속 → 프로필', async () => {
    await p.tab(L('응원')); await age(p, 1990); await snap(p, '로그인'); await p.fill(L('이메일 주소'), `me${width}${lang}${k * 10}@example.com`); await p.tap(L('인증번호 받기')); await snap(p, '번호'); await p.fill(L('인증번호'), OTP); await p.tap(L('확인'));
    await p.btn(L('약속할게요')).waitFor(); await snap(p, '약속'); await p.tap(L('약속할게요')); await p.input(L('닉네임')).waitFor(); await snap(p, '프로필'); await p.fill(L('닉네임'), NICK[lang]); await p.tap(L('저장')); await p.btn(L('새로고침')).first().waitFor(); });
  await t.step('피드·카드 메뉴·신고·재생·거절', async () => {
    await p.see('Etude No. 3'); await snap(p, '피드'); await p.inCard('Etude No. 3', L('더 보기 (신고·차단)')); await snap(p, '메뉴'); await p.tap(L('🚩 신고')); await snap(p, '신고'); await p.tap(L('🚫 차단')).catch(() => {}); if (await p.hasBtn(L('취소'))) await p.tap(L('취소')); 
    await p.inCard('Etude No. 3', L('녹음 듣기')); await p.waitPlaying(); await snap(p, '재생'); await p.inCard('Etude No. 3', L('싫어요')); await p.page.waitForTimeout(400); await snap(p, '싫어요거절'); await p.dlg(L('확인'));
    await p.inCard('Etude No. 3', L('더 보기 (신고·차단)')); await p.tap(L('🚫 차단')); await snap(p, '차단창'); await p.dlg(L('취소')); });
  await t.step('친구·팀 창', async () => {
    const id = (await t.sql('select id from public.profiles where nickname = $1', [NICK[lang]]))[0].id; await m.rpc('send_friend_request', { p_nickname: NICK[lang] }); await other.rpc('send_friend_request', { p_nickname: NICK[lang] });
    await p.tap(L('👥 친구')); await p.page.waitForTimeout(500); await snap(p, '친구창'); await p.tap(L('수락'), { sheet: true }).catch((e) => t.note('친구 받기 단추: ' + e.message.split('\n')[0])); await p.page.waitForTimeout(400); await snap(p, '친구창2'); await close(p);
    await p.tap(L('🎺 팀')); await snap(p, '팀창'); await p.fill(L('팀 이름 (2~20자)'), 'Very Long Team Name1'); await p.tap(L('만들기')); await p.page.waitForTimeout(700); 
    const team = (await t.sql('select id from public.teams'))[0].id; await t.sql('insert into public.team_members(team_id, user_id) values ($1,$2)', [team, m.id]); await close(p); await p.tap(L('🎺 팀')); await p.page.waitForTimeout(500); await snap(p, '팀창2'); await close(p); void id; }, { optional: true });
  await t.step('나누기 창·관리 창·내 글', async () => {
    await p.tab(L('목표')); await p.fill(L('아티스트'), 'Bill Evans Trio'); await p.fill(L('곡 이름'), 'Autumn Leaves'); await p.fill(L('오늘의 목표'), 'Play the whole chorus without stopping'); await p.tap(L('추가'));
    await p.tap(L('녹음하기')); await p.btn(L('녹음 멈추기')).first().waitFor({ timeout: 15000 }); await p.page.waitForTimeout(1200); await p.tap(L('녹음 멈추기')); await p.btn(L('녹음 듣기')).first().waitFor(); await snap(p, '목표탭');
    await p.tap(L('이 연습 응원받기')); await snap(p, '나누기창'); await p.tap(new RegExp(L('모두에게')), { role: 'radio', sheet: true }).catch(() => {}); await p.tap(L('📤 올리기')); await p.page.waitForTimeout(1500); await snap(p, '올렸어요'); await p.dlg(L('확인'));
    if (!(await p.page.getByRole('dialog').filter({ visible: true }).count())) await p.tap(new RegExp(L('올린 목표예요').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))); await p.page.waitForTimeout(500); await snap(p, '관리창'); await p.tap(`🌏 ${L('공개 범위 바꾸기')}`); await snap(p, '관리창2'); await close(p);
    await p.page.getByRole('tab').last().click(); await p.page.waitForTimeout(400); await p.tap(L('새로고침')); await p.page.waitForTimeout(700); await snap(p, '내글피드'); await p.btn(L('더 보기')).first().click(); await p.tap(L('🌏 공개 범위')); await snap(p, '공개범위칸'); const c = p.page.locator('input').first(); void c; });
  await t.step('내 계정·탈퇴 창', async () => { await p.tab(L('목표')); await p.tap(L('내 계정')); await p.page.waitForTimeout(500); await snap(p, '계정'); await p.tap(L('회원 탈퇴'), { sheet: true }); await snap(p, '탈퇴창'); await p.dlg(L('취소')); });
  if (missing.size) t.note('번역 없음: ' + [...missing].join(' | '));
});
for (const l of ['en', 'ja', 'ru', 'ko']) for (const [w, k] of [[375, 1], [320, 1], [375, 1.3]]) if (!(l === 'ko' && w === 375 && k === 1)) run(l, w, k);
