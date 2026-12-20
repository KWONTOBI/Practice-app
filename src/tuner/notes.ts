// 음 이름 ↔ 주파수 계산. 기준음 A4(라)는 430~450Hz 사이로 바꿀 수 있음.

export const A4_DEFAULT = 440;
export const A4_MIN = 430;
export const A4_MAX = 450;
export const IN_TUNE_CENTS = 5; // ±5센트 안이면 "맞음"

const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
// 계이름은 한국어 원문 = 번역 키 (화면에서 t()로 번역: 영어 Do, 일본어 ド …)
const SOLFEGE = ['도', '도#', '레', '레#', '미', '파', '파#', '솔', '솔#', '라', '라#', '시'] as const;

export const clampA4 = (a: number) => (Number.isFinite(a) ? Math.min(A4_MAX, Math.max(A4_MIN, Math.round(a))) : A4_DEFAULT);
export const midiToFreq = (midi: number, a4 = A4_DEFAULT) => a4 * 2 ** ((midi - 69) / 12);
export const freqToMidi = (freq: number, a4 = A4_DEFAULT) => 69 + 12 * Math.log2(freq / a4);
export const centsBetween = (freq: number, target: number) => 1200 * Math.log2(freq / target);

const pc = (midi: number) => ((midi % 12) + 12) % 12;
export const octaveOf = (midi: number) => Math.floor(midi / 12) - 1;
export const noteName = (midi: number, flats = false) => (flats ? FLAT : SHARP)[pc(midi)];
export const noteLabel = (midi: number, flats = false) => `${noteName(midi, flats)}${octaveOf(midi)}`;
export const solfege = (midi: number) => SOLFEGE[pc(midi)];

/** 'E2', 'F#3', 'Eb2', 'D♭3' → MIDI 번호. 못 읽으면 null */
export function parseNote(s: string): number | null {
  const m = /^([A-Ga-g])([#♯b♭]?)(-?\d)$/.exec(s.trim());
  if (!m) return null;
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase() as 'C'];
  const acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0;
  return (Number(m[3]) + 1) * 12 + base + acc;
}

/** 들어온 주파수에서 가장 가까운 음과 몇 센트 벗어났는지 */
export function nearestNote(freq: number, a4 = A4_DEFAULT) {
  const m = freqToMidi(freq, a4);
  const midi = Math.round(m);
  return { midi, cents: (m - midi) * 100 };
}
