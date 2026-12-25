#include "FxDsp.hpp"

#include <algorithm>
#include <cmath>
#include <cstring>

namespace ptone {

namespace {
constexpr float kPi = 3.14159265358979f;
constexpr float kTiny = 1e-20f;  // 소리가 사라질 때 아주 작은 숫자(denormal) 때문에 계산이 느려지지 않게 더하는 값 (안 들림)
constexpr float kEps = 1e-5f;

inline float clamp01(float v) { return std::min(1.f, std::max(0.f, v)); }
inline float dbGain(float db) { return std::exp(db * 0.11512925f); }  // 10^(dB/20)
inline float toDb(float v) { return 8.6858896f * std::log(std::max(v, 1e-6f)); }
/** lo → hi 를 비율로 고르게 (시간·빠르기 노브용) */
inline float expo(float lo, float hi, float t) { return lo * std::pow(hi / lo, t); }
inline float slide(float ms, float rate) { return 1 - std::exp(-1 / (ms * 0.001f * rate)); }
inline float cutoff(float hz, float rate) { return 1 - std::exp(-2 * kPi * std::min(hz, rate * 0.45f) / rate); }
inline void approach(float& cur, float target, float k) {
  cur += (target - cur) * k;
  if (std::fabs(target - cur) < kEps) cur = target;
}
/** 이상한 숫자(NaN·무한대·말도 안 되게 큰 값)는 0으로 */
inline float safe(float x) { return std::fabs(x) < 1e4f ? x : 0.f; }
/** 0.8까지는 그대로, 그 위로는 1.4를 넘지 않게 (메아리가 겹쳐 끝없이 커지는 것 막기) */
inline float soften(float x) {
  const float a = std::fabs(x);
  if (a <= 0.8f) return x;
  return std::copysign(0.8f + 0.6f * std::tanh((a - 0.8f) / 0.6f), x);
}
/** 테이프에 녹음될 때처럼 큰 소리일수록 둥글게 */
inline float tapeSat(float x) { return x / std::sqrt(1 + 0.7f * x * x); }
}  // namespace

float cleanFx(int param, double v) {
  if (!std::isfinite(v)) v = 0;
  switch (param) {
    case kGateOn: case kCompOn: case kWahOn: case kChorusOn: return v >= 0.5 ? 1.f : 0.f;
    case kDelayType: return float(std::clamp(int(std::clamp(v, 0.0, 9.0) + 0.5), 0, int(kTape)));
    case kReverbType: return float(std::clamp(int(std::clamp(v, 0.0, 9.0) + 0.5), 0, int(kPlate)));
    case kDelayMs: return float(std::clamp(v, double(kDelayMsMin), double(kDelayMsMax)));
    default: return float(std::clamp(v, 0.0, 1.0));
  }
}
bool fxStereo(const float* p) { return p[kChorusOn] > 0 || p[kDelayType] > 0 || p[kReverbType] > 0; }

namespace fx {

void Ring::init(int maxDelay) {
  int n = 4;
  while (n < maxDelay + 4) n <<= 1;
  b_.assign(size_t(n), 0.f);
  mask_ = n - 1;
  pos_ = 0;
}
void Ring::clear() { std::fill(b_.begin(), b_.end(), 0.f); }

bool Fader::begin(int want, bool& fresh) {
  fresh = false;
  if (k == 0 && kind != want) {
    kind = want;
    fresh = want != 0;
  }
  target = want != 0 && want == kind ? 1.f : 0.f;
  return kind != 0;
}

// ---------- 스프링 리버브: 용수철 두 개. 높은 소리일수록 늦게 도착해서 '띠용' 하는 울림이 됨
// 용수철 하나 = 늦추기 + 올패스 80개(높은 소리를 더 늦춤)가 빙글빙글 도는 고리
class Spring {
 public:
  explicit Spring(float rate) : rate_(rate) {
    k_ = std::max(4, int(rate / (2 * 4300.f) + 0.5f));  // 이 용수철이 전달하는 가장 높은 소리 = rate / 2k (약 4.3kHz)
    const float fc = 0.9f * rate / (2 * float(k_));
    static constexpr float q[4] = {0.5098f, 0.6013f, 0.9f, 2.5629f};
    for (int i = 0; i < 4; i++) {
      const float w = 2 * kPi * fc / rate, c = std::cos(w), al = std::sin(w) / (2 * q[i]), a0 = 1 + al;
      Biquad b;
      b.b0 = (1 - c) / 2 / a0; b.b1 = (1 - c) / a0; b.b2 = b.b0;
      b.a1 = -2 * c / a0; b.a2 = (1 - al) / a0;
      lp_[0][i] = lp_[1][i] = b;
    }
    hpK_ = cutoff(90, rate);
    static constexpr float ms[2] = {37.3f, 43.9f};
    for (int s = 0; s < 2; s++) {
      len_[s] = std::max(kFxBlock + 16, int(ms[s] * 0.001f * rate));
      line_[s].init(len_[s] + 64);
      hist_[s].assign(size_t((kStages + 1) * (k_ + kPart)), 0.f);
    }
  }
  void clear() {
    for (int s = 0; s < 2; s++) {
      line_[s].clear();
      std::fill(hist_[s].begin(), hist_[s].end(), 0.f);
      hp_[s].z = 0;
      for (auto& b : lp_[s]) b.z1 = b.z2 = 0;
    }
  }
  /** rt = 60dB 줄어드는 데 걸리는 시간(초) */
  void run(const float* l, const float* r, float* outL, float* outR, int n, float rt) {
    const float fb = -std::pow(10.f, -3 * 0.052f / rt);
    const float norm = 0.76f * std::sqrt(1 - fb * fb);
    float y[2][kFxBlock];
    phase_ += 0.7 * n / rate_;
    if (phase_ >= 1) phase_ -= 1;
    const float wob = std::sin(2 * kPi * float(phase_)) * 0.00006f * rate_;
    for (int s = 0; s < 2; s++) {
      // 용수철에 들어가는 소리: 왼쪽·오른쪽을 조금 다르게 섞어서
      float x[kFxBlock];
      const float a = s == 0 ? 0.65f : 0.35f;
      const float d = float(len_[s]) + (s == 0 ? wob : -wob);
      for (int i = 0; i < n; i++) {
        float v = hp_[s].hp(a * l[i] + (1 - a) * r[i], hpK_) + kTiny;
        for (auto& b : lp_[s]) v = b.run(v);
        // 고리가 한 바퀴 도는 시간은 블록보다 길어서, 이번 블록에 필요한 옛 소리는 이미 다 있음
        const float back = line_[s].frac(d - 1 - float(i));
        x[i] = v + fb * back;
        y[s][i] = back;
      }
      chain(s, x, n);
      for (int i = 0; i < n; i++) line_[s].push(x[i] + kTiny);
    }
    for (int i = 0; i < n; i++) {
      outL[i] = norm * (y[0][i] + 0.35f * y[1][i]);
      outR[i] = norm * (y[1][i] + 0.35f * y[0][i]);
    }
  }

