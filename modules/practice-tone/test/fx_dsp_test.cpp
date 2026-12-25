// FxDsp(기본 이펙터) 테스트 (컴퓨터에서 실행): modules/practice-tone/test/run.sh
// 1) 설정값 다듬기, 다 끄면 소리가 숫자 하나도 안 바뀌는지, 소리 스레드에서 메모리를 새로 잡지 않는지
// 2) 이펙터마다 할 일을 하는지: 게이트·컴프레서·오토와우·코러스·딜레이 2가지·리버브 3가지
// 3) 노브 끝까지 + 큰 소리에도 터지지 않는지, 이상한 숫자(NaN)가 들어와도 다시 멀쩡해지는지
// 4) 켜고 끄기·종류 바꾸기·노브 돌리기에 틱 소리가 없는지
// 5) 계산 속도 (소리가 사라진 뒤에도 느려지지 않는지)
#include "../ios/cpp/FxDsp.hpp"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <limits>
#include <new>
#include <random>

#if defined(__GNUC__) && !defined(__clang__)
#pragma GCC diagnostic ignored "-Wmismatched-new-delete"  // 아래에서 new·delete를 짝지어 바꿔 놓은 것뿐
#endif
static std::atomic<long> news{0};
void* operator new(std::size_t n) {
  news++;
  if (void* p = std::malloc(n ? n : 1)) return p;
  throw std::bad_alloc();
}
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, std::size_t) noexcept { std::free(p); }

using namespace ptone;
using V = std::vector<float>;

static int failures = 0;
#define CHECK(cond, ...)                                \
  do {                                                  \
    if (!(cond)) {                                      \
      failures++;                                       \
      std::printf("FAIL %s:%d ", __FILE__, __LINE__);   \
      std::printf(__VA_ARGS__);                         \
      std::printf("\n");                                \
    }                                                   \
  } while (0)

static const double kPi = 3.14159265358979;

struct Set {
  float p[kFxCount] = {};
  Set() {
    p[kGateAmount] = 0.4f;
    p[kCompSustain] = p[kCompLevel] = p[kWahSens] = p[kWahPeak] = 0.5f;
    p[kChorusRate] = p[kChorusDepth] = p[kChorusMix] = 0.5f;
    p[kDelayMs] = 375;
    p[kDelayRepeat] = p[kDelayMix] = 0.4f;
    p[kReverbSize] = p[kReverbMix] = 0.4f;
  }
  Set& set(int i, double v) {
    p[i] = cleanFx(i, v);
    return *this;
  }
};

static V sine(double rate, double hz, double sec, double amp) {
  V v(size_t(rate * sec));
  for (size_t i = 0; i < v.size(); i++) v[i] = float(amp * std::sin(2 * kPi * hz * double(i) / rate));
  return v;
}
static V noise(double rate, double sec, double amp, unsigned seed) {
  std::mt19937 g(seed);
  std::uniform_real_distribution<float> d(-1, 1);
  V v(size_t(rate * sec));
  for (auto& x : v) x = float(amp) * d(g);
  return v;
}
static double rms(const V& v, size_t a = 0, size_t b = 0) {
  if (!b) b = v.size();
  double s = 0;
  for (size_t i = a; i < b; i++) s += double(v[i]) * v[i];
  return std::sqrt(s / double(b - a));
}
static double db(double x) { return 20 * std::log10(x + 1e-15); }
static float peak(const V& v, size_t a = 0, size_t b = 0) {
  float m = 0;
  for (size_t i = a; i < (b ? b : v.size()); i++) m = std::max(m, std::isfinite(v[i]) ? std::fabs(v[i]) : 1e30f);
  return m;
}
/** 틱 소리 재기: 매끈한 소리에서는 아주 작고, 갑자기 끊기면 커짐 */
static float rough(const V& v) {
  float m = 0;
  for (size_t i = 2; i < v.size(); i++) m = std::max(m, std::fabs(v[i] - 2 * v[i - 1] + v[i - 2]));
  return m;
}
static void runPre(FxPre& f, V& x, const Set& s) {
  for (size_t i = 0; i < x.size(); i += kFxBlock) f.process(&x[i], int(std::min(x.size() - i, size_t(kFxBlock))), s.p);
}
static void runPost(FxPost& f, V& l, V& r, const Set& s) {
  for (size_t i = 0; i < l.size(); i += kFxBlock) f.process(&l[i], &r[i], int(std::min(l.size() - i, size_t(kFxBlock))), s.p);
}
/** 이 음높이 성분이 얼마나 들어 있는지 */
static double tone(const V& v, double rate, double hz, size_t a, size_t b) {
  double c = 0, s = 0;
  for (size_t i = a; i < b; i++) {
    c += v[i] * std::cos(2 * kPi * hz * double(i) / rate);
    s += v[i] * std::sin(2 * kPi * hz * double(i) / rate);
  }
  return 2 * std::sqrt(c * c + s * s) / double(b - a);
}
/** 켜 둔 상태로 만들기: 켜지는 동안(20ms)이 지나게 조용히 돌림 */
static void warmPost(FxPost& f, double rate, const Set& s) {
  V l(size_t(rate * 0.4 / kFxBlock) * kFxBlock), r = l;
  runPost(f, l, r, s);
}

