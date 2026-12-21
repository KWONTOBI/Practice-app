// 노래 연습 플레이어 계산: 속도(%), 구간 반복(A-B), 박자(BPM) 찾기.

export const RATE_MIN = 50; // %
export const RATE_MAX = 150;
export const clampRate = (p: number) => (Number.isFinite(p) ? Math.min(RATE_MAX, Math.max(RATE_MIN, Math.round(p))) : 100);

// ───────── 구간 반복 ─────────
export type ABLoop = { a: number | null; b: number | null; on: boolean };
export const EMPTY_LOOP: ABLoop = { a: null, b: null, on: false };
const MIN_LOOP = 0.3; // 초. 너무 짧은 구간은 막음

/** A 지점 찍기. 이미 있는 B보다 뒤면 B를 지움 */
export function setLoopA(loop: ABLoop, t: number): ABLoop {
  const a = Math.max(0, t);
  if (loop.b !== null && loop.b - a < MIN_LOOP) return { a, b: null, on: false };
  return { ...loop, a };
}

/** B 지점 찍기. A가 없으면 처음(0)을 A로. A보다 앞이면 둘을 바꿈. B를 찍으면 반복 자동 켜기 */
export function setLoopB(loop: ABLoop, t: number): ABLoop {
  const a = loop.a ?? 0;
  const [lo, hi] = t >= a ? [a, t] : [t, a];
  if (hi - lo < MIN_LOOP) return loop;
  return { a: lo, b: hi, on: true };
}

/** 구간 끝을 살짝 앞뒤로 (±초) */
export function nudgeLoop(loop: ABLoop, which: 'a' | 'b', delta: number, duration: number): ABLoop {
  if (loop.a === null || loop.b === null) return loop;
  const max = duration > 0 ? duration : Infinity;
  if (which === 'a') return { ...loop, a: Math.min(loop.b - MIN_LOOP, Math.max(0, loop.a + delta)) };
  return { ...loop, b: Math.min(max, Math.max(loop.a + MIN_LOOP, loop.b + delta)) };
}

/** 지금 위치가 B를 넘었으면 돌아갈 곳(A), 아니면 null */
export function loopJumpTarget(loop: ABLoop, t: number): number | null {
  if (!loop.on || loop.a === null || loop.b === null) return null;
  return t >= loop.b || t < loop.a - 0.5 ? loop.a : null;
}

export const fmtTime = (sec: number) => {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};
export const fmtTimeFine = (sec: number) => `${fmtTime(sec)}.${Math.floor(((sec % 1) + 1) % 1 * 10)}`;

// ───────── 박자(BPM) 찾기 ─────────
// 소리를 높낮이 대역 24칸으로 나눠서, 칸마다 "갑자기 커지는 순간"(드럼·피킹·새 음)을 모은 그래프를 만들고,
// 그 그래프가 몇 초 간격으로 반복되는지 찾음. (베이스·보컬처럼 길게 깔리는 소리에 묻히지 않게 하려고 대역을 나눔)
export const ENV_RATE = 200; // 그래프는 초당 200칸
export const BPM_MIN_DETECT = 60;
export const BPM_MAX_DETECT = 200;
const ANALYSIS_RATE = 11025; // 계산을 가볍게 하려고 이 정도 샘플 속도로 줄여서 봄
const FFT_SIZE = 512; // 약 0.05초 조각
const BAND_COUNT = 24;
const DB_RANGE = 80; // 가장 큰 소리보다 80dB 넘게 작은 건 같은 "조용함"으로 침

// 작은 FFT(소리 조각 → 높낮이별 세기). 크기는 2의 거듭제곱
const fftCache = new Map<number, { cos: Float64Array; sin: Float64Array; rev: Uint32Array }>();
function fftTables(n: number) {
  let t = fftCache.get(n);
  if (!t) {
    const cos = new Float64Array(n / 2);
    const sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = -Math.sin((2 * Math.PI * i) / n); }
    const rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
    t = { cos, sin, rev };
    fftCache.set(n, t);
  }
  return t;
}
/** re(실수부)에 소리 조각을 넣으면 제곱 크기(파워)를 n/2칸 돌려줌 */
function powerSpectrum(input: Float64Array): Float64Array {
  const n = input.length;
  const { cos, sin, rev } = fftTables(n);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[rev[i]] = input[i];
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    const step = n / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step];
        const wi = sin[k * step];
        const a = start + k;
        const b = a + half;
        const tr = re[b] * wr - im[b] * wi;
        const ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
    }
  }
  const p = new Float64Array(n / 2);
  for (let k = 0; k < n / 2; k++) p[k] = re[k] * re[k] + im[k] * im[k];
  return p;
}

