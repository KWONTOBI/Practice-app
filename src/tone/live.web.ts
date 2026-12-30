// 🎸 웹·윈도우 Rig: 입력 → 입력 게인 → 🎛 앞 이펙터 → NAM A·B → (원래 소리 + IR 울림) → 🎛 뒤 이펙터 → 음량 → 녹음 / 이어폰. 데시벨 미터.
// NAM·기본 이펙터는 휴대폰과 같은 C++ 엔진을 wasm으로 (namEngine.ts), 나머지는 브라우저 기능으로. 휴대폰·태블릿은 live.ts
// 소리를 누르거나 깎는 장치(리미터·EQ)는 없음. 너무 크면 화면에 '음량을 낮춰 주세요'만 알려 줌.
// IR 파일은 보관함(브라우저 안 저장소)에 있고, 쓸 때마다 그 오디오 장치의 샘플레이트로 풀어 씀.
import type { AuInfo, AuLoad, AuView, AwayInfo, Meter, NamLoad, Route, UsbDirect } from '../../modules/practice-tone/src';
import { dbToGain, CLIP_LEVEL, mixGains, prepareIr, type IrError } from './tone';
import { MicDenied, OVERLOAD_CPU, type RigSettings } from './rig';
import { fxAfter, fxBefore, fxValues } from './fx';
import { checkNam, createNamNode, createPostNode, namAvailable, type NamNode, type PostNode } from './namEngine';
import { SHARING_ENABLED } from '../features';
import { cleanName, isBuiltInMic, isInterface, pickInput } from '../audio/inputChoice';
import { chosenInput, listInputs, openMic, onInputsChange } from '../audio/webInput';
import { followOutput, outputInfo } from '../audio/webOutput';
import { backingSettings } from '../player/backingStore';
import { TAP_SUPPORTED, tapBacking, type BackingTap } from '../player/webTap';

export const TONE_SUPPORTED = true;
/** 오래된 브라우저에서는 NAM만 못 씀 (IR·미터는 됨) */
export const NAM_SUPPORTED = namAvailable();
/** 외부 이펙트(AUv3)는 아이폰·아이패드만 */
export const AU_SUPPORTED = false;
/** 🎛 기본 이펙터: NAM과 같은 엔진이라 NAM이 되는 브라우저면 됨 */
export const fxSupported = () => NAM_SUPPORTED;
/** 외부 이펙트가 없어서 톤마다 기억할 노브 설정도 없음 */
export async function auTone(): Promise<void> {}
export async function dropAuTone(): Promise<void> {}
export type { AuInfo, AuLoad, AuView, AwayInfo, Meter, NamLoad, Route };
/** 컴퓨터는 화면이 꺼져도 녹음이 이어져서 할 일이 없음 */
export function keepAwake(_on: boolean) {}

export type IrCheck = { ok: true; ms: number; channels: number } | { ok: false; reason: IrError | 'notAudio' };
export type NamCheck = { ok: true; slimmable: boolean } | { ok: false; reason: 'notNam' | 'channels'; detail?: string };
export type SongCheck = { ok: true } | { ok: false; reason: 'locked' | 'notSong'; detail?: string };
/** 웹은 재생기가 여는 것에 맡김 */
export const checkSongFile = async (_uri: string): Promise<SongCheck> => ({ ok: true });
export type RigFiles = { namA?: string; namB?: string; ir?: string };
export type LoadReport = { a?: NamLoad; b?: NamLoad; irOk?: boolean; au?: AuLoad };
/** onStale: 입력 장치가 빠지거나 더 맞는 장치가 생겨서 다시 켜야 함 */
export type LiveHandlers = { onMeter?: (m: Meter) => void; onRoute?: (r: Route) => void; onStale?: () => void };
/** 녹음 하나의 결과. clipped: 소리가 찢어질 만큼 컸던 적이 있는지, overload: NAM 계산이 벅차서 끊겼을 수 있음, interrupted: 녹음 중에 장치가 빠짐 */
export type ToneTake = { uri: string | null; clipped: boolean; interrupted: boolean; overload?: boolean; gap?: boolean;
  /** 🎧 플레이어의 노래: 녹음하면서 바로 섞음 / 스피커 소리를 마이크가 들음, 더한 소리가 너무 컸는지 */
  backing?: 'mixed' | 'mic'; mixClipped?: boolean;
  /** 자동이 듣는 입력은 내내 조용했고 이 채널(0 = 1번)에서 소리가 났음 */
  elsewhere?: number };