static void testBasics() {
  const double nan = std::numeric_limits<double>::quiet_NaN(), inf = std::numeric_limits<double>::infinity();
  CHECK(cleanFx(kGateOn, 1) == 1 && cleanFx(kGateOn, 0.2) == 0 && cleanFx(kGateOn, nan) == 0, "켜짐 값");
  CHECK(cleanFx(kDelayType, 2) == 2 && cleanFx(kDelayType, 7) == 2 && cleanFx(kDelayType, -3) == 0 && cleanFx(kDelayType, inf) == 0, "딜레이 종류");
  CHECK(cleanFx(kReverbType, 3) == 3 && cleanFx(kReverbType, 1e9) == 3 && cleanFx(kReverbType, nan) == 0, "리버브 종류");
  CHECK(cleanFx(kDelayMs, 5) == kDelayMsMin && cleanFx(kDelayMs, 1e6) == kDelayMsMax && cleanFx(kDelayMs, nan) == kDelayMsMin, "딜레이 시간");
  CHECK(cleanFx(kReverbMix, 1.5) == 1 && cleanFx(kReverbMix, -1) == 0, "노브");
  Set s;
  CHECK(!fxStereo(s.p) && !fxStereo(Set().set(kCompOn, 1).p), "모노");
  CHECK(fxStereo(Set().set(kChorusOn, 1).p) && fxStereo(Set().set(kDelayType, 1).p) && fxStereo(Set().set(kReverbType, 1).p), "스테레오");

  // 다 끄면: 켰다 끈 뒤에도 숫자 하나도 안 바뀜 (이상한 숫자도 그대로 = 손대지 않음)
  FxPre pre(48000);
  FxPost post(48000);
  Set on;
  on.set(kGateOn, 1).set(kCompOn, 1).set(kWahOn, 1).set(kChorusOn, 1).set(kDelayType, 2).set(kReverbType, 2);
  V x = noise(48000, 0.5, 0.5, 1), l = x, r = x;
  runPre(pre, l, on);
  runPost(post, l, r, on);
  V tail(48000), tail2 = tail;
  runPre(pre, tail, s);
  runPost(post, tail, tail2, s);
  CHECK(!post.active(s.p), "다 꺼졌으면 계산하지 않기");
  l = r = x;
  runPre(pre, l, s);
  runPost(post, l, r, s);
  CHECK(l == x && r == x, "다 끄면 소리가 그대로여야 함");

  // 소리 스레드에서 메모리를 새로 잡지 않기: 모든 종류를 오가며
  const long before = news.load();
  for (int k = 0; k < 400; k++) {
    Set& q = on;
    q.p[kDelayType] = float(k / 20 % 3);
    q.p[kReverbType] = float(k / 20 % 4);
    q.p[kChorusOn] = q.p[kWahOn] = q.p[kCompOn] = q.p[kGateOn] = float(k / 30 % 2);
    pre.process(l.data(), kFxBlock, q.p);
    post.process(l.data(), r.data(), kFxBlock, q.p);
  }
  CHECK(news.load() == before, "process()에서 메모리를 %ld번 잡음", news.load() - before);
  std::printf("ok  기본: 설정값 다듬기 · 다 끄면 그대로 · 소리 스레드에서 메모리 안 잡음\n");
}