 private:
  static constexpr int kStages = 80, kPart = 32;
  static constexpr float kA = 0.62f;
  typedef float Four __attribute__((vector_size(16)));  // 숫자 4개를 한꺼번에 계산 (clang·gcc·wasm 모두 됨)
  /** 올패스 80개를 차례로 (x 안에서 바꿈). 옛 값이 k_(4 이상)개 앞이라 4개씩 한꺼번에 계산할 수 있음.
   *  마디마다 [옛 값 k_개 | 새 값 kPart개]를 이어 붙여 둠 */
  void chain(int s, float* x, int n) {
    const size_t k = size_t(k_), row = k + kPart;
    float* h = hist_[s].data();
    for (int from = 0; from < n; from += kPart) {
      const size_t len = size_t(std::min(kPart, n - from));
      float* io = x + from;
      size_t i = 0;
      for (; i + 4 <= len; i += 4) {
        Four v, oldX, oldY;
        std::memcpy(&v, io + i, sizeof v);
        float* node = h + i;
        std::memcpy(&oldX, node, sizeof oldX);
        for (int m = 0; m < kStages; m++, node += row) {
          std::memcpy(node + k, &v, sizeof v);
          std::memcpy(&oldY, node + row, sizeof oldY);
          v = kA * (v - oldY) + oldX;
          oldX = oldY;
        }
        std::memcpy(node + k, &v, sizeof v);
        std::memcpy(io + i, &v, sizeof v);
      }
      for (; i < len; i++) {
        float* node = h + i;
        float v = io[i];
        for (int m = 0; m < kStages; m++, node += row) {
          node[k] = v;
          v = kA * (v - node[row]) + node[0];
        }
        node[k] = v;
        io[i] = v;
      }
      for (size_t m = 0; m <= size_t(kStages); m++) std::memmove(h + m * row, h + m * row + len, k * sizeof(float));  // 다음에 쓸 마지막 k개
    }
  }
  float rate_, hpK_;
  int k_, len_[2];
  double phase_ = 0;
  Biquad lp_[2][4];
  OnePole hp_[2];
  Ring line_[2];
  std::vector<float> hist_[2];
};

// ---------- 홀 리버브: 길이가 서로 다른 메아리 8개를 계속 섞음 (FDN). 넓고 부드럽고 김
class Hall {
 public:
  explicit Hall(float rate) : rate_(rate) {
    static constexpr float line[8] = {41.3f, 47.9f, 53.9f, 60.7f, 67.3f, 74.9f, 84.1f, 96.7f};
    static constexpr float ap[8] = {5.1f, 7.7f, 6.3f, 9.1f, 8.3f, 11.3f, 10.1f, 12.9f};
    static constexpr float in[2][4] = {{4.7f, 7.9f, 12.1f, 19.3f}, {5.3f, 8.5f, 11.3f, 20.9f}};
    const float ms = 0.001f * rate;
    for (int i = 0; i < 8; i++) {
      len_[i] = line[i] * ms;
      line_[i].init(int(len_[i] + 2 * ms));
      ap_[i].init(int(ap[i] * ms));
      total_[i] = (line[i] + ap[i]) * 0.001f;
    }
    for (int c = 0; c < 2; c++) {
      pre_[c].init(int(24 * ms));
      for (int i = 0; i < 4; i++) dif_[c][i].init(int(in[c][i] * ms));
    }
    preLen_ = int(22 * ms);
    hpK_ = cutoff(90, rate);
    dampK_ = cutoff(6500, rate);
  }
  void clear() {
    for (int i = 0; i < 8; i++) {
      line_[i].clear();
      ap_[i].r.clear();
      damp_[i].z = 0;
    }
    for (int c = 0; c < 2; c++) {
      pre_[c].clear();
      hp_[c].z = 0;
      for (auto& a : dif_[c]) a.r.clear();
    }
  }
  void run(const float* l, const float* r, float* outL, float* outR, int n, float rt) {
    float g[8], mean = 0;
    for (int i = 0; i < 8; i++) {
      g[i] = std::pow(10.f, -3 * total_[i] / rt);
      mean += g[i] * g[i] / 8;
    }
    const float norm = 1.0f * std::sqrt(1 - mean);
    float mod[8];
    for (int i = 0; i < 8; i++) {  // 길이를 아주 조금씩 흔들어서 쇳소리가 안 나게 (줄마다 다른 빠르기)
      phase_[i] += double(0.31f + 0.09f * float(i)) * n / rate_;
      if (phase_[i] >= 1) phase_[i] -= 1;
      const float next = len_[i] + std::sin(2 * kPi * float(phase_[i])) * 0.00022f * rate_;
      if (now_[i] == 0) now_[i] = next;
      mod[i] = (next - now_[i]) / float(n);
    }
    for (int s = 0; s < n; s++) {
      float in[2] = {l[s], r[s]};
      for (int c = 0; c < 2; c++) {
        pre_[c].push(hp_[c].hp(in[c], hpK_) + kTiny);
        float v = pre_[c].at(preLen_);
        v = dif_[c][0].run(v, 0.72f);
        v = dif_[c][1].run(v, 0.72f);
        v = dif_[c][2].run(v, 0.6f);
        in[c] = dif_[c][3].run(v, 0.6f);
      }
      float v[8];
      for (int i = 0; i < 8; i++) {
        now_[i] += mod[i];
        v[i] = g[i] * damp_[i].lp(ap_[i].run(line_[i].frac(now_[i] - 1), 0.5f), dampK_);
      }
      outL[s] = norm * (v[0] - v[2] + v[4] - v[6] + 0.3f * (v[1] - v[5]));
      outR[s] = norm * (v[1] - v[3] + v[5] - v[7] + 0.3f * (v[2] + v[4]));
      // 8개를 서로 골고루 섞기 (하다마드 행렬: 전체 크기는 그대로)
      for (int step = 4; step > 0; step >>= 1)
        for (int i = 0; i < 8; i += 2 * step)
          for (int j = i; j < i + step; j++) {
            const float a = v[j], b = v[j + step];
            v[j] = a + b;
            v[j + step] = a - b;
          }
      for (int i = 0; i < 8; i++) line_[i].push(0.35355339f * v[i] + in[i & 1] * (i & 2 ? -0.5f : 0.5f));
    }
  }