export type RigLive = {
  set: (rig: RigSettings, monitor: boolean) => void;
  loadNam: (slot: 0 | 1, uri: string | undefined, lite: boolean) => Promise<NamLoad>;
  loadIr: (uri: string | undefined) => Promise<boolean>;
  loadAu: (id: string | null) => Promise<AuLoad>;
  showAuView: () => Promise<AuView>;
  /** 소리를 끊지 않고 녹음: 준비 → 시작 → 끝. dry = 효과를 거치지 않은 소리로 */
  prepareRecording: (dry: boolean) => Promise<void>;
  startRecording: () => void;
  finishRecording: (keep: boolean) => Promise<ToneTake>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  stop: () => Promise<void>;
  input?: string;
};

/**
 * 보통 녹음(Rig 소리로 녹음 끔)도 이 엔진으로 함. expo-audio 녹음기는 늘 컴퓨터 기본 마이크로 열리고
 * 말소리용 잡음 제거도 켜져서, 여기(효과를 거치지 않은 소리)로 녹음해야 고른 입력 장치 그대로 됨
 */
export const PLAIN_BY_ENGINE = true;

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

const readBytes = async (uri: string) => new Uint8Array(await (await fetch(uri)).arrayBuffer());

/** 보관함에 넣기 전에 NAM 파일 검사 (엔진으로 진짜 열어 봄. 엔진을 못 쓰는 브라우저는 모양만 확인해서 보관) */
export async function checkNamFile(uri: string): Promise<NamCheck> {
  const bytes = await readBytes(uri);
  if (NAM_SUPPORTED) {
    const r = await checkNam(bytes);
    return r.ok ? { ok: true, slimmable: !!r.slimmable } : { ok: false, reason: r.reason === 'channels' ? 'channels' : 'notNam', detail: r.detail };
  }
  try {
    const d = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    if (typeof d?.architecture !== 'string' || !('config' in d)) return { ok: false, reason: 'notNam' };
    return { ok: true, slimmable: d.architecture === 'SlimmableContainer' };
  } catch {
    return { ok: false, reason: 'notNam' };
  }
}

/** 웹에는 빌드 번호가 없음 */
export const appVersion = (): string | null => null;
export const soundHealth = (): string => '';
export const usbDirect = (): UsbDirect | null => null;
export async function setSoundTrial(_n: number): Promise<void> {}
export async function setUsbDirect(_on: boolean): Promise<void> {}
export function attachPlayer(_player: object) {}

export async function listAudioUnits(): Promise<AuInfo[]> {
  return [];
}

export function currentRoute(): Route | null {
  return null; // 브라우저는 장치 종류를 알려 주지 않음 (켠 뒤에 마이크 이름만)
}

/** 앱을 켤 때 저절로 켜도 되는지: 오디오 인터페이스가 꽂혀 있을 때만 (노트북 마이크·스피커면 삐- 소리가 날 수 있어서) */
export async function canAutoStart(): Promise<boolean> {
  return isInterface(pickInput(await listInputs(), await chosenInput())?.name ?? '');
}

// ---------- 소리 길
/** 마이크 → 소리 장치. NAM 모델은 거의 48kHz로 배워서 48kHz로 엶 (안 되는 브라우저는 기기 기본값으로) */
async function openSource(stream: MediaStream): Promise<{ ctx: AudioContext; src: MediaStreamAudioSourceNode }> {
  for (const opts of [{ sampleRate: 48000 }, {}]) {
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext({ latencyHint: 'interactive', ...opts });
      return { ctx, src: ctx.createMediaStreamSource(stream) };
    } catch (e) {
      ctx?.close().catch(() => {});
      if (!('sampleRate' in opts)) throw e;
    }
  }
  throw new Error('no audio');
}

