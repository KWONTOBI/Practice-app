// 🎤 튜너가 Rig의 '생소리'(효과를 거치기 전)를 같이 듣는 통 (아이폰·안드로이드 공용)
// 폰은 마이크를 한 곳에서만 쓸 수 있어서, 예전엔 튜너가 들을 때 Rig를 멈췄음 → 이제는 엔진이 받은 소리를 나눠 줌.
// 소리 스레드는 넣기만, 읽는 쪽은 빼기만 해서 잠금이 필요 없음. 켜고 끄는 것(set)도 읽는 쪽에서.
#pragma once

#include <algorithm>
#include <atomic>
#include <cstddef>
#include <vector>

namespace ptone {

class InputTap {
 public:
  static constexpr size_t kFrames = 65536;  // 48kHz에서 1.3초 (2의 거듭제곱)

  void set(bool on) {
    if (on && !on_.load()) r_.store(w_.load(std::memory_order_acquire), std::memory_order_release);  // 옛 소리는 버리고 지금부터
    on_.store(on);
  }

  /// 소리 스레드. 꺼져 있으면 아무 일도 안 하고, 가득 차면 새 소리를 버림
  void push(const float* x, int n) {
    if (!on_.load(std::memory_order_relaxed)) return;
    const size_t w = w_.load(std::memory_order_relaxed), r = r_.load(std::memory_order_acquire);
    const size_t m = std::min<size_t>(size_t(n), kFrames - (w - r));
    for (size_t i = 0; i < m; i++) data_[(w + i) & (kFrames - 1)] = x[i];
    w_.store(w + m, std::memory_order_release);
  }

  /// 쌓인 개수 (꺼져 있으면 0)
  size_t available() const { return on_.load() ? w_.load(std::memory_order_acquire) - r_.load(std::memory_order_relaxed) : 0; }

  /// 최대 max개 빼기 → 뺀 개수
  size_t read(float* out, size_t max) {
    const size_t r = r_.load(std::memory_order_relaxed), m = std::min(max, available());
    for (size_t i = 0; i < m; i++) out[i] = data_[(r + i) & (kFrames - 1)];
    r_.store(r + m, std::memory_order_release);
    return m;
  }

 private:
  std::vector<float> data_ = std::vector<float>(kFrames, 0.f);
  std::atomic<size_t> w_{0}, r_{0};
  std::atomic<bool> on_{false};
};

}  // namespace ptone