static void testGate(double rate) {
  Set s;
  s.set(kGateOn, 1);
  const size_t half = size_t(rate / 2);
  // 치지 않을 때 나는 작은 잡음(-65dB)은 사라짐
  FxPre f(rate);
  V x = noise(rate, 1.5, 0.0005, 2);
  const double in = rms(x);
  runPre(f, x, s);
  CHECK(db(rms(x, half * 2)) < db(in) - 50, "잡음이 %.1f dB만 줄어듦", db(rms(x, half * 2)) - db(in));
  // 닫혀 있다가 치면 바로 열림: 3ms 뒤부터는 그대로
  V note = sine(rate, 82, 0.5, 0.2), keep = note;
  runPre(f, note, s);
  double worst = 0;
  for (size_t i = size_t(rate * 0.006); i < note.size(); i++) worst = std::max(worst, double(std::fabs(note[i] - keep[i])));
  CHECK(worst < 0.004, "여는 속도: 0.006초 뒤에도 %.4f 다름", worst);
  // 낮은 음이 서서히 사라질 때 한 번만 닫힘 (덜덜거리지 않음)
  FxPre g(rate);
  V fall = sine(rate, 41, 4, 0.3);
  for (size_t i = 0; i < fall.size(); i++) fall[i] *= float(std::exp(-3.5 * double(i) / rate));
  V out = fall;
  runPre(g, out, s);
  int turns = 0;
  bool open = true;
  const size_t win = size_t(rate / 20);
  for (size_t i = 0; i + win <= out.size(); i += win) {
    const double k = rms(out, i, i + win) / rms(fall, i, i + win);
    if (open && k < 0.3) { open = false; turns++; }
    if (!open && k > 0.7) { open = true; turns++; }
  }
  CHECK(turns == 1, "사라지는 소리에서 %d번 바뀜 (한 번만 닫혀야 함)", turns);
  // 노브를 올릴수록 더 큰 소리까지 막음
  for (double amt : {0.0, 1.0}) {
    FxPre h(rate);
    V y = sine(rate, 200, 1, 0.01);  // -40dB
    runPre(h, y, Set().set(kGateOn, 1).set(kGateAmount, amt));
    const double left = db(rms(y, half) / (0.01 / std::sqrt(2)));
    CHECK(amt == 0 ? left > -0.1 : left < -50, "게이트 노브 %.0f: %.1f dB", amt, left);
  }
}

static void testComp(double rate) {
  auto level = [&](double sustain, double knob, double amp) {
    FxPre f(rate);
    V x = sine(rate, 220, 1.5, amp);
    const double in = rms(x, x.size() / 2);
    runPre(f, x, Set().set(kCompOn, 1).set(kCompSustain, sustain).set(kCompLevel, knob));
    return std::pair(db(rms(x, x.size() / 2)), db(in));
  };
  double before = 1e9;
  for (double s : {0.0, 0.5, 1.0}) {
    const auto [loud, loudIn] = level(s, 0.5, 0.5);
    const auto [soft, softIn] = level(s, 0.5, 0.05);
    const double range = loud - soft;  // 원래 20dB 차이
    CHECK(range < before - 2 || (s == 0 && range < 19), "서스테인 %.1f: 크기 차이 %.1f dB", s, range);
    const auto [usual, usualIn] = level(s, 0.5, 0.2);  // 보통 세기로 친 소리는 켜나 끄나 비슷
    CHECK(std::fabs(usual - usualIn) < 2 && loud < loudIn + 0.5, "서스테인 %.1f: 켜면 %.1f dB, 큰 소리는 %.1f dB 달라짐", s, usual - usualIn, loud - loudIn);
    CHECK(soft >= softIn - 0.5, "서스테인 %.1f: 작은 소리가 더 작아짐 %.1f", s, soft - softIn);
    before = range;
  }
  CHECK(before < 9, "서스테인 끝: 20dB 차이가 %.1f dB로", before);
  const double up = level(0.5, 1, 0.1).first - level(0.5, 0, 0.1).first;
  CHECK(std::fabs(up - 24) < 0.3, "크기 노브 끝에서 끝까지 %.1f dB", up);
  FxPre f(rate);
  V x(size_t(rate / 2));
  runPre(f, x, Set().set(kCompOn, 1).set(kCompSustain, 1));
  CHECK(peak(x) == 0, "조용할 때 소리가 생김");
}