 private:
  float rate_, hpK_, dampK_, len_[8], total_[8], now_[8] = {};
  int preLen_;
  double phase_[8] = {0, .13, .37, .59, .71, .23, .47, .89};
  Ring line_[8], pre_[2];
  Allpass ap_[8], dif_[2][4];
  OnePole damp_[8], hp_[2];
};

// ---------- 플레이트 리버브: 얇은 철판의 울림. 시작부터 빽빽하고 밝음
// 구조: J. Dattorro, "Effect Design Part 1" (JAES 1997)에 공개된 판 울림 구조와 숫자 (29761Hz 기준 → 기기 속도에 맞춤)
class Plate {
 public:
  explicit Plate(float rate) : rate_(rate), sc_(rate / 29761.f) {
    static constexpr int in[4] = {142, 107, 379, 277};
    for (int i = 0; i < 4; i++) in_[i].init(at(in[i]));
    static constexpr int a1[2] = {672, 908}, d1[2] = {4453, 4217}, a2[2] = {1800, 2656}, d2[2] = {3720, 3163};
    for (int h = 0; h < 2; h++) {
      a1Len_[h] = float(a1[h]) * sc_;
      ap1_[h].init(at(a1[h]), at(20));
      dl1_[h].init(d1Len_[h] = at(d1[h]));
      ap2_[h].init(at(a2[h]));
      dl2_[h].init(d2Len_[h] = at(d2[h]));
    }
    preLen_ = std::max(1, int(0.006f * rate));
    pre_.init(preLen_);
    hpK_ = cutoff(140, rate);
    bandK_ = cutoff(11000, rate);
    dampK_ = cutoff(7500, rate);
    static constexpr int tl[7] = {266, 2974, 1913, 1996, 1990, 187, 1066}, tr[7] = {353, 3627, 1228, 2673, 2111, 335, 121};
    for (int i = 0; i < 7; i++) {
      tl_[i] = at(tl[i]);
      tr_[i] = at(tr[i]);
    }
  }
  void clear() {
    for (auto& a : in_) a.r.clear();
    pre_.clear();
    hp_.z = band_.z = 0;
    for (int h = 0; h < 2; h++) {
      ap1_[h].r.clear();
      ap2_[h].r.clear();
      dl1_[h].clear();
      dl2_[h].clear();
      damp_[h].z = 0;
    }
  }
  void run(const float* l, const float* r, float* outL, float* outR, int n, float rt) {
    const float dec = std::pow(10.f, -0.5355f / rt);  // 반 바퀴(약 0.36초)에 두 번 곱해짐
    const float norm = 0.41f * std::sqrt(1 - dec * dec * dec * dec);
    phase_ += 0.9 * n / rate_;
    if (phase_ >= 1) phase_ -= 1;
    const float w = 2 * kPi * float(phase_);
    const float to[2] = {a1Len_[0] + 8 * sc_ * std::sin(w), a1Len_[1] + 8 * sc_ * std::cos(w)};
    float step[2];
    for (int h = 0; h < 2; h++) {
      if (now_[h] == 0) now_[h] = to[h];
      step[h] = (to[h] - now_[h]) / float(n);
    }
    for (int s = 0; s < n; s++) {
      pre_.push(hp_.hp(0.5f * (l[s] + r[s]), hpK_) + kTiny);
      float x = band_.lp(pre_.at(preLen_), bandK_);
      x = in_[0].run(x, 0.75f);
      x = in_[1].run(x, 0.75f);
      x = in_[2].run(x, 0.625f);
      x = in_[3].run(x, 0.625f);
      const float end[2] = {dl2_[0].at(d2Len_[0] - 1), dl2_[1].at(d2Len_[1] - 1)};
      for (int h = 0; h < 2; h++) {
        now_[h] += step[h];
        float v = ap1_[h].runAt(x + dec * end[1 - h], -0.7f, now_[h]);
        const float d = dl1_[h].at(d1Len_[h] - 1);
        dl1_[h].push(v);
        v = dec * damp_[h].lp(d, dampK_);
        dl2_[h].push(ap2_[h].run(v, 0.5f));
      }
      outL[s] = norm * (dl1_[1].at(tl_[0]) + dl1_[1].at(tl_[1]) - ap2_[1].r.at(tl_[2]) + dl2_[1].at(tl_[3])
                        - dl1_[0].at(tl_[4]) - ap2_[0].r.at(tl_[5]) - dl2_[0].at(tl_[6]));
      outR[s] = norm * (dl1_[0].at(tr_[0]) + dl1_[0].at(tr_[1]) - ap2_[0].r.at(tr_[2]) + dl2_[0].at(tr_[3])
                        - dl1_[1].at(tr_[4]) - ap2_[1].r.at(tr_[5]) - dl2_[1].at(tr_[6]));
    }
  }

