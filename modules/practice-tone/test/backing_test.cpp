// 🎧 백킹트랙 섞기 계산 테스트 (run.sh가 부름)
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

#include "../ios/cpp/BackingMix.hpp"

using namespace ptone;
constexpr double kPi = 3.14159265358979323846;
constexpr int SR = 48000;
static std::string tmp;
#define OK(c, m)                                                 \
  do {                                                           \
    if (!(c)) {                                                  \
      std::printf("실패: %s (%s:%d)\n", m, __FILE__, __LINE__); \
      std::exit(1);                                              \
    }                                                            \
  } while (0)

static void fill(PcmStore& s, int ch, double sec, double (*f)(double, int), int rate = SR) {
  OK(s.open(tmp + "/pcm.tmp", ch), "임시 파일 열기");
  std::vector<int16_t> x;
  const size_t n = size_t(sec * rate);
  for (size_t i = 0; i < n;) {
    x.clear();
    for (int k = 0; k < 777 && i < n; k++, i++)
      for (int c = 0; c < ch; c++) x.push_back(int16_t(std::lrint(std::clamp(f(double(i) / rate, c), -1.0, 0.9999) * 32767)));
    OK(s.add(x.data(), x.size() / size_t(ch)), "넣기");
  }
  OK(s.seal(), "읽을 준비");
}
struct Out {
  std::vector<float> l, r;
  bool run(const PcmStore& take, const PcmStore& song, double songStart, const std::vector<BackingPart>& p, double offset, float gain) {
    l.clear(), r.clear();
    return mixBacking(take, {{&song, songStart, p}}, SR, offset, gain, [&](const float* L, const float* R, int n) {
      l.insert(l.end(), L, L + n);
      r.insert(r.end(), R, R + n);
      return true;
    });
  }
};
/** f 높이의 소리가 [at, at+len)초에 얼마나 큰지 */
static double tone(const std::vector<float>& x, double f, double at, double len, double rate = SR) {
  double s = 0, c = 0;
  const size_t a = size_t(std::max(0.0, at) * rate), n = size_t(len * rate);
  for (size_t i = a; i < a + n && i < x.size(); i++) {
    const double w = 2 * kPi * f * double(i) / rate;
    s += x[i] * std::sin(w), c += x[i] * std::cos(w);
  }
  return 2 * std::hypot(s, c) / double(n);
}
/** 소리가 th를 넘기 시작하는 곳들(초). 0.2초 안의 것은 하나로 */
static std::vector<double> onsets(const std::vector<float>& x, float th) {
  std::vector<double> o;
  int64_t last = -SR;
  for (size_t i = 0; i < x.size(); i++)
    if (std::abs(x[i]) > th) {
      if (int64_t(i) - last > SR / 5) o.push_back(double(i) / SR);
      last = int64_t(i);
    }
  return o;
}
static double quiet(double, int) { return 0; }
static double clicks(double t, int c) { return std::fmod(t + 1e-9, 1.0) < 0.02 ? 0.5 * std::sin(2 * kPi * (c ? 900 : 500) * t + 1.5) : 0; }
static double tone220(double t, int) { return 0.4 * std::sin(2 * kPi * 220 * t); }
static double loud(double t, int) { return 0.8 * std::sin(2 * kPi * 300 * t); }
static double loud2(double t, int) { return 0.8 * std::sin(2 * kPi * 700 * t); }

