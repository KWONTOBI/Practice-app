// 앱스토어 스크린샷 자동 촬영 (웹 빌드를 크롬으로 열어 찍음)
// 사용법: npx expo export -p web --output-dir dist-web → (cd dist-web && python3 -m http.server 8765) 켜 두고
//        node store/screenshots/make-shots.cjs store/screenshots ko   (영어는 en)
// 결과: <저장 폴더>/<언어>/iphone-6.9 (1320×2868) · iphone-6.3 (1206×2622) · ipad-13 (2064×2752) 안에 1-goals.jpg … 7-player.jpg, 8-friends.jpg
// 파일 이름을 바꾸면 store/make-config.cjs의 목록도 같이 바꾸기 (앱스토어에 올리는 순서)
const fs = require('fs'), os = require('os'), path = require('path');
// 튜너용 A2(거의 딱 맞는) 소리와 플레이어용 데모 곡을 직접 만듦
function wav(file, sr, sec, fn) {
  const n = sr * sec, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, fn(i / sr))) * 30000), 44 + i * 2);
  fs.writeFileSync(file, b);
}
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-'));
const TUNER_WAV = path.join(TMP, 'tuner-a2.wav'), SONG_WAV = path.join(TMP, 'demo-song.wav');
wav(TUNER_WAV, 48000, 20, (t) => [[1, 0.5], [2, 0.3], [3, 0.15], [4, 0.08]].reduce((v, [k, a]) => v + a * Math.sin(2 * Math.PI * 110.2 * k * t), 0) * 0.55);
const NOTES = [220, 261.63, 329.63, 392, 329.63, 261.63, 246.94, 293.66], BEAT = 60 / 96;
wav(SONG_WAV, 22050, 40, (t) => { const b = t / BEAT, ph = b % 1, n = NOTES[Math.floor(b / 2) % NOTES.length];
  return 0.25 * Math.sin(2 * Math.PI * n * t) * Math.exp(-3 * ((b / 2) % 1)) + 0.5 * Math.exp(-40 * ph * BEAT) * Math.sin(2 * Math.PI * 90 * t); });
const { chromium } = require('playwright');
const OUT = process.argv[2], LANG = process.argv[3] || 'ko';
// 사진 속 '오늘': 달력이 꽉 차 보이도록 월말로 고정 (월초에 찍으면 달력이 비어 보임). 앱 안의 시계도 같이 옮김
const TODAY = new Date(2026, 11, 29, 19, 30);
const pad = n => String(n).padStart(2, '0');
const day = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ago = n => { const d = new Date(TODAY); d.setDate(d.getDate() - n); return day(d); };
const T = LANG === 'ko' ? {
  g1: '기타 솔로 끝까지 틀리지 않기', g2: '하농 1~5번 템포 100으로', g3: '셔플 리듬 릭 10번 반복', g4: '기타 솔로 끝까지 틀리지 않기',
  book: '하농', part: '1~5번',
} : {
  g1: 'Play the guitar solo without mistakes', g2: 'Hanon 1–5 at 100 BPM', g3: 'Shuffle lick, 10 times in a row', g4: 'Play the guitar solo without mistakes',
  book: 'Hanon', part: 'No. 1–5',
};
const goals = [
  { id: 'g1', title: T.g1, type: '곡', instrument: '일렉트릭 기타', visibility: '나만', done: true, date: ago(0), doneAt: ago(0), stamp: 'electric', ink: 'blue', recordingUri: 'idb:g1', practiceSec: 2460, toneId: 'solo',
    details: { artist: 'Crayon Doves', album: 'Paper Sky', song: 'Sunday Groove' } },
  { id: 'g2', title: T.g2, type: '교재', instrument: '피아노', visibility: '나만', done: false, date: ago(0), practiceSec: 1320,
    details: { book: T.book, bookPart: T.part } },
  { id: 'g3', title: T.g3, type: '릭', instrument: '베이스 기타', visibility: '나만', done: true, date: ago(1), doneAt: ago(1), ink: 'green', recordingUri: 'idb:g3', practiceSec: 900,
    details: { lickFrom: '곡', artist: 'Lucky Hands', song: 'Midnight Shuffle' } },
  { id: 'g4', title: T.g4, type: '곡', instrument: '일렉트릭 기타', visibility: '나만', done: true, date: ago(20), doneAt: ago(20), recordingUri: 'idb:g4', practiceSec: 1500,
    details: { artist: 'Crayon Doves', album: 'Paper Sky', song: 'Sunday Groove' } },
];
const log = {};
for (let i = 0; i < 12; i++) log[ago(i)] = 1200 + ((i * 737) % 2400);
for (const i of [14, 15, 17, 18, 20]) log[ago(i)] = 900 + i * 60;
// 도장 앨범: 여러 그림과 색이 골고루 보이게
const KINDS = ['dove', 'piano', 'dove', 'drums', 'dove', 'golden', 'vocal', 'dove', 'owl', 'dove', 'violin', 'rocker', 'dove', 'bass', 'dove', 'acoustic', 'dove', 'drums', 'dove', 'piano', 'dove'];
const COLORS = ['red', 'blue', 'green', 'purple', 'pink', 'brown'];
const album = { champ: 0, items: [
  ...KINDS.map((kind, i) => ({ id: `s${i}`, kind, day: ago(23 - i), ink: COLORS[(i * 5 + 1) % 6] })),
  { id: 'g4', kind: 'dove', day: ago(20) }, { id: 'g3', kind: 'dove', day: ago(1), ink: 'green' }, { id: 'g1', kind: 'electric', day: ago(0), ink: 'blue' },
].sort((a, b) => (a.day < b.day ? -1 : 1)) };
const book = Object.fromEntries(album.items.filter((x) => x.kind !== 'dove').map((x) => [x.kind, { first: x.day, last: x.day, n: 1 }]));
const L = LANG === 'ko' ? { mine: '내 목표', count: '녹음 전 박자 세기', listen: '듣기 시작', stopListen: '그만 듣기', start: '▶️ 시작', stop: '■ 멈춤', load: '노래 불러오기', add: '파일 넣기', fwd: '5초 앞으로', back: '5초 뒤로', setA: '지금 위치를 A로', setB: '지금 위치를 B로', p80: '80%', loopOff: '반복 꺼짐' }
  : { mine: 'My goals', count: 'Count-in before recording', listen: 'Start listening', stopListen: 'Stop listening', start: '▶️ Start', stop: '■ Pause', load: 'Load a song', add: 'Add files', fwd: 'Forward 5 seconds', back: 'Back 5 seconds', setA: 'Set current position as A', setB: 'Set current position as B', p80: '80%', loopOff: 'Loop off' };
