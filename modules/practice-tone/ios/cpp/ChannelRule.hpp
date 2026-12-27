// 🎚 입력 채널 고르기 + 되돌아온 소리 막기 (아이폰·맥·안드로이드가 같이 씀. 기기 기능 없이 계산만 → test/channel_rule_test.cpp)
//
// 왜 필요한가: 오디오 인터페이스 중에는 '내가 내보낸 소리'를 입력 채널로 다시 돌려주는 것이 있음 (모니터 MON, 루프백 Loopback, 믹스 Mix …).
// 자동 고르기가 가장 큰 소리를 따라가면: 소리를 켬 → 내 소리가 그 채널로 돌아옴 → 가장 크니까 그 채널을 고름 → 더 커짐 → 엄청난 잡음.
// - ChannelRule: 입력이 3개 이상이면 자동은 '악기를 꽂는 것이 분명한 채널'만, 모두 섞기는 '되돌림이 분명한 채널'만 빼고 봄.
//   번호를 직접 고르면 어느 채널이든 됨. 자동이 안 듣는 채널에서만 소리가 나면 elsewhere()로 알려 줌
// - HowlGuard: 그래도 소리가 끝없이 커지면 내 소리를 끔 (귀·스피커 보호). 다시 켜거나 채널을 바꾸면 풀림
#pragma once

#include <algorithm>
#include <atomic>
#include <cctype>
#include <cmath>
#include <cstdint>
#include <string>
#include <vector>

namespace ptone {

constexpr int kMaxInputs = 16;  // 살피는 채널 수

/// 채널 이름을 낱말로 나눔 (작은 글자로. "MIC/LINE/HIZ 1" → mic, line, hiz)
inline std::vector<std::string> channelWords(const std::string& name) {
  std::vector<std::string> out(1);
  for (const char ch : name) {
    const unsigned char c = static_cast<unsigned char>(ch);
    if (c < 128 && std::isalpha(c)) out.back() += char(std::tolower(c));
    else if (!out.back().empty()) out.emplace_back();
  }
  if (out.back().empty()) out.pop_back();
  return out;
}

/// 채널 가리기 (비트 0 = 1번). 입력이 3개 이상일 때만 씀
struct InputMasks {
  uint32_t hear = 0;  // 자동이 들음: 1·2번은 이름이 되돌림(모니터·루프백…)이 아니면, 3번부터는 이름이 분명히 마이크·악기 단자일 때만
  uint32_t keep = 0;  // 모두 섞기가 들음: 이름이 되돌림이 아닌 것 다 (이름을 모르거나 번호뿐인 것도)
};
inline InputMasks inputMasks(const std::vector<std::string>& names) {
  auto starts = [](const std::string& w, const char* p) { return w.rfind(p, 0) == 0; };
  InputMasks m;
  for (int c = 0; c < kMaxInputs; c++) {
    bool back = false, jack = false;
    if (size_t(c) < names.size()) {
      for (const std::string& w : channelWords(names[size_t(c)])) {
        back = back || w == "mon" || starts(w, "monitor") || starts(w, "loop") || starts(w, "virtual") || starts(w, "talk") || w == "aux" ||
               w == "mix" || w == "main" || w == "master" || w == "out" || starts(w, "output") || starts(w, "playback") || w == "return" ||
               w == "daw" || starts(w, "stream") || w == "cue" || w == "hp" || starts(w, "headphone");
        jack = jack || starts(w, "mic") || w == "line" || w == "hiz" || w == "hi" || starts(w, "inst") || starts(w, "guitar") || starts(w, "analog");
      }
    }
    if (back) continue;
    m.keep |= 1u << c;
    if (c < 2 || jack) m.hear |= 1u << c;
  }
  return m;
}

/// 입력 채널 고르기 (소리 스레드). 튜너의 자동 고르기(src/tuner/channels.ts)와 같은 방식
class ChannelRule {
 public:
  static constexpr int kAuto = -2;  // 소리가 들어오는 쪽
  static constexpr int kMix = -1;   // 여러 채널 평균