/** 녹음 하나 (소리 길은 그대로 두고 옆으로 한 갈래 더 빼서 녹음) */
type Take = {
  rec: MediaRecorder; from: AudioNode; to: AudioNode; chunks: Blob[]; on: boolean; lost: boolean; clipped: boolean; overload: boolean;
  mix: TakeMix | null; heardByMic: boolean; mixClipped: boolean;
};
/** 🎧 녹음에 노래 섞기: 연주(play) + 노래(tap) → sum → 녹음 */
type TakeMix = { tap: BackingTap; play: GainNode; meters: AnalyserNode[]; own: AnalyserNode[] }; // meters: 더한 소리, own: 연주만

function openMix(ctx: AudioContext, dest: AudioNode): TakeMix {
  const sum = ctx.createGain();
  const play = ctx.createGain();
  const tap = tapBacking(ctx);
  play.connect(sum);
  tap.out.connect(sum);
  sum.connect(dest);
  const metersOf = (node: AudioNode) => {
    const sides = ctx.createChannelSplitter(2);
    node.connect(sides);
    return [0, 1].map((ch) => meterOf(ctx, sides, ch));
  };
  return { tap, play, meters: metersOf(sum), own: metersOf(play) };
}

function meterOf(ctx: AudioContext, from: AudioNode, ch: number): AnalyserNode {
  const m = ctx.createAnalyser();
  m.fftSize = 2048;
  from.connect(m, ch);
  return m;
}

function openTake(ctx: AudioContext, from: AudioNode, withSong: boolean): Take {
  // 크롬·엣지는 webm, 사파리는 mp4.
  // 1.1 공유가 켜져 있으면 아이폰에서도 재생되는 AAC(mp4)를 먼저 시도
  const formats = SHARING_ENABLED ? ['audio/mp4;codecs=mp4a.40.2', 'audio/webm'] : ['audio/webm', 'audio/mp4'];
  const type = formats.find((m) => MediaRecorder.isTypeSupported(m));
  const dest = ctx.createMediaStreamDestination();
  const rec = new MediaRecorder(dest.stream, { audioBitsPerSecond: 128000, ...(type ? { mimeType: type } : {}) });
  const mix = withSong ? openMix(ctx, dest) : null;
  const to = mix?.play ?? dest;
  from.connect(to);
  const take: Take = { rec, from, to, chunks: [], on: false, lost: false, clipped: false, overload: false, mix, heardByMic: false, mixClipped: false };
  rec.ondataavailable = (e) => { if (e.data.size > 0) take.chunks.push(e.data); };
  return take;
}

