// 튜닝 레퍼런스 목록. 줄은 굵은 줄(낮은 음) → 가는 줄(높은 음) 순서.
// "기타"는 앱에서 "그 밖의 것"이라는 뜻이라, 악기 기타는 "6현 기타"처럼 줄 수로 표기.
import { parseNote } from './notes.ts';

export type TunerInstrument = 'guitar6' | 'guitar7' | 'bass4' | 'bass5' | 'ukulele' | 'chromatic';
export type Tuning = { id: string; name: string; notes: string[]; tip?: string; flats?: boolean };

export const INSTRUMENTS: { id: TunerInstrument; label: string }[] = [
  { id: 'guitar6', label: '6현 기타' },
  { id: 'guitar7', label: '7현 기타' },
  { id: 'bass4', label: '4현 베이스' },
  { id: 'bass5', label: '5현 베이스' },
  { id: 'ukulele', label: '우쿨렐레' },
  { id: 'chromatic', label: '아무 음 (크로매틱)' },
];

export const TUNINGS: Record<TunerInstrument, Tuning[]> = {
  guitar6: [
    { id: 'std', name: '표준', notes: ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'] },
    { id: 'half', name: '하프 다운 (반음 내림)', notes: ['Eb2', 'Ab2', 'Db3', 'Gb3', 'Bb3', 'Eb4'], flats: true, tip: '록·블루스에서 많이 써요 (지미 헨드릭스, SRV)' },
    { id: 'whole', name: '온음 다운 (D 스탠다드)', notes: ['D2', 'G2', 'C3', 'F3', 'A3', 'D4'] },
    { id: 'dropD', name: '드롭 D', notes: ['D2', 'A2', 'D3', 'G3', 'B3', 'E4'], tip: '6번 줄만 한 음 내려요. 한 손가락 파워코드' },
    { id: 'dropCs', name: '드롭 C#', notes: ['Db2', 'Ab2', 'Db3', 'Gb3', 'Bb3', 'Eb4'], flats: true, tip: '하프 다운 + 6번 줄 한 음 더 내림' },
    { id: 'dropC', name: '드롭 C', notes: ['C2', 'G2', 'C3', 'F3', 'A3', 'D4'], tip: '메탈·메탈코어에서 많이 써요' },
    { id: 'dropB', name: '드롭 B', notes: ['B1', 'F#2', 'B2', 'E3', 'G#3', 'C#4'], tip: '굵은 줄(게이지) 추천' },
    { id: 'dDropD', name: '더블 드롭 D', notes: ['D2', 'A2', 'D3', 'G3', 'B3', 'D4'], tip: '1번·6번 줄을 모두 D로 (닐 영)' },
    { id: 'openG', name: '오픈 G', notes: ['D2', 'G2', 'D3', 'G3', 'B3', 'D4'], tip: '개방현이 G 코드. 슬라이드·롤링 스톤즈' },
    { id: 'openD', name: '오픈 D', notes: ['D2', 'A2', 'D3', 'F#3', 'A3', 'D4'], tip: '개방현이 D 코드. 슬라이드 기타' },
    { id: 'openE', name: '오픈 E', notes: ['E2', 'B2', 'E3', 'G#3', 'B3', 'E4'], tip: '오픈 D를 한 음 올린 것 (줄 장력 주의)' },
    { id: 'openA', name: '오픈 A', notes: ['E2', 'A2', 'E3', 'A3', 'C#4', 'E4'] },
    { id: 'openC', name: '오픈 C', notes: ['C2', 'G2', 'C3', 'G3', 'C4', 'E4'] },
    { id: 'dadgad', name: 'DADGAD', notes: ['D2', 'A2', 'D3', 'G3', 'A3', 'D4'], tip: '켈틱·핑거스타일에서 많이 써요' },
  ],
  guitar7: [
    { id: 'std', name: '표준', notes: ['B1', 'E2', 'A2', 'D3', 'G3', 'B3', 'E4'] },
    { id: 'dropA', name: '드롭 A', notes: ['A1', 'E2', 'A2', 'D3', 'G3', 'B3', 'E4'] },
  ],
  bass4: [
    { id: 'std', name: '표준', notes: ['E1', 'A1', 'D2', 'G2'] },
    { id: 'half', name: '하프 다운 (반음 내림)', notes: ['Eb1', 'Ab1', 'Db2', 'Gb2'], flats: true },
    { id: 'dropD', name: '드롭 D', notes: ['D1', 'A1', 'D2', 'G2'] },
    { id: 'dStd', name: 'D 스탠다드', notes: ['D1', 'G1', 'C2', 'F2'] },
    { id: 'dropC', name: '드롭 C', notes: ['C1', 'G1', 'C2', 'F2'] },
  ],
  bass5: [
    { id: 'std', name: '표준', notes: ['B0', 'E1', 'A1', 'D2', 'G2'] },
    { id: 'high', name: '하이 C', notes: ['E1', 'A1', 'D2', 'G2', 'C3'] },
  ],
  ukulele: [
    { id: 'std', name: '표준 (하이 G)', notes: ['G4', 'C4', 'E4', 'A4'], tip: '4번 줄이 높은 솔이라 줄 순서대로 음이 오르지 않아요' },
    { id: 'lowG', name: '로우 G', notes: ['G3', 'C4', 'E4', 'A4'] },
    { id: 'baritone', name: '바리톤', notes: ['D3', 'G3', 'B3', 'E4'] },
  ],
  chromatic: [],
};

export const tuningsFor = (inst: TunerInstrument) => TUNINGS[inst] ?? [];

export function findTuning(inst: TunerInstrument, id: string): Tuning | undefined {
  const list = tuningsFor(inst);
  return list.find((t) => t.id === id) ?? list[0];
}

/** 튜닝의 줄들을 MIDI 번호로 (못 읽는 음이 있으면 빼버림) */
export const tuningMidis = (t: Tuning) => t.notes.map(parseNote).filter((m): m is number => m !== null);

/** 들어온 음(MIDI, 소수점 포함)에 가장 가까운 줄 번호 */
export function closestString(midis: number[], midiFloat: number): number {
  let best = -1;
  let bestD = Infinity;
  midis.forEach((m, i) => {
    const d = Math.abs(m - midiFloat);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

// ───────── 튜너 설정 저장용 ─────────
export type TunerMode = 'single' | 'poly';
export type TunerSettings = { instrument: TunerInstrument; tuningId: string; a4: number; mode: TunerMode };
export const DEFAULT_TUNER: TunerSettings = { instrument: 'guitar6', tuningId: 'std', a4: 440, mode: 'single' };

export function parseTuner(raw: string | null): TunerSettings {
  try {
    const v = raw ? JSON.parse(raw) : null;
    if (!v || typeof v !== 'object') return DEFAULT_TUNER;
    const instrument = INSTRUMENTS.some((i) => i.id === v.instrument) ? (v.instrument as TunerInstrument) : DEFAULT_TUNER.instrument;
    const tuningId = typeof v.tuningId === 'string' && tuningsFor(instrument).some((t) => t.id === v.tuningId) ? v.tuningId : 'std';
    const a4 = typeof v.a4 === 'number' && v.a4 >= 430 && v.a4 <= 450 ? Math.round(v.a4) : 440;
    const mode: TunerMode = v.mode === 'poly' && instrument !== 'chromatic' ? 'poly' : 'single';
    return { instrument, tuningId, a4, mode };
  } catch {
    return DEFAULT_TUNER;
  }
}
