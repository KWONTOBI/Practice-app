// 🎸 웹·윈도우 Rig: 입력 → 입력 게인 → NAM A·B → (원래 소리 + IR 울림) → 음량 → 녹음 / 이어폰. 데시벨 미터.
// NAM은 휴대폰과 같은 C++ 엔진을 wasm으로 (namEngine.ts), 나머지는 브라우저 기능으로. 휴대폰·태블릿은 live.ts
// 소리를 누르거나 깎는 장치(리미터·EQ)는 없음. 너무 크면 화면에 '음량을 낮춰 주세요'만 알려 줌.
// IR 파일은 보관함(브라우저 안 저장소)에 있고, 쓸 때마다 그 오디오 장치의 샘플레이트로 풀어 씀.
import type { AuInfo, AuLoad, AuView, AwayInfo, Meter, NamLoad, Route } from '../../modules/practice-tone/src';
import { dbToGain, CLIP_LEVEL, mixGains, prepareIr, type IrError } from './tone';
import { MicDenied, OVERLOAD_CPU, type RigSettings } from './rig';
import { checkNam, createNamNode, namAvailable, type NamNode } from './namEngine';
import { SHARING_ENABLED } from '../features';
import { cleanName, isBuiltInMic, isInterface, pickInput } from '../audio/inputChoice';
import { chosenInput, listInputs, openMic, onInputsChange } from '../audio/webInput';
import { followOutput, outputInfo } from '../audio/webOutput';

export const TONE_SUPPORTED = true;
/** 오래된 브라우저에서는 NAM만 못 씀 (IR·미터는 됨) */
export const NAM_SUPPORTED = namAvailable();
/** 외부 이펙트(AUv3)는 아이폰·아이패드만 */
export const AU_SUPPORTED = false;
export type { AuInfo, AuLoad, AuView, AwayInfo, Meter, NamLoad, Route };

export type IrCheck = { ok: true; ms: number; channels: number } | { ok: false; reason: IrError | 'notAudio' };
export type NamCheck = { ok: true; slimmable: boolean } | { ok: false; reason: 'notNam' | 'channels'; detail?: string };
export type RigFiles = { namA?: string; namB?: string; ir?: string };
export type LoadReport = { a?: NamLoad; b?: NamLoad; irOk?: boolean; au?: AuLoad };
/** onStale: 입력 장치가 빠지거나 더 맞는 장치가 생겨서 다시 켜야 함 */
export type LiveHandlers = { onMeter?: (m: Meter) => void; onRoute?: (r: Route) => void; onStale?: () => void };
/** 녹음 하나의 결과. clipped: 소리가 찢어질 만큼 컸던 적이 있는지, overload: NAM 계산이 벅차서 끊겼을 수 있음, interrupted: 녹음 중에 장치가 빠짐 */
export type ToneTake = { uri: string | null; clipped: boolean; interrupted: boolean; overload?: boolean };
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
type Take = { rec: MediaRecorder; dest: MediaStreamAudioDestinationNode; from: AudioNode; chunks: Blob[]; on: boolean; lost: boolean; clipped: boolean; overload: boolean };

function openTake(ctx: AudioContext, from: AudioNode): Take {
  // 크롬·엣지는 webm, 사파리는 mp4.
  // 1.1 공유가 켜져 있으면 아이폰에서도 재생되는 AAC(mp4)를 먼저 시도
  const formats = SHARING_ENABLED ? ['audio/mp4;codecs=mp4a.40.2', 'audio/webm'] : ['audio/webm', 'audio/mp4'];
  const type = formats.find((m) => MediaRecorder.isTypeSupported(m));
  const dest = ctx.createMediaStreamDestination();
  const rec = new MediaRecorder(dest.stream, { audioBitsPerSecond: 128000, ...(type ? { mimeType: type } : {}) });
  from.connect(dest);
  const take: Take = { rec, dest, from, chunks: [], on: false, lost: false, clipped: false, overload: false };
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
    const level = ctx.createGain();
    const monitorOut = ctx.createGain();
    monitorOut.gain.value = 0;
    src.connect(mono).connect(inGain);
    inGain.connect(amp); // NAM이 있으면 inGain → NAM → amp 로 바뀜
    amp.connect(dry).connect(level);
    amp.connect(conv).connect(wet).connect(level);
    level.connect(monitorOut).connect(ctx.destination);

    let hasIr = false;
    let last = { rig, monitor };
    // 맥 내장 마이크 + 내장 스피커로 내 소리를 들으면 하울링 → 그동안은 듣기를 끔 (녹음은 그대로)
    const builtInMic = isBuiltInMic(mic.device.name);
    let out = await outputInfo();
    let nam: NamNode | null = null;
    let cpu = 0;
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
      nam?.set(r.namOn, r.namMix); // 부드럽게 바꾸기·한쪽만 있을 때 처리는 엔진이 함
    };
    const setIr = (b: AudioBuffer | null) => {
      hasIr = !!b;
      if (b) conv.buffer = b;
      apply(last.rig, last.monitor);
    };
    // NAM 불러오기는 한 번에 하나씩 (빨리 여러 번 눌러도 순서대로, 마지막에 고른 것이 남게)
    let queue: Promise<unknown> = Promise.resolve();
    const loadNam: RigLive['loadNam'] = (slot, uri, lite) => {
      const job = queue.then(async (): Promise<NamLoad> => {
        if (closed) return { ok: false, reason: 'stopped' };
        try {
          if (!uri && !nam) return { ok: true };
          const bytes = uri ? await readBytes(uri) : null;
          const fresh = nam ? null : await createNamNode(ctx, { onCpu: (v) => { cpu = v; } });
          // 불러오는 동안 소리 일꾼이 잠깐 멈춰서 '툭' 소리가 남 → 소리를 줄였다가 다시 켬
          amp.gain.setTargetAtTime(0, ctx.currentTime, 0.005);
          await new Promise((done) => setTimeout(done, 40));
          if (fresh) {
            nam = fresh;
            nam.set(last.rig.namOn, last.rig.namMix);
            inGain.disconnect(amp);
            inGain.connect(nam.node).connect(amp);
          }
          cpu = 0;
          return await nam!.load(slot, bytes, lite);
        } catch (e) {
          return closed ? { ok: false, reason: 'stopped' } : { ok: false, reason: 'notNam', detail: e instanceof Error ? e.message : String(e) };
        } finally {
          if (!closed) amp.gain.setTargetAtTime(1, ctx.currentTime + 0.02, 0.01);
        }
      });
      queue = job;
      return job;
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
      outMeter.getFloatTimeDomainData(b);
      let peak = 0, sq = 0, clip = false;
      for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > peak) peak = v; sq += a[i] * a[i]; }
      for (let i = 0; i < b.length; i++) if (Math.abs(b[i]) >= CLIP_LEVEL) { clip = true; break; }
      if (take?.on) {
        if (clip) take.clipped = true;
        if (cpu >= OVERLOAD_CPU) take.overload = true;
      }
      h.onMeter?.({ peak, rms: Math.sqrt(sq / a.length), clip, channel: 0, channels, overload: cpu >= OVERLOAD_CPU });
    }, 50));

    const drop = () => {
      const tk = take;
      take = null;
      if (!tk) return;
      tk.rec.onstop = null;
      if (tk.rec.state !== 'inactive') tk.rec.stop();
      try { tk.from.disconnect(tk.dest); } catch { /* 이미 끊김 */ }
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
        take = openTake(ctx, dryTake ? mono : level);
      },
      startRecording: () => {
        if (!take) return;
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
        return { uri, clipped: tk.clipped, interrupted: tk.lost, overload: tk.overload };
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
