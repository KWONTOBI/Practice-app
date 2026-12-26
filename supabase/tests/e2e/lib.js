// 걷기(walk) 도우미: 화면을 사람처럼 눌러 보는 함수들
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const { startServer, OTP } = require('./server');
const { createClient } = require(`@supabase/supabase-js`);
const SHOTS = path.join(__dirname, 'shots');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

class Phone {
  constructor(t, name, page, ctx) { this.t = t; this.name = name; this.page = page; this.ctx = ctx; this.problems = []; }
  // ── 누르기·쓰기. name 은 글자(정확히) 또는 정규식
  btn(name, o = {}) { return this.page.getByRole(o.role ?? 'button', { name, exact: typeof name === 'string' }).filter({ visible: true }); }
  async tap(name, o = {}) { const l = o.sheet ? this.sheet().getByRole(o.role ?? 'button', { name, exact: typeof name === 'string' }).filter({ visible: true }) : this.btn(name, o); await (o.last ? l.last() : o.nth !== undefined ? l.nth(o.nth) : l.first()).click({ timeout: o.timeout ?? 8000 }); await this.page.waitForTimeout(o.wait ?? 150); }
  async tapText(text, o = {}) { const l = this.page.getByText(text, { exact: typeof text === 'string' && !o.loose }).filter({ visible: true }); await (o.last ? l.last() : l.first()).click({ timeout: o.timeout ?? 8000 }); await this.page.waitForTimeout(o.wait ?? 150); }
  input(label) { return this.page.locator(`input[placeholder="${label}"], textarea[placeholder="${label}"], input[aria-label="${label}"]`).filter({ visible: true }).last(); }
  async fill(label, v) { const i = this.input(label); await i.click({ timeout: 8000 }); await i.fill(v); }
  async see(text, o = {}) { const l = this.page.getByText(text, { exact: typeof text === 'string' && !!o.exact }).filter({ visible: true }).first(); await l.waitFor({ state: 'visible', timeout: o.timeout ?? 8000 }); return l; }
  async gone(text, o = {}) { const end = Date.now() + (o.timeout ?? 5000); while (Date.now() < end) { if (!(await this.has(text, o))) return; await this.page.waitForTimeout(100); } throw new Error(`아직 보임: ${text}`); }
  /** 맨 위에 열린 창(시트). {sheet:true} 를 주면 has·gone 이 뒤에 비치는 화면은 빼고 봄 */
  sheet() { return this.page.getByRole('dialog').filter({ visible: true }).last(); }
  async has(text, o = {}) { return (await (o.sheet ? this.sheet() : this.page).getByText(text).filter({ visible: true }).count()) > 0; }
  async hasBtn(name, o = {}) { return (await this.btn(name, o).count()) > 0; }
  async tab(name) { await this.page.getByRole('tab', { name, exact: true }).filter({ visible: true }).first().click({ timeout: 8000 }); await this.page.waitForTimeout(250); }
  async shot(n) { const dir = path.join(SHOTS, this.t.name); fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, `${String(++this.t.shotNo).padStart(2, '0')}-${n}.png`); await this.page.waitForTimeout(350); await this.page.screenshot({ path: f }); return f; }
  /** 화면에 보이는 글자 전부 (줄 단위) — 디버그용 */
  async text() { return this.page.evaluate(() => document.body.innerText); }
  async labels() { return this.page.evaluate(() => [...document.querySelectorAll('[role=button],[role=tab],[role=radio],[role=checkbox],button,input,textarea,[role=alert],[role=dialog]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height; }).map((e) => `${e.getAttribute('role') ?? e.tagName} | ${e.getAttribute('aria-label') ?? ''} | ${(e.innerText ?? '').replace(/\n/g, ' / ').slice(0, 70)} | ${e.getAttribute('placeholder') ?? ''}${e.getAttribute('aria-disabled') === 'true' ? ' (꺼짐)' : ''}`)); }
  /** 배치 검사: 화면 밖으로 나간 것, 글자가 잘린 것 */
  async layout(where) {
    const bad = await this.page.evaluate(() => {
      const out = []; const W = innerWidth;
      for (const e of document.querySelectorAll('div,input,button,[role=button]')) {
        const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.opacity === '0') continue;
        const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
        if (!own && e.tagName !== 'INPUT') continue; const txt = (e.innerText || e.value || e.placeholder || '').slice(0, 40);
        let clip = null; for (let p = e.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p); if (/auto|scroll/.test(o.overflowX) && p.scrollWidth > p.clientWidth + 1) { clip = p; break; } }
        if (!clip && (r.right > W + 1 || r.left < -1)) out.push(`화면 밖 [${txt}] ${Math.round(r.left)}..${Math.round(r.right)}`);
        if (own && (e.scrollWidth > e.clientWidth + 2) && s.overflowX === 'hidden') out.push(`글자 잘림 [${txt}] ${e.scrollWidth}>${e.clientWidth}`);
        if (own && s.webkitLineClamp !== 'none' && e.scrollHeight > e.clientHeight + 2) out.push(`줄 잘림 [${txt}]`);
      }
      return [...new Set(out)];
    });
    if (bad.length) this.t.note(`배치 ${where}: ${bad.join(' ; ')}`);
    return bad;
  }
  /** 알림창 단추 누르고 창이 완전히 사라질 때까지 기다림 (사라지는 동안 웹 모달이 글칸의 초점을 뺏어서) */
  async dlg(name = '확인', { sees, shot } = {}) {
    const a = this.page.getByRole('alert').filter({ visible: true }).filter({ has: this.page.getByRole('button') }); await a.first().waitFor({ timeout: 8000 });
    const txt = (await a.last().innerText()).replace(/\n+/g, ' / '); if (shot) await this.shot(shot);
    if (sees && !(sees instanceof RegExp ? sees.test(txt) : txt.includes(sees))) throw new Error(`알림창 내용이 다름: "${txt}" (기대: ${sees})`);
    await a.last().getByRole('button', { name, exact: typeof name === 'string' }).click(); await a.last().waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {}); await this.page.waitForTimeout(350); return txt;
  }
  /** 열려 있는 창(시트) 닫기 */
  async close() { const d = this.page.getByRole('dialog').filter({ visible: true }); await d.last().getByRole('button', { name: '닫기', exact: true }).last().click(); await this.page.waitForTimeout(400); }
  /** 피드에서 제목이 title 인 카드만 (그 안의 단추를 누르려고) */
  card(title) { return this.page.getByText(title, { exact: true }).filter({ visible: true }).last().locator('xpath=ancestor::div[.//*[@role="button"]][1]'); }
  async inCard(title, btn, o = {}) { await this.card(title).getByRole('button', { name: btn, exact: typeof btn === 'string' }).first().click({ timeout: o.timeout ?? 8000 }); await this.page.waitForTimeout(o.wait ?? 200); }
  /** 지금 소리가 실제로 나고 있나 (웹 재생기 상태) */
  async waitPlaying(ms = 6000) {
    const end = Date.now() + ms; let last; while (Date.now() < end) { last = await this.page.evaluate(() => window.__audios?.map((a) => ({ src: a.src.replace(/token=.*/, 'token=…'), t: a.currentTime, paused: a.paused, err: a.error?.message, rate: a.playbackRate, dur: a.duration })) ?? []); if (last.some((a) => !a.paused && a.t > 0.2)) return last.find((a) => !a.paused && a.t > 0.2); await this.page.waitForTimeout(100); }
    throw new Error('재생 안 됨: ' + JSON.stringify(last));
  }
  // ── 자주 쓰는 흐름
  async age(year, month) { await this.fill('태어난 해 (예: 2010)', String(year)); await this.tap(String(month), { role: 'radio' }); await this.tap('다음'); }
  async login(email, code = OTP) { await this.fill('이메일 주소', email); await this.tap('인증번호 받기'); await this.fill('인증번호', code); await this.tap('확인'); }
  async profile(nick, instrument) { await this.fill('닉네임', nick); if (instrument) await this.tap(instrument, { role: 'radio', last: true }); await this.tap('저장'); }
  /** 응원 탭에서 어른으로 처음부터 가입 */
  async signup(nick, email = `${Buffer.from(nick).toString('hex')}@example.com`) {
    await this.tab('응원'); await this.age(1990, 5); await this.see('이메일로 로그인'); await this.login(email);
    await this.see('응원 약속'); await this.tap('약속할게요'); await this.see('반가워요! 프로필을 만들어요'); await this.profile(nick); await this.btn('새로고침').first().waitFor();
  }
  /** 보호자 동의 한 바퀴 ([보호자가 왔어요]부터 [자녀에게 돌려주기]까지) */
  async guardian(email) {
    await this.tap('보호자가 왔어요'); await this.fill('보호자 이메일', email); await this.tap('인증번호 받기'); await this.fill('인증번호', OTP);
    await this.tap('위 내용을 읽고 자녀의 개인정보 수집·이용에 동의해요', { role: 'checkbox' }); await this.tap('저는 이 자녀의 법정대리인(부모님 등)이에요', { role: 'checkbox' });
    await this.tap('동의하기'); await this.see('동의가 끝났어요'); await this.tap('자녀에게 돌려주기');
  }
  /** 내 계정 창에서 로그아웃 (창은 닫고 목표 탭에 남음) */
  async logout() {
    await this.tab('목표'); await this.tap('내 계정'); await this.tap('로그아웃', { sheet: true });
    if (await this.page.getByRole('alert').filter({ visible: true }).count()) await this.dlg('로그아웃');
    await this.page.waitForTimeout(600); if (await this.page.getByRole('dialog').filter({ visible: true }).count()) await this.close();
  }
  async goalAdd({ artist = '연습곡', song = '오늘의 곡', goal = '천천히 정확하게', vis = '나만' } = {}) {
    await this.tab('목표');
    await this.fill('아티스트', artist); await this.fill('곡 이름', song); await this.fill('오늘의 목표', goal);
    if (vis === '모두') vis = '모두에게'; // 저장값은 '모두', 화면 글자는 '모두에게'
    if (vis !== '나만') await this.tapText(vis, { last: false }).catch(() => this.tap(vis, { role: 'radio' }));
    await this.tap('추가'); await this.see(song);
  }
  async record(sec = 1.5, nth = 0) {
    await this.tap('녹음하기', { nth }); await this.btn('녹음 멈추기').first().waitFor({ timeout: 15000 });
    await this.page.waitForTimeout(sec * 1000); await this.tap('녹음 멈추기'); await this.btn('녹음 듣기').first().waitFor({ timeout: 8000 });
  }
}