static void testWah(double rate) {
  // 세게 칠수록 높은 소리가 더 통과함 (필터가 열림)
  auto bright = [&](double amp, double sens) {
    FxPre f(rate);
    V x(size_t(rate * 0.6));
    for (size_t i = 0; i < x.size(); i++)
      for (int h = 1; h <= 16; h++) x[i] += float(amp / 4 / std::sqrt(h) * std::sin(2 * kPi * 147 * h * double(i) / rate + h * h));
    runPre(f, x, Set().set(kWahOn, 1).set(kWahSens, sens));
    const size_t a = x.size() / 2;
    return db(tone(x, rate, 147 * 11, a, x.size())) - db(tone(x, rate, 147, a, x.size()));
  };
  const double soft = bright(0.03, 0.5), loud = bright(0.8, 0.5);
  CHECK(loud > soft + 12, "세게 치면 더 열려야 함: 작게 %.1f, 크게 %.1f dB", soft, loud);
  CHECK(bright(0.2, 1) > bright(0.2, 0) + 6, "민감도를 올리면 더 잘 열려야 함");
  // 낮은 음(베이스)이 사라지지 않음
  for (double peakKnob : {0.0, 0.5, 1.0}) {
    FxPre f(rate);
    V x = sine(rate, 55, 1, 0.4);
    runPre(f, x, Set().set(kWahOn, 1).set(kWahPeak, peakKnob));
    const double d = db(rms(x, x.size() / 2)) - db(0.4 / std::sqrt(2));
    CHECK(d > -11 && d < 4, "베이스 낮은 음: 진하기 %.1f에서 %.1f dB", peakKnob, d);
  }
}

static void testChorus(double rate) {
  FxPost f(rate);
  Set s;
  s.set(kChorusOn, 1);
  V l = sine(rate, 440, 4, 0.3), r = l;
  const V dry = l;
  runPost(f, l, r, s);
  V diff = l;
  for (size_t i = 0; i < l.size(); i++) diff[i] = l[i] - r[i];
  CHECK(rms(diff) > 0.05 * rms(l), "왼쪽·오른쪽이 달라야 함");
  CHECK(std::fabs(db(rms(l)) - db(rms(dry))) < 2.5 && std::fabs(db(rms(r)) - db(rms(dry))) < 2.5, "크기: L %.1f R %.1f dB", db(rms(l)) - db(rms(dry)), db(rms(r)) - db(rms(dry)));
  // 양 0이면 원래 소리 그대로
  FxPost g(rate);
  V a = dry, b = dry;
  runPost(g, a, b, Set().set(kChorusOn, 1).set(kChorusMix, 0));
  float most = 0;
  for (size_t i = 0; i < a.size(); i++) most = std::max(most, std::fabs(a[i] - dry[i]));
  CHECK(most < 1e-6f, "양 0인데 %.6f 다름", double(most));
  // 음이 흔들리는 폭: 깊이 끝이어도 반음의 절반(50센트)을 넘지 않음 (음치처럼 들리지 않게)
  for (double knob : {0.0, 0.5, 1.0}) {
    const double hz = 0.15 * std::pow(5 / 0.15, knob), amp = std::min(5.0, 4 / (0.6 + hz)) * 0.001;
    CHECK(1200 * std::log2(1 + 2 * kPi * hz * amp) < 50, "빠르기 %.1f: %.0f센트 흔들림", knob, 1200 * std::log2(1 + 2 * kPi * hz * amp));
  }
}

