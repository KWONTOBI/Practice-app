// 브라우저의 녹음기(MediaRecorder)로 4초짜리 소리 파일을 한 번 만들어 둠 (다른 회원의 글에 씀)
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
(async () => {
  const out = path.join(__dirname, 'fixtures'); fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const p = await b.newPage();
  const r = await p.evaluate(async () => {
    const res = {}; for (const mime of ['audio/webm', 'audio/mp4;codecs=mp4a.40.2']) {
      if (!MediaRecorder.isTypeSupported(mime)) { res[mime] = null; continue; }
      const c = new AudioContext(); const o = c.createOscillator(); o.frequency.value = 440; const d = c.createMediaStreamDestination(); o.connect(d); o.start();
      const m = new MediaRecorder(d.stream, { mimeType: mime, audioBitsPerSecond: 64000 }); const parts = []; m.ondataavailable = (e) => parts.push(e.data);
      m.start(); await new Promise((x) => setTimeout(x, 4000)); await new Promise((x) => { m.onstop = x; m.stop(); });
      const u = new Uint8Array(await new Blob(parts).arrayBuffer()); let s = ''; for (const x of u) s += String.fromCharCode(x); res[mime] = btoa(s);
    } return res;
  });
  for (const [k, v] of Object.entries(r)) { if (v) fs.writeFileSync(path.join(out, k.includes('mp4') ? 'tone.m4a' : 'tone.webm'), Buffer.from(v, 'base64')); console.log(k, v ? Buffer.from(v, 'base64').length + ' 바이트' : '이 브라우저는 못 만듦'); }
  await b.close();
})();
