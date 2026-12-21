// 🎛 톤: 녹음에 앰프 캐비닛·공간 울림(IR 파일)을 입히는 계산 (화면·소리 장치와 상관없는 순수 계산)
// - IR 파일 다듬기: 앞뒤 조용한 부분 자르기, 소리 크기 맞추기, 잘못된 파일 거르기
// - 섞는 양(원래 소리 ↔ 톤 입힌 소리), 음량(dB)
// - 설정 저장값 읽기
// 테스트: node src/tone.test.ts

export const TONE_KEY = 'practice-app/tone/v1';

/** IR 파일 최대 길이(초). 캐비닛 IR은 보통 0.02~0.5초, 공간 울림도 10초면 충분 */
export const MAX_IR_SECONDS = 10;
/** 섞는 양 고르기 (1 = 톤 입힌 소리만) */
export const MIX_STEPS = [0.25, 0.5, 0.75, 1] as const;
/** 음량 고르기 (dB) */
export const LEVEL_STEPS = [-6, -3, 0, 3, 6] as const;

export type ToneSettings = {
  /** 녹음에 톤 입히기 */
  on: boolean;
  /** 고른 IR 파일 이름 (파일 자체는 기기 안 저장소에 따로) */
  irName: string | null;
  mix: number;
  levelDb: number;
  /** 녹음하는 동안 이어폰으로 내 소리 듣기 */
  monitor: boolean;
};

export const DEFAULT_TONE: ToneSettings = { on: false, irName: null, mix: 1, levelDb: 0, monitor: false };

export function parseTone(raw: string | null): ToneSettings {
  if (!raw) return DEFAULT_TONE;
  try {
    const d = JSON.parse(raw) as Record<string, unknown>;
    if (typeof d !== 'object' || d === null) return DEFAULT_TONE;
    const irName = typeof d.irName === 'string' && d.irName.length > 0 ? d.irName.slice(0, 200) : null;
    return {
      on: d.on === true && irName !== null, // 파일 없이 켜져 있을 수는 없음
      irName,
      mix: (MIX_STEPS as readonly number[]).includes(d.mix as number) ? (d.mix as number) : DEFAULT_TONE.mix,
      levelDb: (LEVEL_STEPS as readonly number[]).includes(d.levelDb as number) ? (d.levelDb as number) : DEFAULT_TONE.levelDb,
      monitor: d.monitor === true,
    };
  } catch {
    return DEFAULT_TONE;
  }
}

export const dbToGain = (db: number) => Math.pow(10, db / 20);

/** 섞는 양 → 원래 소리·톤 소리 크기. 가운데서 소리가 작아지지 않게(동일 파워) cos/sin 사용 */
export function mixGains(mix: number): { dry: number; wet: number } {
  const m = Math.min(1, Math.max(0, mix));
  const dry = Math.cos((m * Math.PI) / 2);
  const wet = Math.sin((m * Math.PI) / 2);
  return { dry: Math.abs(dry) < 1e-9 ? 0 : dry, wet };
}

export type IrError = 'empty' | 'tooLong' | 'silent';
export type PreparedIr =
  | { ok: true; channels: Float32Array[]; ms: number }
  | { ok: false; reason: IrError };

const LEAD_DB = -40; // 이보다 작은 앞부분은 자름 (녹음이 늦게 들리지 않게)
const TAIL_DB = -70; // 이보다 작은 뒷부분은 자름 (계산량 줄이기)
const LEAD_KEEP = 8; // 시작 직전 몇 샘플은 남겨 둠

const BAND_LOW = 100;
const BAND_HIGH = 4000;
const BAND_POINTS = 24;

/** IR이 100Hz~4kHz 소리를 평균 몇 배로 키우는지 (여러 채널이면 큰 쪽). 1 = 크기 그대로 */
export function bandGain(channels: readonly Float32Array[], sampleRate: number): number {
  let best = 0;
  for (const h of channels) {
    let sum = 0;
    for (let k = 0; k < BAND_POINTS; k++) {
      const f = BAND_LOW * Math.pow(BAND_HIGH / BAND_LOW, k / (BAND_POINTS - 1));
      if (f >= sampleRate / 2) continue;
      // e^{-jwn}를 곱셈으로 돌려 가며 계산 (cos·sin을 매번 부르지 않아 긴 IR도 빠름)
      const w = (2 * Math.PI * f) / sampleRate;
      const cw = Math.cos(w), sw = Math.sin(w);
      let re = 0, im = 0, pr = 1, pi = 0;
      for (let i = 0; i < h.length; i++) {
        re += h[i] * pr; im -= h[i] * pi;
        const nr = pr * cw - pi * sw; pi = pr * sw + pi * cw; pr = nr;
      }
      sum += re * re + im * im;
    }
    best = Math.max(best, Math.sqrt(sum / BAND_POINTS));
  }
  return best;
}

/**
 * IR 파일 다듬기. channels: 채널별 소리 (최대 2개만 씀), sampleRate: 초당 샘플 수.
 * 결과는 '악기 소리 크기가 대체로 그대로'가 되게 맞춰서, 파일마다 소리 크기가 들쭉날쭉하지 않음.
 */
export function prepareIr(channels: readonly Float32Array[], sampleRate: number): PreparedIr {
  const chs = channels.slice(0, 2);
  const len = chs.reduce((m, c) => Math.max(m, c.length), 0);
  if (chs.length === 0 || len === 0 || !(sampleRate > 0)) return { ok: false, reason: 'empty' };
  if (len > MAX_IR_SECONDS * sampleRate) return { ok: false, reason: 'tooLong' };

  let peak = 0;
  for (const c of chs) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > peak) peak = a; }
  if (!(peak > 1e-4)) return { ok: false, reason: 'silent' };

  const lead = peak * Math.pow(10, LEAD_DB / 20);
  const tail = peak * Math.pow(10, TAIL_DB / 20);
  let start = len;
  let end = 0;
  for (const c of chs) {
    for (let i = 0; i < c.length; i++) if (Math.abs(c[i]) >= lead) { start = Math.min(start, i); break; }
    for (let i = c.length - 1; i >= 0; i--) if (Math.abs(c[i]) >= tail) { end = Math.max(end, i + 1); break; }
  }
  start = Math.max(0, start - LEAD_KEEP);
  const n = Math.max(1, end - start);

  const out = chs.map((c) => {
    const o = new Float32Array(n);
    for (let i = 0; i < n; i++) o[i] = c[start + i] ?? 0; // -70dB 아래에서 자르므로 끝에서 '틱' 소리가 안 남
    return o;
  });

  // 악기 소리가 주로 있는 100Hz~4kHz에서 평균 크기가 1이 되게 맞춤 (IR이 없을 때와 비슷한 크기로 녹음됨)
  const band = bandGain(out, sampleRate);
  let scale: number;
  if (band > 1e-6) {
    scale = 1 / band;
  } else {
    let energy = 0; // 그 대역에 소리가 거의 없는 특이한 IR: 전체 에너지로 맞춤
    for (const o of out) { let e = 0; for (let i = 0; i < n; i++) e += o[i] * o[i]; energy = Math.max(energy, e); }
    scale = 1 / Math.sqrt(energy);
  }
  for (const o of out) for (let i = 0; i < n; i++) o[i] *= scale;

  return { ok: true, channels: out, ms: Math.round((n / sampleRate) * 1000) };
}