static void testPingPong(double rate) {
  for (double ms : {60.0, 375.0, 1000.0}) {
    FxPost f(rate);
    Set s;
    s.set(kDelayType, kPingPong).set(kDelayMs, ms).set(kDelayRepeat, 0.5).set(kDelayMix, 1);
    warmPost(f, rate, s);
    V l(size_t(rate * (ms * 0.005 + 0.1))), r = l;
    l[0] = r[0] = 0.5f;
    runPost(f, l, r, s);
    const double t = double(int(float(ms) * 0.001f * float(rate)));
    auto near = [&](const V& v, int k) { return double(peak(v, size_t(t * k - 0.004 * rate), size_t(t * k + 0.004 * rate))); };
    CHECK(near(l, 1) > 0.15 && near(r, 1) < 0.001, "%.0fms 첫 메아리는 왼쪽만: L %.3f R %.4f", ms, near(l, 1), near(r, 1));
    CHECK(near(r, 2) > 0.03 && near(l, 2) < 0.001, "%.0fms 둘째는 오른쪽만: L %.4f R %.3f", ms, near(l, 2), near(r, 2));
    CHECK(near(l, 3) > 0.008 && near(r, 3) < 0.001, "%.0fms 셋째는 다시 왼쪽", ms);
    size_t at = 0;
    for (size_t i = size_t(t * 0.5); i < size_t(t * 1.5); i++)
      if (std::fabs(l[i]) > std::fabs(l[at]) || !at) at = i;
    CHECK(std::fabs(double(at) - t) <= 2, "%.0fms 첫 메아리 시간: %.0f 대신 %zu", ms, t, at);
  }
}

static void testTape(double rate) {
  FxPost f(rate);
  Set s;
  s.set(kDelayType, kTape).set(kDelayMs, 300).set(kDelayRepeat, 0.6).set(kDelayMix, 1);
  warmPost(f, rate, s);
  V l(size_t(rate * 1.6)), r = l;
  l[0] = r[0] = 0.5f;
  runPost(f, l, r, s);
  double bright[3], size[3];
  for (int k = 1; k <= 3; k++) {
    const size_t a = size_t((0.3 * k - 0.02) * rate), b = size_t((0.3 * k + 0.04) * rate);
    size[k - 1] = rms(l, a, b);
    double hi = 0;
    for (size_t i = a + 1; i < b; i++) hi += std::pow(double(l[i] - l[i - 1]) * rate, 2);
    bright[k - 1] = std::sqrt(hi / double(b - a)) / size[k - 1];
  }
  CHECK(size[0] > size[1] && size[1] > size[2] && size[2] > 0, "메아리가 점점 작아져야 함");
  CHECK(bright[1] < bright[0] * 0.95 && bright[2] < bright[1] * 0.98, "메아리가 점점 어두워져야 함 %.0f %.0f %.0f", bright[0], bright[1], bright[2]);
  size_t at = size_t(0.2 * rate);
  for (size_t i = at; i < size_t(0.4 * rate); i++)
    if (std::fabs(l[i]) > std::fabs(l[at])) at = i;
  CHECK(std::fabs(double(at) / rate - 0.3) < 0.0015, "첫 메아리 시간 %.4f초", double(at) / rate);
  // 되풀이 끝까지 올리고 계속 쳐도 넘치지 않고, 그만 치면 줄어듦
  FxPost g(rate);
  s.set(kDelayRepeat, 1).set(kDelayMs, 60);
  V a = noise(rate, 6, 0.9, 3), b = a;
  runPost(g, a, b, s);
  CHECK(peak(a) < 4, "되풀이 끝: %.2f", double(peak(a)));
  V q(size_t(rate * 6)), q2 = q;
  runPost(g, q, q2, s);
  CHECK(rms(q, q.size() * 5 / 6) < 0.01 * rms(q, 0, q.size() / 6), "그만 치면 줄어들어야 함");
}

