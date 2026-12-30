// 🎵 USB로 직접 연결했을 때: 우리 앱의 노래·메트로놈(재생기)을 기타 소리와 섞는 곳
// - 재생기마다 자리(slot) 하나. 재생기 스레드가 write로 넣고, USB 소리 스레드가 mix로 꺼내 더함 (소리 스레드는 기다리지도, 메모리를 잡지도 않음)
// - 넣을 때 48kHz 좌우 두 채널로 바꿔 둠. 소리 크기는 꺼낼 때 곱해서 볼륨을 돌리면 바로 바뀜
// - 녹음 뒤에 더하므로 녹음에는 안 들어감 (녹음에 노래 넣기는 녹음이 끝난 뒤 BackingMix가 따로 함)
#pragma once

#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <mutex>
#include <optional>
#include <vector>

#include "../../../../ios/cpp/BackingMix.hpp"  // StreamResampler

namespace ptone {

class PlayerMix {
 public:
  static constexpr int kSlots = 16, kRate = 48000;
  static constexpr size_t kRing = 32768;  // 2의 거듭제곱 (0.68초)
  static constexpr size_t kFill = 24000;  // 이만큼(0.5초)까지만 채움
  static constexpr size_t kStart = 2400;  // 이만큼(0.05초) 모이면 소리 내기 시작 (바로 시작하면 첫머리가 끊길 수 있음)
  static constexpr int kFade = 240;       // 멈추고 볼륨을 바꿀 때 툭 소리가 안 나게 5ms 동안
  enum Format { kPcm8 = 3, kPcm16 = 2, kPcmFloat = 4, kPcm24 = 21, kPcm32 = 22 };  // 안드로이드 AudioFormat·media3 C.ENCODING_*와 같은 번호

  /** 앱에 하나 (Rig를 껐다 켜도 재생기는 그대로라서) */
  static PlayerMix& shared() {
    static PlayerMix m;
    return m;
  }

  static int sampleBytes(int format) {
    return format == kPcm8 ? 1 : format == kPcm16 ? 2 : format == kPcm24 ? 3 : format == kPcm32 || format == kPcmFloat ? 4 : 0;
  }

  // ---------- 재생기 쪽 (자리 하나는 한 스레드에서만)

  /** 자리 얻기. 없으면 -1 */
  int open(int rate, int format, int channels) {
    if (rate < 4000 || rate > 384000 || channels < 1 || channels > 8 || sampleBytes(format) == 0) return -1;
    std::lock_guard<std::mutex> lock(m_);
    for (int i = 0; i < kSlots; i++) {
      Slot& s = slots_[size_t(i)];
      if (s.state.load(std::memory_order_acquire) != kFree) continue;
      if (s.data.empty()) s.data.assign(kRing * 2, 0.f);
      s.rate = rate;
      s.format = format;
      s.channels = channels;
      s.written = s.head = 0;
      s.made.clear();
      s.resampler.emplace(rate, kRate, 2);
      s.w = 0;
      s.r = 0;
      s.playing = s.ended = false;
      s.volume = 1.f;
      s.gain = 0;
      s.primed = s.sounded = false;
      s.state.store(kOpen, std::memory_order_release);
      return i;
    }
    return -1;
  }

  /** 소리 넣기. 받은 만큼(바이트)을 돌려줌 (가득 차면 0) */
  size_t write(int i, const uint8_t* data, size_t bytes) {
    Slot& s = slots_[size_t(i)];
    const size_t frame = size_t(sampleBytes(s.format)) * size_t(s.channels);
    if (s.ended.load(std::memory_order_relaxed)) s.ended.store(false, std::memory_order_relaxed);
    size_t done = 0;
    float lr[kBlock * 2];
    while (bytes - done >= frame) {
      const size_t used = size_t(s.w.load(std::memory_order_relaxed) - s.r.load(std::memory_order_acquire));
      if (used >= kFill) break;
      const size_t room = size_t(double(kFill - used) * s.rate / kRate) + 1;
      const int n = int(std::min({size_t(kBlock), (bytes - done) / frame, room}));
      read(data + done, s.format, s.channels, n, lr);
      s.resampler->push(lr, size_t(n), s.made);
      s.put();
      s.written += uint64_t(n);
      done += size_t(n) * frame;
    }
    return done;
  }

  void set(int i, bool playing, float volume) {
    Slot& s = slots_[size_t(i)];
    s.volume.store(std::clamp(volume, 0.f, 1.f), std::memory_order_relaxed);
    s.playing.store(playing, std::memory_order_relaxed);
  }

  /** 더 넣을 것이 없음: 남은 것을 끝까지 내보냄 */
  void end(int i) {
    Slot& s = slots_[size_t(i)];
    if (s.ended.load(std::memory_order_relaxed)) return;
    s.resampler->finish(s.made);
    s.put();
    s.ended.store(true, std::memory_order_release);
  }

  /** 지금까지 내보낸 시간(마이크로초, 넣은 소리의 시계로). 다 내보냈으면 넣은 길이와 같음 */
  int64_t positionUs(int i) const {
    const Slot& s = slots_[size_t(i)];
    const uint64_t r = s.r.load(std::memory_order_acquire);
    const auto us = [&](uint64_t frames, uint64_t rate) { return int64_t((frames * 1000000 + rate - 1) / rate); };
    const int64_t all = us(s.written, uint64_t(s.rate));
    if (s.ended.load(std::memory_order_relaxed) && r == s.head) return all;
    return std::min(us(r, kRate), all);
  }

