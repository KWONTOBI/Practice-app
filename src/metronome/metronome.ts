// 메트로놈 설정과 소리 만들기.
// 휴대폰 타이머는 몇 ms씩 흔들려서, 박자 소리를 미리 "몇 마디짜리 WAV 파일"로 정확하게 그려 놓고
// 그 파일을 끊김 없이 반복 재생함 → 박자가 흔들리지 않음.
import { seededRandom } from '../audio/dsp.ts';
import { msg } from '../i18n/fill.ts';
import type { Msg } from '../i18n/messages.ts';

export const METRO_BPM_MIN = 30;
export const METRO_BPM_MAX = 300;
export const RENDER_RATE = 44100;

export type Subdivision = 1 | 2 | 3 | 4 | 6;
export type MetroSound = 'beep' | 'stick' | 'wood' | 'cowbell';
export type MetronomeSettings = {
  bpm: number;
  beatsPerBar: number; // 4분의 N박자
  subdivision: Subdivision;
  sound: MetroSound;
  accent: boolean; // 첫 박 강조
};

export const SUBDIVISIONS: { id: Subdivision; label: string; sub: Msg }[] = [
  { id: 1, label: '♩', sub: msg('4분음표') },
  { id: 2, label: '♪♪', sub: msg('8분음표') },
  { id: 4, label: '♬♬', sub: msg('16분음표') },
  { id: 3, label: '3連', sub: msg('셋잇단') },
  { id: 6, label: '6連', sub: msg('육연음') },
];
export const TIME_SIGNATURES = [2, 3, 4, 5, 6, 7];
export const SOUNDS: { id: MetroSound; label: Msg }[] = [
  { id: 'beep', label: msg('🔔 전자음') },
  { id: 'stick', label: msg('🥢 드럼스틱') },
  { id: 'wood', label: msg('🪵 우드블록') },
  { id: 'cowbell', label: msg('🐄 카우벨') },
];

export const DEFAULT_METRONOME: MetronomeSettings = { bpm: 100, beatsPerBar: 4, subdivision: 1, sound: 'beep', accent: true };

export const clampMetroBpm = (b: number) =>
  Number.isFinite(b) ? Math.min(METRO_BPM_MAX, Math.max(METRO_BPM_MIN, Math.round(b))) : DEFAULT_METRONOME.bpm;

export function parseMetronome(raw: string | null): MetronomeSettings {
  try {
    const v = raw ? JSON.parse(raw) : null;
    if (!v || typeof v !== 'object') return DEFAULT_METRONOME;
    return {
      bpm: typeof v.bpm === 'number' ? clampMetroBpm(v.bpm) : DEFAULT_METRONOME.bpm,
      beatsPerBar: TIME_SIGNATURES.includes(v.beatsPerBar) ? v.beatsPerBar : DEFAULT_METRONOME.beatsPerBar,
      subdivision: SUBDIVISIONS.some((s) => s.id === v.subdivision) ? v.subdivision : DEFAULT_METRONOME.subdivision,
      sound: SOUNDS.some((s) => s.id === v.sound) ? v.sound : DEFAULT_METRONOME.sound,
      accent: typeof v.accent === 'boolean' ? v.accent : DEFAULT_METRONOME.accent,
    };
  } catch {
    return DEFAULT_METRONOME;
  }
}

export const barSeconds = (s: MetronomeSettings) => (60 / s.bpm) * s.beatsPerBar;

export type ClickLevel = 'accent' | 'beat' | 'sub';
export type Click = { time: number; level: ClickLevel; beat: number; sub: number };

/** 한 마디 안에서 소리 나는 시각들 */
export function clickTimes(s: MetronomeSettings): Click[] {
  const beatSec = 60 / s.bpm;
  const out: Click[] = [];
  for (let b = 0; b < s.beatsPerBar; b++) {
    for (let k = 0; k < s.subdivision; k++) {
      const level: ClickLevel = k > 0 ? 'sub' : b === 0 && s.accent ? 'accent' : 'beat';
      out.push({ time: b * beatSec + (k * beatSec) / s.subdivision, level, beat: b, sub: k });
    }
  }
  return out;
}

/** 재생 중인 위치(초) → 지금 몇 번째 박인지 (0부터) */
export function beatAt(s: MetronomeSettings, seconds: number): number {
  const bar = barSeconds(s);
  const pos = ((seconds % bar) + bar) % bar;
  return Math.min(s.beatsPerBar - 1, Math.floor(pos / (60 / s.bpm) + 1e-6));
}