struct Tail { double rt, corr, left, right; };
static Tail measure(double rate, int kind, double size) {
  FxPost f(rate);
  Set s;
  s.set(kReverbType, kind).set(kReverbSize, size).set(kReverbMix, 1);
  warmPost(f, rate, s);
  V l(size_t(rate * 7)), r = l;
  l[0] = r[0] = 1;
  runPost(f, l, r, s);
  l[0] = r[0] = 0;
  std::vector<double> e(l.size() + 1);
  double lr = 0, ll = 0, rr = 0;
  for (size_t i = l.size(); i-- > 0;) {
    e[i] = e[i + 1] + double(l[i]) * l[i] + double(r[i]) * r[i];
    lr += double(l[i]) * r[i];
    ll += double(l[i]) * l[i];
    rr += double(r[i]) * r[i];
  }
  size_t a = 0, b = 0;
  while (e[a] > e[0] * std::pow(10, -0.5)) a++;
  while (b < l.size() && e[b] > e[0] * std::pow(10, -3.5)) b++;  // -5 ~ -35dB 사이로 잼
  return {2 * double(b - a) / rate, lr / std::sqrt(ll * rr), std::sqrt(ll), std::sqrt(rr)};
}
static void testReverb(double rate) {
  const char* name[] = {"", "스프링", "홀", "플레이트"};
  const double lo[] = {0, 0.9, 1.1, 0.6}, hi[] = {0, 3.6, 7, 4};
  for (int kind = kSpring; kind <= kPlate; kind++) {
    for (double size : {0.0, 0.5, 1.0}) {
      if (size == 1.0 && kind == kHall) continue;  // 7초 → 재는 데 오래 걸려서 건너뜀
      const double want = lo[kind] * std::pow(hi[kind] / lo[kind], size);
      const Tail t = measure(rate, kind, size);
      CHECK(t.rt > want * 0.7 && t.rt < want * 1.35, "%s %.0fHz 크기 %.1f: 울림 %.2f초 (바란 것 %.2f초)", name[kind], rate, size, t.rt, want);
      CHECK(std::fabs(t.corr) < 0.75, "%s: 왼쪽·오른쪽이 너무 비슷함 %.2f", name[kind], t.corr);
      CHECK(std::fabs(db(t.left) - db(t.right)) < 2, "%s: 한쪽으로 쏠림 L %.1f R %.1f", name[kind], db(t.left), db(t.right));
    }
    // 소리 크기: 양 100%면 울림이 원래 소리와 비슷한 크기 (종류를 바꿔도 크게 튀지 않게)
    FxPost f(rate);
    Set s;
    s.set(kReverbType, kind).set(kReverbSize, 0.5).set(kReverbMix, 1);
    V x(size_t(rate * 3));
    for (size_t i = 0; i < x.size(); i++) {
      const double at = double(i) / rate / 0.3, t = std::fmod(at, 1) * 0.3, hz = 110 * std::pow(2, (int(at) * 5 % 17) / 12.0);
      for (int h = 1; h <= 8; h++) x[i] += float(0.2 / h * std::exp(-4 * t) * std::sin(2 * kPi * hz * h * t));
    }
    V l = x, r = x;
    runPost(f, l, r, s);
    for (size_t i = 0; i < x.size(); i++) l[i] -= x[i];
    const double wet = db(rms(l)) - db(rms(x));
    CHECK(wet > -7 && wet < 2.5, "%s: 울림 크기 %.1f dB", name[kind], wet);
  }
  // 스프링: 높은 소리가 더 늦게 도착 ('띠용')
  auto arrive = [&](double hz) {
    FxPost f(rate);
    Set s;
    s.set(kReverbType, kSpring).set(kReverbSize, 0).set(kReverbMix, 1);
    warmPost(f, rate, s);
    V l(size_t(rate * 0.4)), r = l;
    V burst = l;
    for (size_t i = 0; i < size_t(0.02 * rate); i++) burst[i] = float(0.3 * std::sin(2 * kPi * hz * double(i) / rate) * std::pow(std::sin(kPi * double(i) / (0.02 * rate)), 2));
    l = r = burst;
    runPost(f, l, r, s);
    double best = 0, when = 0;
    const size_t w = size_t(0.005 * rate);
    for (size_t i = 0; i + w < size_t(0.075 * rate); i += w / 4) {  // 첫 번째 도착만
      double e = 0;
      for (size_t j = i; j < i + w; j++) e += std::pow(double(l[j] - burst[j]), 2);
      if (e > best) { best = e; when = double(i) / rate; }
    }
    return when;
  };
  const double low = arrive(500), high = arrive(3000);
  CHECK(high > low + 0.004, "스프링: 500Hz %.3f초, 3000Hz %.3f초", low, high);
}

