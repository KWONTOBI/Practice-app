// 웹·윈도우용 NAM(wasm) 테스트: node test/web_test.mjs <web_native 실행 파일> <임시 폴더>  (run.sh가 부름)
// 1) C++ 원본이 바뀌었는데 wasm을 다시 안 만들었는지  2) 예시 모델 전부 휴대폰용 계산과 같은 소리인지
// 3) 망가진 파일은 이유와 함께 실패하고 그 뒤에도 멀쩡한지  4) 속도  5) 기본 이펙터도 같은 소리인지
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sourceHash } from '../web/embed.mjs';
import { DEFAULT_FX, FX_COUNT, fxValues } from '../../../src/tone/fx.ts';

const here = import.meta.dirname;
const [, , native, tmp] = process.argv;
const ts = readFileSync(join(here, '../../../src/tone/namWasm.ts'), 'utf8');
let bad = 0;
const check = (ok, msg) => { if (!ok) { bad++; console.log('FAIL', msg); } };

check(ts.includes(sourceHash()), 'C++가 바뀌었는데 wasm이 옛것이에요 → bash modules/practice-tone/web/build.sh');

const mod = new WebAssembly.Module(Buffer.from(ts.match(/'([A-Za-z0-9+/=]{1000,})'/)[1], 'base64'));
function engine() {
  const imp = {};
  for (const { module, name } of WebAssembly.Module.imports(mod)) (imp[module] ??= {})[name] = () => 52;
  const e = new WebAssembly.Instance(mod, imp).exports;
  e._initialize();
  e.pt_init(48000);
  const load = (slot, bytes, lite) => {
    const p = e.malloc(bytes.length);
    new Uint8Array(e.memory.buffer, p, bytes.length).set(bytes);
    const r = e.pt_load(slot, p, bytes.length, lite);
    e.free(p);
    return r;
  };
  const error = () => { const m = new Uint8Array(e.memory.buffer); let i = e.pt_error(), s = ''; while (m[i]) s += String.fromCharCode(m[i++]); return s; };
  const run = (x) => {
    const y = new Float32Array(x.length);
    for (let p = 0; p + 128 <= x.length; p += 128) {
      new Float32Array(e.memory.buffer, e.pt_in(), 128).set(x.subarray(p, p + 128));
      e.pt_process(128);
      y.set(new Float32Array(e.memory.buffer, e.pt_out(), 128), p);
    }
    return y;
  };
  return { e, load, error, run };
}

const N = 128 * 375; // 1초
const x = Float32Array.from({ length: N }, (_, i) => {
  const t = i / 48000;
  return 0.2 * Math.sin(2 * Math.PI * 110 * t) + 0.08 * Math.sin(2 * Math.PI * 220 * t + 1) + 0.04 * Math.sin(2 * Math.PI * 1330 * t + 2);
});
writeFileSync(join(tmp, 'in.f32'), Buffer.from(x.buffer));
const dir = join(here, 'models');
const files = readdirSync(dir).filter((f) => f.endsWith('.nam'));
const cases = files.flatMap((f) => [[f, null, 0, 0], [f, null, 1, 0]]);
cases.push(['wavenet_a1_standard.nam', 'A2.nam', 1, 0.5]); // A·B 반반
let worst = -Infinity;
for (const [a, b, lite, mix] of cases) {
  const out = join(tmp, 'out.f32');
  const flags = execFileSync(native, [join(tmp, 'in.f32'), join(dir, a), b ? join(dir, b) : '-', String(lite), String(mix), out]).toString().trim();
  const buf = readFileSync(out);
  const want = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
  const en = engine();
  en.e.pt_set(1, mix);
  const got = [en.load(0, readFileSync(join(dir, a)), lite)];
  if (b) got.push(en.load(1, readFileSync(join(dir, b)), lite));
  const name = `${a}${b ? ` + ${b}` : ''} ${lite ? 'Lite' : 'Full'}`;
  check(got.join(' ') === flags && got.every((r) => r >= 0), `${name}: 불러오기 ${got} / ${flags} ${en.error()}`);
  const t0 = performance.now();
  const y = en.run(x);
  const ms = performance.now() - t0;
  if (!lite) { // 연주를 멈춘 뒤(무음) 아주 작은 숫자 때문에 느려지지 않는지
    const quiet = new Float32Array(N);
    en.run(quiet);
    const t1 = performance.now();
    en.run(quiet);
    const q = performance.now() - t1;
    check(q < ms * 3 + 20, `${name}: 무음에서 느려짐 ${ms.toFixed(0)} → ${q.toFixed(0)} ms`);
  }
  let e = 0, s = 0;
  for (let i = 0; i < N; i++) { e += (y[i] - want[i]) ** 2; s += want[i] ** 2; }
  const db = 10 * Math.log10((e + 1e-20) / (s + 1e-20));
  worst = Math.max(worst, db);
  check(s > 0 && db < -80, `${name}: 소리가 달라요 (${db.toFixed(0)} dB)`);
  console.log(`    ${name}: 차이 ${db.toFixed(0)} dB, 실시간의 ${(ms / 10).toFixed(1)}%`);
}

