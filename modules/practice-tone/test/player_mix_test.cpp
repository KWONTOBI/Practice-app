// 🎵 노래·메트로놈을 기타 소리와 섞는 곳(PlayerMix.hpp) 테스트 (컴퓨터에서 실행): modules/practice-tone/test/run.sh
#include <chrono>
#include <cstdio>
#include <thread>

#include "../android/src/main/cpp/PlayerMix.hpp"

using ptone::PlayerMix;

static int failures = 0;
#define CHECK(cond, ...) \
  do { if (!(cond)) { failures++; std::printf("실패 (%s:%d) ", __FILE__, __LINE__); std::printf(__VA_ARGS__); std::printf("\n"); } } while (0)

static const double kPi = 3.14159265358979323846;

static std::vector<uint8_t> sine16(int rate, int channels, double sec, double f, double amp) {
  const int n = int(rate * sec);
  std::vector<int16_t> v;
  for (int i = 0; i < n; i++)
    for (int c = 0; c < channels; c++) v.push_back(int16_t(std::lround(32767 * amp * std::sin(2 * kPi * f * i / rate))));
  std::vector<uint8_t> b(v.size() * 2);
  std::memcpy(b.data(), v.data(), b.size());
  return b;
}

/** 다 넣고 끝까지 꺼냄 (1ms씩) */
static std::vector<float> playAll(PlayerMix& m, int slot, const std::vector<uint8_t>& in, int rate, double sec) {
  std::vector<float> all;
  size_t done = 0;
  bool ended = false;
  int64_t last = 0;
  for (int ms = 0; ms < int(sec * 1000) + 400; ms++) {
    if (done < in.size()) done += m.write(slot, in.data() + done, std::min<size_t>(in.size() - done, 4608));
    else if (!ended) m.end(slot), ended = true;
    float out[96] = {};
    m.mix(out, 48);
    all.insert(all.end(), out, out + 96);
    const int64_t at = m.positionUs(slot);
    CHECK(at >= last, "시각이 거꾸로 감");
    last = at;
  }
  CHECK(std::abs(double(last) - sec * 1e6) < 1e6 / rate + 1, "끝난 시각 %lld (%.0f이어야 함)", static_cast<long long>(last), sec * 1e6);
  return all;
}

static void quality(int rate, int channels) {
  PlayerMix m;
  m.run(true);
  const int s = m.open(rate, PlayerMix::kPcm16, channels);
  m.set(s, true, 1.f);
  const double sec = 1.5, f = 997, amp = 0.5;
  const auto out = playAll(m, s, sine16(rate, channels, sec, f, amp), rate, sec);
  // 소리가 시작된 자리부터 원래 사인파와 견줌 (같은 높이·크기·자리여야 함)
  size_t first = 0;
  while (first < out.size() / 2 && std::abs(out[first * 2]) < 1e-3f) first++;
  first = first / 48 * 48;  // mix 한 번은 48개
  double err = 0, sig = 0;
  for (size_t i = 2400; i < 60000; i++) {
    const double want = amp * std::sin(2 * kPi * f * double(i) / 48000);
    err += std::pow(out[(first + i) * 2] - want, 2) + std::pow(out[(first + i) * 2 + 1] - want, 2);
    sig += 2 * want * want;
  }
  const double db = 10 * std::log10(err / sig);
  CHECK(db < -70, "%dHz %d채널: 잡음 %.1f dB", rate, channels, db);
  CHECK(m.shorts() == 0, "%dHz: 끊김 %d", rate, m.shorts());
  m.close(s);
  float x[96] = {};
  m.mix(x, 48);
  CHECK(m.used() == 0, "자리를 안 돌려줌");
}

