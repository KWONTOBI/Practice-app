// 🎸 웹·윈도우 Rig: 입력 → 입력 게인 → (원래 소리 + IR 울림) → 음량 → 녹음 / 이어폰. 데시벨 미터.
// NAM은 웹에서 아직 준비 중 (보관함에 넣어 둘 수는 있음). 아이폰·아이패드는 live.ts
// 소리를 누르거나 깎는 장치(리미터·EQ)는 없음. 너무 크면 화면에 '음량을 낮춰 주세요'만 알려 줌.
// IR 파일은 보관함(브라우저 안 저장소)에 있고, 쓸 때마다 그 오디오 장치의 샘플레이트로 풀어 씀.
import type { AuInfo, AuLoad, AuView, Meter, NamLoad, Route } from '../../modules/practice-tone/src';
import { dbToGain, CLIP_LEVEL, mixGains, prepareIr, type IrError } from './tone';
import type { RigSettings } from './rig';
import { SHARING_ENABLED } from '../features';

export const TONE_SUPPORTED = true;
export const NAM_SUPPORTED = false;
/** 다른 앱 효과(AUv3)는 아이폰·아이패드만 */
export const AU_SUPPORTED = false;
export type { AuInfo, AuLoad, AuView, Meter, NamLoad, Route };

export type IrCheck = { ok: true; ms: number; channels: number } | { ok: false; reason: IrError | 'notAudio' };
export type NamCheck = { ok: true; slimmable: boolean } | { ok: false; reason: 'notNam' | 'channels' };
export type RigFiles = { namA?: string; namB?: string; ir?: string };
export type LoadReport = { a?: NamLoad; b?: NamLoad; irOk?: boolean; au?: AuLoad };
export type LiveHandlers = { onMeter?: (m: Meter) => void; onRoute?: (r: Route) => void };
export type RigLive = {
  set: (rig: RigSettings, monitor: boolean) => void;
  loadNam: (slot: 0 | 1, uri: string | undefined, lite: boolean) => Promise<NamLoad>;
  loadIr: (uri: string | undefined) => Promise<boolean>;
  loadAu: (id: string | null) => Promise<AuLoad>;
  showAuView: () => Promise<AuView>;
  stop: () => void;
};

// ---------- 파일 검사
type Decoded = { ok: true; buffer: AudioBuffer; ms: number } | { ok: false; reason: IrError | 'notAudio' };

async function decodeIr(ctx: BaseAudioContext, uri: string): Promise<Decoded> {
  let audio: AudioBuffer;
  try {
    audio = await ctx.decodeAudioData(await (await fetch(uri)).arrayBuffer());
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

export async function checkIrFile(uri: string): Promise<IrCheck> {
  const r = await decodeIr(new OfflineAudioContext(1, 1, 48000), uri); // 검사용 (소리는 안 냄)
  return r.ok ? { ok: true, ms: r.ms, channels: r.buffer.numberOfChannels } : r;
}

/** NAM 파일은 JSON. 웹에서는 돌리지 못해도 모양만 확인해서 보관 */
export async function checkNamFile(uri: string): Promise<NamCheck> {
  try {
    const d = JSON.parse(await (await fetch(uri)).text()) as Record<string, unknown>;
    if (typeof d?.architecture !== 'string' || !('config' in d)) return { ok: false, reason: 'notNam' };
    return { ok: true, slimmable: d.architecture === 'SlimmableContainer' };
  } catch {
    return { ok: false, reason: 'notNam' };
  }
}

export async function listAudioUnits(): Promise<AuInfo[]> {
  return [];
}

export function currentRoute(): Route | null {
  return null; // 브라우저는 장치 종류를 알려 주지 않음 (켠 뒤에 마이크 이름만)
}

// ---------- 소리 길
/** 악기 소리 그대로 받기 (말소리용 잡음 제거·자동 음량·울림 제거는 끔) */
function openMic(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } },
  });
}

type Chain = {
  ctx: AudioContext;
  output: AudioNode;
  set: (rig: RigSettings, monitor: boolean) => void;
  setIr: (b: AudioBuffer | null) => void;
  close: () => void;
};

