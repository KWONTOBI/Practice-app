// 마이크 소리에서 음 높이 찾기.
// 1) 한 줄씩: YIN 방식 — 파형이 얼마 만에 반복되는지(주기)를 찾아 주파수로 바꿈.
// 2) 폴리(한 번에): 모든 줄을 한꺼번에 치면, 주파수 그림(스펙트럼)에서 줄마다 예상 음 근처의 봉우리를 찾음.
import { centsBetween } from './notes.ts';
import { magnitudeSpectrum, nextPow2, rms } from '../audio/dsp.ts';

export const SILENCE_RMS = 0.0015; // 이보다 작으면 "조용함" (작게 친 기타·멀리 있는 폰도 잡히게 낮춤)

export type PitchResult = { freq: number; clarity: number };

/** YIN 음 높이 찾기. clarity는 0~1 (1에 가까울수록 깨끗한 음) */
export function detectPitch(buf: ArrayLike<number>, sampleRate: number, minFreq = 25, maxFreq = 1500): PitchResult | null {
  if (rms(buf) < SILENCE_RMS) return null;
  const tauMin = Math.max(2, Math.floor(sampleRate / maxFreq));
  const tauMax = Math.min(Math.floor(buf.length / 2), Math.ceil(sampleRate / minFreq));
  if (tauMax <= tauMin + 2) return null;
  const w = buf.length - tauMax;
  const d = new Float64Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let sum = 0;
    for (let i = 0; i < w; i++) {
      const x = buf[i] - buf[i + tau];
      sum += x * x;
    }
    d[tau] = sum;
  }
  // 누적 평균으로 나눠서 정규화 (작을수록 "여기서 반복된다")
  const cmnd = new Float64Array(tauMax + 1);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    running += d[tau];
    cmnd[tau] = running > 0 ? (d[tau] * tau) / running : 1;
  }
  const THRESHOLD = 0.15;
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (cmnd[t] < THRESHOLD) {
      while (t + 1 <= tauMax && cmnd[t + 1] < cmnd[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) {
    // 기준 아래가 없으면 가장 낮은 곳 (확실하지 않은 음)
    let best = tauMin;
    for (let t = tauMin; t <= tauMax; t++) if (cmnd[t] < cmnd[best]) best = t;
    if (cmnd[best] > 0.35) return null;
    tau = best;
  }
  // 포물선 보간으로 소수점 주기
  let betterTau = tau;
  if (tau > 1 && tau < tauMax) {
    const a = cmnd[tau - 1];
    const b = cmnd[tau];
    const c = cmnd[tau + 1];
    const denom = a + c - 2 * b;
    if (denom !== 0) betterTau = tau + (a - c) / (2 * denom);
  }
  const freq = sampleRate / betterTau;
  if (freq < minFreq || freq > maxFreq) return null;
  return { freq, clarity: Math.max(0, Math.min(1, 1 - cmnd[tau])) };
}

export type PolyString = {
  /** 이 줄의 목표 주파수 */
  target: number;
  /** 들린 주파수 (안 들리면 null) */
  freq: number | null;
  /** 목표에서 몇 센트 벗어났는지 (+높음 / -낮음) */
  cents: number | null;
  /** ±60센트 밖이라 정확히 못 잰 경우 */
  far: boolean;
};

const SEARCH_CENTS = 60;
const HARMONIC_WEIGHTS = [1, 0.8, 0.6, 0.45];

/**
 * 폴리 튜닝: 모든 줄을 한 번에 쳤을 때 줄마다 음 높이 재기.
 * 각 줄의 목표 주파수 ±60센트 안에서 "기본음 + 배음 3개"가 가장 크게 울리는 곳을 찾음.
 * samples는 1초 이상(12kHz 기준 12000개 이상)이어야 낮은 줄도 정확함.
 */
export function analyzePoly(samples: ArrayLike<number>, sampleRate: number, targets: number[]): PolyString[] {
  const empty = targets.map((target) => ({ target, freq: null, cents: null, far: false }));
  if (rms(samples) < SILENCE_RMS) return empty;
  const size = nextPow2(samples.length) * 2;
  const mag = magnitudeSpectrum(samples, size);
  const binHz = sampleRate / size;
  const nyq = sampleRate / 2;
  const magAt = (f: number) => {
    const x = f / binHz;
    const i = Math.floor(x);
    if (i < 0 || i + 1 >= mag.length) return 0;
    const fr = x - i;
    return mag[i] * (1 - fr) + mag[i + 1] * fr;
  };
  const score = (f: number) => {
    let s = 0;
    HARMONIC_WEIGHTS.forEach((w, k) => {
      if ((k + 1) * f < nyq * 0.9) s += w * magAt((k + 1) * f);
    });
    return s;
  };

  const found = targets.map((target) => {
    let bestC = 0;
    let best = -1;
    const scores: number[] = [];
    for (let c = -SEARCH_CENTS; c <= SEARCH_CENTS; c++) {
      const v = score(target * 2 ** (c / 1200));
      scores.push(v);
      if (v > best) { best = v; bestC = c; }
    }
    // 포물선 보간으로 1센트보다 더 정밀하게
    const i = bestC + SEARCH_CENTS;
    let cents = bestC;
    if (i > 0 && i < scores.length - 1) {
      const a = scores[i - 1];
      const b = scores[i];
      const c = scores[i + 1];
      const denom = a + c - 2 * b;
      if (denom !== 0) cents = bestC + (a - c) / (2 * denom);
    }
    const fundamental = magAt(target * 2 ** (cents / 1200));
    return { target, fundamental, cents, far: Math.abs(bestC) >= SEARCH_CENTS - 1 };
  });

  // 기본음이 너무 약한 줄은 "안 들림"으로 (가장 센 줄 기본음의 12% 미만).
  // 배음만 겹쳐서 울리는 줄(예: 안 친 G줄)을 걸러냄. 단, 다른 줄 배음과 음이 똑같은 줄(E2의 4배음 = E4)은 구별 불가.
  const loudest = Math.max(...found.map((f) => f.fundamental), 0);
  return found.map(({ target, fundamental, cents, far }) => {
    if (loudest <= 0 || fundamental < loudest * 0.12) return { target, freq: null, cents: null, far: false };
    const freq = target * 2 ** (cents / 1200);
    return { target, freq, cents: centsBetween(freq, target), far };
  });
}
