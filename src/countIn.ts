// 녹음 전 메트로놈 카운트인(예비 박) 계산. 화면·소리와 분리해서 테스트하기 쉽게 만듦.
import { RENDER_RATE, synthClick } from './metronome/metronome.ts';
export const BPM_MIN = 40;
export const BPM_MAX = 240;
export const COUNT_BEATS = [4, 8] as const;
export type CountBeats = (typeof COUNT_BEATS)[number];
export type CountInSettings = { bpm: number; beats: CountBeats };
export const DEFAULT_COUNT_IN: CountInSettings = { bpm: 80, beats: 4 };

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return DEFAULT_COUNT_IN.bpm;
  return Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(bpm)));
}

// 한 박 길이(밀리초). 60 BPM = 1초에 한 박
export const beatMs = (bpm: number) => 60000 / clampBpm(bpm);

// 각 박이 울릴 시각(시작부터 밀리초)과, 녹음이 시작될 시각
export function countInSchedule(s: CountInSettings): { beats: number[]; recordAt: number } {
  const ms = beatMs(s.bpm);
  return { beats: Array.from({ length: s.beats }, (_, i) => i * ms), recordAt: s.beats * ms };
}

// 마디의 첫 박(1, 5번째 박)은 높은 소리로 강조
export const isAccent = (beatIndex: number) => beatIndex % 4 === 0;

/**
 * 카운트인 전체를 소리 파일 하나로 그리기 (박마다 따로 재생하면 아이폰에서 소리가 빠질 때가 있어서).
 * 길이는 녹음 시작 시각까지 딱 맞춤 → 녹음에 똑딱 소리가 섞이지 않음.
 */
export function renderCountIn(s: CountInSettings, sr = RENDER_RATE) {
  const { beats, recordAt } = countInSchedule(s);
  const out = new Float32Array(Math.round((recordAt / 1000) * sr));
  const accent = synthClick('beep', 'accent', sr);
  const normal = synthClick('beep', 'beat', sr);
  beats.forEach((ms, i) => {
    const snd = isAccent(i) ? accent : normal;
    const start = Math.round((ms / 1000) * sr);
    for (let k = 0; k < snd.length && start + k < out.length; k++) out[start + k] += snd[k] * 0.9;
  });
  return { samples: out, sampleRate: sr };
}

export function parseCountIn(raw: string | null): CountInSettings {
  try {
    const v = raw ? JSON.parse(raw) : null;
    return {
      bpm: clampBpm(typeof v?.bpm === 'number' ? v.bpm : DEFAULT_COUNT_IN.bpm),
      beats: v?.beats === 8 ? 8 : 4,
    };
  } catch {
    return DEFAULT_COUNT_IN;
  }
}