export async function startLive(rig: RigSettings, files: RigFiles, monitor: boolean, h: LiveHandlers): Promise<{ live: RigLive; report: LoadReport }> {
  let ctxOpen: AudioContext | null = null;
  let closed = false;
  let stream: MediaStream | null = null;
  let offChange = () => {};
  const timers: ReturnType<typeof setInterval>[] = [];
  const close = () => {
    closed = true;
    timers.forEach(clearInterval);
    offChange();
    stream?.getTracks().forEach((tr) => tr.stop());
    ctxOpen?.close().catch(() => {});
  };
  try {
    const mic = await openMic().catch((e: unknown) => {
      throw e instanceof DOMException && e.name === 'NotAllowedError' ? new MicDenied() : e;
    });
    stream = mic.stream;
    let take: Take | null = null;
    // 인터페이스를 뽑음 → 녹음 중이면 표시해 두고, 다른 장치로 다시 켜 달라고 알림
    stream.getAudioTracks()[0]?.addEventListener('ended', () => {
      if (closed) return;
      if (take) take.lost = true;
      h.onStale?.();
    });
    const { ctx, src } = await openSource(stream);
    ctxOpen = ctx;
    await followOutput(ctx); // 설정에서 고른 출력 장치로
    await ctx.resume();
    // 오디오 인터페이스 2번 입력만 써도 소리가 나도록 두 채널을 하나로 합침
    const mono = ctx.createGain();
    mono.channelCount = 1;
    mono.channelCountMode = 'explicit';
    mono.channelInterpretation = 'speakers';
    const inGain = ctx.createGain();
    const amp = ctx.createGain(); // NAM을 지난 소리 (모델을 바꾸는 순간만 잠깐 0)
    const conv = ctx.createConvolver();
    conv.normalize = false; // 크기는 prepareIr에서 이미 맞춤
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const mix = ctx.createGain(); // 원래 소리 + IR 울림을 더한 곳
    const level = ctx.createGain();
    const mute = ctx.createGain(); // 엔진을 끼우는 순간만 잠깐 0
    const monitorOut = ctx.createGain();
    monitorOut.gain.value = 0;
    src.connect(mono).connect(inGain);
    inGain.connect(amp); // NAM·앞 이펙터를 쓰면 inGain → NAM → amp 로 바뀜
    amp.connect(dry).connect(mix);
    amp.connect(conv).connect(wet).connect(mix);
    mix.connect(level); // 뒤 이펙터를 쓰면 mix → 뒤 이펙터 → level 로 바뀜
    level.connect(mute).connect(monitorOut).connect(ctx.destination);

    let hasIr = false;
    let last = { rig, monitor };
    // 맥 내장 마이크 + 내장 스피커로 내 소리를 들으면 하울링 → 그동안은 듣기를 끔 (녹음은 그대로)
    const builtInMic = isBuiltInMic(mic.device.name);
    let out = await outputInfo();
    let nam: NamNode | null = null;
    let post: PostNode | null = null;
    const load = { nam: 0, post: 0 }; // 두 엔진이 얼마나 힘든지 (같은 일꾼 줄에서 돌아서 더해서 봄)
    const overload = () => load.nam + load.post >= OVERLOAD_CPU;
    const opening = { nam: false, post: false };
    const apply = (r: RigSettings, monitor: boolean) => {
      last = { rig: r, monitor };
      const now = ctx.currentTime;
      const g = r.irOn && hasIr ? mixGains(r.irMix) : { dry: 1, wet: 0 };
      // 바로 바꾸면 '툭' 소리가 나서 살짝 부드럽게
      inGain.gain.setTargetAtTime(dbToGain(r.inputGainDb), now, 0.02);
      dry.gain.setTargetAtTime(g.dry, now, 0.02);
      wet.gain.setTargetAtTime(g.wet, now, 0.02);
      level.gain.setTargetAtTime(dbToGain(r.levelDb), now, 0.02);
      monitorOut.gain.setTargetAtTime(monitor && !(builtInMic && out.builtInSpeaker) ? 1 : 0, now, 0.02);
      const fx = fxValues(r.fx);
      nam?.set(r.namOn, r.namMix, fx); // 부드럽게 바꾸기·한쪽만 있을 때 처리는 엔진이 함
      post?.set(fx);
      // 이펙터 엔진은 처음 켤 때만 끼움 (끈 뒤에도 그대로 둠: 거의 힘이 안 들고, 남은 울림이 끝까지 남)
      if (NAM_SUPPORTED && fxBefore(r.fx) && !nam && !opening.nam) {
        opening.nam = true;
        inLine(async () => { if (!nam) await withNam((n) => n.load(0, null, false)); }).finally(() => { opening.nam = false; });
      }
      if (NAM_SUPPORTED && fxAfter(r.fx) && !post && !opening.post) {
        opening.post = true;
        inLine(openPost).finally(() => { opening.post = false; });
      }
    };
    const setIr = (b: AudioBuffer | null) => {
      hasIr = !!b;
      if (b) conv.buffer = b;
      apply(last.rig, last.monitor);
    };
    // 엔진 끼우기·NAM 불러오기는 한 번에 하나씩 (빨리 여러 번 눌러도 순서대로, 마지막에 고른 것이 남게)
    let queue: Promise<unknown> = Promise.resolve();
    function inLine<T>(job: () => Promise<T>): Promise<T | undefined> {
      const p = queue.then(() => (closed ? undefined : job())).catch(() => undefined);
      queue = p;
      return p;
    }
    /** 엔진을 켜거나 모델을 읽는 동안 소리 일꾼이 잠깐 멈춰서 '툭' 소리가 남 → 소리를 줄였다가 다시 켬 */
    async function quietly<T>(job: () => Promise<T>): Promise<T> {
      for (const g of [amp, mute]) g.gain.setTargetAtTime(0, ctx.currentTime, 0.005);
      await new Promise((done) => setTimeout(done, 40));
      try {
        return await job();
      } finally {
        if (!closed) for (const g of [amp, mute]) g.gain.setTargetAtTime(1, ctx.currentTime + 0.02, 0.01);
      }
    }
    /** NAM·앞 이펙터 엔진으로 할 일. 아직 없으면 (다 내려받은 뒤에) 끼움 */
    async function withNam<T>(job: (n: NamNode) => Promise<T>): Promise<T> {
      const fresh = nam ? null : await createNamNode(ctx, { onCpu: (v) => { load.nam = v; } });
      return quietly(async () => {
        if (fresh) {
          fresh.set(last.rig.namOn, last.rig.namMix, fxValues(last.rig.fx));
          inGain.disconnect(amp);
          inGain.connect(fresh.node).connect(amp);
          nam = fresh;
        }
        load.nam = 0;
        return job(nam!);
      });
    }
    async function openPost() {
      if (post) return;
      const p = await createPostNode(ctx, { onCpu: (v) => { load.post = v; } });
      await quietly(async () => {
        if (!(await p.set(fxValues(last.rig.fx))) || closed) return; // 엔진이 안 켜지면 이펙터 없이 그대로
        mix.disconnect(level);
        mix.connect(p.node).connect(level);
        p.set(fxValues(last.rig.fx)); // 켜는 동안 바꾼 값
        post = p;
      });
    }
    const loadNam: RigLive['loadNam'] = async (slot, uri, lite) => {
      const r = await inLine(async (): Promise<NamLoad> => {
        if (!uri && !nam) return { ok: true };
        try {
          const bytes = uri ? await readBytes(uri) : null;
          return await withNam((n) => n.load(slot, bytes, lite));
        } catch (e) {
          return { ok: false, reason: 'notNam', detail: e instanceof Error ? e.message : String(e) };
        }
      });
      return closed || !r ? { ok: false, reason: 'stopped' } : r;
    };
    const report: LoadReport = {};
    if (files.ir) {
      const ir = await decodeIr(ctx, files.ir);
      report.irOk = ir.ok;
      if (ir.ok) setIr(ir.buffer);
    }
    if (files.namA) report.a = await loadNam(0, files.namA, rig.namA.lite);
    if (files.namB) report.b = await loadNam(1, files.namB, rig.namB.lite);
    apply(rig, monitor);
    await queue; // 켜 둔 이펙터까지 끼운 뒤에 시작 (바로 녹음해도 처음부터 걸리게)

    // 데시벨 미터: 게인 전 입력 크기(0.05초마다) + 출력이 최대치에 닿았는지 (소리는 건드리지 않고 재기만)
    const inMeter = ctx.createAnalyser();
    inMeter.fftSize = 2048;
    mono.connect(inMeter);
    // 왼쪽·오른쪽 따로 봄 (핑퐁 딜레이처럼 한쪽만 클 수 있음)
    const sides = ctx.createChannelSplitter(2);
    level.connect(sides);
    const outMeters = [0, 1].map((ch) => meterOf(ctx, sides, ch));
    const a = new Float32Array(inMeter.fftSize);
    const b = new Float32Array(2048);
    const track = stream.getAudioTracks()[0];
    const channels = track?.getSettings().channelCount ?? 1;
    // 브라우저는 장치 종류를 알려 주지 않아서 이름으로 짐작 (모르는 이름은 '그 밖의 장치')
    const label = cleanName(mic.device.name);
    const type = isInterface(mic.device.name) ? 'usb' : builtInMic || !label ? 'builtIn' : 'other';
    const tellRoute = () => h.onRoute?.({
      input: { type, name: label, channels }, output: { type: out.builtInSpeaker ? 'builtIn' : 'other', name: cleanName(out.name) },
    });
    tellRoute();
    // 이어폰을 꽂거나 빼면 듣기를 다시 정함
    offChange = onInputsChange(async () => {
      out = await outputInfo();
      if (closed) return;
      apply(last.rig, last.monitor);
      tellRoute();
      // 새로 고르거나 꽂은 입력 장치가 지금 것과 다르면 그 장치로 다시 켬
      const want = pickInput(await listInputs(), await chosenInput());
      if (!closed && want && want.id !== mic.device.id && want.name !== mic.device.name) h.onStale?.();
    });
    timers.push(setInterval(() => {
      inMeter.getFloatTimeDomainData(a);
      let peak = 0, sq = 0;
      for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > peak) peak = v; sq += a[i] * a[i]; }
      const tooLoud = (meters: AnalyserNode[]) => meters.some((m) => {
        m.getFloatTimeDomainData(b);
        return b.some((v) => Math.abs(v) >= CLIP_LEVEL);
      });
      const clip = tooLoud(outMeters);
      if (take?.on) {
        if (clip) take.clipped = true;
        // 연주만으로도 큰 소리는 노래 탓이 아니라서 안 셈
        if (take.mix && tooLoud(take.mix.meters) && !tooLoud(take.mix.own)) take.mixClipped = true;
        if (overload()) take.overload = true;
      }
      h.onMeter?.({ peak, rms: Math.sqrt(sq / a.length), clip, channel: 0, channels, overload: overload() });
    }, 50));

    const drop = () => {
      const tk = take;
      take = null;
      if (!tk) return;
      tk.rec.onstop = null;
      if (tk.rec.state !== 'inactive') tk.rec.stop();
      try { tk.from.disconnect(tk.to); } catch { /* 이미 끊김 */ }
      tk.mix?.play.disconnect();
      tk.mix?.tap.close();
    };
    // 연주는 '들리는 노래'에 맞춰 치는데, 노래가 스피커·이어폰까지 가는 시간 + 연주가 들어오는 시간만큼 늦게 도착함
    // → 노래를 그만큼 늦춰서 섞음
    const lineUp = ({ tap }: TakeMix) => {
      const micLag = (track?.getSettings() as { latency?: number } | undefined)?.latency ?? 0.01;
      tap.setLag((ctx.outputLatency || 0) + (ctx.baseLatency || 0) + micLag);
    };
    const live: RigLive = {
      input: label,
      set: apply,
      loadNam,
      loadIr: async (uri) => {
        if (!uri) { setIr(null); return true; }
        const ir = await decodeIr(ctx, uri);
        if (ir.ok && !closed) setIr(ir.buffer);
        return ir.ok;
      },
      loadAu: async () => ({ ok: false, reason: 'failed' }),
      showAuView: async () => ({ ok: false, reason: 'none' }),
      prepareRecording: async (dryTake) => {
        drop();
        // 내장 마이크 + 내장 스피커면 마이크가 노래를 이미 들음 → 또 넣으면 메아리처럼 두 번 들려서 안 섞음
        const heardByMic = builtInMic && out.builtInSpeaker;
        take = openTake(ctx, dryTake ? mono : level, TAP_SUPPORTED && backingSettings().on && !heardByMic);
        take.heardByMic = heardByMic;
      },
      startRecording: () => {
        if (!take) return;
        if (take.mix) lineUp(take.mix);
        take.on = true;
        take.rec.start();
      },
      finishRecording: async (keep) => {
        const tk = take;
        if (!keep || !tk || tk.rec.state === 'inactive') {
          drop();
          return { uri: null, clipped: false, interrupted: !!tk?.lost };
        }
        await new Promise<void>((done) => {
          tk.rec.onstop = () => done();
          tk.rec.stop();
        });
        drop();
        const uri = URL.createObjectURL(new Blob(tk.chunks, { type: tk.rec.mimeType || 'audio/webm' }));
        return { uri, clipped: tk.clipped, interrupted: tk.lost, overload: tk.overload, backing: tk.mix ? 'mixed' : tk.heardByMic ? 'mic' : undefined, mixClipped: tk.mixClipped };
      },
      pause: () => ctx.suspend(),
      resume: () => ctx.resume(),
      stop: async () => {
        drop();
        close();
      },
    };
    return { live, report };
  } catch (e) {
    close();
    throw e;
  }
}