  void setMode(int m) { mode_.store(m, std::memory_order_relaxed); }
  /// 장치가 바뀔 때마다: 채널 이름들 (모르면 빈 목록)
  void setNames(const std::vector<std::string>& names) {
    const InputMasks m = inputMasks(names);
    hear_.store(m.hear, std::memory_order_relaxed);
    keep_.store(m.keep, std::memory_order_relaxed);
  }
  int chosen() const { return chosen_.load(std::memory_order_relaxed); }
  int channels() const { return channels_.load(std::memory_order_relaxed); }

  /// 자동인데 듣는 채널들은 조용하고, 안 듣는 채널(되돌림이 분명한 것은 빼고)에서 소리가 나면 그 채널. 없으면 -1
  int elsewhere() const { return elsewhere_.load(std::memory_order_relaxed); }

  /// 자동이 듣는 채널들 (비트)
  uint32_t hears(int count) const { return masked(hear_, count); }
  /// 모두 섞기가 듣는 채널들 (비트)
  uint32_t mixes(int count) const { return masked(keep_, count); }

  /// 이번에 쓸 채널들 (비트. 여러 개면 평균). rms(c) = 채널 c의 크기
  template <class Rms>
  uint32_t choose(int count, Rms&& rms) {
    count = std::min(std::max(count, 1), kMaxInputs);
    channels_.store(count, std::memory_order_relaxed);
    const int mode = mode_.load(std::memory_order_relaxed);
    if (mode != kAuto || count <= 2) elsewhere_.store(-1, std::memory_order_relaxed);
    if (count == 1) return pick(0);
    if (mode >= 0) return pick(std::min(mode, count - 1));
    if (mode == kMix) {
      chosen_.store(-1, std::memory_order_relaxed);
      return mixes(count);
    }
    const uint32_t hear = hears(count), rest = count > 2 ? mixes(count) & ~hear : 0;
    // 채널별 크기를 부드럽게 따라가다가, 다른 채널이 2배(6dB) 넘게 크면 그쪽으로 (왔다 갔다 방지)
    auto ok = [&](int c) { return c >= 0 && c < count && (hear >> c & 1u); };
    for (int c = 0; c < count; c++) levels_[c] = ((hear | rest) >> c & 1u) ? levels_[c] + (rms(c) - levels_[c]) * 0.25f : 0.f;
    int c0 = chosen();
    if (!ok(c0))
      for (c0 = 0; !ok(c0);) c0++;
    for (int c = 0; c < count; c++)
      if (ok(c) && c != c0 && levels_[c] > kSound && levels_[c] > levels_[c0] * 2) c0 = c;
    // 알려 줄 채널도 스테레오 악기(3·4번)에서 번호가 깜빡이지 않게: 알려 주던 채널에 소리가 있는 동안은 2배 넘게 큰 쪽으로만
    int other = -1;
    if (levels_[c0] <= kSound) {
      auto sounds = [&](int c) { return c >= 0 && c < count && (rest >> c & 1u) && levels_[c] > kSound; };
      const int was = elsewhere();
      if (sounds(was)) other = was;
      for (int c = 0; c < count; c++)
        if (sounds(c) && (other < 0 || levels_[c] > levels_[other] * (other == was ? 2 : 1))) other = c;
    }
    elsewhere_.store(other, std::memory_order_relaxed);
    return pick(c0);
  }

