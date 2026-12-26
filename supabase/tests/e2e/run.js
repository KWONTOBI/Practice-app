// 걷기 실행: node run.js [이름 일부 ...]   (이름 없으면 전부. 예: node run.js 02 team)
// 걷기마다 자기 데이터베이스·자기 서버 포트를 써서 동시에 돌아가도 안 섞임.
const fs = require('fs'); const path = require('path'); const { walks, Walk, startServer, SHOTS, chromium } = require('./lib');
const want = process.argv.slice(2).filter((a) => !a.startsWith('-')); const JOBS = Number(process.env.JOBS ?? 3);
for (const f of fs.readdirSync(path.join(__dirname, 'walks')).sort()) if (f.endsWith('.js')) require('./walks/' + f);
// 이름을 잘못 적으면 그 걷기만 조용히 빠지고 "모두 통과"가 나오지 않게 멈춤
const unknown = want.filter((x) => !walks.some((w) => w.name.includes(x)));
if (unknown.length) { console.log('그런 걷기가 없어요:', unknown.join(', '), '\n있는 이름:', walks.map((w) => w.name).join(', ')); process.exit(2); }
const list = walks.filter((w) => !want.length || want.some((x) => w.name.includes(x)));
// 서버가 화면에서 겪는 걸로 예상한 오류 (이 글자가 들어 있으면 문제로 세지 않음)
const IGNORE = [/net::ERR_ABORTED/, /Download the React DevTools/, /expo-notifications\] Listening to push token/, /Multiple GoTrueClient instances/];
fs.mkdirSync(path.join(__dirname, 'run'), { recursive: true });
(async () => {
  if (!list.length) { console.log('그런 걷기가 없어요:', walks.map((w) => w.name).join(', ')); process.exit(2); }
  const slots = Array.from({ length: Math.min(JOBS, 8) }, (_, i) => i); const results = []; const queue = [...list]; const t0 = Date.now();
  await Promise.all(slots.map(async (slot) => {
    while (queue.length) {
      const w = queue.shift(); const apiPort = 47802 + slot * 2; const webPort = apiPort + 1;
      fs.rmSync(path.join(SHOTS, w.name), { recursive: true, force: true });
      const server = await startServer({ db: `e2e_w${slot}`, apiPort, webPort });
      const t = new Walk(w.name, server, slot); let fatal = null;
      // 앱에는 서버 주소가 47800 으로 박혀 있음 → 브라우저가 이 걷기의 서버로 돌려 줌
      t.browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', `--host-resolver-rules=MAP 127.0.0.1:47800 127.0.0.1:${apiPort}`] });
      try { await w.fn(t); } catch (e) { fatal = e.counted ? null : e; if (fatal) console.log(`  [${w.name}] 멈춤: ${e.stack}`); }
      const problems = t.phones.flatMap((p) => p.problems.map((x) => `${p.name}> ${x}`)).filter((x) => !IGNORE.some((r) => r.test(x)) && !t.expectErr.some((r) => r.test(x)));
      const fivexx = server.log.filter((l) => l.st >= 500 && !l.fault).map((l) => `서버 ${l.st} ${l.m} ${l.p} ${JSON.stringify(l.err)}`);
      results.push({ name: w.name, steps: t.steps, notes: t.notes, problems: [...new Set([...problems, ...fivexx])], fatal: fatal && String(fatal.message) });
      fs.writeFileSync(path.join(__dirname, 'run', `log-${w.name}.json`), JSON.stringify(server.log.map((l) => ({ ...l })), null, 1));
      await t.browser.close(); await server.close();
    }
  }));
  let bad = 0; console.log('\n===== 결과 =====');
  for (const r of results.sort((a, b) => a.name.localeCompare(b.name))) {
    const f = r.steps.filter((s) => !s.ok); bad += f.length + (r.fatal ? 1 : 0);
    console.log(`${f.length || r.fatal ? 'FAIL' : 'ok  '} ${r.name}: ${r.steps.length - f.length}/${r.steps.length}`); for (const s of f) console.log(`       ✗ ${s.title}: ${s.msg}`); if (r.fatal) console.log('       ✗ ' + r.fatal);
    for (const n of r.notes) console.log('       메모 ' + n); for (const p of r.problems) console.log('       콘솔/요청 ' + p);
  }
  fs.writeFileSync(path.join(__dirname, 'run', 'last.json'), JSON.stringify(results, null, 1));
  console.log(`${bad ? `실패 ${bad}` : '모두 통과'} · ${Math.round((Date.now() - t0) / 1000)}초 · 화면 그림 ${SHOTS}`); process.exit(bad ? 1 : 0);
})();