 private:
  int at(int n) const { return std::max(1, int(float(n) * sc_ + 0.5f)); }
  float rate_, sc_, hpK_, bandK_, dampK_, a1Len_[2], now_[2] = {};
  int d1Len_[2], d2Len_[2], preLen_, tl_[7], tr_[7];
  double phase_ = 0;
  Allpass in_[4], ap1_[2], ap2_[2];
  Ring dl1_[2], dl2_[2], pre_;
  OnePole hp_, band_, damp_[2];
};

}  // namespace fx

// ---------- NAM 앞 ----------
FxPre::FxPre(double rate) : rate_(float(rate)), smooth_(slide(20, float(rate))) {}

void FxPre::process(float* x, int n, const float* p) {
  if (!(p[kGateOn] > 0 || p[kCompOn] > 0 || p[kWahOn] > 0 || gateF_.kind || compF_.kind || wahF_.kind)) return;  // 다 꺼짐: 손대지 않음
  for (int i = 0; i < n; i++) x[i] = safe(x[i]);
  gate(x, n, p);
  comp(x, n, p);
  wah(x, n, p);
}

/** 노이즈 게이트: 소리가 기준보다 작으면 닫음 (치지 않을 때 나는 잡음 없애기) */
void FxPre::gate(float* x, int n, const float* p) {
  bool fresh;
  if (!gateF_.begin(p[kGateOn] > 0, fresh)) return;
  if (fresh) { gEnv_ = 0; gGain_ = 1; gOpen_ = false; gHold_ = 0; }
  const float open = dbGain(-75 + 45 * p[kGateAmount]), close = open * 0.63f;  // 여는 기준이 4dB 높음 → 경계에서 덜덜거리지 않음
  const float fall = std::exp(-1 / (0.025f * rate_)), up = slide(1, rate_), down = slide(70, rate_);
  const int hold = int(0.05f * rate_);  // 낮은 음(베이스)의 물결 사이에 닫히지 않게 0.05초 기다림
  for (int i = 0; i < n; i++) {
    approach(gateF_.k, gateF_.target, smooth_);
    gEnv_ = std::max(std::fabs(x[i]), gEnv_ * fall + kTiny);
    if (gEnv_ > open) { gOpen_ = true; gHold_ = hold; }
    else if (gEnv_ < close && gOpen_ && --gHold_ <= 0) gOpen_ = false;
    approach(gGain_, gOpen_ ? 1.f : 0.f, gOpen_ ? up : down);
    x[i] *= 1 - gateF_.k + gateF_.k * gGain_;
  }
}

/** 컴프레서: 큰 소리는 누르고 작은 소리는 키워서 고르고 길게 (서스테인) */
void FxPre::comp(float* x, int n, const float* p) {
  bool fresh;
  if (!compF_.begin(p[kCompOn] > 0, fresh)) return;
  const float levelT = (p[kCompLevel] - 0.5f) * 24;  // -12 ~ +12 dB
  if (fresh) { cGr_ = 0; cSustain_ = p[kCompSustain]; cLevel_ = levelT; }
  const float attack = slide(4, rate_), release = slide(140, rate_), knob = slide(30, rate_);
  constexpr float knee = 10, ref = -14;  // 이 크기(보통 세게 친 소리)는 켜나 끄나 비슷한 크기로
  auto press = [](float db, float thr, float slope) {  // 몇 dB 누를지 (경계는 둥글게)
    const float over = db - thr;
    if (over <= -knee / 2) return 0.f;
    if (over >= knee / 2) return over * slope;
    const float t = over + knee / 2;
    return slope * t * t / (2 * knee);
  };
  for (int i = 0; i < n; i++) {
    approach(compF_.k, compF_.target, smooth_);
    approach(cSustain_, p[kCompSustain], knob);
    approach(cLevel_, levelT, knob);
    const float thr = -12 - 22 * cSustain_, slope = 1 - 1 / (2 + 4 * cSustain_);
    const float want = press(toDb(std::fabs(x[i])), thr, slope);
    cGr_ += (want - cGr_) * (want > cGr_ ? attack : release);
    if (cGr_ < 1e-6f) cGr_ = 0;
    const float g = dbGain(0.9f * press(ref, thr, slope) - cGr_ + cLevel_);
    x[i] *= 1 - compF_.k + compF_.k * g;
  }
}

/** 오토와우: 세게 칠수록 '와' 하고 필터가 열림 */
void FxPre::wah(float* x, int n, const float* p) {
  bool fresh;
  if (!wahF_.begin(p[kWahOn] > 0, fresh)) return;
  if (fresh) { wEnv_ = wEnv2_ = wIc1_ = wIc2_ = 0; wG_ = 0; wSens_ = p[kWahSens]; wPeak_ = p[kWahPeak]; }
  const float up = slide(6, rate_), down = slide(130, rate_), even = slide(8, rate_), knob = slide(30, rate_);
  for (int s = 0; s < n; s += 8) {
    const int m = std::min(8, n - s);
    approach(wSens_, p[kWahSens], knob * float(m));
    approach(wPeak_, p[kWahPeak], knob * float(m));
    const float sens = expo(2.5f, 50, wSens_), damp = expo(0.75f, 0.14f, wPeak_);  // damp = 1/Q (작을수록 진함)
    // 여는 정도(0~1) → 필터 위치 230Hz ~ 2.6kHz. 8개마다 정하고 사이는 이어 줌
    const float e = 1 - std::exp(-wEnv2_ * sens);
    const float g1 = std::tan(kPi * std::min(expo(230, 2600, e), 0.4f * rate_) / rate_);
    if (wG_ == 0) wG_ = g1;
    const float dg = (g1 - wG_) / float(m);
    const float vol = dbGain(2.5f - 5.5f * wPeak_);  // 진하게 해도 전체 크기가 비슷하게
    const float bp = vol * (0.55f * std::sqrt(damp) + 0.35f), lp = vol * 0.5f;
    for (int i = s; i < s + m; i++) {
      approach(wahF_.k, wahF_.target, smooth_);
      const float a = std::fabs(x[i]);
      wEnv_ += (a - wEnv_) * (a > wEnv_ ? up : down) + kTiny;
      wEnv2_ += (wEnv_ - wEnv2_) * even;
      wG_ += dg;
      // 상태 변수 필터 (빠르게 움직여도 튀지 않는 방식)
      const float in = x[i] + kTiny, h = (in - (wG_ + damp) * wIc1_ - wIc2_) / (1 + wG_ * (wG_ + damp));
      const float v1 = wG_ * h, b = v1 + wIc1_, v2 = wG_ * b, low = v2 + wIc2_;
      wIc1_ = b + v1;
      wIc2_ = low + v2;
      const float y = bp * b + lp * low;
      x[i] += wahF_.k * (y - x[i]);
    }
  }
}

// ---------- IR 뒤 ----------
FxPost::FxPost(double sampleRate) : rate_(float(sampleRate)), smooth_(slide(20, float(sampleRate))) {
  const float ms = 0.001f * rate_;
  chL_.init(int(20 * ms));
  chR_.init(int(20 * ms));
  const int most = int((kDelayMsMax + 10) * ms);
  dlL_.init(most);
  dlR_.init(most);
  spring_ = std::make_unique<fx::Spring>(rate_);
  hall_ = std::make_unique<fx::Hall>(rate_);
  plate_ = std::make_unique<fx::Plate>(rate_);
}
FxPost::~FxPost() = default;

bool FxPost::active(const float* p) const { return fxStereo(p) || chF_.kind || dlF_.kind || rvF_.kind; }

void FxPost::process(float* l, float* r, int n, const float* p) {
  if (!active(p)) return;
  for (int i = 0; i < n; i++) {
    l[i] = safe(l[i]);
    r[i] = safe(r[i]);
  }
  chorus(l, r, n, p);
  delay(l, r, n, p);
  reverb(l, r, n, p);
}

/** 코러스: 음높이가 살짝 흔들리는 소리를 겹쳐 넓고 촉촉하게. 왼쪽·오른쪽이 엇갈려 흔들림 */
void FxPost::chorus(float* l, float* r, int n, const float* p) {
  bool fresh;
  if (!chF_.begin(p[kChorusOn] > 0, fresh)) return;
  const float ms = 0.001f * rate_, hz = expo(0.15f, 5, p[kChorusRate]);
  // 빠를수록 흔들림 폭을 줄임 (빠르기만 올려도 멀미 나는 소리가 되지 않게)
  const float ampT = std::min(5.f, 4 * p[kChorusDepth] / (0.6f + hz)) * ms;
  if (fresh) {
    chL_.clear();
    chR_.clear();
    chLpL_.z = chLpR_.z = 0;
    chAmp_ = ampT;
    chMix_ = p[kChorusMix];
  }
  const float lp = cutoff(9000, rate_), slow = slide(60, rate_), base = 9 * ms;
  for (int i = 0; i < n; i++) {
    approach(chF_.k, chF_.target, smooth_);
    approach(chMix_, p[kChorusMix], smooth_);
    approach(chAmp_, ampT, slow);
    chPhase_ += double(hz / rate_);
    if (chPhase_ >= 1) chPhase_ -= 1;
    const float w = 2 * kPi * float(chPhase_);
    chL_.push(chF_.k * l[i]);  // 켜지는 순간 버퍼에 소리가 뚝 시작되지 않게 들어가는 소리도 서서히
    chR_.push(chF_.k * r[i]);
    const float a = chLpL_.lp(chL_.frac(base + chAmp_ * std::sin(w)) + kTiny, lp);
    const float b = chLpR_.lp(chR_.frac(base + chAmp_ * std::cos(w)) + kTiny, lp);
    // 양 100% = 원래 소리와 흔들린 소리가 반반 (코러스가 가장 진한 자리)
    const float m = 0.25f * kPi * chMix_ * chF_.k, dry = std::cos(m), wet = std::sin(m);
    l[i] = dry * l[i] + wet * a;
    r[i] = dry * r[i] + wet * b;
  }
}

/** 딜레이. 핑퐁 = 메아리가 왼쪽·오른쪽을 오감 (깨끗함), 테이프 = 메아리마다 점점 어둡고 따뜻하게 (살짝 흔들림) */
void FxPost::delay(float* l, float* r, int n, const float* p) {
  bool fresh;
  if (!dlF_.begin(int(p[kDelayType]), fresh)) return;
  const float timeT = p[kDelayMs] * 0.001f * rate_;
  const float fbT = dlF_.kind == kPingPong ? 0.2f + 0.68f * p[kDelayRepeat] : 0.1f + 0.82f * p[kDelayRepeat];
  if (fresh) {
    dlL_.clear();
    dlR_.clear();
    for (auto* f : {&dlHpL_, &dlHpR_, &dlLpL_, &dlLpR_, &dlLp2L_, &dlLp2R_}) f->z = 0;
    ppA_ = ppB_ = int(timeT);
    ppX_ = 0;
    tpT_ = timeT;
    dlFb_ = fbT;
    dlMix_ = p[kDelayMix];
  }
  if (dlF_.kind == kPingPong) {
    const float hp = cutoff(90, rate_), lp = cutoff(7500, rate_), move = 1 / (0.06f * rate_);
    for (int i = 0; i < n; i++) {
      approach(dlF_.k, dlF_.target, smooth_);
      approach(dlFb_, fbT, smooth_);
      approach(dlMix_, p[kDelayMix], smooth_);
      if (ppX_ == 0 && ppA_ != int(timeT)) { ppB_ = int(timeT); ppX_ = move; }  // 시간을 바꾸면 옛 자리에서 새 자리로 겹쳐 넘어감
      float a = dlL_.at(ppA_ - 1), b = dlR_.at(ppA_ - 1);
      if (ppX_ > 0) {
        a += ppX_ * (dlL_.at(ppB_ - 1) - a);
        b += ppX_ * (dlR_.at(ppB_ - 1) - b);
        if ((ppX_ += move) >= 1) { ppA_ = ppB_; ppX_ = 0; }
      }
      a = dlLpL_.lp(dlHpL_.hp(a, hp) + kTiny, lp);
      b = dlLpR_.lp(dlHpR_.hp(b, hp) + kTiny, lp);
      dlL_.push(soften(dlF_.k * 0.5f * (l[i] + r[i]) + dlFb_ * b));
      dlR_.push(dlFb_ * a);
      const float w = dlF_.k * dlMix_;
      l[i] += w * a;
      r[i] += w * b;
    }
    return;
  }
  const float hp = cutoff(130, rate_), lp = cutoff(4200, rate_), lp2 = cutoff(7000, rate_);
  const float glide = slide(150, rate_), ms = 0.001f * rate_;
  for (int i = 0; i < n; i++) {
    approach(dlF_.k, dlF_.target, smooth_);
    approach(dlFb_, fbT, smooth_);
    approach(dlMix_, p[kDelayMix], smooth_);
    tpT_ += std::clamp((timeT - tpT_) * glide, -0.6f, 0.6f);  // 테이프 속도를 바꾸는 것처럼 천천히
    wow_ += 0.55 / double(rate_);
    flutter_ += 6.1 / double(rate_);
    if (wow_ >= 1) wow_ -= 1;
    if (flutter_ >= 1) flutter_ -= 1;
    const float w = 2 * kPi * float(wow_), f = 0.02f * ms * std::sin(2 * kPi * float(flutter_));
    float a = dlL_.frac(tpT_ - 1 + 0.5f * ms * std::sin(w) + f);
    float b = dlR_.frac(tpT_ - 1 + 0.5f * ms * std::sin(w + 0.9f) + f);
    a = dlLp2L_.lp(dlLpL_.lp(dlHpL_.hp(a, hp) + kTiny, lp), lp2);
    b = dlLp2R_.lp(dlLpR_.lp(dlHpR_.hp(b, hp) + kTiny, lp), lp2);
    dlL_.push(tapeSat(dlF_.k * l[i] + dlFb_ * a));
    dlR_.push(tapeSat(dlF_.k * r[i] + dlFb_ * b));
    const float m = 1.2f * dlF_.k * dlMix_;  // 어두운 만큼 조금 크게
    l[i] += m * a;
    r[i] += m * b;
  }
}

void FxPost::reverb(float* l, float* r, int n, const float* p) {
  bool fresh;
  if (!rvF_.begin(int(p[kReverbType]), fresh)) return;
  if (fresh) {
    if (rvF_.kind == kSpring) spring_->clear();
    else if (rvF_.kind == kHall) hall_->clear();
    else plate_->clear();
    rvMix_ = p[kReverbMix];
    rvSize_ = p[kReverbSize];
  }
  approach(rvSize_, p[kReverbSize], slide(60, rate_ / float(n)));
  float *a = wetL_, *b = wetR_;
  // 켜지는 순간 울림에 소리가 뚝 들어가지 않게, 들어가는 소리도 나오는 소리도 서서히
  float k[kFxBlock];
  for (int i = 0; i < n; i++) {
    approach(rvF_.k, rvF_.target, smooth_);
    k[i] = rvF_.k;
    inL_[i] = k[i] * l[i];
    inR_[i] = k[i] * r[i];
  }
  if (rvF_.kind == kSpring) spring_->run(inL_, inR_, a, b, n, expo(0.9f, 3.6f, rvSize_));
  else if (rvF_.kind == kHall) hall_->run(inL_, inR_, a, b, n, expo(1.1f, 7, rvSize_));
  else plate_->run(inL_, inR_, a, b, n, expo(0.6f, 4, rvSize_));
  for (int i = 0; i < n; i++) {
    approach(rvMix_, p[kReverbMix], smooth_);
    const float w = k[i] * rvMix_;
    l[i] += w * a[i];
    r[i] += w * b[i];
  }
}

}  // namespace ptone