const hann = (() => {
  const w = new Float64Array(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1));
  return w;
})();

// 대역 경계: 40Hz~5kHz를 로그 간격(악기 음 높이 느낌)으로 24칸
const bandCache = new Map<number, Int32Array>();
function bandOfBin(rate: number): Int32Array {
  let m = bandCache.get(rate);
  if (!m) {
    m = new Int32Array(FFT_SIZE / 2).fill(-1);
    const lo = Math.log(40);
    const hi = Math.log(Math.min(5000, rate / 2));
    for (let k = 1; k < FFT_SIZE / 2; k++) {
      const f = (k * rate) / FFT_SIZE;
      if (f < 40 || f >= Math.exp(hi)) continue;
      m[k] = Math.min(BAND_COUNT - 1, Math.floor(((Math.log(f) - lo) / (hi - lo)) * BAND_COUNT));
    }
    bandCache.set(rate, m);
  }
  return m;
}

/** 소리 조각(최대 FFT_SIZE개, 분석용 샘플 속도) → 대역 24칸의 세기(dB) */
function bandLevels(block: ArrayLike<number>, from: number, len: number, rate: number): Float32Array {
  const buf = new Float64Array(FFT_SIZE);
  const n = Math.min(len, FFT_SIZE);
  const off = (FFT_SIZE - n) >> 1; // 짧은 조각은 가운데에 놓고 앞뒤는 0
  for (let i = 0; i < n; i++) buf[off + i] = (block[from + i] ?? 0) * hann[Math.floor(((i + 0.5) * FFT_SIZE) / n)];
  const p = powerSpectrum(buf);
  const map = bandOfBin(rate);
  const sum = new Float64Array(BAND_COUNT);
  for (let k = 0; k < p.length; k++) if (map[k] >= 0) sum[map[k]] += p[k];
  const out = new Float32Array(BAND_COUNT);
  for (let b = 0; b < BAND_COUNT; b++) out[b] = 10 * Math.log10(1e-12 + sum[b]);
  return out;
}

/** 샘플 속도를 분석용(약 11kHz)으로 줄임: 몇 개씩 평균. 반환: [줄인 소리, 줄인 속도] */
function decimate(samples: ArrayLike<number>, sampleRate: number): [Float32Array, number] {
  const d = Math.max(1, Math.round(sampleRate / ANALYSIS_RATE));
  const n = Math.floor(samples.length / d);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < d; k++) s += samples[i * d + k];
    out[i] = s / d;
  }
  return [out, sampleRate / d];
}

/** 시각(초)별 대역 세기 목록 → "새 소리 시작" 그래프(초당 ENV_RATE칸) */
function fluxEnvelope(frames: { t: number; db: Float32Array }[]): Float32Array {
  if (frames.length < 2) return new Float32Array(0);
  let top = -Infinity;
  for (const f of frames) for (let b = 0; b < BAND_COUNT; b++) top = Math.max(top, f.db[b]);
  const floor = top - DB_RANGE;
  const t0 = frames[0].t;
  const n = Math.floor((frames[frames.length - 1].t - t0) * ENV_RATE) + 1;
  const env = new Float32Array(n);
  // 칸마다 "직전보다 커진 만큼"(줄어든 건 0)을 더함
  let prevIdx = 0;
  let prevVal = 0;
  for (let i = 1; i < frames.length; i++) {
    let s = 0;
    for (let b = 0; b < BAND_COUNT; b++) {
      const cur = Math.max(floor, frames[i].db[b]);
      const before = Math.max(floor, frames[i - 1].db[b]);
      if (cur > before) s += cur - before;
    }
    const v = s / BAND_COUNT;
    const idx = Math.round((frames[i].t - t0) * ENV_RATE);
    if (idx <= prevIdx) { env[prevIdx] = Math.max(env[prevIdx], v); continue; }
    // 조각 사이 빈칸은 이어서(직선으로) 채움
    for (let j = prevIdx + 1; j <= idx && j < n; j++) env[j] = prevVal + ((v - prevVal) * (j - prevIdx)) / (idx - prevIdx);
    prevIdx = idx;
    prevVal = v;
  }
  return env;
}

