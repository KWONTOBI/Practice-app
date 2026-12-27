// 🎚 입력 채널 고르기·되돌아온 소리 막기 테스트 (ios/cpp/ChannelRule.hpp)
// 진짜로 있었던 일: 맥에 꽂은 16채널 인터페이스가 내보낸 소리를 3·4번 입력으로 돌려줌 → 소리를 켜면 엄청난 잡음
#include <cstdio>
#include <random>

#include "ChannelRule.hpp"

using namespace ptone;

static int failures = 0;
#define CHECK(ok, ...) \
  do { if (!(ok)) { failures++; std::printf("❌ %s:%d ", __FILE__, __LINE__); std::printf(__VA_ARGS__); std::printf("\n"); } } while (0)

static const std::vector<std::string> kBig = {
  "MIC/LINE/HIZ 1", "MIC/LINE 2", "MON L", "MON R", "VIRTUAL 1", "VIRTUAL 2", "VIRTUAL 3", "VIRTUAL 4",
  "S/PDIF L", "S/PDIF R", "AUX1 L", "AUX1 R", "AUX2 L", "AUX2 R", "TALKBACK 1", "TALKBACK 2"};

static uint32_t low(const std::vector<std::string>& names, int count) {
  ChannelRule r;
  r.setNames(names);
  return r.hears(count);
}

static void testNames() {
  CHECK(low(kBig, 16) == 0b11, "16채널 %x", low(kBig, 16));
  CHECK(low({}, 16) == 0b11, "이름을 모름 %x", low({}, 16));
  CHECK(low({}, 1) == 1 && low({}, 2) == 3 && low(kBig, 2) == 3, "1~2채널은 다");
  CHECK(low({"Some Solo USB 1", "Some Solo USB 2", "Some Solo USB 3", "Some Solo USB 4"}, 4) == 0b11, "번호뿐인 이름");
  CHECK(low({"Mic 1", "Mic 2", "Line 3", "Line 4", "Loopback L", "Loopback R"}, 6) == 0b1111, "단자가 넷 %x", low({"Mic 1", "Mic 2", "Line 3", "Line 4", "Loopback L", "Loopback R"}, 6));
  CHECK(low({"Loopback 1", "Loopback 2", "Mic/Inst 1", "Hi-Z 2"}, 4) == 0b1100, "앞이 되돌림 %x", low({"Loopback 1", "Loopback 2", "Mic/Inst 1", "Hi-Z 2"}, 4));
  CHECK(low({"Main Mix L", "Main Mix R", "Mix 3"}, 3) == 0b11, "다 되돌림이면 1·2번");
  CHECK(low({"Line Out 1", "입력 2", "마이크 3"}, 3) == 0b10, "한글·출력 이름 %x", low({"Line Out 1", "입력 2", "마이크 3"}, 3));
  CHECK(low({"Mono 1", "Mono 2", "Mono Mic 3"}, 3) == 0b111, "mono는 mon이 아님");
}

static uint32_t feed(ChannelRule& r, const std::vector<float>& level, int times = 40) {
  uint32_t use = 0;
  for (int k = 0; k < times; k++) use = r.choose(int(level.size()), [&](int c) { return level[size_t(c)]; });
  return use;
}

static void testChoose() {
  ChannelRule r;
  r.setNames(kBig);
  std::vector<float> lv(16, 0.f);
  lv[1] = 0.1f; lv[2] = lv[3] = 0.9f;
  CHECK(feed(r, lv) == 0b10 && r.chosen() == 1 && r.channels() == 16, "모니터가 더 커도 2번 → %d", r.chosen());
  r.setMode(ChannelRule::kMix);
  CHECK(feed(r, lv) == 0b11 && r.chosen() == -1, "모두 섞기도 1·2번만");
  r.setMode(2);
  CHECK(feed(r, lv) == 0b100 && r.chosen() == 2, "직접 고르면 3번도 됨");
  r.setMode(ChannelRule::kAuto);
  CHECK(feed(r, lv) == 0b10 && r.chosen() == 1, "3번에서 자동으로 돌아옴 → %d", r.chosen());
  r.setMode(30);
  CHECK(feed(r, lv) == 1u << 15, "없는 채널 → 마지막");
  // 장치가 2채널로 바뀜 → 다시 16채널 (규칙이 그대로)
  r.setMode(ChannelRule::kAuto);
  CHECK(feed(r, {0.f, 0.3f}) == 0b10, "2채널");
  CHECK(feed(r, {0.3f}) == 1, "1채널");
  lv = std::vector<float>(16, 0.f);
  lv[0] = 0.2f; lv[15] = 1.f;
  CHECK(feed(r, lv) == 1, "토크백은 안 들음 → %d", r.chosen());
  std::vector<float> many(20, 0.f);
  many[18] = 1.f; many[1] = 0.2f;
  CHECK(feed(r, many) == 0b10 && r.channels() == 16, "20채널이어도 안전");
}

