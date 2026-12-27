// 🎧 백킹트랙을 녹음에 같이 넣기: 설정 검사 + '녹음의 몇 초에 노래의 어디가 들렸나' 계산. 테스트: node src/player.test.ts
import { cleanVolume, volumeGain } from '../audio/volume.ts';

export type BackingSettings = {
  /** 녹음할 때 플레이어에서 나오는 노래도 같이 넣기 */
  on: boolean;
  /** 녹음을 시작하면 플레이어에 올려 둔 노래도 같이 시작하기 */
  auto: boolean;
  /** 녹음 속 노래 크기 노브 (0~1). 플레이어에서 듣는 음량과는 따로 */
  level: number;
};
export const BACKING_KEY = 'practice-app/backing/v1';
/** 노래는 보통 최대한 크게 만들어져 있어서, 연주와 더해도 넘치지 않게 절반 크기에서 시작 */
export const DEFAULT_BACKING: BackingSettings = { on: true, auto: true, level: 0.7 };

export function parseBacking(raw: string | null): BackingSettings {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<Record<keyof BackingSettings, unknown>> | null) : null;
    if (!v || typeof v !== 'object') return DEFAULT_BACKING;
    return {
      on: v.on !== false,
      auto: v.auto !== false, // '같이 시작'이 생기기 전에 저장한 설정에는 없음 → 켜기
      level: typeof v.level === 'number' ? cleanVolume(v.level) : DEFAULT_BACKING.level,
    };
  } catch {
    return DEFAULT_BACKING;
  }
}

export const backingGain = (s: BackingSettings) => volumeGain(s.level);

/** 노래를 틀 때 시작할 자리(초): 끝까지 간 노래는 처음(구간 반복 중이면 A)부터, 아니면 멈춰 둔 자리 */
export const playFrom = (now: number, duration: number, loopA: number | null) =>
  duration > 0 && now >= duration - 0.2 ? loopA ?? 0 : Math.max(0, now || 0);
/** 녹음과 같이 시작할 자리(초): 구간 반복 중이면 언제나 A부터 (다시 녹음해도 늘 같은 자리) */
export const recordFrom = (now: number, duration: number, loopA: number | null) => loopA ?? playFrom(now, duration, null);

/** 녹음하는 동안 짧은 간격으로 적어 둔 것: 언제(초) 어느 노래의 몇 초가 들리고 있었나 */
export type Sample = { t: number; uri: string; pos: number; rate: number; playing: boolean };
/** 녹음의 at초부터 len초 동안, 노래를 from초부터 rate 빠르기로 */
export type Part = { at: number; from: number; len: number; rate: number };
export type SongParts = { uri: string; parts: Part[] };

const JUMP = 0.08; // 이만큼 어긋나면 구간 반복·되감기·멈칫한 것으로 보고 새 조각으로
const MIN_LEN = 0.1;
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

/**
 * 적어 둔 위치들 → 노래 조각들. 위치는 한 번 잴 때마다 조금씩 흔들려서, 조각마다 가운데 값으로 맞춤.
 * t0 = 녹음이 시작된 시각, end = 끝난 시각 (t와 같은 시계, 초), shift = 노래를 늦출 만큼(초)
 */
export function buildParts(samples: Sample[], t0: number, end: number, shift = 0): SongParts[] {
  const songs = new Map<string, Part[]>();
  let cur: { uri: string; rate: number; start: number; off: number[] } | null = null;
  let prev: Sample | null = null;
  const close = (stop: number) => {
    if (!cur) return;
    const { uri, rate, start, off } = cur;
    cur = null;
    const o = median(off);
    const at = Math.max(start, t0 - shift, -o / rate); // 녹음이 시작되기 전, 노래가 시작되기 전은 자름
    if (stop - at < MIN_LEN) return;
    const part: Part = { at: at - t0 + shift, from: Math.max(0, o + at * rate), len: Math.min(stop, end - shift) - at, rate };
    if (part.len < MIN_LEN) return;
    songs.set(uri, [...(songs.get(uri) ?? []), part]);
  };
  for (const s of samples) {
    const mid: number = prev ? (prev.t + s.t) / 2 : s.t;
    if (cur) {
      const same = s.uri === cur.uri;
      const want = median(cur.off.slice(-15)) + s.t * cur.rate;
      if (!s.playing && same && prev) close(Math.min(s.t, Math.max(prev.t, prev.t + (s.pos - prev.pos) / cur.rate)));
      else if (!s.playing || !same || s.rate !== cur.rate || Math.abs(s.pos - want) > JUMP) close(mid);
    }
    if (s.playing && s.rate > 0) {
      if (!cur) {
        // 멈춰 있다가 틀었으면 나아간 만큼 앞에서 시작, 되감기였으면 두 번 잰 사이 가운데
        const began: number = !prev ? Math.min(s.t, t0 - Math.abs(shift))
          : !prev.playing && prev.uri === s.uri ? Math.min(s.t, Math.max(prev.t, s.t - Math.max(0, s.pos - prev.pos) / s.rate)) : mid;
        cur = { uri: s.uri, rate: s.rate, start: began, off: [] };
      }
      cur.off.push(s.pos - s.t * s.rate);
    }
    prev = s;
  }
  close(end + Math.abs(shift));
  return [...songs].map(([uri, parts]) => ({ uri, parts }));
}

/** 폰 녹음기는 화면을 잠그거나 전화가 오면 멈췄다가 이어서 녹음함 → 파일에는 빈 자리 없이 붙어서, 노래를 섞으면 어긋남.
 *  '지금 시각 - 녹음된 길이'는 늘 같아야 하니까, 가장 작았을 때보다 이만큼 벌어졌으면 멈췄던 것 (밀리초) */
const MAX_SLIP_MS = 500;
export function pauseSpotter() {
  let least = Infinity;
  return {
    see: (now: number, recordedMs: number) => { if (recordedMs > 0) least = Math.min(least, now - recordedMs); },
    paused: (now: number, recordedMs: number) => now - recordedMs - least > MAX_SLIP_MS,
  };
}

/** 폰 부품에 넘길 때는 숫자만 한 줄로: at, from, len, rate, at, from … */
export const flatParts = (parts: Part[]) => parts.flatMap((p) => [p.at, p.from, p.len, p.rate]);
