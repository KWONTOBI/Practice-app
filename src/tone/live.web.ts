// 🎛 웹·윈도우 톤: 마이크 → (원래 소리 + IR 울림) → 음량 → 녹음 / 이어폰
// 소리를 누르거나 깎는 장치(리미터·EQ)는 없음. 너무 크면 화면에 '음량을 낮춰 주세요'만 알려 줌.
// IR 파일은 브라우저 안 저장소(IndexedDB)에 그대로 넣어 두고, 쓸 때마다 그 오디오 장치의 샘플레이트로 풀어 씀.
import { CLIP_LEVEL, dbToGain, mixGains, prepareIr, type IrError, type ToneSettings } from './tone';

export const TONE_SUPPORTED = true;

// ---------- IR 파일 보관 (녹음 보관함과 다른 저장소라 서로 영향 없음)
const DB = 'practice-and-peace-tone';
const STORE = 'ir';
const KEY = 'current';
type Saved = { name: string; bytes: ArrayBuffer };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = work(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}
const loadSaved = () => run<Saved | undefined>('readonly', (s) => s.get(KEY));

// ---------- IR 풀기·다듬기
type Decoded = { ok: true; buffer: AudioBuffer; ms: number } | { ok: false; reason: IrError | 'notAudio' };

async function decodeIr(ctx: BaseAudioContext, bytes: ArrayBuffer): Promise<Decoded> {
  let audio: AudioBuffer;
  try {
    audio = await ctx.decodeAudioData(bytes.slice(0)); // slice: 풀면서 원본이 비워지지 않게 복사본을 넘김
  } catch {
    return { ok: false, reason: 'notAudio' };
  }
  const chs = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
  const r = prepareIr(chs, audio.sampleRate);
  if (!r.ok) return r;
  const buffer = ctx.createBuffer(r.channels.length, r.channels[0].length, audio.sampleRate);
  r.channels.forEach((c, i) => buffer.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  return { ok: true, buffer, ms: r.ms };
}

export type PickResult = { ok: true; name: string; ms: number } | { ok: false; reason: IrError | 'notAudio' };

/** 고른 파일을 검사하고, 괜찮으면 저장 (이전 IR은 바뀜) */
export async function saveIrFile(uri: string, name: string): Promise<PickResult> {
  let bytes: ArrayBuffer;
  try {
    bytes = await (await fetch(uri)).arrayBuffer();
  } catch {
    return { ok: false, reason: 'notAudio' };
  }
  const check = new OfflineAudioContext(1, 1, 48000); // 검사용 (소리는 안 냄)
  const r = await decodeIr(check, bytes);
  if (!r.ok) return r;
  await run('readwrite', (s) => s.put({ name, bytes } satisfies Saved, KEY));
  return { ok: true, name, ms: r.ms };
}

export async function clearIrFile(): Promise<void> {
  await run('readwrite', (s) => s.delete(KEY));
}

// ---------- 소리 길 (원래 소리·IR 섞기 → 음량)
type Chain = { output: AudioNode; set: (t: ToneSettings) => void };

function buildChain(ctx: AudioContext, input: AudioNode, ir: AudioBuffer, tone: ToneSettings): Chain {
  // 오디오 인터페이스 2번 입력만 써도 소리가 나도록 두 채널을 하나로 합침
  const mono = ctx.createGain();
  mono.channelCount = 1;
  mono.channelCountMode = 'explicit';
  mono.channelInterpretation = 'speakers';
  const conv = ctx.createConvolver();
  conv.normalize = false; // 크기는 prepareIr에서 이미 맞춤
  conv.buffer = ir;
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const level = ctx.createGain();

  input.connect(mono);
  mono.connect(dry).connect(level);
  mono.connect(conv).connect(wet).connect(level);

  const set = (t: ToneSettings) => {
    const g = mixGains(t.mix);
    const now = ctx.currentTime;
    dry.gain.setTargetAtTime(g.dry, now, 0.02); // 바로 바꾸면 '툭' 소리가 나서 살짝 부드럽게
    wet.gain.setTargetAtTime(g.wet, now, 0.02);
    level.gain.setTargetAtTime(dbToGain(t.levelDb), now, 0.02);
  };
  const g0 = mixGains(tone.mix);
  dry.gain.value = g0.dry;
  wet.gain.value = g0.wet;
  level.gain.value = dbToGain(tone.levelDb);
  return { output: level, set };
}

/** 소리가 최대치(찢어지는 크기)에 닿으면 onClip을 부름. 소리는 건드리지 않고 재기만 함. 돌려준 함수로 끔 */
function watchClip(ctx: AudioContext, node: AudioNode, onClip: () => void): () => void {
  const meter = ctx.createAnalyser();
  meter.fftSize = 2048; // 48kHz에서 약 43ms 분량 → 40ms마다 보면 빈틈이 거의 없음
  node.connect(meter);
  const buf = new Float32Array(meter.fftSize);
  const id = setInterval(() => {
    meter.getFloatTimeDomainData(buf);
    for (let i = 0; i < buf.length; i++) if (Math.abs(buf[i]) >= CLIP_LEVEL) return onClip();
  }, 40);
  return () => clearInterval(id);
}

/** 악기 소리 그대로 받기 (말소리용 잡음 제거·자동 음량·울림 제거는 끔) */
function openMic(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } },
  });
}

