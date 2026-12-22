// run.sh가 부름: tone_dsp_test.cpp의 printPrepared와 같은 IR을 TypeScript prepareIr로 준비해서 같은 형식으로 출력
import { prepareIr } from '../../../src/tone/tone.ts';

for (let kind = 0; kind < 3; kind++) {
  const rate = kind === 2 ? 44100 : 48000;
  const n = kind === 0 ? 480 : kind === 1 ? 9000 : 2000;
  const chs = Array.from({ length: kind === 1 ? 2 : 1 }, (_, c) => {
    const a = new Float32Array(n + 200);
    for (let i = 0; i < n; i++) a[100 + i] = Math.sin(0.05 * (i + 1) * (c + 1)) * Math.exp((-4 * i) / n) * (kind === 2 ? 3 : 0.5);
    return a;
  });
  const r = prepareIr(chs, rate);
  if (!r.ok) throw new Error(r.reason);
  const sum = r.channels[0].reduce((s, v) => s + v, 0);
  console.log(`PREP ${kind} ${r.channels[0].length} ${r.ms} ${r.gain.toPrecision(6)} ${r.channels[0][0].toPrecision(6)} ${sum.toPrecision(6)}`);
}
