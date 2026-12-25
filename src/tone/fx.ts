// 🎛 Rig 기본 이펙터 설정 (화면·소리 장치와 상관없는 순수 계산)
// 소리 순서: 게이트 → 컴프레서 → 오토와우 → NAM → IR → 코러스 → 딜레이 → 리버브
// 소리 계산은 C++(modules/practice-tone/ios/cpp/FxDsp.cpp)이고 아이폰·안드로이드·웹이 같이 씀
// 테스트: node src/tone.test.ts

export const DELAY_TYPES = ['pingpong', 'tape'] as const;
export const REVERB_TYPES = ['spring', 'hall', 'plate'] as const;
export type DelayType = (typeof DELAY_TYPES)[number];
export type ReverbType = (typeof REVERB_TYPES)[number];

/** 노브는 모두 0~1 (딜레이 시간만 밀리초) */
export type FxSettings = {
  gate: { on: boolean; amount: number };
  comp: { on: boolean; sustain: number; level: number };
  wah: { on: boolean; sens: number; peak: number };
  chorus: { on: boolean; rate: number; depth: number; mix: number };
  delay: { on: boolean; type: DelayType; ms: number; repeat: number; mix: number };
  reverb: { on: boolean; type: ReverbType; size: number; mix: number };
};
export type FxName = keyof FxSettings;

/** 처음엔 다 꺼 둠. 켜기만 해도 듣기 좋은 자리로 */
export const DEFAULT_FX: FxSettings = {
  gate: { on: false, amount: 0.4 },
  comp: { on: false, sustain: 0.4, level: 0.5 },
  wah: { on: false, sens: 0.5, peak: 0.5 },
  chorus: { on: false, rate: 0.4, depth: 0.5, mix: 0.7 },
  delay: { on: false, type: 'tape', ms: 380, repeat: 0.35, mix: 0.35 },
  reverb: { on: false, type: 'spring', size: 0.4, mix: 0.3 },
};

export const DELAY_MIN_MS = 60;
export const DELAY_MAX_MS = 1000;
/** 엔진(C++ FxParam)이 받는 값 개수. 다르면 옛날 빌드 → 이펙터 칸을 숨김 */
export const FX_COUNT = 19;

const knob = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(1, Math.max(0, v)) * 100) / 100 : d);
export const cleanDelayMs = (v: unknown, d = DEFAULT_FX.delay.ms) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(DELAY_MAX_MS, Math.max(DELAY_MIN_MS, v))) : d;

/** 저장해 둔 값 읽기. 없거나 이상한 값은 기본값으로 */
export function parseFx(v: unknown): FxSettings {
  const all = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  const at = (name: FxName) => (typeof all[name] === 'object' && all[name] !== null ? all[name] : {}) as Record<string, unknown>;
  const d = DEFAULT_FX;
  const [gate, comp, wah, chorus, delay, reverb] = [at('gate'), at('comp'), at('wah'), at('chorus'), at('delay'), at('reverb')];
  return {
    gate: { on: gate.on === true, amount: knob(gate.amount, d.gate.amount) },
    comp: { on: comp.on === true, sustain: knob(comp.sustain, d.comp.sustain), level: knob(comp.level, d.comp.level) },
    wah: { on: wah.on === true, sens: knob(wah.sens, d.wah.sens), peak: knob(wah.peak, d.wah.peak) },
    chorus: { on: chorus.on === true, rate: knob(chorus.rate, d.chorus.rate), depth: knob(chorus.depth, d.chorus.depth), mix: knob(chorus.mix, d.chorus.mix) },
    delay: {
      on: delay.on === true,
      type: DELAY_TYPES.find((x) => x === delay.type) ?? d.delay.type,
      ms: cleanDelayMs(delay.ms),
      repeat: knob(delay.repeat, d.delay.repeat),
      mix: knob(delay.mix, d.delay.mix),
    },
    reverb: {
      on: reverb.on === true,
      type: REVERB_TYPES.find((x) => x === reverb.type) ?? d.reverb.type,
      size: knob(reverb.size, d.reverb.size),
      mix: knob(reverb.mix, d.reverb.mix),
    },
  };
}

/** 엔진에 넘길 숫자들. 순서는 C++의 FxParam과 꼭 같아야 함 (modules/practice-tone/test/web_test.mjs가 확인) */
export function fxValues(f: FxSettings): number[] {
  const on = (b: boolean) => (b ? 1 : 0);
  return [
    on(f.gate.on), f.gate.amount,
    on(f.comp.on), f.comp.sustain, f.comp.level,
    on(f.wah.on), f.wah.sens, f.wah.peak,
    on(f.chorus.on), f.chorus.rate, f.chorus.depth, f.chorus.mix,
    f.delay.on ? DELAY_TYPES.indexOf(f.delay.type) + 1 : 0, f.delay.ms, f.delay.repeat, f.delay.mix,
    f.reverb.on ? REVERB_TYPES.indexOf(f.reverb.type) + 1 : 0, f.reverb.size, f.reverb.mix,
  ];
}

/** NAM 앞에서 일하는 이펙터가 켜져 있는지 (웹은 앞·뒤 엔진이 따로라 필요한 것만 띄움) */
export const fxBefore = (f: FxSettings) => f.gate.on || f.comp.on || f.wah.on;
/** IR 뒤에서 일하는 이펙터가 켜져 있는지 */
export const fxAfter = (f: FxSettings) => f.chorus.on || f.delay.on || f.reverb.on;

/** 딜레이 시간 ↔ 노브 자리 (짧은 쪽을 더 섬세하게) */
export const delayKnob = (ms: number) => Math.log(cleanDelayMs(ms) / DELAY_MIN_MS) / Math.log(DELAY_MAX_MS / DELAY_MIN_MS);
export const delayMsAt = (k: number) => cleanDelayMs(DELAY_MIN_MS * (DELAY_MAX_MS / DELAY_MIN_MS) ** Math.min(1, Math.max(0, k)));
/** 노래 빠르기에 맞춘 딜레이: 한 박 길이. 너무 길면(느린 곡) 반 박 */
export const delayMsOf = (bpm: number) => {
  let ms = 60000 / bpm;
  while (ms > DELAY_MAX_MS) ms /= 2;
  return cleanDelayMs(ms);
};
