// 🧠 웹·윈도우 NAM과 기본 이펙터: 휴대폰과 같은 C++ 엔진(wasm)을 브라우저의 '소리 전용 일꾼'(AudioWorklet) 안에서 돌림.
// IR(브라우저 기능)이 가운데 있어서 일꾼이 둘: 앞 이펙터 + NAM (createNamNode), 코러스·딜레이·리버브 (createPostNode)
// 엔진 글자(namWasm.ts)는 커서 NAM이나 이펙터를 처음 쓸 때만 내려받음. live.web.ts만 이 파일을 씀 (휴대폰 앱에는 안 들어감)
// 소리가 같은지·속도 테스트: modules/practice-tone/test/web_test.mjs
import type { NamLoad } from '../../modules/practice-tone/src';

// 이 브라우저가 빠른 계산(wasm SIMD)을 할 수 있는지 보는 아주 작은 wasm
const SIMD_PROBE = [0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11];

export function namAvailable(): boolean {
  try {
    return typeof AudioWorkletNode !== 'undefined' && WebAssembly.validate(new Uint8Array(SIMD_PROBE));
  } catch {
    return false;
  }
}

let wasm: Promise<Uint8Array<ArrayBuffer>> | null = null;
function wasmBytes() {
  wasm ??= import('./namWasm').then(({ NAM_WASM_BASE64 }) => Uint8Array.from(atob(NAM_WASM_BASE64), (c) => c.charCodeAt(0)));
  wasm.catch(() => { wasm = null; }); // 내려받기에 실패하면 다음에 다시
  return wasm;
}

// ---------- 엔진 감싸기: 화면 쪽(파일 검사)과 소리 일꾼 쪽이 똑같이 씀 → 글자로 적어 두고 양쪽에서 읽음
// (소리 일꾼은 앱 코드와 따로 실행돼서 import를 못 함)
const HOST = `
function openWasm(mod) {
  const imp = {};
  // 엔진은 파일·시계 같은 바깥 기능을 안 씀 → '없는 기능(52)'이라고만 대답
  for (const { module, name } of WebAssembly.Module.imports(mod)) (imp[module] ??= {})[name] = () => 52;
  const e = new WebAssembly.Instance(mod, imp).exports;
  e._initialize();
  return e;
}
function putFx(e, fx) {
  new Float64Array(e.memory.buffer, e.pt_fx(), fx.length).set(fx);
  e.pt_fx_apply();
}
function makeNam(mod, rate) {
  const e = openWasm(mod);
  e.pt_init(rate);
  return {
    e,
    load(slot, bytes, lite) {
      const p = e.malloc(bytes.length);
      if (!p) return { ok: false, detail: 'memory' };
      new Uint8Array(e.memory.buffer, p, bytes.length).set(bytes);
      const r = e.pt_load(slot, p, bytes.length, lite ? 1 : 0);
      e.free(p);
      if (r >= 0) return { ok: true, slimmable: !!(r & 1), halfRate: !!(r & 2), rateMismatch: !!(r & 4) };
      const m = new Uint8Array(e.memory.buffer);
      let s = '';
      for (let i = e.pt_error(); m[i] && s.length < 300; i++) s += String.fromCharCode(m[i]);
      return { ok: false, detail: s };
    },
  };
}`;