/** 노브 끝까지·큰 소리·이상한 숫자 */
static void testRobust(double rate) {
  const float nan = std::numeric_limits<float>::quiet_NaN(), inf = std::numeric_limits<float>::infinity();
  for (double knob : {0.0, 1.0})
    for (int d = 0; d <= 2; d++)
      for (int v = 0; v <= 3; v++) {
        Set s;
        for (int i = 0; i < kFxCount; i++) s.set(i, i == kDelayMs ? (knob ? 1000 : 60) : knob);
        s.set(kGateOn, 1).set(kCompOn, 1).set(kWahOn, 1).set(kChorusOn, 1).set(kDelayType, d).set(kReverbType, v);
        FxPre pre(rate);
        FxPost post(rate);
        V x = noise(rate, 1.2, 1, 5), r;
        for (size_t i = 0; i < x.size() / 2; i++) x[i] = i / 200 % 2 ? 1.f : -1.f;  // 네모난 큰 소리
        runPre(pre, x, s);
        r = x;
        runPost(post, x, r, s);
        CHECK(peak(x) < 40 && peak(r) < 40, "노브 %.0f 딜레이 %d 리버브 %d: %.1f", knob, d, v, double(std::max(peak(x), peak(r))));
        // 이상한 숫자 한 줌 → 그 뒤에는 다시 멀쩡
        V bad(kFxBlock), bad2;
        bad[3] = nan;
        bad[9] = inf;
        bad[20] = 1e30f;
        bad[40] = -inf;
        bad2 = bad;
        runPre(pre, bad, s);
        runPost(post, bad, bad2, s);
        V y = sine(rate, 200, 0.5, 0.2), y2 = y;
        runPost(post, y, y2, s);
        runPre(pre, y2, s);
        CHECK(peak(bad) < 1e3 && peak(y) < 40 && peak(y2) < 1e3 && rms(y) > 0, "이상한 숫자 뒤에 소리가 망가짐 (딜레이 %d 리버브 %d)", d, v);
      }
  // 128개보다 작게 나눠 불러도 멀쩡
  Set s;
  s.set(kGateOn, 1).set(kCompOn, 1).set(kWahOn, 1).set(kChorusOn, 1).set(kDelayType, 2).set(kReverbType, 1);
  FxPre pre(rate), preB(rate);
  FxPost post(rate), postB(rate);
  V l = sine(rate, 200, 1, 0.3), r, a = l, b;
  runPre(preB, a, s);
  b = a;
  runPost(postB, a, b, s);
  const int cut[] = {1, 17, 64, 5, 128, 33};
  for (size_t i = 0, k = 0; i < l.size(); k++) {
    const int n = int(std::min(l.size() - i, size_t(cut[k % 6])));
    pre.process(&l[i], n, s.p);
    r.assign(l.begin() + long(i), l.begin() + long(i) + n);
    post.process(&l[i], r.data(), n, s.p);
    i += size_t(n);
  }
  CHECK(std::fabs(db(rms(l)) - db(rms(a))) < 0.5, "나눠 불렀을 때 크기 %.2f dB 다름", db(rms(l)) - db(rms(a)));
}

