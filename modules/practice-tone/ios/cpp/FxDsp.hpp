// 🎛 Rig 기본 이펙터 (C++, 아이폰·안드로이드·웹이 같이 씀). 기기 기능 없이 순수 계산만.
// 신호 순서: 입력 게인 → [노이즈 게이트 → 컴프레서 → 오토와우] → NAM → IR → [코러스 → 딜레이 → 리버브] → 음량
//   FxPre  = NAM 앞 (모노),  FxPost = IR 뒤 (스테레오)
// - 꺼 둔 이펙터는 계산하지 않고 소리에 손대지 않음 (전부 꺼져 있으면 숫자 하나도 안 바뀜)
// - 켜고 끄기·종류 바꾸기·노브는 짧게 부드럽게 넘어감 (틱 소리 방지)
// - 메모리는 만들 때 한 번만 잡음. process()는 소리 스레드에서 불러도 됨
// - 메아리·울림은 소리가 돌고 도는 구조라 이상한 숫자(NaN)가 한 번 들어오면 영영 남음 → 들어올 때 0으로 바꿈
// 테스트: modules/practice-tone/test/fx_dsp_test.cpp
#pragma once

#include <memory>
#include <vector>

namespace ptone {

/** 이펙터 설정값 순서. src/tone/fx.ts의 fxValues()와 꼭 같아야 함 (test/web_test.mjs가 개수 확인).
 *  On = 0·1, 나머지는 노브 0~1 (kDelayMs만 밀리초) */
enum FxParam : int {
  kGateOn, kGateAmount,
  kCompOn, kCompSustain, kCompLevel,
  kWahOn, kWahSens, kWahPeak,
  kChorusOn, kChorusRate, kChorusDepth, kChorusMix,
  kDelayType, kDelayMs, kDelayRepeat, kDelayMix,  // 종류: 0 끔 · 1 핑퐁 · 2 테이프
  kReverbType, kReverbSize, kReverbMix,           // 종류: 0 끔 · 1 스프링 · 2 홀 · 3 플레이트
  kFxCount
};
enum DelayKind : int { kPingPong = 1, kTape = 2 };
enum ReverbKind : int { kSpring = 1, kHall = 2, kPlate = 3 };

constexpr int kFxBlock = 128;  // 한 번에 계산하는 최대 개수
constexpr float kDelayMsMin = 60, kDelayMsMax = 1000;

/** 설정값 하나를 쓸 수 있는 범위로 (이상한 숫자면 0 = 끔·최소) */
float cleanFx(int param, double v);
/** 소리가 좌우로 갈라지는 이펙터(코러스·딜레이·리버브)가 켜져 있는지 → 스테레오로 녹음 */
bool fxStereo(const float* p);

namespace fx {

/** 돌림 버퍼 (길이는 2의 거듭제곱). at(0) = 방금 넣은 것 */
class Ring {
 public:
  void init(int maxDelay);
  void clear();
  void push(float x) {
    pos_ = (pos_ + 1) & mask_;
    b_[size_t(pos_)] = x;
  }
  float at(int d) const { return b_[size_t((pos_ - d) & mask_)]; }
  /** 소수점 자리까지 (앞뒤 4개로 매끈하게). d >= 1 */
  float frac(float d) const {
    const int i = int(d);
    const float f = d - float(i);
    const float a = at(i - 1), b = at(i), c = at(i + 1), e = at(i + 2);
    const float c1 = 0.5f * (c - a), c2 = a - 2.5f * b + 2 * c - 0.5f * e, c3 = 0.5f * (e - a) + 1.5f * (b - c);
    return ((c3 * f + c2) * f + c1) * f + b;
  }

