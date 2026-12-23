// 메트로놈 설정과 소리 만들기.
// 휴대폰 타이머는 몇 ms씩 흔들려서, 박자 소리를 미리 "몇 마디짜리 WAV 파일"로 정확하게 그려 놓고
// 그 파일을 끊김 없이 반복 재생함 → 박자가 흔들리지 않음.
import { seededRandom } from '../audio/dsp.ts';
import { cleanVolume } from '../audio/volume.ts';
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
  volume: number; // 음량 노브 0~1 (소리 파일은 그대로, 재생할 때만 줄임)
};

export const SUBDIVISIONS: { id: Subdivision; label: string; sub: Msg }[] = [
  { id: 1, label: '♩', sub: msg('4분음표') },
  { id: 2, label: '♪♪', sub: msg('8분음표') },
  { id: 4, label: '♬♬', sub: msg('16분음표') },
  { id: 3, label: '♪♪♪', sub: msg('3연음') },
  { id: 6, label: '♬♬♬', sub: msg('6연음') },
];
export const TIME_SIGNATURES = [2, 3, 4, 5, 6, 7];
export const SOUNDS: { id: MetroSound; label: Msg }[] = [
  { id: 'beep', label: msg('🔔 전자음') },
  { id: 'stick', label: msg('🥢 드럼스틱') },
  { id: 'wood', label: msg('🪵 우드블록') },
  { id: 'cowbell', label: msg('🐄 카우벨') },
];

export const DEFAULT_METRONOME: MetronomeSettings = { bpm: 100, beatsPerBar: 4, subdivision: 1, sound: 'beep', accent: true, volume: 1 };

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
      volume: cleanVolume(v.volume),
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

// ───── 탭 템포 ─────
// 예전 방식(최근 간격 5개의 가운데값)은 손이 조금만 흔들려도 ±3~4 BPM씩 튀었음.
// 새 방식: 두드린 시각들을 "일정한 간격으로 늘어선 점"으로 보고 직선을 그어(최소제곱) 간격을 구함.
// → 두드릴수록 정확해짐. 한 박을 건너뛰거나(간격 2배) 손가락이 두 번 닿아도(아주 짧은 간격) 알아서 처리.
export const TAP_TIMEOUT_MS = 2000; // 이만큼 쉬면 새로 시작
const TAP_KEEP = 16; // 최근 몇 번까지 계산에 쓸지 (빠르기를 바꾸면 따라가게)

const medianOf = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** 두드린 시각들 → 한 박 간격(ms). 건너뛴 박은 박 번호를 2칸 띄워서 계산하고, 크게 어긋난 탭은 빼고 다시 계산 */
export function tapInterval(taps: number[]): number | null {
  if (taps.length < 2) return null;
  const gaps = taps.slice(1).map((t, i) => t - taps[i]);
  // 간격의 가운데값을 기준으로, 건너뛴 박(2배·3배)은 한 박으로 치지 않음
  const singles = gaps.filter((g) => g < medianOf(gaps) * 1.5);
  let guess = medianOf(singles.length ? singles : gaps);
  let pts = taps.map((t) => ({ t, k: 0 }));
  for (let i = 1; i < pts.length; i++) pts[i].k = Math.max(pts[i - 1].k + 1, Math.round((pts[i].t - pts[0].t) / guess));
  const fit = (ps: { t: number; k: number }[]) => {
    const n = ps.length;
    const mk = ps.reduce((a, p) => a + p.k, 0) / n;
    const mt = ps.reduce((a, p) => a + p.t, 0) / n;
    let num = 0, den = 0;
    for (const p of ps) { num += (p.k - mk) * (p.t - mt); den += (p.k - mk) ** 2; }
    return den > 0 ? { slope: num / den, at: (k: number) => mt + (num / den) * (k - mk) } : null;
  };
  let f = fit(pts);
  if (!f) return null;
  // 박에서 크게(간격의 20% 넘게) 벗어난 탭은 빼고 한 번 더
  if (pts.length >= 4) {
    const ok = pts.filter((p) => Math.abs(p.t - f!.at(p.k)) <= f!.slope * 0.2);
    if (ok.length >= 3 && ok.length < pts.length) { pts = ok; f = fit(pts) ?? f; }
  }
  guess = f.slope;
  return guess > 0 ? guess : null;
}

/**
 * 탭 템포: 지금까지 두드린 시각들(ms)과 새로 두드린 시각 → 새 목록과 BPM(소수점 그대로, 화면에서 반올림).
 * - 2초 넘게 쉬면 새로 시작
 * - 손가락이 튕겨 두 번 닿음(간격이 한 박의 30% 미만) → 이번 탭은 무시
 * - 빠르기를 확 바꿈(한 박보다 40% 넘게 빠르거나 느림, 단 건너뛴 박은 제외) → 마지막 탭부터 새로 시작
 */
export function tapTempo(prevTaps: number[], now: number): { taps: number[]; bpm: number | null } {
  const last = prevTaps[prevTaps.length - 1];
  if (last === undefined || !(now > last) || now - last > TAP_TIMEOUT_MS) return { taps: [now], bpm: null };
  let taps = [...prevTaps, now];
  const before = prevTaps.length >= 3 ? tapInterval(prevTaps) : null;
  if (before) {
    const r = (now - last) / before;
    if (r < 0.3) return { taps: prevTaps, bpm: 60000 / before };
    const missedBeat = r > 1.7 && r < 2.35;
    if (!missedBeat && (r < 0.6 || r > 1.4)) taps = [last, now];
  }
  taps = taps.slice(-TAP_KEEP);
  const iv = tapInterval(taps);
  return { taps, bpm: iv ? 60000 / iv : null };
}
