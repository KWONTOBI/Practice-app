// 🎚 입력 채널 고르기 + 되돌아온 소리 막기 (아이폰·맥·안드로이드가 같이 씀. 기기 기능 없이 계산만 → test/channel_rule_test.cpp)
//
// 왜 필요한가: 오디오 인터페이스 중에는 '내가 내보낸 소리'를 입력 채널로 다시 돌려주는 것이 있음 (모니터 MON, 루프백 Loopback, 믹스 Mix …).
// 자동 고르기가 가장 큰 소리를 따라가면: 소리를 켬 → 내 소리가 그 채널로 돌아옴 → 가장 크니까 그 채널을 고름 → 더 커짐 → 엄청난 잡음.
// - ChannelRule: 입력이 3개 이상이면 자동·모두 섞기는 '악기를 꽂는 채널'만 봄. 번호를 직접 고르면 어느 채널이든 됨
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

/// 자동으로 들어도 되는 채널들 (비트 0 = 1번). 입력이 3개 이상일 때만 쓰는 규칙:
/// 1·2번은 이름이 되돌림(모니터·루프백…)이 아니면, 3번부터는 이름이 분명히 마이크·악기 단자일 때만
inline uint32_t inputsToHear(const std::vector<std::string>& names) {
  auto starts = [](const std::string& w, const char* p) { return w.rfind(p, 0) == 0; };
  uint32_t mask = 0;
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
    if (!back && (c < 2 || jack)) mask |= 1u << c;
  }
  return mask;
}

/// 입력 채널 고르기 (소리 스레드). 튜너의 자동 고르기(src/tuner/channels.ts)와 같은 방식
class ChannelRule {
 public:
  static constexpr int kAuto = -2;  // 소리가 들어오는 쪽
  static constexpr int kMix = -1;   // 여러 채널 평균

  void setMode(int m) { mode_.store(m, std::memory_order_relaxed); }
  /// 장치가 바뀔 때마다: 채널 이름들 (모르면 빈 목록)
  void setNames(const std::vector<std::string>& names) { hear_.store(inputsToHear(names), std::memory_order_relaxed); }
  int chosen() const { return chosen_.load(std::memory_order_relaxed); }
  int channels() const { return channels_.load(std::memory_order_relaxed); }

  /// 자동·모두 섞기가 듣는 채널들 (비트)
  uint32_t hears(int count) const {
    const uint32_t all = count >= kMaxInputs ? (1u << kMaxInputs) - 1 : (1u << std::max(count, 1)) - 1;
    if (count <= 2) return all;  // 채널이 1~2개면 가릴 것이 없음
    const uint32_t m = hear_.load(std::memory_order_relaxed) & all;
    return m ? m : 3u;
  }

  /// 이번에 쓸 채널들 (비트. 여러 개면 평균). rms(c) = 채널 c의 크기
  template <class Rms>
  uint32_t choose(int count, Rms&& rms) {
    count = std::min(std::max(count, 1), kMaxInputs);
    channels_.store(count, std::memory_order_relaxed);
    const int mode = mode_.load(std::memory_order_relaxed);
    if (count == 1) return pick(0);
    if (mode >= 0) return pick(std::min(mode, count - 1));
    const uint32_t hear = hears(count);
    if (mode == kMix) {
      chosen_.store(-1, std::memory_order_relaxed);
      return hear;
    }
    // 채널별 크기를 부드럽게 따라가다가, 다른 채널이 2배(6dB) 넘게 크면 그쪽으로 (왔다 갔다 방지)
    auto ok = [&](int c) { return c >= 0 && c < count && (hear >> c & 1u); };
    for (int c = 0; c < count; c++) levels_[c] = ok(c) ? levels_[c] + (rms(c) - levels_[c]) * 0.25f : 0.f;
    int c0 = chosen();
    if (!ok(c0))
      for (c0 = 0; !ok(c0);) c0++;
    for (int c = 0; c < count; c++)
      if (ok(c) && c != c0 && levels_[c] > 0.001f && levels_[c] > levels_[c0] * 2) c0 = c;
    return pick(c0);
  }

 private:
  uint32_t pick(int c) {
    chosen_.store(c, std::memory_order_relaxed);
    return 1u << c;
  }
  std::atomic<int> mode_{kAuto}, chosen_{0}, channels_{1};
  std::atomic<uint32_t> hear_{3u};
  float levels_[kMaxInputs] = {};
};

/// 되돌아온 소리가 끝없이 커지는지 봄. 연주로는 나올 수 없는 크기(찢어진 네모 파형 = 실효값 0.9 넘음)가 0.4초 이어지면 막음.
/// 훨씬 더 크면(실효값 2 넘음) 0.1초 만에
class HowlGuard {
 public:
  /// 소리 스레드: 이제 내보낼 소리. 돌려주는 값이 true면 내보내지 말 것
  bool watch(const float* L, const float* R, int n, double rate) {
    if (reset_.exchange(false, std::memory_order_relaxed)) {
      loud_ = 0;
      tripped_.store(false, std::memory_order_relaxed);
    }
    if (tripped_.load(std::memory_order_relaxed)) return true;
    if (n <= 0) return false;
    double l = 0, r = 0;
    for (int i = 0; i < n; i++) {
      l += double(L[i]) * L[i];
      r += double(R[i]) * R[i];
    }
    const double power = std::max(l, r) / n;
    // 숫자가 깨진 소리(NaN)도 내보내지 않음
    if (!(power <= kLoud * kLoud)) loud_ += double(n) / rate * (power <= kHuge * kHuge ? 1 : 4);
    else loud_ = 0;
    if (loud_ < kSeconds) return false;
    tripped_.store(true, std::memory_order_relaxed);
    return true;
  }
  bool tripped() const { return tripped_.load(std::memory_order_relaxed); }
  /// 다시 들어 보게 (아무 스레드에서나)
  void reset() { reset_.store(true, std::memory_order_relaxed); }

 private:
  static constexpr double kLoud = 0.9, kHuge = 2, kSeconds = 0.4;
  double loud_ = 0;
  std::atomic<bool> tripped_{false}, reset_{false};
};

}  // namespace ptone