const LEVEL_GAIN: Record<ClickLevel, number> = { accent: 1, beat: 0.75, sub: 0.42 };

/** 소리 한 번 (짧은 "딱") 그리기 */
export function synthClick(sound: MetroSound, level: ClickLevel, sr = RENDER_RATE): Float32Array {
  const up = level === 'accent';
  const len = Math.floor(sr * (sound === 'cowbell' ? 0.16 : 0.07));
  const out = new Float32Array(len);
  const rand = seededRandom(sound.length * 31 + (up ? 7 : 3));
  const gain = LEVEL_GAIN[level];
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const attack = Math.min(1, t / 0.0008); // 0.8ms 만에 커져서 "틱" 잡음 방지
    let v = 0;
    switch (sound) {
      case 'beep': {
        const f = up ? 1760 : level === 'beat' ? 1320 : 990;
        v = Math.sin(2 * Math.PI * f * t) * Math.exp(-t / 0.018);
        break;
      }
      case 'stick': {
        // 나무 스틱끼리 부딪치는 소리: 짧은 잡음 + 높은 공명음
        const f = up ? 3100 : 2500;
        v = (rand() * 2 - 1) * Math.exp(-t / 0.004) * 0.7 + Math.sin(2 * Math.PI * f * t) * Math.exp(-t / 0.012) * 0.6;
        break;
      }
      case 'wood': {
        const f = up ? 1250 : level === 'beat' ? 950 : 800;
        v = (Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(2 * Math.PI * f * 2.68 * t)) * Math.exp(-t / 0.022) * 0.75;
        break;
      }
      case 'cowbell': {
        // 카우벨: 서로 어울리지 않는 두 음(사각파 비슷)이 겹친 금속 소리
        const [f1, f2] = up ? [587, 845] : [540, 800];
        const sq = (f: number) => Math.tanh(4 * Math.sin(2 * Math.PI * f * t));
        v = (sq(f1) + sq(f2)) * 0.3 * (0.7 * Math.exp(-t / 0.012) + 0.3 * Math.exp(-t / 0.06));
        break;
      }
    }
    out[i] = v * attack * gain;
  }
  return out;
}

/**
 * 반복 재생용 소리 만들기. 너무 짧으면 반복 이음새가 잦으니 최소 minSeconds가 되도록 여러 마디를 이어 붙임.
 * 마디 시작 위치는 반올림 오차가 쌓이지 않게 매번 (마디 번호 × 마디 길이)로 계산.
 */
export function renderLoop(s: MetronomeSettings, sr = RENDER_RATE, minSeconds = 8) {
  const bar = barSeconds(s);
  const bars = Math.max(1, Math.ceil(minSeconds / bar));
  const total = Math.round(bar * bars * sr);
  const out = new Float32Array(total);
  const clicks = clickTimes(s);
  const cache = new Map<ClickLevel, Float32Array>();
  for (let b = 0; b < bars; b++) {
    for (const c of clicks) {
      const start = Math.round((b * bar + c.time) * sr);
      let snd = cache.get(c.level);
      if (!snd) { snd = synthClick(s.sound, c.level, sr); cache.set(c.level, snd); }
      for (let i = 0; i < snd.length; i++) {
        const j = (start + i) % total; // 끝을 넘어가는 소리는 처음으로 감아서 이음새도 자연스럽게
        out[j] += snd[i];
      }
    }
  }
  for (let i = 0; i < total; i++) out[i] = Math.max(-0.98, Math.min(0.98, out[i] * 0.85));
  return { samples: out, sampleRate: sr, bars, barSeconds: bar, seconds: total / sr };
}

/** 탭 템포: 버튼을 박자에 맞춰 두드린 시각들(ms)로 BPM 계산. 2초 넘게 쉬면 새로 시작 */
export function tapTempo(prevTaps: number[], now: number): { taps: number[]; bpm: number | null } {
  const last = prevTaps[prevTaps.length - 1];
  const taps = last !== undefined && now - last <= 2000 && now > last ? [...prevTaps, now].slice(-6) : [now];
  if (taps.length < 2) return { taps, bpm: null };
  const gaps = taps.slice(1).map((t, i) => t - taps[i]).sort((a, b) => a - b);
  const mid = gaps.length >> 1;
  const median = gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2;
  return { taps, bpm: clampMetroBpm(60000 / median) };
}
