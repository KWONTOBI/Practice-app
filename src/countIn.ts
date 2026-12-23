// 녹음 메트로놈: 녹음 전 카운트인(예비 마디) + 녹음하는 동안에도 울리기(켜기/끄기).
// 박자표(2/4~7/4)·한 박 쪼개기(8분·3연음·16분·6연음)·소리·크기는 메트로놈 탭과 같은 계산(metronome.ts)을 씀.
// 화면·소리와 분리해서 테스트하기 쉽게 만듦.
import {
  clickTimes, renderLoop, SOUNDS, SUBDIVISIONS, synthClick, TIME_SIGNATURES, RENDER_RATE,
  type MetronomeSettings, type MetroSound, type Subdivision,
} from './metronome/metronome.ts';
export const BPM_MIN = 40;
export const BPM_MAX = 240;
/** 카운트인 길이 (마디). 예전 '4박/8박'은 4/4에서 1마디/2마디와 같음 */
export const COUNT_BARS = [1, 2] as const;
export type CountBars = (typeof COUNT_BARS)[number];
/** 녹음 메트로놈 소리 크기 (재생기 볼륨) */
export const CLICK_VOLUMES = [0.25, 0.5, 0.75, 1] as const;
export type CountInSettings = {
  bpm: number;
  bars: CountBars;
  beatsPerBar: number; // 4분의 N박자
  subdivision: Subdivision;
  sound: MetroSound;
  /** 녹음하는 동안에도 메트로놈 울리기 (이어폰을 끼면 녹음에 안 섞임) */
  click: boolean;
  volume: number; // 0~1
};
export const DEFAULT_COUNT_IN: CountInSettings = { bpm: 80, bars: 1, beatsPerBar: 4, subdivision: 1, sound: 'beep', click: true, volume: 0.75 };

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return DEFAULT_COUNT_IN.bpm;
  return Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(bpm)));
}

// 한 박 길이(밀리초). 60 BPM = 1초에 한 박
export const beatMs = (bpm: number) => 60000 / clampBpm(bpm);

/** 카운트인으로 세는 박 수 (마디 × 박자표) */
export const countInBeats = (s: Pick<CountInSettings, 'bars' | 'beatsPerBar'>) => s.bars * s.beatsPerBar;

// 각 박이 울릴 시각(시작부터 밀리초)과, 녹음이 시작될 시각
export function countInSchedule(s: Pick<CountInSettings, 'bpm' | 'bars' | 'beatsPerBar'>): { beats: number[]; recordAt: number } {
  const ms = beatMs(s.bpm);
  const n = countInBeats(s);
  return { beats: Array.from({ length: n }, (_, i) => i * ms), recordAt: n * ms };
}

// 마디의 첫 박은 높은 소리로 강조
export const isAccent = (beatIndex: number, beatsPerBar = 4) => beatIndex % beatsPerBar === 0;

/** 메트로놈 탭과 같은 계산으로 그리기 위한 설정 (첫 박 강조는 항상) */
export function toMetronome(s: CountInSettings): MetronomeSettings {
  return { bpm: clampBpm(s.bpm), beatsPerBar: s.beatsPerBar, subdivision: s.subdivision, sound: s.sound, accent: true, volume: 1 };
}

/**
 * 카운트인만 소리 파일 하나로 그리기 (박마다 따로 재생하면 아이폰에서 소리가 빠질 때가 있어서).
 * 길이는 녹음 시작 시각까지 딱 맞춤 → 녹음 중 메트로놈을 끈 경우 녹음에 똑딱 소리가 섞이지 않음.
 */
export function renderCountIn(s: CountInSettings, sr = RENDER_RATE) {
  const m = toMetronome(s);
  const { recordAt } = countInSchedule(s);
  const out = new Float32Array(Math.round((recordAt / 1000) * sr));
  const bar = (60 / m.bpm) * m.beatsPerBar;
  const cache = new Map<string, Float32Array>();
  for (let b = 0; b < s.bars; b++) {
    for (const c of clickTimes(m)) {
      let snd = cache.get(c.level);
      if (!snd) { snd = synthClick(m.sound, c.level, sr); cache.set(c.level, snd); }
      const start = Math.round((b * bar + c.time) * sr);
      for (let k = 0; k < snd.length && start + k < out.length; k++) out[start + k] += snd[k] * 0.9;
    }
  }
  return { samples: out, sampleRate: sr };
}

/**
 * 녹음하는 동안 계속 울릴 메트로놈 (끊김 없이 반복되는 소리 파일). 카운트인은 이 파일의 처음 몇 마디가 그대로 됨
 * → 카운트인과 녹음 중 박자가 한 줄로 이어짐.
 */
export const renderClickLoop = (s: CountInSettings, sr = RENDER_RATE) => renderLoop(toMetronome(s), sr);

export function parseCountIn(raw: string | null): CountInSettings {
  try {
    const v = raw ? JSON.parse(raw) : null;
    if (!v || typeof v !== 'object') return DEFAULT_COUNT_IN;
    const d = DEFAULT_COUNT_IN;
    const beatsPerBar = TIME_SIGNATURES.includes(v.beatsPerBar) ? v.beatsPerBar : d.beatsPerBar;
    // 예전 저장값 { beats: 4 | 8 } → 4/4의 1마디 / 2마디
    const bars: CountBars = v.bars === 2 || (v.bars === undefined && v.beats === 8) ? 2 : 1;
    return {
      bpm: clampBpm(typeof v.bpm === 'number' ? v.bpm : d.bpm),
      bars,
      beatsPerBar,
      subdivision: SUBDIVISIONS.some((x) => x.id === v.subdivision) ? v.subdivision : d.subdivision,
      sound: SOUNDS.some((x) => x.id === v.sound) ? v.sound : d.sound,
      click: typeof v.click === 'boolean' ? v.click : d.click,
      volume: (CLICK_VOLUMES as readonly number[]).includes(v.volume) ? v.volume : d.volume,
    };
  } catch {
    return DEFAULT_COUNT_IN;
  }
}