// 인터페이스 흉내: 기타는 1번, 내보낸 소리는 조금 뒤 3·4번으로 돌아옴. 돌려주는 값 = 마지막 1초의 크기
static float loopback(bool oldRule, float gain, bool guard, double* mutedAt = nullptr) {
  constexpr int kBlock = 512, kDelay = 3;
  constexpr double kRate = 48000;
  ChannelRule rule;
  if (!oldRule) rule.setNames(kBig);
  HowlGuard howl;
  std::mt19937 rng(3);
  std::normal_distribution<float> hiss(0, 0.0002f);
  std::vector<std::vector<float>> back(kDelay, std::vector<float>(kBlock, 0.f));
  std::vector<float> levels(16, 0.f), mono(kBlock), out(kBlock);
  int chosen = 0;
  double last = 0;
  const int blocks = int(kRate * 6 / kBlock);
  for (int b = 0; b < blocks; b++) {
    std::vector<float> guitar(kBlock);
    const float amp = b < blocks / 2 ? 0.05f : 0.f;  // 앞 3초만 연주
    for (int i = 0; i < kBlock; i++) guitar[size_t(i)] = amp * float(std::sin(2 * M_PI * 196 * (b * kBlock + i) / kRate)) + hiss(rng);
    const std::vector<float>& ret = back[size_t(b % kDelay)];
    auto rms = [&](int c) {
      const std::vector<float>* v = c == 0 ? &guitar : c == 2 || c == 3 ? &ret : nullptr;
      double s = 0;
      if (v) for (float x : *v) s += double(x) * x;
      return float(std::sqrt(s / kBlock));
    };
    if (oldRule) {  // 고치기 전: 모든 채널에서 가장 큰 쪽
      for (int c = 0; c < 16; c++) levels[size_t(c)] += (rms(c) - levels[size_t(c)]) * 0.25f;
      for (int c = 0; c < 16; c++) if (c != chosen && levels[size_t(c)] > 0.001f && levels[size_t(c)] > levels[size_t(chosen)] * 2) chosen = c;
    } else {
      rule.choose(16, rms);
      chosen = rule.chosen();
    }
    const std::vector<float>& src = chosen == 0 ? guitar : ret;
    for (int i = 0; i < kBlock; i++) out[size_t(i)] = gain * src[size_t(i)];
    const bool mute = guard && howl.watch(out.data(), out.data(), kBlock, kRate);
    if (mute && mutedAt && *mutedAt < 0) *mutedAt = b * kBlock / kRate;
    double s = 0;
    for (int i = 0; i < kBlock; i++) {
      out[size_t(i)] = mute ? 0.f : std::min(1.f, std::max(-1.f, out[size_t(i)]));  // 장치는 ±1에서 잘림
      s += double(out[size_t(i)]) * out[size_t(i)];
    }
    back[size_t(b % kDelay)] = out;
    if (b >= blocks - int(kRate / kBlock)) last = std::max(last, std::sqrt(s / kBlock));
  }
  return float(last);
}

static void testLoop() {
  const float before = loopback(true, 4, false), after = loopback(false, 4, false);
  CHECK(before > 0.9f, "옛 규칙이면 연주를 멈춰도 끝까지 커져 있어야 (시험이 진짜인지) %f", before);
  CHECK(after < 0.01f, "새 규칙이면 연주를 멈추면 조용 %f", after);
  // 이름도 번호도 못 막는 장치라도 HowlGuard가 끔
  double at = -1;
  const float guarded = loopback(true, 4, true, &at);
  CHECK(guarded == 0.f && at > 0 && at < 1.5, "막힘 %f, %.2f초", guarded, at);
  std::printf("   되돌아오는 인터페이스: 옛 규칙 %.2f → 새 규칙 %.4f, 막는 장치 %.2f초 만에\n", before, after, at);
}

static bool trips(float amp, bool square, double sec, int block = 256) {
  HowlGuard g;
  std::vector<float> x(static_cast<size_t>(block));
  bool hit = false;
  long n = 0;
  for (double t = 0; t < sec; t += block / 48000.0) {
    for (float& v : x) {
      const float s = float(std::sin(2 * M_PI * 110 * double(n++) / 48000));
      v = amp * (square ? (s >= 0 ? 1.f : -1.f) : s);
    }
    hit = g.watch(x.data(), x.data(), block, 48000) || hit;
  }
  return hit;
}

static void testGuard() {
  CHECK(!trips(1.f, false, 5), "가장 큰 사인파도 안 막음");
  CHECK(!trips(0.85f, true, 5), "세게 찌그러뜨린 기타 소리(네모 파형 0.85)도 안 막음");
  CHECK(!trips(1.f, true, 0.3), "잠깐 큰 것은 안 막음");
  CHECK(trips(1.f, true, 1), "계속 꽉 찬 소리는 막음");
  CHECK(trips(1.f, true, 1, 4096) && trips(1.f, true, 1, 16), "조각 크기와 상관없음");
  CHECK(trips(20.f, false, 0.15), "아주 크면 빨리 막음");
  HowlGuard g;
  std::vector<float> loud(4800, 1.f), calm(4800, 0.1f), nan(4800, NAN);
  for (int i = 0; i < 6; i++) g.watch(loud.data(), calm.data(), 4800, 48000);
  CHECK(g.tripped(), "한쪽만 커도 막음");
  CHECK(g.watch(calm.data(), calm.data(), 4800, 48000), "막힌 뒤에는 작아져도 그대로 (켜졌다 꺼졌다 하지 않게)");
  g.reset();
  CHECK(!g.watch(calm.data(), calm.data(), 4800, 48000) && !g.tripped(), "다시 켜면 풀림");
  for (int i = 0; i < 3; i++) g.watch(nan.data(), nan.data(), 4800, 48000);
  CHECK(g.tripped(), "깨진 숫자도 막음");
}

int main() {
  testNames();
  testChoose();
  testLoop();
  testGuard();
  std::printf(failures ? "ChannelRule 실패 %d개\n" : "ok  ChannelRule: 되돌아온 입력은 안 듣기·끝없이 커지는 소리 막기\n", failures);
  return failures ? 1 : 0;
}
