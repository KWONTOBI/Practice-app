// 🎧 내 소리 듣기 통 (아이폰·아이패드·맥): 입력 쪽(넣기) → 출력 쪽(빼기)으로 소리를 넘김
// 기기 기능 없이 순수 계산만 → 컴퓨터에서 테스트 (test/live_ring_test.cpp)
//
// 아이폰은 입력과 출력이 한 박자로 같은 양씩 돌아서 모아 둘 것이 없음 (지연 0 그대로).
// 맥은 입력이 한꺼번에 많이 들어오고 출력은 조금씩 나갈 수 있고, 두 장치의 시계도 조금 다름.
// → 크기를 미리 정하지 않고 '빼고 나서 가장 적게 남은 양'을 지켜봄:
//    너무 남으면 앞으로 건너뛰어 지연을 줄이고, 모자라려 하면 조금 되돌아가 여유를 만듦 (둘 다 부드럽게 이음).
//    정말 바닥나면 부드럽게 끊고 다음부터 더 넉넉히 모음.
#pragma once

#include <algorithm>
#include <atomic>
#include <cstddef>
#include <vector>

namespace ptone {

/** 한 쪽은 넣기만(push), 한 쪽은 빼기만(pop) 해서 잠금이 필요 없음 */
class LiveRing {
 public:
  static constexpr size_t kFrames = 16384;  // 통 크기 (2의 거듭제곱)
  static constexpr size_t kMaxSpare = 2048;  // 여유는 많아야 약 43ms (그보다 늦으면 연주하기 어려움)
  static constexpr size_t kSlack = 64;       // 이만큼은 더 남아도 그냥 둠 (자꾸 건너뛰지 않게)
  static constexpr size_t kWindow = 24000;   // 약 0.5초씩 지켜봄 (한 번에 많이 오가면 64번 오갈 동안)
  static constexpr size_t kFade = 256;       // 끊길 때 줄이는 길이 (약 5ms)

  void push(const float *L, const float *R, int n) {
    const size_t N = size_t(std::max(n, 0));
    if (N > pushSize_.load(std::memory_order_relaxed)) pushSize_.store(N, std::memory_order_relaxed);
    const size_t wi = w_.load(std::memory_order_relaxed), ri = r_.load(std::memory_order_acquire);
    // 뒤쪽 kMaxSpare개는 비워 둠: 빼는 쪽이 조금 되돌아가 읽을 수 있게
    const size_t used = wi - ri, room = kFrames - kMaxSpare;
    const size_t m = used < room ? std::min(N, room - used) : 0;
    for (size_t i = 0; i < m; i++) {
      const size_t k = ((wi + i) & (kFrames - 1)) * 2;
      data_[k] = L[i];
      data_[k + 1] = R[i];
    }
    w_.store(wi + m, std::memory_order_release);
  }

  void pop(float *L, float *R, int n) {
    const size_t N = size_t(std::max(n, 0));
    if (N == 0) return;
    popSize_.store(N, std::memory_order_relaxed);
    size_t ri = r_.load(std::memory_order_relaxed);
    const size_t avail = w_.load(std::memory_order_acquire) - ri;
    since_ += N;
    if (!primed_) {
      // 다음 소리가 올 때까지 버틸 만큼 모이면 시작 (한꺼번에 많이 들어오는 장치는 그만큼 더)
      const size_t burst = pushSize_.load(std::memory_order_relaxed);
      if (avail < std::min(std::max(N, burst) + spare_, kFrames - kMaxSpare)) {
        std::fill(L, L + N, 0.f);
        std::fill(R, R + N, 0.f);
        return;
      }
      const size_t keep = N + spare_ + burst;  // 오래된 소리는 버리고 시작
      if (avail > keep) ri += avail - keep;
      for (size_t i = 0; i < N; i++) put(L, R, i, ri + i, float(i + 1) / float(N));  // 부드럽게 시작
      r_.store(ri + N, std::memory_order_release);
      base_ = ri;
      primed_ = true;
      watch(w_.load(std::memory_order_relaxed) - (ri + N), true);
      return;
    }
    if (avail < N) {  // 바닥남: 부드럽게 끝내고 다시 모음
      // 남은 소리가 하나도 없어도 '틱' 하지 않게, 방금 낸 소리를 거꾸로 되짚으며 줄임 (거울처럼 이어져서 튀지 않음)
      const size_t fade = std::min(N, avail + kFade), end = ri + avail;
      for (size_t i = 0; i < N; i++) {
        const size_t back = i < avail ? 0 : i - avail + 1;
        if (i >= fade || back > end - base_) L[i] = R[i] = 0.f;
        else put(L, R, i, back ? end - back : ri + i, 1.f - float(i + 1) / float(fade));
      }
      r_.store(ri + avail, std::memory_order_release);
      primed_ = false;
      gaps_.fetch_add(1, std::memory_order_relaxed);
      // 자주 바닥나면 더 넉넉히. 아주 가끔이면(다른 앱이 잠깐 바빴음) 그대로 둠
      if (spare_ == 0 || since_ < kWindow * 20) grow();
      since_ = 0;
      return;
    }
    size_t to = ri;
    if (shift_ > 0) to = ri + std::min(size_t(shift_), avail - N);
    else if (shift_ < 0) to = ri - std::min(size_t(-shift_), std::min(ri - base_, kMaxSpare));
    shift_ = 0;
    for (size_t i = 0; i < N; i++) {
      if (to == ri) {
        put(L, R, i, ri + i, 1.f);
        continue;
      }
      const float g = float(i + 1) / float(N);  // 옛 자리에서 새 자리로 부드럽게
      const size_t a = ((ri + i) & (kFrames - 1)) * 2, b = ((to + i) & (kFrames - 1)) * 2;
      L[i] = data_[a] * (1 - g) + data_[b] * g;
      R[i] = data_[a + 1] * (1 - g) + data_[b + 1] * g;
    }
    r_.store(to + N, std::memory_order_release);
    watch(ri + avail - (to + N), to != ri);
  }

