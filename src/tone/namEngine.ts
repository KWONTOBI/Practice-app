// 🧠 웹·윈도우 NAM: 휴대폰과 같은 C++ 엔진(wasm)을 브라우저의 '소리 전용 일꾼'(AudioWorklet) 안에서 돌림.
// 엔진 글자(namWasm.ts)는 커서 NAM을 처음 쓸 때만 내려받음. live.web.ts만 이 파일을 씀 (휴대폰 앱에는 안 들어감)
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
function makeNam(mod, rate) {
  const imp = {};
  // 엔진은 파일·시계 같은 바깥 기능을 안 씀 → '없는 기능(52)'이라고만 대답
  for (const { module, name } of WebAssembly.Module.imports(mod)) (imp[module] ??= {})[name] = () => 52;
  const e = new WebAssembly.Instance(mod, imp).exports;
  e._initialize();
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
registerProcessor('practice-nam', class extends AudioWorkletProcessor {
  constructor(o) {
    super();
    this.on = 1; this.mix = 0; this.nam = null; this.ms = 0; this.frames = 0;
    this.port.onmessage = ({ data: d }) => {
      if (d.type === 'set') {
        this.on = d.on ? 1 : 0; this.mix = d.mix;
        if (this.nam) this.nam.e.pt_set(this.on, this.mix);
        return;
      }
      let r;
      try {
        if (!this.nam) {
          this.mod ??= new WebAssembly.Module(o.processorOptions.wasm);
          this.nam = makeNam(this.mod, sampleRate);
          this.nam.e.pt_set(this.on, this.mix);
        }
        if (d.bytes) r = this.nam.load(d.slot, d.bytes, d.lite);
        else { this.nam.e.pt_clear(d.slot); r = { ok: true }; }
      } catch (e) {
        this.nam = null; // 엔진이 망가졌으면 버리고, 다음에 새로 만듦
        r = { ok: false, detail: String(e) };
      }
      this.ms = this.frames = 0; // 불러오느라 걸린 시간은 빼고 잼
      this.port.postMessage({ type: 'loaded', id: d.id, r });
    };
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
    // 계산이 얼마나 힘든지: 걸린 시간 / 소리 길이 (1에 가까우면 끊김). 시계가 1ms 단위라 1초쯤 모아서 평균
    this.ms += Date.now() - t0; this.frames += n;
    if (this.frames >= sampleRate) {
      this.port.postMessage({ type: 'cpu', cpu: this.ms / 1000 / (this.frames / sampleRate) });
      this.ms = this.frames = 0;
    }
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
  set: (on: boolean, mix: number) => void;
  /** bytes 없음 = 그 칸 비우기 */
  load: (slot: 0 | 1, bytes: Uint8Array | null, lite: boolean) => Promise<NamLoad>;
};

export async function createNamNode(ctx: AudioContext, h: { onCpu: (cpu: number) => void }): Promise<NamNode> {
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    [bytes] = await Promise.all([wasmBytes(), ctx.audioWorklet.addModule(url)]);
  } finally {
    URL.revokeObjectURL(url);
  }
  const node = new AudioWorkletNode(ctx, 'practice-nam', {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
    channelCount: 1, channelCountMode: 'explicit', processorOptions: { wasm: bytes },
  });
  const waiting = new Map<number, (r: NamLoad) => void>();
  let nextId = 0;
  const failAll = (detail: string) => {
    waiting.forEach((done) => done({ ok: false, reason: 'notNam', detail }));
    waiting.clear();
  };
  node.port.onmessage = ({ data: d }) => {
    if (d.type === 'cpu') h.onCpu(d.cpu);
    if (d.type === 'loaded') { waiting.get(d.id)?.(toLoad(d.r)); waiting.delete(d.id); }
  };
  node.onprocessorerror = () => failAll('audio worklet stopped');
  ctx.addEventListener('statechange', () => { if (ctx.state === 'closed') failAll('stopped'); });
  return {
    node,
    set: (on, mix) => node.port.postMessage({ type: 'set', on, mix }),
    load: (slot, data, lite) => new Promise((resolve) => {
      const id = nextId++;
      waiting.set(id, resolve);
      node.port.postMessage({ type: 'load', id, slot, bytes: data, lite });
    }),
  };
}