// 기본 이펙터: 앞 이펙터 + NAM 엔진 하나, 뒤 이펙터 엔진 하나 (웹에서 쓰는 그대로)
check(FX_COUNT === fxValues(DEFAULT_FX).length && engine().e.pt_fx_count() === FX_COUNT, '이펙터 값 개수가 TypeScript와 C++에서 달라요');
for (const [delay, reverb] of [['pingpong', 'spring'], ['tape', 'hall'], ['tape', 'plate']]) {
  const d = DEFAULT_FX;
  const values = fxValues({
    gate: { ...d.gate, on: true }, comp: { ...d.comp, on: true }, wah: { ...d.wah, on: true }, chorus: { ...d.chorus, on: true },
    delay: { ...d.delay, on: true, type: delay, ms: 120 }, reverb: { ...d.reverb, on: true, type: reverb, mix: 1 },
  });
  const out = join(tmp, 'fx.f32'), model = join(dir, 'A2.nam');
  execFileSync(native, [join(tmp, 'in.f32'), model, '-', '0', '0', out, values.join(',')]);
  const buf = readFileSync(out);
  const want = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
  const front = engine(), back = engine().e;
  back.pt_post_init(48000);
  for (const e of [front.e, back]) {
    new Float64Array(e.memory.buffer, e.pt_fx(), FX_COUNT).set(values);
    e.pt_fx_apply();
  }
  front.e.pt_set(1, 0);
  front.load(0, readFileSync(model), 0);
  const y = front.run(x);
  const t0 = performance.now();
  for (let p = 0; p + 128 <= N; p += 128) {
    for (const at of [back.pt_out(), back.pt_out2()]) new Float32Array(back.memory.buffer, at, 128).set(y.subarray(p, p + 128));
    back.pt_post_process(128);
    y.set(new Float32Array(back.memory.buffer, back.pt_out(), 128), p);
  }
  const ms = performance.now() - t0;
  let e = 0, s = 0;
  for (let i = 0; i < N; i++) { e += (y[i] - want[i]) ** 2; s += want[i] ** 2; }
  const db = 10 * Math.log10((e + 1e-20) / (s + 1e-20));
  check(s > 0 && db < -80, `이펙터 ${delay}+${reverb}: 소리가 달라요 (${db.toFixed(0)} dB)`);
  console.log(`    이펙터 ${delay} + ${reverb}: 차이 ${db.toFixed(0)} dB, 뒤 이펙터 실시간의 ${(ms / 10).toFixed(1)}%`);
}

// 망가진 파일
const en = engine();
const text = (s) => new TextEncoder().encode(s);
for (const [s, why] of [['', 'parse'], ['hello', 'parse'], ['[1,2]', 'object'], ['{"architecture":"WaveNet"}', 'version'],
  ['{"version":"0.5.4","architecture":"Nope","config":{},"weights":[]}', 'Nope'], [readFileSync(join(dir, 'wavenet.nam'), 'utf8').slice(0, 2000), 'parse']]) {
  const r = en.load(0, text(s), 0);
  check(r === -1 && en.error().includes(why), `망가진 파일 "${s.slice(0, 20)}": ${r} ${en.error()}`);
}
check(en.load(0, readFileSync(join(dir, 'wavenet.nam')), 0) >= 0, '망가진 파일 뒤에 정상 파일 불러오기');
en.e.pt_clear(0);
const dry = en.run(x); // 모델이 없으면 128개 늦은 원래 소리 (NAM 끄는 0.02초가 지난 뒤)
check(dry.subarray(9600).every((v, i) => Math.abs(v - x[9600 + i - 128]) < 1e-3), '비우면 원래 소리');

if (bad) process.exit(1);
console.log(`ok  웹용 NAM(wasm): 휴대폰용 계산과 같은 소리 (가장 큰 차이 ${worst.toFixed(0)} dB), 망가진 파일도 안전`);