// 🎸 Rig: 내 톤 4개와 켜 둔 이펙터
const TONES = LANG === 'ko' ? ['클린', '블루스', '솔로', '꿈결'] : ['Clean', 'Blues', 'Solo', 'Dreamy'];
const fx = { comp: { on: true, sustain: 0.45, level: 0.55 }, delay: { on: true, type: 'pingpong', ms: 420, repeat: 0.35, mix: 0.35 }, reverb: { on: true, type: 'plate', size: 0.45, mix: 0.3 } };
const tones = { list: TONES.map((name, i) => ({ id: ['clean', 'blues', 'solo', 'dream'][i], name, files: {}, rig: { fx: i === 2 ? fx : {} } })) };
const store = {
  'practice-app/rig/v1': { fx, toneId: 'solo' }, 'practice-app/tones/v1': tones,
  'practice-app/goals/v1': goals, 'practice-app/practice-log/v1': log, 'practice-app/onboarding/v1': true, 'practice-app/language/v1': LANG,
  'practice-app/stamp-album/v1': album, 'practice-app/stamp-book/v1': book, 'practice-app/pet/v1': { seen: 3, visit: ago(0) },
};
// 🥚 내 친구들: 알에서 5마리가 태어났고, 여섯 번째 알이 따뜻해지는 중 (연습한 날 186일)
const PALS = ['penguin', 'pelican', 'hoot', 'raptor', 'dodo'];
const friends = { ...store,
  'practice-app/practice-log/v1': Object.fromEntries(Array.from({ length: 186 }, (_, i) => [ago(i), 1800])),
  'practice-app/stamp-book/v1': { ...book, ...Object.fromEntries([...PALS, 'monster'].map((k, i) => [k, { first: ago(150 - i * 25), last: ago(150 - i * 25), n: 1 }])) },
  'practice-app/pet/v1': { seen: 5, visit: ago(0), hatched: PALS.map((id, i) => ({ id, day: ago(145 - i * 30) })), friend: 'penguin' },
};
const sizes = {
  'iphone-6.9': { width: 440, height: 956, deviceScaleFactor: 3 }, 'iphone-6.3': { width: 402, height: 874, deviceScaleFactor: 3 },
  'ipad-13': { width: 1032, height: 1376, deviceScaleFactor: 2 },
};
(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${TUNER_WAV}`, '--autoplay-policy=no-user-gesture-required'] });
  await Promise.all(Object.entries(sizes).map(async ([name, vp]) => {
    const dir = path.join(OUT, LANG, name); fs.mkdirSync(dir, { recursive: true });
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.deviceScaleFactor, locale: LANG, hasTouch: true, permissions: ['microphone'] });
    // 큰 화면은 이펙터를 더 켜서 창을 채움
    const seed = name === 'ipad-13' ? { ...store, 'practice-app/rig/v1': { toneId: 'solo', fx: { ...fx, gate: { on: true, amount: 0.4 }, chorus: { on: true, rate: 0.4, depth: 0.5, mix: 0.6 } } } } : store;
    await ctx.addInitScript(s => { if (!localStorage.getItem('__seeded')) { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); localStorage.setItem('__seeded', '1'); } }, seed);
    // 튜너의 '입력:' 이름이 시험용 장치 이름 대신 진짜 폰처럼 보이게
    await ctx.addInitScript((n) => Object.defineProperty(MediaStreamTrack.prototype, 'label', { get: () => n }), LANG === 'ko' ? '내장 마이크' : 'Built-in microphone');
    await ctx.addInitScript((shift) => { const Real = Date; window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); } static now() { return Real.now() + shift; } }; }, TODAY - Date.now());
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('http://localhost:8765/'); await page.waitForTimeout(3000);
    const shot = async f => {
      // 웹에만 나오는 안내는 숨기고, 🎙·🎛·🎚·⏱ 같은 그림을 아이폰처럼 컬러로
      await page.evaluate((webOnly) => {
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          if (webOnly.some((x) => n.nodeValue.includes(x))) n.parentElement.style.display = 'none';
          const v = n.nodeValue.replace(/([\u{1F399}\u{1F39A}\u{1F39B}\u23F1\u23FA])(?!\uFE0F)/gu, '$1\uFE0F');
          if (v !== n.nodeValue) n.nodeValue = v;
        }
      }, LANG === 'ko' ? ['입력·출력 장치는 ⚙️ 설정에서', '브라우저에서는'] : ['You can change input and output devices in', 'In the browser, you may']);
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(dir, `${f}.jpg`), type: 'jpeg', quality: 92 }); console.log('saved', name, f); };
    if (name !== 'ipad-13') await page.getByText(L.mine, { exact: false }).first().evaluate(el => el.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(600);
    await shot('1-goals');
    await page.getByRole('button', { name: LANG === 'ko' ? '도장 앨범' : 'Stamp album' }).first().click(); await page.waitForTimeout(1200); await shot('2-album');
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    const rec = page.getByRole('button', { name: LANG === 'ko' ? '연습 기록 보기' : 'View practice log' });
    await rec.click(); await page.waitForTimeout(1200); await shot('3-record');
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    await page.getByRole('button', { name: /Rig/ }).first().click(); await page.waitForTimeout(900);
    await page.getByText('🎛 ' + (LANG === 'ko' ? '이펙터' : 'Effects')).last().evaluate(el => { el.style.scrollMarginTop = '8px'; el.scrollIntoView({ block: 'start' }); }); await page.waitForTimeout(500);
    await shot('4-rig');
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    await page.reload(); await page.waitForTimeout(2500);
    const tabs = page.getByRole('tab');
    await tabs.nth(1).click(); await page.waitForTimeout(800);
    await page.getByText(L.listen).first().click(); await page.waitForTimeout(3500); await shot('5-tuner');
    await page.getByText(L.stopListen).first().click().catch(() => {});
    await tabs.nth(2).click(); await page.waitForTimeout(800);
    await page.getByText(L.start, { exact: true }).first().click(); await page.waitForTimeout(1700); await shot('6-metronome');
    await page.getByText(L.stop, { exact: true }).first().click().catch(() => {});
    await tabs.nth(3).click(); await page.waitForTimeout(800);
    await page.getByRole('button', { name: '📚 ' + L.load, exact: true }).click(); await page.waitForTimeout(600); // 보관함 창 → 파일 넣기 (하나만 넣으면 바로 골라짐)
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: '＋ ' + L.add, exact: true }).click()]);
    await fc.setFiles(SONG_WAV); await page.waitForTimeout(2500);
    const fwd = page.getByRole('button', { name: L.fwd, exact: true });
    for (let k = 0; k < 2; k++) { await fwd.click(); await page.waitForTimeout(250); }
    await page.getByRole('button', { name: L.setA }).click(); await page.waitForTimeout(250);
    for (let k = 0; k < 2; k++) { await fwd.click(); await page.waitForTimeout(250); }
    await page.getByRole('button', { name: L.setB }).click(); await page.waitForTimeout(250);
    await page.getByText(L.p80, { exact: true }).first().click(); await page.waitForTimeout(250);
    await page.getByText(L.loopOff).first().click().catch(() => {});
    await page.getByRole('button', { name: L.back, exact: true }).click(); await page.waitForTimeout(200);
    await page.getByRole('button', { name: L.back, exact: true }).click(); await page.waitForTimeout(800);
    await shot('7-player');
    await page.evaluate((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); }, friends);
    await page.reload(); await page.waitForTimeout(2500);
    await page.getByRole('button', { name: LANG === 'ko' ? '도장 앨범' : 'Stamp album' }).first().click(); await page.waitForTimeout(900);
    await page.getByRole('button', { name: LANG === 'ko' ? /내 친구들/ : /My friends/ }).click(); await page.waitForTimeout(900);
    // 폰에서는 위의 도장 수 칸을 밀어 올려서 알과 동물이 다 보이게
    if (name !== 'ipad-13') await page.getByRole('button', { name: LANG === 'ko' ? /내 친구들/ : /My friends/ }).evaluate((el) => { el.style.scrollMarginTop = '14px'; el.scrollIntoView({ block: 'start' }); });
    await page.waitForTimeout(300);
    await shot('8-friends');
    if (errs.length) console.log('errors', name, errs);
    await ctx.close();
  }));
  await browser.close();
})();
