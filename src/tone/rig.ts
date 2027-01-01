// 🎸 Rig 설정: 입력 게인 → 🎛 앞 이펙터 → NAM A·B(섞기) → IR → 🎛 뒤 이펙터 → 음량, 입력 채널, 내 소리 듣기 (화면·소리 장치와 상관없는 순수 계산)
// NAM·IR 파일은 보관함(src/library)의 id로 기억 → 앱을 껐다 켜도 그대로
// 테스트: node src/tone.test.ts
import { DEFAULT_FX, fxValues, parseFx, type FxSettings } from './fx.ts';
import { LEVEL_STEPS, MIX_STEPS } from './tone.ts';

export const RIG_KEY = 'practice-app/rig/v1';

/** A↔B 섞는 비율 (0 = A만, 1 = B만) */
export const NAM_MIX_STEPS = [0, 0.25, 0.5, 0.75, 1] as const;
/** 입력 게인 (dB). 기타를 인터페이스에 바로 꽂으면 보통 0, 소리가 작으면 올림 */
export const INPUT_STEPS = [-12, -6, 0, 6, 12, 18] as const;
/** 입력 채널: -2 = 자동, -1 = 모든 채널 평균, 0 이상 = 그 채널 (0 = 1번) */
export const CHANNEL_AUTO = -2;
export const CHANNEL_MIX = -1;
export const MAX_CHANNEL = 7;

/** 자동·모두 섞기가 듣는 채널들 (0 = 1번). 엔진이 알려 주면 그대로, 아니면 엔진과 같은 규칙 (3개 이상이면 1·2번만) */
export const heardChannels = (channels: number, auto?: number[]): number[] =>
  auto?.length ? auto : Array.from({ length: channels > 2 ? 2 : Math.max(1, channels) }, (_, i) => i);