  /** 자리 돌려주기: 부드럽게 끝낸 뒤 소리 스레드가 비움 */
  void close(int i) {
    std::lock_guard<std::mutex> lock(m_);
    slots_[size_t(i)].state.store(running_ ? kClosing : kFree, std::memory_order_release);
  }

  // ---------- 엔진 쪽

  /** 소리 스레드가 돌기 전에 true, 완전히 끝난 뒤에 false */
  void run(bool on) {
    std::lock_guard<std::mutex> lock(m_);
    running_ = on;
    if (on) return;
    for (Slot& s : slots_)
      if (s.state.load(std::memory_order_relaxed) == kClosing) s.state.store(kFree, std::memory_order_release);
  }

  /** 소리 스레드: 나오고 있는 재생기를 모두 더함 (좌우 번갈아 frames쌍) */
  void mix(float* out, int frames) {
    for (Slot& s : slots_) {
      const int state = s.state.load(std::memory_order_acquire);
      if (state == kFree) continue;
      const bool ended = s.ended.load(std::memory_order_acquire);  // w보다 먼저 봐야 '끝났는데 남은 것'을 놓치지 않음
      const uint64_t r = s.r.load(std::memory_order_relaxed), w = s.w.load(std::memory_order_acquire);
      const bool want = state == kOpen && s.playing.load(std::memory_order_relaxed);
      if (!s.primed && want && (w - r >= kStart || (ended && w > r))) s.primed = true;
      const float to = want ? s.volume.load(std::memory_order_relaxed) : 0.f;
      if (!s.primed || (!want && s.gain <= 0)) {
        if (state == kClosing) s.state.store(kFree, std::memory_order_release);
        continue;
      }
      if (!s.sounded && want) s.gain = to, s.sounded = true;  // 맨 처음은 그대로 (메트로놈의 첫 '딱'이 뭉개지지 않게)
      const int n = int(std::min(uint64_t(frames), w - r));
      for (int k = 0; k < n; k++) {
        s.gain += std::clamp(to - s.gain, -1.f / kFade, 1.f / kFade);
        const size_t at = size_t((r + uint64_t(k)) & (kRing - 1)) * 2;
        out[k * 2] += s.data[at] * s.gain;
        out[k * 2 + 1] += s.data[at + 1] * s.gain;
      }
      s.r.store(r + uint64_t(n), std::memory_order_release);
      if (n < frames) {  // 모자람 (끝난 것이 아니면 재생기가 늦은 것) → 다시 모일 때까지 기다림
        if (want && !ended) shorts_.fetch_add(1, std::memory_order_relaxed);
        s.primed = false;
        if (!want) s.gain = 0;
      }
    }
  }

  /** 재생기가 늦어서 끊긴 횟수 */
  int shorts() const { return shorts_.load(); }
  /** 지금 자리를 쓰는 재생기 수 */
  int used() const {
    return int(std::count_if(slots_.begin(), slots_.end(), [](const Slot& s) { return s.state.load() != kFree; }));
  }

 private:
  static constexpr int kBlock = 512;
  enum State { kFree, kOpen, kClosing };
  struct Slot {
    std::atomic<int> state{kFree};
    std::atomic<bool> playing{false}, ended{false};
    std::atomic<float> volume{1.f};
    std::atomic<uint64_t> w{0}, r{0};  // 48kHz로 넣은 개수, 꺼낸 개수
    std::vector<float> data;
    // 재생기 스레드만
    std::optional<StreamResampler> resampler;
    std::vector<float> made;  // 48kHz로 바뀐 것 (줄에 넣기 전)
    uint64_t head = 0, written = 0;  // 넣는 중인 자리, 받은 개수(원래 샘플레이트로)
    int rate = kRate, format = kPcm16, channels = 2;
    // 소리 스레드만
    float gain = 0;
    bool primed = false, sounded = false;

    void put() {
      for (size_t i = 0; i + 1 < made.size(); i += 2, head++) {
        const size_t at = size_t(head & (kRing - 1)) * 2;
        data[at] = made[i];
        data[at + 1] = made[i + 1];
      }
      made.clear();
      w.store(head, std::memory_order_release);
    }
  };

  /** 여러 형식·채널 수의 소리를 좌우 실수로 */
  static void read(const uint8_t* p, int format, int channels, int frames, float* lr) {
    const int bytes = sampleBytes(format);
    const auto one = [&](const uint8_t* q) -> float {
      switch (format) {
        case kPcm8: return float(int(*q) - 128) / 128.f;
        case kPcm16: { int16_t v; std::memcpy(&v, q, 2); return float(v) / 32768.f; }
        case kPcm24: return float(int32_t(uint32_t(q[0]) << 8 | uint32_t(q[1]) << 16 | uint32_t(q[2]) << 24)) / 2147483648.f;
        case kPcm32: { int32_t v; std::memcpy(&v, q, 4); return float(v) / 2147483648.f; }
        default: { float v; std::memcpy(&v, q, 4); return std::isfinite(v) ? v : 0.f; }
      }
    };
    for (int i = 0; i < frames; i++, p += bytes * channels) {
      const float L = one(p), R = channels > 1 ? one(p + bytes) : L;
      const float C = channels == 3 || channels > 4 ? one(p + 2 * bytes) * 0.707f : 0.f;  // 5.1 같은 파일의 가운데
      lr[i * 2] = L + C;
      lr[i * 2 + 1] = R + C;
    }
  }

  std::array<Slot, kSlots> slots_;
  std::mutex m_;
  bool running_ = false;
  std::atomic<int> shorts_{0};
};

}  // namespace ptone