/** 이어진 소리 샘플 → "새 소리 시작" 그래프(초당 ENV_RATE칸) */
export function onsetEnvelope(samples: ArrayLike<number>, sampleRate: number): Float32Array {
  if (!(sampleRate > 0)) return new Float32Array(0);
  const [x, rate] = decimate(samples, sampleRate);
  const hop = rate / ENV_RATE;
  const frames: { t: number; db: Float32Array }[] = [];
  for (let i = 0; i * hop + FFT_SIZE <= x.length; i++) {
    frames.push({ t: i / ENV_RATE, db: bandLevels(x, Math.floor(i * hop), FFT_SIZE, rate) });
  }
  return fluxEnvelope(frames);
}

/**
 * 안드로이드용: 재생하면서 들어오는 소리 조각(재생 위치 시각 + 샘플들)을 모아서 그래프로 만듦.
 * 안드로이드는 조각이 띄엄띄엄(0.1초마다 한 번쯤) 와서, 조각마다 대역 세기를 하나씩 재고 시각에 맞춰 놓음.
 */
export function createEnvelopeCollector() {
  const ASSUMED_RATE = 44100; // 조각의 샘플 속도를 몰라서 흔한 값으로 봄
  const frames: { t: number; db: Float32Array }[] = [];
  return {
    push(chunk: ArrayLike<number>, timestamp: number) {
      if (!Number.isFinite(timestamp) || chunk.length === 0) return;
      const last = frames[frames.length - 1];
      if (last && timestamp <= last.t) return; // 되감기·중복 조각은 버림
      const [x, rate] = decimate(chunk, ASSUMED_RATE);
      // 긴 조각은 몇 토막으로 나눠 토막마다 잼
      const parts = Math.max(1, Math.floor(x.length / FFT_SIZE));
      const len = Math.floor(x.length / parts);
      for (let p = 0; p < parts; p++) frames.push({ t: timestamp + (p * len) / rate, db: bandLevels(x, p * len, len, rate) });
    },
    seconds() {
      return frames.length > 1 ? frames[frames.length - 1].t - frames[0].t : 0;
    },
    envelope(): Float32Array {
      // 끊김(일시정지 등 1초 넘게 빈 곳)이 있으면 그 뒤만 씀
      let from = 0;
      for (let i = 1; i < frames.length; i++) if (frames[i].t - frames[i - 1].t > 1) from = i;
      return fluxEnvelope(frames.slice(from));
    },
  };
}

const COMMON_RATES = [8000, 11025, 16000, 22050, 24000, 32000, 44100, 48000, 88200, 96000];
/** 대충 잰 샘플 속도를 흔한 값(44100, 48000 등)에 붙임. 4% 넘게 차이 나면 잰 값 그대로 */
export function snapSampleRate(measured: number): number {
  if (!(measured > 0)) return 0;
  let best = measured;
  let bestDiff = 0.04;
  for (const r of COMMON_RATES) {
    const d = Math.abs(measured / r - 1);
    if (d < bestDiff) { bestDiff = d; best = r; }
  }
  return best;
}

/**
 * 아이폰용: 소리 조각에 시각 정보가 없어서(항상 0) "몇 개의 소리 알갱이를 받았나"로 시간을 계산.
 * 조각들은 끊김 없이 이어진다고 보고, 샘플 속도는 (받은 알갱이 수 ÷ 걸린 시간)으로 잰 뒤 흔한 값에 맞춤.
 */