/** 채널 단추에 쓸 글자: '3 · MON L'. 장치 이름이나 'Input 3'처럼 번호뿐이면 '3' */
export function channelLabel(i: number, name?: string, device = ''): string {
  const own = (name ?? '').replace(device, '').replace(/^[\s\-_:.#]*(input|channel|ch|in|입력|채널)?[\s\-_:.#]*\d+\s*$/i, '').trim();
  return /\p{L}/u.test(own) ? `${i + 1} · ${own.slice(0, 20)}` : `${i + 1}`;
}

export type NamSlot = { id: string | null; lite: boolean };
/** 🔌 외부 이펙트(AUv3). id = 종류-세부-만든 곳, name = 보여 줄 이름, post = 맨 뒤(true) / NAM 앞(false) */
export type AuSlot = { id: string | null; name: string; on: boolean; post: boolean };
export const DEFAULT_AU: AuSlot = { id: null, name: '', on: true, post: true };
const AU_ID = /^[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{8}$/;

/** 톤브릿지는 AUv3로 부르면 페달 하나짜리 화면만 나옴 (아티스트 톤·프리셋은 톤브릿지 앱 안에서만) → 목록에서 뺌 */
export const usableAu = (a: { name: string; maker?: string }) =>
  !`${a.name}${a.maker ?? ''}`.toLowerCase().replace(/[^a-z]/g, '').includes('tonebridge');

/** 다른 앱을 보고 온 동안 이만큼(초) 넘게 비었으면 소리가 끊겼다고 알려 줌 */
export const AWAY_CUT_SEC = 3;
export const awayCut = (a: { away: number; heard: number } | null): boolean => !!a && a.away - a.heard > AWAY_CUT_SEC;

export type RigSettings = {
  /** 소리 켜기: 창을 닫아도·다른 탭에서도 계속 남. 앱을 다시 켜면 저절로 켜짐 */
  live: boolean;
  /** 녹음할 때 Rig 소리로 녹음 (끄면 효과를 거치지 않은 소리로) */
  on: boolean;
  namA: NamSlot;
  namB: NamSlot;
  namOn: boolean;
  namMix: number;
  irId: string | null;
  irOn: boolean;
  irMix: number;
  inputGainDb: number;
  levelDb: number;
  /** 소리를 꺼 두고 녹음할 때, 녹음하는 동안만 내 소리 듣기 */
  monitor: boolean;
  channel: number;
  au: AuSlot;
  /** 🎛 기본 이펙터 */
  fx: FxSettings;
  /** 🎚 지금 고른 내 톤 (tones.ts). null = 고르지 않음 */
  toneId: string | null;
};

export const DEFAULT_RIG: RigSettings = {
  live: false,
  on: false,
  namA: { id: null, lite: false },
  namB: { id: null, lite: false },
  namOn: true,
  namMix: 0,
  irId: null,
  irOn: true,
  irMix: 1,
  inputGainDb: 0,
  levelDb: 0,
  monitor: false,
  channel: CHANNEL_AUTO,
  au: DEFAULT_AU,
  fx: DEFAULT_FX,
  toneId: null,
};

const pick = <T extends number>(steps: readonly T[], v: unknown, d: T): T => ((steps as readonly unknown[]).includes(v) ? (v as T) : d);
const id = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 100 ? v : null);
function slot(v: unknown): NamSlot {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return { id: id(o.id), lite: o.lite === true };
}
function auSlot(v: unknown): AuSlot {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  const name = typeof o.name === 'string' ? o.name : '';
  const auId = typeof o.id === 'string' && AU_ID.test(o.id) && usableAu({ name }) ? o.id : null;
  return {
    id: auId,
    name: auId ? name.slice(0, 100) : '',
    on: o.on !== false,
    post: o.post !== false,
  };
}

export function parseRig(raw: string | null): RigSettings {
  if (!raw) return DEFAULT_RIG;
  try {
    const d = JSON.parse(raw) as Record<string, unknown>;
    if (typeof d !== 'object' || d === null) return DEFAULT_RIG;
    const ch = d.channel;
    const rig = {
      on: d.on === true,
      namA: slot(d.namA),
      namB: slot(d.namB),
      namOn: d.namOn !== false,
      namMix: pick(NAM_MIX_STEPS, d.namMix, 0),
      irId: id(d.irId),
      irOn: d.irOn !== false,
      irMix: pick(MIX_STEPS, d.irMix, 1),
      inputGainDb: pick(INPUT_STEPS, d.inputGainDb, 0),
      levelDb: pick(LEVEL_STEPS, d.levelDb, 0),
      monitor: d.monitor === true,
      channel: typeof ch === 'number' && Number.isInteger(ch) && ch >= CHANNEL_AUTO && ch <= MAX_CHANNEL ? ch : CHANNEL_AUTO,
      au: auSlot(d.au),
      fx: parseFx(d.fx),
      toneId: id(d.toneId),
    };
    // 옛 버전에는 이 값이 없음 → Rig로 녹음하면서 앰프·캐비닛·이펙트를 골라 둔 사람은 켜 둠
    const picked = !!(rig.namA.id || rig.namB.id || rig.irId || rig.au.id);
    return { live: typeof d.live === 'boolean' ? d.live : rig.on && picked, ...rig };
  } catch {
    return DEFAULT_RIG;
  }
}

/** 보관함에서 지운 파일은 Rig에서도 빼기 */
export function dropMissing(rig: RigSettings, has: (id: string) => boolean): RigSettings {
  const fix = (s: NamSlot): NamSlot => (s.id && !has(s.id) ? { ...s, id: null } : s);
  const namA = fix(rig.namA), namB = fix(rig.namB);
  const irId = rig.irId && !has(rig.irId) ? null : rig.irId;
  if (namA === rig.namA && namB === rig.namB && irId === rig.irId) return rig;
  return { ...rig, namA, namB, irId };
}

/** A·B 중 하나만 있으면 그쪽만 씀 (엔진도 같은 규칙) */
export function effectiveMix(rig: RigSettings): number {
  const a = !!rig.namA.id, b = !!rig.namB.id;
  if (a && b) return rig.namMix;
  return b ? 1 : 0;
}

/** 마이크 권한이 없어서 못 켬 (다른 까닭으로 못 켠 것과 안내가 다름) */
export class MicDenied extends Error {}

/** 엔진에 넘길 값. monitor는 상황(들어보기 / 녹음)에 따라 따로 */
export function rigParams(rig: RigSettings, monitor: boolean) {
  return {
    inputGainDb: rig.inputGainDb,
    namOn: rig.namOn,
    namMix: rig.namMix,
    irOn: rig.irOn,
    irMix: rig.irMix,
    levelDb: rig.levelDb,
    monitor,
    channel: rig.channel,
    auOn: rig.au.on && !!rig.au.id,
    auPost: rig.au.post,
    fx: fxValues(rig.fx),
  };
}

/** 🔌 이펙트에 소리는 들어가는데(-40dB 넘게) 나오는 소리가 없는 시간이 이만큼(미터 60번 = 3초) 쌓이면 알려 줌 */
export const AU_SILENT_TICKS = 60;
export function createSilentCheck() {
  let ticks = 0;
  return {
    /** 미터 값 하나 넣기 → 이펙트가 소리를 안 내고 있는지 */
    push(m: { auIn?: number; auOut?: number }): boolean {
      if ((m.auOut ?? 0) > 0.0003) ticks = 0;
      else if ((m.auIn ?? 0) > 0.01) ticks++;
      return ticks >= AU_SILENT_TICKS;
    },
    reset() { ticks = 0; },
  };
}

/** 🎚 자동이 듣는 채널은 내내 조용하고 다른 번호에서만 소리가 나는 시간이 이만큼(미터 40번 = 2초) 쌓이면 알려 줌 */
export const ELSEWHERE_TICKS = 40;
export function createElsewhereCheck() {
  let ticks = 0;
  let heard = false; // 듣는 채널에 연주가 들어온 적이 있으면 제대로 꽂은 것 → 다시 알리지 않음
  return {
    /** 미터 값 하나 넣기 → 소리가 나는 채널(0 = 1번). 없으면 null */
    push(m: { peak: number; other?: number }): number | null {
      if (m.peak > 0.003) heard = true;
      const at = m.other ?? -1;
      if (heard || at > MAX_CHANNEL) ticks = 0; // 고를 수 없는 번호는 알려 줘도 소용없음
      else if (at >= 0) ticks++;
      return ticks >= ELSEWHERE_TICKS && at >= 0 ? at : null;
    },
    reset() { ticks = 0; heard = false; },
  };
}

/** 내장 마이크로 받아 내장 스피커로 내보내는 중인지 (삐- 하울링이 나서 엔진이 소리를 막아 둠) */
export function speakerLoop(r: { input: { type: string }; output: { type: string } } | null): boolean {
  return !!r && r.input.type === 'builtIn' && (r.output.type === 'builtIn' || r.output.type === 'receiver');
}

/** 🔌 USB 직접 연결(안드로이드)을 쓸지 물어볼 때인지: 인터페이스가 꽂혀 있고, 아직 답한 적이 없고, 이미 쓰는 중이 아닐 때. 답을 모르는 예전 빌드면 안 물음 */
export function shouldAskUsb(u: { on: boolean; present: boolean; answered?: boolean } | null): boolean {
  return !!u && u.present && !u.on && u.answered === false;
}

/** 다른 앱을 보는 동안 이만큼 조용하면 쉼 (켜 둔 걸 잊어도 밤새 마이크·배터리를 쓰지 않게) */
export const AWAY_QUIET_MS = 30 * 60_000;
/** 이보다 작으면(-40dB) 연주하지 않는 것으로 봄 */
export const QUIET_PEAK = 0.01;

// ---------- 데시벨 미터
export const METER_FLOOR_DB = -60;
/** 0~1 크기 → dB (-60 아래는 -60) */
export function toDb(x: number): number {
  return x > 0 ? Math.max(METER_FLOOR_DB, 20 * Math.log10(x)) : METER_FLOOR_DB;
}
/** -60~0 dB → 0~1 막대 길이 */
export const meterBar = (db: number) => Math.min(1, Math.max(0, (db - METER_FLOOR_DB) / -METER_FLOOR_DB));

/** NAM 계산이 소리 길이의 이만큼(80%)을 넘으면 끊길 수 있음 → Lite를 권함 */
export const OVERLOAD_CPU = 0.8;
/** 피크가 이만큼(dBFS) 넘으면 '너무 큼' (0 = 디지털 최대) */
export const HOT_DB = -1;
/** 평균이 이만큼 안 되면 '작음' */
export const LOW_DB = -40;
/** 이보다 작으면 소리가 안 들어오는 것 (연주를 쉬는 중) */
export const SILENT_DB = -55;

export type MeterAdvice = 'hot' | 'low' | 'ok' | 'silent';

/**
 * 최근 1초쯤의 피크·평균(dB)으로 조언. hot = 멀리 / 게인 낮추기, low = 가까이 / 게인 올리기.
 * 피크가 너무 큰 것을 먼저 봄 (작은 평균 + 큰 피크 = 활 긋는 소리·숨소리 등이 가까움)
 */
export function meterAdvice(peakDb: number, rmsDb: number): MeterAdvice {
  if (peakDb >= HOT_DB) return 'hot';
  if (rmsDb < SILENT_DB) return 'silent';
  if (rmsDb < LOW_DB) return 'low';
  return 'ok';
}

/** 0.05초마다 들어오는 값을 모아 최근 n개(기본 1초)의 피크·평균으로 */
export function createMeterWindow(size = 20) {
  const peaks: number[] = [];
  const rmss: number[] = [];
  return {
    push(peak: number, rms: number) {
      peaks.push(peak);
      rmss.push(rms);
      if (peaks.length > size) { peaks.shift(); rmss.shift(); }
    },
    peakDb: () => toDb(peaks.reduce((m, x) => Math.max(m, x), 0)),
    rmsDb: () => toDb(rmss.length ? Math.sqrt(rmss.reduce((s, x) => s + x * x, 0) / rmss.length) : 0),
    reset() { peaks.length = 0; rmss.length = 0; },
  };
}