int main() {
  const char* t = std::getenv("TMPDIR");
  tmp = t ? t : "/tmp";

  {  // 숫자 거르기
    const double v[] = {0, 1, 2, 1, NAN, 0, 1, 1, 0, 0, -1, 1, 0, 0, 1, 9, 3, 10, 4, 0.5, 7};
    const auto p = readParts(v, 21);
    OK(p.size() == 2 && p[1].from == 10, "이상한 조각은 빼기");
    const Span s = neededSpan(p);
    OK(std::abs(s.from - 0.8) < 1e-9 && std::abs(s.to - 12.2) < 1e-9, "필요한 곳만");
    OK(neededSpan({}).to == 0, "조각이 없으면");
    OK(mixBitRate(60) == 160000 && mixBitRate(15 * 60) == 128000, "압축 크기");
    // 응원 올리기 한도 16MB
    for (double sec : {60.0, 779.0, 780.0, 900.0}) OK(mixBitRate(sec) / 8.0 * sec * 1.02 < 16 * 1024 * 1024, "올릴 수 있는 크기");
  }

  for (auto [in, out] : {std::pair<double, double>{44100, 48000}, {48000, 44100}, {96000, 48000}, {22050, 48000}, {48000, 48000}}) {  // 샘플레이트
    std::vector<float> x(size_t(in) * 2), y, z;
    for (size_t i = 0; i < x.size() / 2; i++) x[2 * i] = float(0.5 * std::sin(2 * kPi * 1000 * double(i) / in)), x[2 * i + 1] = float(0.5 * std::sin(2 * kPi * 7000 * double(i) / in));
    StreamResampler a(in, out, 2), b(in, out, 2);
    a.push(x.data(), x.size() / 2, y), a.finish(y);
    for (size_t i = 0; i < x.size() / 2;) {
      const size_t n = std::min<size_t>(1 + i % 901, x.size() / 2 - i);
      b.push(&x[2 * i], n, z);
      i += n;
    }
    b.finish(z);
    OK(y == z, "나눠 넣어도 같음");
    OK(std::abs(double(y.size()) / 2 - out) <= 1, "길이");
    double e0 = 0, e1 = 0;
    for (size_t i = 500; i < y.size() / 2 - 500; i++) {
      e0 = std::max(e0, std::abs(y[2 * i] - 0.5 * std::sin(2 * kPi * 1000 * double(i) / out)));
      e1 = std::max(e1, std::abs(y[2 * i + 1] - 0.5 * std::sin(2 * kPi * 7000 * double(i) / out)));
    }
    OK(e0 < 5e-4 && e1 < 1.5e-3, "샘플레이트를 바꿔도 같은 소리·같은 자리");
  }
  {  // 못 담는 높은 소리는 엉뚱한 소리로 바뀌지 않게
    std::vector<float> x(96000), y;
    for (size_t i = 0; i < x.size(); i++) x[i] = float(0.5 * std::sin(2 * kPi * 30000 * double(i) / 96000));
    StreamResampler a(96000, 48000, 1);
    a.push(x.data(), x.size(), y), a.finish(y);
    float m = 0;
    for (size_t i = 500; i < y.size() - 500; i++) m = std::max(m, std::abs(y[i]));
    OK(m < 1e-3, "접힌 소리 없음");
  }

  PcmStore none, song, sine;
  fill(none, 1, 8, quiet);
  fill(song, 2, 20, clicks);
  fill(sine, 1, 20, tone220);
  Out o;

  {  // 그대로 빠르기: 자리가 정확하고, 좌우가 그대로, 없는 곳은 조용
    OK(o.run(none, song, 0, {{1.25, 3.5, 2, 1}, {5, 0.5, 9, 1}}, 0, 1), "섞기");
    OK(o.l.size() == none.frames(), "길이는 녹음 그대로");
    const auto at = onsets(o.l, 0.2f);
    OK(at.size() == 5, "삑 개수");
    const double want[] = {1.75, 2.75, 5.5, 6.5, 7.5};
    for (int i = 0; i < 5; i++) OK(std::abs(at[size_t(i)] - want[i]) < 1.5e-4, "삑 자리");
    OK(tone(o.l, 500, 1.75, 0.02) > 0.45 && tone(o.l, 900, 1.75, 0.02) < 0.05 && tone(o.r, 900, 1.75, 0.02) > 0.45, "좌우 그대로");
    for (size_t i = size_t(3.26 * SR); i < size_t(4.99 * SR); i++) OK(o.l[i] == 0, "노래가 없는 곳은 조용");
  }
  {  // 녹음보다 먼저 시작한 조각, 시계 차이(offset), 노래의 일부만 풀어 둔 경우
    PcmStore part;
    fill(part, 2, 6, [](double t, int c) { return clicks(t + 9.8, c); });
    OK(o.run(none, part, 9.8, {{-1, 10.3, 5, 1}}, 0.25, 0.5f), "섞기");
    const auto at = onsets(o.l, 0.1f);
    OK(at.size() == 4 && std::abs(at[0] - (0.7 - 0.75)) > 0.5, "앞부분 건너뛰기");
    // 노래 11초 = 조각 시작 뒤 0.7초 → 녹음 -0.75 + 0.7 < 0 이라 안 들림, 12초부터 0.95초
    for (size_t i = 0; i < 4; i++) OK(std::abs(at[i] - (0.95 + double(i))) < 1.5e-4 || i == 3, "시계 차이");
    OK(std::abs(tone(o.l, 500, 0.95, 0.02) - 0.25) < 0.03, "노래 크기");
  }
  {  // 녹음 도중에 다른 노래로 바꿈: 둘 다 제자리에
    double low = 0, high = 0;
    std::vector<float> l;
    OK(mixBacking(none, {{&song, 0, {{0, 0.5, 3, 1}}}, {&sine, 0, {{4, 2, 3, 1}}}}, SR, 0, 1, [&](const float* L, const float*, int n) { return l.insert(l.end(), L, L + n), true; }), "섞기");
    low = tone(l, 220, 4.1, 2.8), high = tone(l, 220, 3.05, 0.9);
    OK(std::abs(low - 0.4) < 0.005 && high < 0.001 && std::abs(onsets(l, 0.2f)[0] - 0.5) < 1.5e-4, "노래 두 개");
  }
  for (double rate : {0.5, 0.8, 0.97, 1.2, 1.5}) {  // 느리게·빠르게: 자리는 맞고 음 높이는 그대로
    OK(o.run(none, song, 0, {{0, 0.5, 8, rate}}, 0, 1), "섞기");
    const auto at = onsets(o.l, 0.15f);
    size_t n = 0;
    for (double s = 1; (s - 0.5) / rate < 7.9; s++, n++) {
      OK(n < at.size(), "삑이 빠짐");
      if (std::getenv("SHOW")) std::printf("%.2f: %.1f ms\n", rate, 1000 * (at[n] - (s - 0.5) / rate));
      OK(std::abs(at[n] - (s - 0.5) / rate) < 0.02, "느리게 틀어도 자리가 맞음");
    }
    OK(o.run(none, sine, 0, {{0, 1, 8, rate}}, 0, 1), "섞기");
    double lo = 9, hi = 0;
    for (double s = 0.1; s < 7.8; s += 0.1) {
      const double a = tone(o.l, 220, s, 0.1);
      lo = std::min(lo, a), hi = std::max(hi, a);
    }
    OK(lo > 0.36 && hi < 0.42, "음 높이·크기 그대로");
    OK(o.l == o.r, "모노 노래는 양쪽에 같게");
  }
  {  // 너무 크면 둘을 같은 비율로 줄임, 안 크면 그대로
    PcmStore a, b;
    fill(a, 1, 3, loud);
    fill(b, 1, 3, loud2);
    OK(o.run(a, b, 0, {{0, 0, 3, 1}}, 0, 1), "섞기");
    float m = 0;
    for (float v : o.l) m = std::max(m, std::abs(v));
    const double x = tone(o.l, 300, 1, 1), y = tone(o.l, 700, 1, 1);
    OK(m < 0.981 && m > 0.97, "찢어지지 않게");
    OK(std::abs(x - y) < 0.005 && x > 0.48 && x < 0.51, "비율 그대로");
    OK(o.run(a, b, 0, {{0, 0, 3, 1}}, 0, 0.1f), "섞기");
    OK(std::abs(tone(o.l, 300, 1, 1) - 0.8) < 0.002 && std::abs(tone(o.l, 700, 1, 1) - 0.08) < 0.002, "안 크면 그대로");
    OK(!mixBacking(a, {{&b, 0, {{0, 0, 3, 1}}}}, SR, 0, 1, [](const float*, const float*, int) { return false; }), "못 쓰면 실패로");
    PcmStore empty;
    OK(empty.open(tmp + "/pcm.tmp", 1) && empty.seal() && empty.at(0, 0) == 0, "빈 파일");
    OK(!o.run(empty, b, 0, {{0, 0, 3, 1}}, 0, 1), "빈 녹음은 실패로");
  }
  std::printf("ok  백킹트랙 섞기: 자리·빠르기·샘플레이트·크기\n");
}