/** 켜고 끄기·종류·노브를 연주 중에 바꿔도 틱 소리가 없는지 */
static void testClicks(double rate) {
  struct Move { const char* name; int id; double from, to; };
  const Move moves[] = {
      {"게이트", kGateOn, 0, 1},       {"컴프", kCompOn, 0, 1},          {"컴프 서스테인", kCompSustain, 0, 1}, {"컴프 크기", kCompLevel, 0, 1},
      {"와우", kWahOn, 0, 1},          {"와우 민감도", kWahSens, 0, 1},  {"와우 진하기", kWahPeak, 0, 1},       {"코러스", kChorusOn, 0, 1},
      {"코러스 빠르기", kChorusRate, 0, 1}, {"코러스 깊이", kChorusDepth, 0, 1}, {"코러스 양", kChorusMix, 0, 1},
      {"핑퐁", kDelayType, 0, 1},      {"테이프", kDelayType, 0, 2},     {"핑퐁↔테이프", kDelayType, 1, 2},     {"딜레이 시간(핑퐁)", kDelayMs, 200, 600},
      {"딜레이 시간(테이프)", -kDelayMs, 200, 600}, {"되풀이", kDelayRepeat, 0, 1}, {"딜레이 양", kDelayMix, 0, 1},
      {"스프링", kReverbType, 0, 1},   {"홀", kReverbType, 0, 2},        {"플레이트", kReverbType, 0, 3},       {"스프링↔홀", kReverbType, 1, 2},
      {"홀↔플레이트", kReverbType, 2, 3}, {"리버브 크기", kReverbSize, 0, 1}, {"리버브 양", kReverbMix, 0, 1},
  };
  for (const Move& m : moves) {
    const int id = std::abs(m.id);
    Set s;
    // 노브를 볼 때는 그 이펙터를 켜 둠
    if (id > kCompOn && id <= kCompLevel) s.set(kCompOn, 1);
    if (id > kWahOn && id <= kWahPeak) s.set(kWahOn, 1);
    if (id > kChorusOn && id <= kChorusMix) s.set(kChorusOn, 1);
    if (id > kDelayType && id <= kDelayMix) s.set(kDelayType, m.id < 0 ? kTape : kPingPong);
    if (id > kReverbType) s.set(kReverbType, kHall);
    FxPre pre(rate);
    FxPost post(rate);
    V x = sine(rate, 150, 3, 0.4), l = x, r = x;
    const float smooth = rough(x);
    for (size_t i = 0; i < x.size(); i += kFxBlock) {
      s.set(id, size_t(double(i) / rate / 0.23) % 2 ? m.to : m.from);
      const int n = int(std::min(x.size() - i, size_t(kFxBlock)));
      pre.process(&l[i], n, s.p);
      std::copy(l.begin() + long(i), l.begin() + long(i) + n, r.begin() + long(i));
      post.process(&l[i], &r[i], n, s.p);
    }
    const float got = std::max(rough(l), rough(r)) * float(rate / 48000);
    CHECK(got < 0.004f + smooth * 4, "%s 바꿀 때 틱: %.4f (매끈한 소리 %.5f)", m.name, double(got), double(smooth));
  }
}

static void testSpeed() {
  const double rate = 48000, sec = 6;
  Set s;
  s.set(kGateOn, 1).set(kCompOn, 1).set(kWahOn, 1).set(kChorusOn, 1).set(kDelayType, kTape).set(kDelayRepeat, 0.2);
  const char* name[] = {"", "스프링", "홀", "플레이트"};
  std::printf("ok  계산 속도 (이펙터 다 켬, 이 컴퓨터 CPU 한 개 중):");
  for (int kind = kSpring; kind <= kPlate; kind++) {
    s.set(kReverbType, kind).set(kReverbSize, 0);
    FxPre pre(rate);
    FxPost post(rate);
    auto once = [&](V x) {
      V r = x;
      const auto t0 = std::chrono::steady_clock::now();
      runPre(pre, x, s);
      r = x;
      runPost(post, x, r, s);
      return std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count() / sec * 100;
    };
    const double busy = once(noise(rate, sec, 0.3, 7));
    once(V(size_t(rate * sec)));  // 울림이 다 사라질 때까지
    const double quiet = once(V(size_t(rate * sec)));
    CHECK(busy < 25, "%s: 너무 느림 %.1f%%", name[kind], busy);
    CHECK(quiet < busy * 2.5 + 1, "%s: 조용할 때 더 느려짐 %.1f%% → %.1f%%", name[kind], busy, quiet);
    std::printf(" %s %.1f%% (조용할 때 %.1f%%)", name[kind], busy, quiet);
  }
  std::printf("\n");
}

int main() {
  testBasics();
  for (double rate : {44100.0, 48000.0, 96000.0}) {
    testGate(rate);
    testComp(rate);
    testWah(rate);
    testChorus(rate);
    testPingPong(rate);
    testTape(rate);
    testReverb(rate);
    testRobust(rate);
    testClicks(rate);
  }
  testRobust(16000);  // 블루투스 마이크처럼 낮은 속도에서도 멀쩡
  if (!failures) std::printf("ok  이펙터 7종 × 44.1·48·96kHz: 하는 일 · 노브 끝 · NaN · 틱 소리 없음\n");
  testSpeed();
  if (failures) {
    std::printf("%d개 실패\n", failures);
    return 1;
  }
  return 0;
}