  /** 빼는 쪽: 듣기를 껐을 때 남은 소리 버리기 (다시 켰을 때 옛 소리가 나오지 않게) */
  void drain() {
    r_.store(w_.load(std::memory_order_acquire), std::memory_order_release);
    primed_ = false;
    shift_ = 0;
  }

  /** 두 쪽이 다 멈춰 있을 때만: 처음 상태로 (장치가 바뀜). spare: 처음부터 모아 둘 여유 (아이폰 0, 맥은 조금) */
  void reset(size_t spare) {
    drain();
    spare_ = std::min(spare, kMaxSpare);
    since_ = 0;
    pushSize_.store(0);
    popSize_.store(0);
    gaps_.store(0);
  }

  // 원인 찾기용 (아무 스레드에서나)
  size_t pushSize() const { return pushSize_.load(std::memory_order_relaxed); }
  size_t popSize() const { return popSize_.load(std::memory_order_relaxed); }
  int gaps() const { return gaps_.load(std::memory_order_relaxed); }
  size_t waiting() const { return w_.load() - r_.load(); }

 private:
  void grow() { spare_ = std::min(std::max(spare_ * 2, kSlack), kMaxSpare); }

  /** 빼고 나서 남은 양을 지켜보다가, 한 구간이 끝나면 다음에 옮길 양을 정함 */
  void watch(size_t left, bool restart) {
    if (restart) {
      low_ = left;
      seen_ = 0;
      return;
    }
    low_ = std::min(low_, left);
    const size_t out = popSize_.load(std::memory_order_relaxed), in = pushSize_.load(std::memory_order_relaxed);
    seen_ += out;
    if (seen_ < std::max(kWindow, std::max(in, out) * 64)) return;
    if (low_ > spare_ + kSlack) shift_ = long(low_ - spare_);
    else if (low_ < spare_ / 2) shift_ = -long(spare_ - low_);
    low_ = left;
    seen_ = 0;
  }

  void put(float *L, float *R, size_t i, size_t pos, float g) {
    const size_t k = (pos & (kFrames - 1)) * 2;
    L[i] = data_[k] * g;
    R[i] = data_[k + 1] * g;
  }

  std::vector<float> data_ = std::vector<float>(kFrames * 2, 0.f);
  std::atomic<size_t> w_{0}, r_{0}, pushSize_{0}, popSize_{0};
  std::atomic<int> gaps_{0};
  // 아래는 빼는 쪽만 씀
  size_t spare_ = 0;  // 빼고 나서도 늘 남아 있어야 하는 양
  size_t low_ = 0;    // 이번 구간에서 가장 적게 남은 양
  size_t seen_ = 0;   // 이번 구간에 지나간 양
  size_t since_ = 0;  // 지난번 바닥난 뒤로 지나간 양
  size_t base_ = 0;   // 되돌아갈 수 있는 맨 앞 (시작한 자리)
  long shift_ = 0;    // 다음에 옮길 양 (+ 앞으로, - 뒤로)
  bool primed_ = false;
};

}  // namespace ptone