int main() {
  for (const int rate : {8000, 22050, 32000, 44100, 48000, 96000}) quality(rate, rate == 22050 ? 1 : 2);

  {  // 가득 차면 그만 받고, 멈추면 시각도 멈춤. 볼륨은 부드럽게
    PlayerMix m;
    m.run(true);
    const int s = m.open(48000, PlayerMix::kPcmFloat, 2);
    std::vector<float> one(200000, 0.5f);
    const auto* p = reinterpret_cast<const uint8_t*>(one.data());
    const size_t took = m.write(s, p, one.size() * 4);
    CHECK(took / 8 >= PlayerMix::kFill && took / 8 < PlayerMix::kFill + 600, "받은 양 %zu", took / 8);
    CHECK(m.write(s, p, 8000) == 0, "가득 찼는데 더 받음");
    float out[480] = {};
    m.mix(out, 240);
    CHECK(out[0] == 0 && m.positionUs(s) == 0, "시작 전에 소리가 남");
    m.set(s, true, 1.f);
    m.mix(out, 240);
    CHECK(out[0] == 0.5f && m.positionUs(s) == 5000, "첫 소리 %.2f, %lld", double(out[0]), static_cast<long long>(m.positionUs(s)));
    m.set(s, false, 1.f);
    float jump = 0, last = 0.5f;
    for (int i = 0; i < 4; i++) {
      std::fill(out, out + 480, 0.f);
      m.mix(out, 240);
      for (int k = 0; k < 240; k++) jump = std::max(jump, std::abs(out[k * 2] - last)), last = out[k * 2];
    }
    CHECK(jump < 0.01f && last == 0, "멈출 때 튐 %.3f", double(jump));
    const int64_t at = m.positionUs(s);
    m.mix(out, 240);
    CHECK(m.positionUs(s) == at, "멈췄는데 시각이 감");
    // 이미 있던 소리(기타)에 더함
    m.set(s, true, 0.5f);
    for (int i = 0; i < 4; i++) std::fill(out, out + 480, 0.25f), m.mix(out, 240);
    CHECK(std::abs(out[478] - 0.5f) < 1e-4f, "섞은 값 %.3f", double(out[478]));
    m.close(s);
    CHECK(m.used() == 1, "소리가 끝나기 전에 자리를 비움");
    m.run(false);
    CHECK(m.used() == 0, "엔진이 꺼졌는데 자리가 남음");
    // 엔진이 없을 때 닫으면 바로 비고, 자리가 다 차면 -1
    int last2 = 0;
    for (int i = 0; i < PlayerMix::kSlots; i++) last2 = m.open(44100, PlayerMix::kPcm16, 1);
    CHECK(last2 >= 0 && m.open(44100, PlayerMix::kPcm16, 1) == -1, "자리 수");
    m.close(3);
    CHECK(m.open(44100, PlayerMix::kPcm16, 1) == 3, "빈 자리를 다시 안 씀");
    CHECK(m.open(100, PlayerMix::kPcm16, 1) == -1 && m.open(48000, 10, 2) == -1, "못 받는 소리를 받음");
  }

  {  // 짧은 소리(0.02초)도 끝까지 나고 끝남
    PlayerMix m;
    m.run(true);
    const int s = m.open(22050, PlayerMix::kPcm16, 1);
    m.set(s, true, 1.f);
    const auto out = playAll(m, s, sine16(22050, 1, 0.02, 500, 0.5), 22050, 0.02);
    CHECK(std::any_of(out.begin(), out.end(), [](float v) { return std::abs(v) > 0.4f; }), "짧은 소리가 안 남");
  }

  {  // 여러 스레드: 소리 스레드가 도는 동안 재생기 넷이 열고 닫기를 되풀이
    PlayerMix m;
    m.run(true);
    std::atomic<bool> stop{false};
    std::thread audio([&] {
      float out[96];
      while (!stop) {
        std::fill(out, out + 96, 0.f);
        m.mix(out, 48);
        for (const float v : out) CHECK(std::abs(v) < 4.5f, "이상한 값 %f", double(v));
      }
    });
    std::vector<std::thread> players;
    for (int t = 0; t < 4; t++)
      players.emplace_back([&, t] {
        const auto in = sine16(44100, 2, 0.3, 300 + t * 100, 0.9);
        for (int k = 0; k < 60; k++) {
          const int s = m.open(44100, PlayerMix::kPcm16, 2);
          if (s < 0) {
            std::this_thread::sleep_for(std::chrono::milliseconds(1));
            continue;
          }
          m.set(s, true, 1.f);
          for (size_t done = 0, turns = 0; done < in.size() && turns < 200; turns++) done += m.write(s, in.data() + done, std::min<size_t>(in.size() - done, 4096));
          m.set(s, k % 2 == 0, 0.5f);
          m.positionUs(s);
          if (k % 3 == 0) m.end(s);
          m.close(s);
        }
      });
    for (auto& p : players) p.join();
    stop = true;
    audio.join();
    m.run(false);
    CHECK(m.used() == 0, "남은 자리 %d", m.used());
  }

  if (failures == 0) std::printf("노래 섞기(PlayerMix) 테스트 통과\n");
  return failures ? 1 : 0;
}