const WORKLET = `${HOST}
// 계산이 얼마나 힘든지: 걸린 시간 / 소리 길이 (1에 가까우면 끊김). 시계가 1ms 단위라 1초쯤 모아서 평균
class Timed extends AudioWorkletProcessor {
  constructor() { super(); this.ms = 0; this.frames = 0; }
  resetTime() { this.ms = this.frames = 0; }
  time(t0, n) {
    this.ms += Date.now() - t0; this.frames += n;
    if (this.frames < sampleRate) return;
    this.port.postMessage({ type: 'cpu', cpu: this.ms / 1000 / (this.frames / sampleRate) });
    this.resetTime();
  }
}
// 앞 이펙터(게이트·컴프레서·오토와우) + NAM
registerProcessor('practice-nam', class extends Timed {
  constructor(o) {
    super();
    this.on = 1; this.mix = 0; this.fx = null; this.nam = null;
    this.port.onmessage = ({ data: d }) => {
      if (d.type === 'set') {
        this.on = d.on ? 1 : 0; this.mix = d.mix; this.fx = d.fx;
        if (this.nam) this.tell();
        return;
      }
      let r;
      try {
        if (!this.nam) {
          this.mod ??= new WebAssembly.Module(o.processorOptions.wasm);
          this.nam = makeNam(this.mod, sampleRate);
          this.tell();
        }
        if (d.bytes) r = this.nam.load(d.slot, d.bytes, d.lite);
        else { this.nam.e.pt_clear(d.slot); r = { ok: true }; }
      } catch (e) {
        this.nam = null; // 엔진이 망가졌으면 버리고, 다음에 새로 만듦
        r = { ok: false, detail: String(e) };
      }
      this.resetTime(); // 불러오느라 걸린 시간은 빼고 잼
      this.port.postMessage({ type: 'loaded', id: d.id, r });
    };
  }
  tell() {
    this.nam.e.pt_set(this.on, this.mix);
    if (this.fx) putFx(this.nam.e, this.fx);
  }
  process(inputs, outputs) {
    const x = inputs[0][0], y = outputs[0][0], n = y.length;
    if (!this.nam) { if (x) y.set(x); return true; }
    const t0 = Date.now();
    try {
      const e = this.nam.e;
      const buf = new Float32Array(e.memory.buffer, e.pt_in(), n);
      if (x) buf.set(x); else buf.fill(0);
      e.pt_process(n);
      y.set(new Float32Array(e.memory.buffer, e.pt_out(), n));
    } catch (e) {
      this.nam = null;
      if (x) y.set(x);
      this.port.postMessage({ type: 'dead', detail: String(e) });
    }
    this.time(t0, n);
    return true;
  }
});
// 뒤 이펙터(코러스·딜레이·리버브). 스테레오
registerProcessor('practice-post', class extends Timed {
  constructor(o) {
    super();
    this.e = null;
    this.port.onmessage = ({ data: d }) => {
      let detail = null;
      try {
        if (!this.e) {
          const e = openWasm(new WebAssembly.Module(o.processorOptions.wasm));
          e.pt_post_init(sampleRate);
          this.e = e;
          this.resetTime();
        }
        putFx(this.e, d.fx);
      } catch (e) {
        this.e = null;
        detail = String(e);
      }
      this.port.postMessage({ type: 'ready', detail });
    };
  }
  process(inputs, outputs) {
    const x = inputs[0], y = outputs[0], n = y[0].length;
    const dry = () => y.forEach((c, i) => { const s = x[i] ?? x[0]; if (s) c.set(s); });
    if (!this.e) { dry(); return true; }
    const t0 = Date.now();
    try {
      const e = this.e;
      const at = [e.pt_out(), e.pt_out2()];
      // 들어오는 소리가 없어도 남은 울림은 끝까지
      at.forEach((p, i) => { const s = x[i] ?? x[0], buf = new Float32Array(e.memory.buffer, p, n); if (s) buf.set(s); else buf.fill(0); });
      e.pt_post_process(n);
      y.forEach((c, i) => c.set(new Float32Array(e.memory.buffer, at[i], n)));
    } catch (e) {
      this.e = null;
      dry();
      this.port.postMessage({ type: 'dead', detail: String(e) });
    }
    this.time(t0, n);
    return true;
  }
});`;

type RawLoad = { ok: true; slimmable?: boolean; halfRate?: boolean; rateMismatch?: boolean } | { ok: false; detail: string };
type Host = { load: (slot: number, bytes: Uint8Array, lite: boolean) => RawLoad };

const toLoad = (r: RawLoad): NamLoad =>
  r.ok ? r : { ok: false, reason: r.detail.startsWith('channels') ? 'channels' : 'notNam', detail: r.detail };