async function openChain(rig: RigSettings, irUri: string | undefined, h: LiveHandlers): Promise<{ chain: Chain; irOk?: boolean }> {
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  let stream: MediaStream | null = null;
  const timers: ReturnType<typeof setInterval>[] = [];
  const close = () => {
    timers.forEach(clearInterval);
    stream?.getTracks().forEach((tr) => tr.stop());
    ctx.close().catch(() => {});
  };
  try {
    stream = await openMic();
    await ctx.resume();
    const src = ctx.createMediaStreamSource(stream);
    // 오디오 인터페이스 2번 입력만 써도 소리가 나도록 두 채널을 하나로 합침
    const mono = ctx.createGain();
    mono.channelCount = 1;
    mono.channelCountMode = 'explicit';
    mono.channelInterpretation = 'speakers';
    const inGain = ctx.createGain();
    const conv = ctx.createConvolver();
    conv.normalize = false; // 크기는 prepareIr에서 이미 맞춤
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const level = ctx.createGain();
    const monitorOut = ctx.createGain();
    monitorOut.gain.value = 0;
    src.connect(mono).connect(inGain);
    inGain.connect(dry).connect(level);
    inGain.connect(conv).connect(wet).connect(level);
    level.connect(monitorOut).connect(ctx.destination);

    let hasIr = false;
    let last = { rig, monitor: false };
    const apply = (r: RigSettings, monitor: boolean) => {
      last = { rig: r, monitor };
      const now = ctx.currentTime;
      const g = r.irOn && hasIr ? mixGains(r.irMix) : { dry: 1, wet: 0 };
      // 바로 바꾸면 '툭' 소리가 나서 살짝 부드럽게
      inGain.gain.setTargetAtTime(dbToGain(r.inputGainDb), now, 0.02);
      dry.gain.setTargetAtTime(g.dry, now, 0.02);
      wet.gain.setTargetAtTime(g.wet, now, 0.02);
      level.gain.setTargetAtTime(dbToGain(r.levelDb), now, 0.02);
      monitorOut.gain.setTargetAtTime(monitor ? 1 : 0, now, 0.02);
    };
    const setIr = (b: AudioBuffer | null) => {
      hasIr = !!b;
      if (b) conv.buffer = b;
      apply(last.rig, last.monitor);
    };
    let irOk: boolean | undefined;
    if (irUri) {
      const ir = await decodeIr(ctx, irUri);
      irOk = ir.ok;
      if (ir.ok) setIr(ir.buffer);
    }
    apply(rig, false);

    // 데시벨 미터: 게인 전 입력 크기(0.05초마다) + 출력이 최대치에 닿았는지 (소리는 건드리지 않고 재기만)
    const inMeter = ctx.createAnalyser();
    inMeter.fftSize = 2048;
    mono.connect(inMeter);
    const outMeter = ctx.createAnalyser();
    outMeter.fftSize = 2048;
    level.connect(outMeter);
    const a = new Float32Array(inMeter.fftSize);
    const b = new Float32Array(outMeter.fftSize);
    const track = stream.getAudioTracks()[0];
    const channels = track?.getSettings().channelCount ?? 1;
    // 브라우저는 장치 종류를 알려 주지 않아서 이름으로 짐작 (USB·인터페이스 회사 이름이면 인터페이스, 아니면 내장 마이크로 보고 거리 안내)
    const label = track?.label ?? '';
    const usb = /usb|interface|focusrite|scarlett|audient|motu|presonus|steinberg|apollo|behringer|roland|boss|zoom|irig|line ?6|ssl|universal audio|rme|tascam/i.test(label);
    h.onRoute?.({ input: { type: usb ? 'usb' : 'builtIn', name: label, channels }, output: { type: 'other', name: '' } });
    timers.push(setInterval(() => {
      inMeter.getFloatTimeDomainData(a);
      outMeter.getFloatTimeDomainData(b);
      let peak = 0, sq = 0, clip = false;
      for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > peak) peak = v; sq += a[i] * a[i]; }
      for (let i = 0; i < b.length; i++) if (Math.abs(b[i]) >= CLIP_LEVEL) { clip = true; break; }
      h.onMeter?.({ peak, rms: Math.sqrt(sq / a.length), clip, channel: 0, channels });
    }, 50));

    return { chain: { ctx, output: level, set: apply, setIr, close }, irOk };
  } catch (e) {
    close();
    throw e;
  }
}

const notOnWeb: NamLoad = { ok: false, reason: 'notNam' };

export async function startLive(rig: RigSettings, files: RigFiles, monitor: boolean, h: LiveHandlers): Promise<{ live: RigLive; report: LoadReport }> {
  const { chain, irOk } = await openChain(rig, files.ir, h);
  chain.set(rig, monitor);
  const live: RigLive = {
    set: chain.set,
    loadNam: async () => notOnWeb,
    loadIr: async (uri) => {
      if (!uri) { chain.setIr(null); return true; }
      const ir = await decodeIr(chain.ctx, uri);
      if (ir.ok) chain.setIr(ir.buffer);
      return ir.ok;
    },
    loadAu: async () => ({ ok: false, reason: 'failed' }),
    showAuView: async () => ({ ok: false, reason: 'none' }),
    stop: chain.close,
  };
  return { live, report: { irOk } };
}

// ---------- ⏺ Rig 소리로 녹음
/** clipped: 녹음 중 한 번이라도 소리가 찢어질 만큼 컸는지 */
export type ToneTake = { uri: string; clipped: boolean; interrupted?: boolean };
export type ToneSession = { start: () => void; stop: () => Promise<ToneTake>; release: () => void };

export async function openToneSession(rig: RigSettings, files: RigFiles): Promise<ToneSession> {
  let clipped = false;
  let recording = false;
  const { chain } = await openChain(rig, files.ir, { onMeter: (m) => { if (recording && m.clip) clipped = true; } });
  chain.set(rig, rig.monitor);
  const dest = chain.ctx.createMediaStreamDestination();
  chain.output.connect(dest);
  const opts: MediaRecorderOptions = { audioBitsPerSecond: 128000 };
  // 크롬·엣지는 webm, 사파리는 mp4.
  // 1.1 나눔이 켜져 있으면 아이폰에서도 재생되는 AAC(mp4)를 먼저 시도 (useToneRecorder.ts 의 일반 녹음과 같은 목록)
  const formats = SHARING_ENABLED ? ['audio/mp4;codecs=mp4a.40.2', 'audio/webm'] : ['audio/webm', 'audio/mp4'];
  const type = formats.find((m) => MediaRecorder.isTypeSupported(m));
  if (type) opts.mimeType = type;
  let rec: MediaRecorder;
  try {
    rec = new MediaRecorder(dest.stream, opts);
  } catch (e) {
    chain.close();
    throw e;
  }
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
  return {
    start: () => { recording = true; rec.start(); },
    stop: () => new Promise<ToneTake>((resolve, reject) => {
      if (rec.state === 'inactive') { chain.close(); return reject(new Error('not recording')); }
      rec.onstop = () => {
        chain.close();
        resolve({ uri: URL.createObjectURL(new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' })), clipped });
      };
      rec.stop();
    }),
    release: () => {
      if (rec.state !== 'inactive') rec.stop();
      chain.close();
    },
  };
}