class Walk {
  constructor(name, server, slot) { this.name = name; this.server = server; this.slot = slot; this.shotNo = 0; this.steps = []; this.notes = []; this.phones = []; this.expectErr = []; }
  note(s) { this.notes.push(s); console.log(`  [${this.name}] 메모: ${s}`); }
  /** 한 단계. 실패하면 그 자리 화면을 남기고 (필수면) 이 걷기를 멈춤 */
  async step(title, fn, { optional = false } = {}) {
    const t0 = Date.now();
    try { await fn(); this.steps.push({ title, ok: true }); console.log(`  [${this.name}] ok   ${title} (${Date.now() - t0}ms)`); return true; }
    catch (e) {
      const msg = String(e.message).split('\n').slice(0, 3).join(' '); this.steps.push({ title, ok: false, msg }); console.log(`  [${this.name}] FAIL ${title}: ${msg}`);
      for (const p of this.phones) if (!p.page.isClosed()) { const f = await p.shot(`FAIL-${p.name}`).catch(() => null); if (process.env.VERBOSE) { console.log('   ', f); console.log((await p.labels().catch(() => [])).map((x) => '      ' + x).join('\n')); } }
      if (!optional) throw Object.assign(e, { counted: true }); return false;
    }
  }
  async phone(name, { width = 390, height = 844, locale = 'ko-KR', onboarded = true, storage = {} } = {}) {
    const ctx = await this.browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale, timezoneId: 'Asia/Seoul', permissions: ['microphone'], hasTouch: true, isMobile: true, reducedMotion: 'reduce', /* 오른쪽에서 나오는 동물이 휴대폰 흉내 화면을 옆으로 넓혀 단추를 못 누르게 함 */ });
    ctx.setDefaultTimeout(8000);
    await ctx.addInitScript(({ onboarded: ob, storage: st }) => { try { if (ob && !localStorage.getItem('practice-app/onboarding/v1')) localStorage.setItem('practice-app/onboarding/v1', 'true'); for (const [k, v] of Object.entries(st)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); } catch { /* 시크릿 모드 */ } }, { onboarded, storage });
    await ctx.addInitScript(() => { window.__audios = []; const A = window.Audio; window.Audio = function (...a) { const e = new A(...a); window.__audios.push(e); return e; }; window.Audio.prototype = A.prototype; const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { if (!window.__audios.includes(this)) window.__audios.push(this); return play.call(this); }; });
    const page = await ctx.newPage(); const p = new Phone(this, name, page, ctx); this.phones.push(p);
    const add = (kind, s) => p.problems.push(`${kind}: ${s}`);
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) add(m.type(), m.text().slice(0, 300)); });
    page.on('pageerror', (e) => add('pageerror', String(e.stack ?? e).slice(0, 400)));
    page.on('requestfailed', (r) => add('requestfailed', `${r.method()} ${new URL(r.url()).pathname} ${r.failure()?.errorText}`));
    page.on('response', async (r) => { if (r.status() >= 400) add('http', `${r.status()} ${r.request().method()} ${new URL(r.url()).pathname} ${(await r.text().catch(() => '')).slice(0, 200)}`); });
    await page.goto(`http://127.0.0.1:${this.server.webPort}/`); await page.getByRole('tab').first().waitFor({ timeout: 15000 });
    return p;
  }
  /** 화면 없이 진짜 supabase-js 로 움직이는 다른 회원 (친구·좋아요 상대) */
  async member(nickname, { instrument = '드럼', existing = false } = {}) { // existing: 화면으로 이미 가입한 회원의 또 다른 기기
    const c = createClient(`http://127.0.0.1:${this.server.apiPort}`, 'sb_publishable_e2e_fake', { auth: { persistSession: false, autoRefreshToken: false } });
    const email = `${Buffer.from(nickname).toString('hex')}@example.com`; const must = (r) => { if (r.error) throw new Error(`${nickname}: ${r.error.message}`); return r.data; };
    must(await c.auth.signInWithOtp({ email })); const { user } = must(await c.auth.verifyOtp({ email, token: OTP, type: 'email' }));
    if (!existing) { must(await c.rpc('register_member', { p_terms_version: '1.1' })); must(await c.from('profiles').upsert({ id: user.id, nickname, instrument })); }
    const m = { c, id: user.id, email, nickname, rpc: async (f, a) => must(await c.rpc(f, a)) };
    /** 진짜 순서대로 글 하나: 초안 → 파일 → 끝내기. 파일은 앱이 재생할 수 있는 짧은 소리 */
    m.post = async (title, vis = '모두', teamId = null, over = {}) => {
      const args = this.postArgs(title, vis, teamId, over); const d = [].concat(must(await c.rpc('create_post', args)))[0];
      must(await c.storage.from('recordings').upload(d.audio_path ?? d.path, this.toneBytes(), { contentType: 'audio/webm', upsert: false }));
      must(await c.rpc('finish_post', { p_post_id: d.post_id ?? d.id })); return d.post_id ?? d.id;
    };
    return m;
  }
  postArgs(title, vis, teamId, over) {
    const d = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    return { p_client_goal_id: 'g' + Math.random().toString(36).slice(2), p_title: title, p_goal_type: '기타', p_details: {}, p_instrument: '드럼', p_practice_date: d,
      p_visibility: { 친구만: 'friends', 우리팀만: 'team', 모두: 'public' }[vis] ?? vis, p_team_id: teamId, p_audio_ext: 'webm', p_duration_sec: 4, p_replace: false, ...over };
  }
  toneBytes() { const b = fs.readFileSync(path.join(__dirname, 'fixtures', 'tone.webm')); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }
  sql(s, p) { return this.server.sql(s, p); }
  fault(f) { this.server.faults.push({ times: 1, ...f }); }
}

const walks = [];
const walk = (name, fn) => walks.push({ name, fn });
module.exports = { walk, walks, Walk, Phone, startServer, OTP, SHOTS, chromium, esc };