/** 보관함에 넣기 전 검사: 엔진으로 진짜 열어 봄 (소리는 안 냄) */
export async function checkNam(bytes: Uint8Array): Promise<NamLoad> {
  const mod = await WebAssembly.compile(await wasmBytes());
  const make = new Function(`${HOST}; return makeNam;`)() as (m: WebAssembly.Module, rate: number) => Host;
  try {
    return toLoad(make(mod, 48000).load(-1, bytes, false));
  } catch (e) {
    return { ok: false, reason: 'notNam', detail: String(e) };
  }
}

export type NamNode = {
  node: AudioWorkletNode;
  /** fx = 기본 이펙터 설정 (fx.ts의 fxValues) */
  set: (on: boolean, mix: number, fx: number[]) => void;
  /** bytes 없음 = 그 칸 비우기 (엔진이 아직 없으면 이때 켜짐) */
  load: (slot: 0 | 1, bytes: Uint8Array | null, lite: boolean) => Promise<NamLoad>;
};
/** set을 처음 부를 때 엔진이 켜짐 → 켜졌는지(true) 알려 줌 */
export type PostNode = { node: AudioWorkletNode; set: (fx: number[]) => Promise<boolean> };

// 같은 이름의 일꾼을 두 번 등록하면 오류가 나서 소리 장치마다 한 번만
const added = new WeakMap<AudioContext, Promise<void>>();
function addWorklet(ctx: AudioContext): Promise<void> {
  const had = added.get(ctx);
  if (had) return had;
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
  const p = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
  added.set(ctx, p);
  p.catch(() => added.delete(ctx)); // 실패하면 다음에 다시
  return p;
}

type Handlers = { onCpu: (cpu: number) => void };

async function openNode(ctx: AudioContext, name: string, channels: number, h: Handlers): Promise<{ node: AudioWorkletNode; onMessage: (f: (d: { type: string } & Record<string, unknown>) => void) => void; onStop: (f: (why: string) => void) => void }> {
  const [bytes] = await Promise.all([wasmBytes(), addWorklet(ctx)]);
  const node = new AudioWorkletNode(ctx, name, {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [channels],
    channelCount: channels, channelCountMode: 'explicit', processorOptions: { wasm: bytes },
  });
  return {
    node,
    onMessage: (f) => {
      node.port.onmessage = ({ data: d }) => {
        if (d.type === 'cpu') h.onCpu(d.cpu);
        else f(d);
      };
    },
    onStop: (f) => {
      node.onprocessorerror = () => f('audio worklet stopped');
      ctx.addEventListener('statechange', () => { if (ctx.state === 'closed') f('stopped'); });
    },
  };
}

export async function createNamNode(ctx: AudioContext, h: Handlers): Promise<NamNode> {
  const { node, onMessage, onStop } = await openNode(ctx, 'practice-nam', 1, h);
  const waiting = new Map<number, (r: NamLoad) => void>();
  let nextId = 0;
  onMessage((d) => {
    if (d.type !== 'loaded') return;
    waiting.get(d.id as number)?.(toLoad(d.r as RawLoad));
    waiting.delete(d.id as number);
  });
  onStop((detail) => {
    waiting.forEach((done) => done({ ok: false, reason: 'notNam', detail }));
    waiting.clear();
  });
  return {
    node,
    set: (on, mix, fx) => node.port.postMessage({ type: 'set', on, mix, fx }),
    load: (slot, data, lite) => new Promise((resolve) => {
      const id = nextId++;
      waiting.set(id, resolve);
      node.port.postMessage({ type: 'load', id, slot, bytes: data, lite });
    }),
  };
}

export async function createPostNode(ctx: AudioContext, h: Handlers): Promise<PostNode> {
  const { node, onMessage, onStop } = await openNode(ctx, 'practice-post', 2, h);
  let waiting: ((ok: boolean) => void)[] = [];
  const done = (ok: boolean) => {
    waiting.forEach((f) => f(ok));
    waiting = [];
  };
  onMessage((d) => { if (d.type === 'ready') done(!d.detail); });
  onStop(() => done(false));
  return {
    node,
    set: (fx) => new Promise((resolve) => {
      waiting.push(resolve);
      node.port.postMessage({ fx });
    }),
  };
}