 private:
  static constexpr float kSound = 0.001f;  // -60dB: 이보다 작으면 소리가 없는 것으로
  static uint32_t masked(const std::atomic<uint32_t>& mask, int count) {
    const uint32_t all = count >= kMaxInputs ? (1u << kMaxInputs) - 1 : (1u << std::max(count, 1)) - 1;
    if (count <= 2) return all;  // 채널이 1~2개면 가릴 것이 없음
    const uint32_t m = mask.load(std::memory_order_relaxed) & all;
    return m ? m : 3u;
  }
  uint32_t pick(int c) {
    chosen_.store(c, std::memory_order_relaxed);
    return 1u << c;
  }
  std::atomic<int> mode_{kAuto}, chosen_{0}, channels_{1}, elsewhere_{-1};
  std::atomic<uint32_t> hear_{3u}, keep_{~0u};
  float levels_[kMaxInputs] = {};
};

/// 되돌아온 소리가 끝없이 커지는지 봄. 되돌아온 소리는 한껏 커진 채로 '그대로' 이어지고, 악기 소리는 친 다음부터 줄어듦
/// → 장치에서 잘릴 만큼 크고(±1 넘음), 잘린 뒤에도 꽉 차 있고, 자르기 전 크기가 줄지 않는 것이 0.5초 이어지면 막음.
/// 크기만 보면 안 되는 까닭: 입력 +18dB·음량 +6dB로 세게 치면 멀쩡한 연주도 꽉 참. 장치마다 한 번에 오는 소리 개수가 달라서 50ms씩 모아서 봄
class HowlGuard {
 public:
  /// 소리 스레드: 이제 내보낼 소리. 돌려주는 값이 true면 내보내지 말 것
  bool watch(const float* L, const float* R, int n, double rate) {
    if (reset_.exchange(false, std::memory_order_relaxed)) {
      side_[0] = side_[1] = Side{};
      count_ = run_ = 0;
      top_ = 0;
      tripped_.store(false, std::memory_order_relaxed);
    }
    if (tripped_.load(std::memory_order_relaxed)) return true;
    const int window = std::max(1, int(rate * 0.05));
    for (int i = 0; i < n; i++) {
      side_[0].add(L[i]);
      side_[1].add(R[i]);
      if (++count_ < window) continue;
      if (look()) {
        tripped_.store(true, std::memory_order_relaxed);
        return true;
      }
    }
    return false;
  }
  bool tripped() const { return tripped_.load(std::memory_order_relaxed); }
  /// 다시 들어 보게 (아무 스레드에서나)
  void reset() { reset_.store(true, std::memory_order_relaxed); }

 private:
  static constexpr double kFull = 0.77;   // 잘린 뒤의 실효값 (가장 큰 사인파가 0.71, 네모 파형이 1)
  static constexpr double kSteady = 0.95; // 가장 컸을 때의 95% 밑으로 내려가면 '줄어드는 소리'
  static constexpr int kWindows = 10;     // 50ms × 10 = 0.5초
  struct Side {
    double raw = 0, cut = 0;  // 자르기 전·뒤 제곱의 합
    bool over = false;        // 장치에서 잘릴 만큼 큰 값이 있었는지
    void add(float x) {
      const double p = double(x) * x;
      raw += p;  // 깨진 숫자(NaN)는 여기 그대로 남음
      cut += std::min(p, 1.0);
      over = over || p >= 1;
    }
    bool bad() const { return raw != raw; }
  };
  /// 50ms가 모일 때마다. 막아야 하면 true
  bool look() {
    const Side& s = side_[0].bad() || (!side_[1].bad() && side_[0].raw >= side_[1].raw) ? side_[0] : side_[1];
    const double raw = std::sqrt(s.raw / count_), cut = std::sqrt(s.cut / count_);
    if (s.bad()) run_++;  // 숫자가 깨진 소리도 내보내지 않음
    else if (!s.over || cut <= kFull) run_ = 0, top_ = 0;
    else if (raw < top_ * kSteady) run_ = 1, top_ = raw;  // 줄어드는 소리 → 여기서부터 다시 셈
    else run_++, top_ = std::max(top_, raw);
    side_[0] = side_[1] = Side{};
    count_ = 0;
    return run_ >= kWindows;
  }
  Side side_[2];
  int count_ = 0, run_ = 0;
  double top_ = 0;
  std::atomic<bool> tripped_{false}, reset_{false};
};

}  // namespace ptone