export function createStreamCollector() {
  const chunks: Float32Array[] = [];
  let frames = 0; // 첫 조각을 뺀 알갱이 수 (속도 재기용)
  let total = 0;
  let t0 = -1;
  let t1 = -1;
  return {
    /** now: 조각을 받은 시각(밀리초) */
    push(chunk: ArrayLike<number>, now: number) {
      if (chunk.length === 0) return;
      if (t0 < 0) t0 = now;
      else frames += chunk.length;
      t1 = now;
      total += chunk.length;
      chunks.push(Float32Array.from(chunk));
    },
    sampleRate(): number {
      const sec = (t1 - t0) / 1000;
      return sec >= 1 ? snapSampleRate(frames / sec) : 0;
    },
    seconds(): number {
      const sr = this.sampleRate();
      return sr > 0 ? total / sr : 0;
    },
    envelope(): Float32Array {
      const sr = this.sampleRate();
      if (!sr) return new Float32Array(0);
      const all = new Float32Array(total);
      let o = 0;
      for (const c of chunks) { all.set(c, o); o += c.length; }
      return onsetEnvelope(all, sr);
    },
  };
}

/** "새 소리 시작" 그래프 → BPM. 확신도(confidence 0~1)가 낮으면 박자가 뚜렷하지 않은 곡 */
export function detectBpm(env: ArrayLike<number>, rate = ENV_RATE): { bpm: number; confidence: number } | null {
  if (env.length < rate * 4) return null; // 최소 4초
  // 1) 주변 0.5초 평균보다 튀는 부분만 남기기 (천천히 커지는 소리는 빼고 "톡" 튀는 순간만)
  const n = env.length;
  const w = Math.round(rate * 0.25);
  const pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + env[i];
  const onset = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - w);
    const b = Math.min(n, i + w + 1);
    onset[i] = Math.max(0, env[i] - (pre[b] - pre[a]) / (b - a));
  }
  const mean = onset.reduce((x, y) => x + y, 0) / n;
  for (let i = 0; i < n; i++) onset[i] -= mean;
  // 2) 자기상관: 몇 칸 뒤에 비슷한 모양이 반복되는지
  const lagMin = Math.floor((60 / BPM_MAX_DETECT) * rate);
  const lagMax = Math.ceil((60 / BPM_MIN_DETECT) * rate);
  const ac = (lag: number) => {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += onset[i] * onset[i + lag];
    return s / (n - lag);
  };
  const acs = new Float64Array(Math.min(n, lagMax * 2 + 2));
  for (let lag = 1; lag < acs.length; lag++) acs[lag] = ac(lag);
  const zero = ac(0);
  if (!(zero > 0)) return null;
  const at = (x: number) => {
    const i = Math.floor(x);
    if (i + 1 >= acs.length) return 0;
    return acs[i] + (acs[i + 1] - acs[i]) * (x - i);
  };
  // 3) 그 간격의 2배에서도 맞는지 함께 보고, 사람이 흔히 느끼는 120BPM 근처를 약간 선호(두 배·절반 실수 줄이기)
  let bestLag = -1;
  let best = -Infinity;
  for (let lag = lagMin; lag <= lagMax; lag++) {
    const bpm = (60 * rate) / lag;
    const prefer = Math.exp(-0.5 * Math.log2(bpm / 120) ** 2);
    const v = (acs[lag] + 0.5 * at(2 * lag)) * prefer;
    if (v > best) { best = v; bestLag = lag; }
  }
  if (bestLag < 0 || acs[bestLag] <= 0) return null;
  // 4) 봉우리 꼭대기를 소수점까지(포물선) + 2배 간격 봉우리로 한 번 더 다듬기
  const peak = (center: number) => {
    let c = center;
    for (let k = -2; k <= 2; k++) if (center + k > 0 && center + k + 1 < acs.length && acs[center + k] > acs[c]) c = center + k;
    if (c <= 0 || c + 1 >= acs.length) return c;
    const a = acs[c - 1], b = acs[c], d = acs[c + 1];
    const den = a + d - 2 * b;
    return den < 0 ? c + (a - d) / (2 * den) : c;
  };
  let lag = peak(bestLag);
  if (2 * bestLag + 3 < acs.length && acs[Math.round(2 * lag)] > 0) lag = (lag + peak(Math.round(2 * lag)) / 2) / 2;
  const bpm = (60 * rate) / lag;
  return { bpm: Math.round(bpm * 10) / 10, confidence: Math.max(0, Math.min(1, acs[bestLag] / zero)) };
}

/** 곡 BPM × 재생 속도 = 지금 들리는 BPM (메트로놈에 맞출 값) */
export const bpmAtRate = (bpm: number, ratePercent: number) => Math.round((bpm * ratePercent) / 100);