type Live = { ctx: AudioContext; stream: MediaStream; chain: Chain; close: () => void };

async function openLive(tone: ToneSettings): Promise<Live> {
  const saved = await loadSaved();
  if (!saved) throw new Error('no IR');
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  let stream: MediaStream | null = null;
  const close = () => {
    stream?.getTracks().forEach((tr) => tr.stop());
    ctx.close().catch(() => {});
  };
  try {
    const ir = await decodeIr(ctx, saved.bytes);
    if (!ir.ok) throw new Error(ir.reason);
    stream = await openMic();
    await ctx.resume();
    const chain = buildChain(ctx, ctx.createMediaStreamSource(stream), ir.buffer, tone);
    return { ctx, stream, chain, close };
  } catch (e) {
    close();
    throw e;
  }
}

// ---------- 🎧 들어보기 (녹음 없이 이어폰으로만)
export type Preview = { set: (t: ToneSettings) => void; stop: () => void };

/** onClip: 소리가 너무 커서 찢어질 때마다 불림 (음량을 낮추라고 알려 주기용) */
export async function startPreview(tone: ToneSettings, onClip: () => void): Promise<Preview> {
  const live = await openLive(tone);
  live.chain.output.connect(live.ctx.destination);
  const unwatch = watchClip(live.ctx, live.chain.output, onClip);
  return { set: live.chain.set, stop: () => { unwatch(); live.close(); } };
}

// ---------- ⏺ 톤 입혀서 녹음
/** clipped: 녹음 중 한 번이라도 소리가 찢어질 만큼 컸는지 */
export type ToneTake = { uri: string; clipped: boolean };
export type ToneSession = { start: () => void; stop: () => Promise<ToneTake>; release: () => void };

export async function openToneSession(tone: ToneSettings): Promise<ToneSession> {
  const live = await openLive(tone);
  const dest = live.ctx.createMediaStreamDestination();
  live.chain.output.connect(dest);
  if (tone.monitor) live.chain.output.connect(live.ctx.destination);
  const opts: MediaRecorderOptions = { audioBitsPerSecond: 128000 };
  // 크롬·엣지는 webm, 사파리는 mp4
  const type = ['audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
  if (type) opts.mimeType = type;
  let clipped = false;
  let recording = false;
  const unwatch = watchClip(live.ctx, live.chain.output, () => { if (recording) clipped = true; });
  const close = () => { unwatch(); live.close(); };
  let rec: MediaRecorder;
  try {
    rec = new MediaRecorder(dest.stream, opts);
  } catch (e) {
    close();
    throw e;
  }
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
  return {
    start: () => { recording = true; rec.start(); },
    stop: () => new Promise<ToneTake>((resolve, reject) => {
      if (rec.state === 'inactive') { close(); return reject(new Error('not recording')); }
      rec.onstop = () => {
        close();
        resolve({ uri: URL.createObjectURL(new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' })), clipped });
      };
      rec.stop();
    }),
    release: () => {
      if (rec.state !== 'inactive') rec.stop();
      close();
    },
  };
}