 private:
  std::vector<float> b_ = std::vector<float>(4, 0.f);
  int mask_ = 3, pos_ = 0;
};

/** 소리 모양은 그대로 두고 시간만 흩뜨리는 필터 (울림을 촘촘하게) */
struct Allpass {
  Ring r;
  int len = 1;
  void init(int n, int extra = 0) {
    len = n < 1 ? 1 : n;
    r.init(len + extra);
  }
  float run(float x, float g) {
    const float d = r.at(len - 1), v = x - g * d;
    r.push(v);
    return d + g * v;
  }
  /** 길이가 조금씩 흔들리는 것 (d = 지금 길이) */
  float runAt(float x, float g, float d) {
    const float o = r.frac(d - 1), v = x - g * o;
    r.push(v);
    return o + g * v;
  }
};

/** 1차 필터: 낮은 소리만(lp) / 높은 소리만(hp) */
struct OnePole {
  float z = 0;
  float lp(float x, float k) { return z += (x - z) * k; }
  float hp(float x, float k) { return x - (z += (x - z) * k); }
};

struct Biquad {
  float b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0, z1 = 0, z2 = 0;
  float run(float x) {
    const float y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    return y;
  }
};

/** 켜고 끄기 + 종류 바꾸기: 소리를 줄였다가(20ms) 바꾸고 다시 키움. k = 지금 이펙트 소리 크기 0~1 */
struct Fader {
  int kind = 0;
  float k = 0;
  /** 블록마다 한 번. 새로 켜지거나 종류가 바뀌면 fresh가 참 (버퍼를 비울 때). 계산할 것이 없으면 false */
  bool begin(int want, bool& fresh);
  /** 이 블록 동안 향할 크기 */
  float target = 0;
};

class Spring;
class Hall;
class Plate;
}  // namespace fx

class FxPre {
 public:
  explicit FxPre(double rate);
  /** x를 그 자리에서 바꿈. n <= kFxBlock, p = 설정값 kFxCount개 */
  void process(float* x, int n, const float* p);

 private:
  void gate(float* x, int n, const float* p);
  void comp(float* x, int n, const float* p);
  void wah(float* x, int n, const float* p);
  float rate_, smooth_;
  fx::Fader gateF_, compF_, wahF_;
  // 게이트
  float gEnv_ = 0, gGain_ = 1;
  int gHold_ = 0;
  bool gOpen_ = true;
  // 컴프레서
  float cGr_ = 0, cSustain_ = 0, cLevel_ = 0;
  // 오토와우
  float wEnv_ = 0, wEnv2_ = 0, wIc1_ = 0, wIc2_ = 0, wG_ = 0, wSens_ = 0, wPeak_ = 0;
};

class FxPost {
 public:
  explicit FxPost(double rate);
  ~FxPost();
  /** 지금 계산할 것이 있는지 (다 꺼져 있고 꺼지는 중도 아니면 false) */
  bool active(const float* p) const;
  /** l·r을 그 자리에서 바꿈. n <= kFxBlock */
  void process(float* l, float* r, int n, const float* p);
  /** 남은 메아리·울림을 버리고 처음부터 (다음 process에서 버퍼를 비우고 부드럽게 켜짐) */
  void restart() { chF_ = dlF_ = rvF_ = {}; }

 private:
  void chorus(float* l, float* r, int n, const float* p);
  void delay(float* l, float* r, int n, const float* p);
  void reverb(float* l, float* r, int n, const float* p);
  float rate_, smooth_;
  fx::Fader chF_, dlF_, rvF_;
  // 코러스
  fx::Ring chL_, chR_;
  fx::OnePole chLpL_, chLpR_;
  double chPhase_ = 0;
  float chAmp_ = 0, chMix_ = 0;
  // 딜레이 (핑퐁·테이프가 같은 버퍼를 씀)
  fx::Ring dlL_, dlR_;
  fx::OnePole dlHpL_, dlHpR_, dlLpL_, dlLpR_, dlLp2L_, dlLp2R_;
  int ppA_ = 0, ppB_ = 0;  // 핑퐁: 지금 시간, 옮겨 갈 시간
  float ppX_ = 0;          // 0 = 다 옮김(ppA_), 0~1 = ppB_로 옮기는 중
  float tpT_ = 0;          // 테이프: 지금 시간 (천천히 따라감 → 진짜 테이프처럼 음이 휘어짐)
  double wow_ = 0, flutter_ = 0;
  float dlFb_ = 0, dlMix_ = 0;
  // 리버브
  std::unique_ptr<fx::Spring> spring_;
  std::unique_ptr<fx::Hall> hall_;
  std::unique_ptr<fx::Plate> plate_;
  float rvMix_ = 0, rvSize_ = 0;
  float inL_[kFxBlock], inR_[kFxBlock], wetL_[kFxBlock], wetR_[kFxBlock];
};

}  // namespace ptone
