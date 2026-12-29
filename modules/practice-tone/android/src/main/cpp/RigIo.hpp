// 🤖 안드로이드 Rig 엔진의 부품 (기기 기능 없이 순수 계산만 → 컴퓨터에서 테스트: test/run.sh)
// - ChannelPicker: 여러 입력 채널에서 쓸 채널 고르기 (규칙은 아이폰과 같이 쓰는 ChannelRule.hpp)
// - MonitorRing: 입력 쪽 → 출력 쪽으로 '내 소리'를 넘기는 통. 안드로이드는 두 쪽이 따로 돌아서 조금 모아 두고 냄
// - LoadMeter: 소리 계산이 얼마나 벅찬지 재기,  fastCores: 폰의 CPU 가운데 빠른 것 고르기
// - readWav·resample: IR(.wav) 읽기와 샘플레이트 바꾸기 (아이폰은 애플 기능이 해 주는 일)
#pragma once

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <fstream>
#include <string>
#include <vector>

#include "ChannelRule.hpp"

namespace ptone {

constexpr int kChunk = 4096;    // 한 번에 다루는 가장 큰 개수

/** 입력 채널 고르기. 입력은 채널이 번갈아 든 float (안드로이드 방식). 안드로이드는 채널 이름을 알려 주지 않아서 자동은 1·2번만 듣고, 다른 번호에서만 소리가 나면 화면에 알려 줌 */
class ChannelPicker : public ChannelRule {
 public:
  /** in: frames × stride개, mono: frames개 */
  void pick(const float* in, int stride, int frames, float* mono) {
    const uint32_t use = choose(stride, [&](int c) {
      double s = 0;
      for (int i = 0; i < frames; i++) s += double(in[i * stride + c]) * in[i * stride + c];
      return frames > 0 ? float(std::sqrt(s / frames)) : 0.f;
    });
    const float gain = 1.f / float(std::max(__builtin_popcount(use), 1));
    std::fill(mono, mono + frames, 0.f);
    for (int c = 0; c < stride && c < kMaxInputs; c++)
      if (use >> c & 1u)
        for (int i = 0; i < frames; i++) mono[i] += gain * in[i * stride + c];
  }
};

/**
 * 한 쪽은 넣기만(push), 한 쪽은 빼기만(pop) 하는 통 → 잠금이 필요 없음.
 * 두 쪽 박자가 조금씩 어긋나므로 약간 모아 두고 내보냄. 많이 모을수록 안 끊기지만 내 소리가 늦게 들림
 * → 1초마다 '가장 적게 남았을 때 몇 개였는지'(low_)를 보고 여유(cushion_)만큼만 남도록 앞뒤로 조금 옮김.
 * 여유는 끊기면 두 배로 늘리고, 20초 동안 안 끊기면 반으로 줄임 (줄였다가 또 끊기면 그 아래로는 안 줄임).
 * 끊기거나 옮길 때는 '틱' 소리가 안 나게 부드럽게 이음.
 */
class MonitorRing {
 public:
  static constexpr size_t kFrames = 16384;  // 2의 거듭제곱
  static constexpr size_t kMinCushion = 128, kMaxCushion = 1024;
  static constexpr size_t kSecond = 48000;  // 엔진은 늘 48kHz (RigEngine::kRate)

  /** burst: 입력 장치가 한 번에 주는 개수 (잘게 나눠 넣을 때. 0이면 n) */
  void push(const float* L, const float* R, int n, int burst = 0) {
    const size_t b = size_t(std::max(n, burst));
    if (b > pushSize_.load(std::memory_order_relaxed)) pushSize_.store(b, std::memory_order_relaxed);
    const size_t wi = w_.load(std::memory_order_relaxed), ri = r_.load(std::memory_order_acquire);
    // 읽은 자리 뒤도 조금 남겨 둠: 빼는 쪽이 뒤로 옮길 때 다시 읽음
    const size_t m = std::min<size_t>(size_t(n), kFrames - kBack - std::min(wi - ri, kFrames - kBack));
    for (size_t i = 0; i < m; i++) {
      const size_t k = ((wi + i) & (kFrames - 1)) * 2;
      data_[k] = L[i];
      data_[k + 1] = R[i];
    }
    w_.store(wi + m, std::memory_order_release);
  }

  /** out: 번갈아 든 스테레오 n개 (n ≤ kChunk) */
  void pop(float* out, int n) {
    size_t ri = r_.load(std::memory_order_relaxed);
    const size_t avail = w_.load(std::memory_order_acquire) - ri;
    const size_t N = size_t(n), P = std::min<size_t>(pushSize_.load(std::memory_order_relaxed), kChunk);
    const size_t target = N + std::max(P, swing_) + cushion_;
    age_ += N;
    if (!primed_) {
      if (avail < target) {
        std::fill(out, out + N * 2, 0.f);
        return;
      }
      ri += avail - target;
      primed_ = true;
      newWindow();
      for (size_t i = 0; i < N; i++) put(out, i, ri + i, float(i + 1) / float(N));  // 부드럽게 시작
      r_.store(ri + N, std::memory_order_release);
      return;
    }
    if (avail < N) {  // 모자람: 부드럽게 끝내고 다시 모으기 (다음엔 조금 더 넉넉히)
      std::fill(out, out + N * 2, 0.f);
      for (size_t i = 0; i < avail; i++) put(out, i, ri + i, 1.f - float(i + 1) / float(avail));
      r_.store(ri + avail, std::memory_order_release);
      primed_ = false;
      breaks_.fetch_add(1, std::memory_order_relaxed);
      if (age_ > 2 * kSecond) {  // 막 켠 때의 끊김은 장치가 깨어나느라 그런 것 → 여유를 늘릴 까닭이 아님
        const bool justShrunk = shrunk_ && calm_ < 60 * kSecond;
        cushion_ = std::min(cushion_ * 2, kMaxCushion);
        if (justShrunk) floor_ = cushion_;
        shrunk_ = false;
      }
      calm_ = 0;
      return;
    }
    const size_t left = avail - N;
    low_ = std::min(low_, left);
    high_ = std::max(high_, left);
    seen_ += N;
    calm_ += N;
    long move = 0;  // + 앞으로 건너뜀(덜 늦게), - 뒤로(더 넉넉히)
    if (avail > target + P + 2048) {  // 한꺼번에 너무 쌓임: 기다리지 않고 바로
      move = long(avail - target);
      newWindow();
    } else if (seen_ >= kSecond) {
      if (calm_ >= (shrunk_ ? 60 : 20) * kSecond && cushion_ > floor_) {
        cushion_ = std::max(cushion_ / 2, floor_);
        shrunk_ = true;
        calm_ = 0;
      }
      const long over = long(low_) - long(cushion_.load());
      if (over > 96 || over < -long(cushion_ / 2)) move = std::max(over, -long(kBack));
      swing_ = std::min(high_ - low_, kMaxSwing);
      newWindow();
    }
    if (move != 0) {  // 옛 자리에서 새 자리로 부드럽게 옮김
      const size_t to = ri + size_t(move);  // 음수도 한 바퀴 돌아 맞는 자리
      for (size_t i = 0; i < N; i++) {
        const float g = float(i + 1) / float(N);
        const size_t a = ((ri + i) & (kFrames - 1)) * 2, b = ((to + i) & (kFrames - 1)) * 2;
        out[i * 2] = data_[a] * (1 - g) + data_[b] * g;
        out[i * 2 + 1] = data_[a + 1] * (1 - g) + data_[b + 1] * g;
      }
      ri = to;
    } else {
      for (size_t i = 0; i < N; i++) put(out, i, ri + i, 1.f);
    }
    r_.store(ri + N, std::memory_order_release);
  }

  /** 빼는 쪽: 듣기를 껐을 때 남은 소리 버리기 (다시 켰을 때 옛 소리가 나오지 않게) */
  void drain() {
    r_.store(w_.load(std::memory_order_acquire), std::memory_order_release);
    primed_ = false;
  }
  /** 두 쪽이 다 멈춰 있을 때만: 처음 상태로 (장치가 바뀜) */
  void reset() {
    drain();
    cushion_ = floor_ = kMinCushion;
    swing_ = age_ = calm_ = 0;
    shrunk_ = false;
    pushSize_.store(0);
  }
  size_t cushion() const { return cushion_.load(std::memory_order_relaxed); }
  /** 모자라서 끊긴 횟수 (만든 뒤로 모두) */
  int breaks() const { return breaks_.load(std::memory_order_relaxed); }
  size_t waiting() const { return w_.load() - r_.load(); }

 private:
  static constexpr size_t kBack = kMaxCushion;        // 한 번에 뒤로 옮길 수 있는 가장 큰 개수
  static constexpr size_t kMaxSwing = 4096;
  void newWindow() {
    low_ = kFrames;
    high_ = seen_ = 0;
  }
  void put(float* out, size_t i, size_t pos, float g) {
    const size_t k = (pos & (kFrames - 1)) * 2;
    out[i * 2] = data_[k] * g;
    out[i * 2 + 1] = data_[k + 1] * g;
  }
  std::vector<float> data_ = std::vector<float>(kFrames * 2, 0.f);
  std::atomic<size_t> w_{0}, r_{0}, pushSize_{0};
  std::atomic<size_t> cushion_{kMinCushion};  // 빼는 쪽만 바꿈 (화면은 보기만)
  std::atomic<int> breaks_{0};
  // 아래는 빼는 쪽만 씀
  bool primed_ = false, shrunk_ = false;
  size_t floor_ = kMinCushion;                // 여유를 이보다 줄이지 않음
  size_t low_ = kFrames, high_ = 0, seen_ = 0;  // 이번 1초 동안 빼고 남은 개수의 가장 작은 값·큰 값, 지난 개수
  size_t swing_ = 0;                          // 남은 개수가 오르내리는 폭 (다시 모을 때 씀)
  size_t age_ = 0, calm_ = 0;                 // 연 뒤로, 마지막으로 끊기거나 여유를 줄인 뒤로 지난 개수
};

/** 소리 계산이 얼마나 벅찬지: 계산에 걸린 시간 ÷ 그 소리의 길이. 1을 넘으면 따라가지 못해서 소리가 끊김.
 *  add는 소리 스레드에서, 나머지는 아무 데서나 */
class LoadMeter {
 public:
  static constexpr double kSmoothSec = 0.5;  // 0.5초쯤의 평균 (한 번 늦은 것에 놀라지 않게)
  static constexpr float kHeavy = 0.8f;      // 이보다 크면 벅참 (src/tone/rig.ts의 OVERLOAD_CPU와 같음)
  void add(double busySec, int frames, double rate) {
    if (frames <= 0) return;
    const double len = frames / rate, x = std::min(busySec / len, 9.99), old = load_.load(std::memory_order_relaxed);
    const float v = float(old + (x - old) * std::min(1.0, len / kSmoothSec));
    load_.store(v, std::memory_order_relaxed);
    if (v > peak_.load(std::memory_order_relaxed)) peak_.store(v, std::memory_order_relaxed);
  }
  float load() const { return load_.load(std::memory_order_relaxed); }
  bool heavy() const { return load() >= kHeavy; }
  /** reset 뒤로 가장 벅찼던 값 */
  float peak() const { return peak_.load(std::memory_order_relaxed); }
  void reset() {
    load_.store(0);
    peak_.store(0);
  }

 private:
  std::atomic<float> load_{0}, peak_{0};
};

/** speed: CPU 코어마다의 힘(클수록 빠름, 모르면 0). 가장 느린 무리를 뺀 코어들을 비트로 돌려줌 (0번 코어 = 1).
 *  다 같거나, 하나라도 모르거나, 빠른 코어가 하나뿐이면 0 = 고르지 않음 (안드로이드가 알아서) */
inline uint64_t fastCores(const std::vector<long>& speed) {
  if (speed.empty() || speed.size() > 64) return 0;
  const long slow = *std::min_element(speed.begin(), speed.end());
  if (slow <= 0) return 0;
  uint64_t mask = 0;
  for (size_t i = 0; i < speed.size(); i++)
    if (speed[i] > slow) mask |= uint64_t(1) << i;
  return __builtin_popcountll(mask) >= 2 ? mask : 0;
}

/** .wav 읽기 (정수 8·16·24·32비트, 실수 32·64비트). 실패하면 이유 (notAudio / empty / tooLong), 성공하면 빈 글자 */
inline std::string readWav(const std::string& path, double maxSeconds, int maxChannels,
                           std::vector<std::vector<float>>& out, double& rate) {
  std::ifstream f(path, std::ios::binary);
  if (!f) return "notAudio";
  f.seekg(0, std::ios::end);
  const uint64_t size = uint64_t(std::max<std::streamoff>(f.tellg(), 0));
  f.seekg(0);
  uint8_t h[12];
  if (!f.read(reinterpret_cast<char*>(h), 12)) return "notAudio";
  if ((std::memcmp(h, "RIFF", 4) != 0 && std::memcmp(h, "RF64", 4) != 0) || std::memcmp(h + 8, "WAVE", 4) != 0) return "notAudio";
  auto u16 = [](const uint8_t* p) { return uint32_t(p[0]) | uint32_t(p[1]) << 8; };
  auto u32 = [](const uint8_t* p) { return uint32_t(p[0]) | uint32_t(p[1]) << 8 | uint32_t(p[2]) << 16 | uint32_t(p[3]) << 24; };

  uint32_t tag = 0, ch = 0, bits = 0, sr = 0, align = 0;
  uint64_t pos = 12;
  while (pos + 8 <= size) {
    uint8_t c[8];
    f.seekg(std::streamoff(pos));
    if (!f.read(reinterpret_cast<char*>(c), 8)) break;
    uint64_t len = u32(c + 4);
    pos += 8;
    if (std::memcmp(c, "fmt ", 4) == 0) {
      uint8_t b[40] = {};
      const size_t n = size_t(std::min<uint64_t>(len, sizeof b));
      if (n < 16 || !f.read(reinterpret_cast<char*>(b), std::streamsize(n))) return "notAudio";
      tag = u16(b);
      ch = u16(b + 2);
      sr = u32(b + 4);
      align = u16(b + 12);
      bits = u16(b + 14);
      if (tag == 0xFFFE && n >= 26) tag = u16(b + 24);  // 확장 형식: 진짜 종류는 뒤에 적혀 있음
    } else if (std::memcmp(c, "data", 4) == 0) {
      const bool isInt = tag == 1 && (bits == 8 || bits == 16 || bits == 24 || bits == 32);
      const bool isFloat = tag == 3 && (bits == 32 || bits == 64);
      const uint32_t bytes = bits / 8;
      if ((!isInt && !isFloat) || ch == 0 || sr == 0 || align != ch * bytes) return "notAudio";
      len = std::min(len, size - pos);  // 길이가 잘못 적혔거나(0xFFFFFFFF) 파일이 잘린 경우
      const uint64_t frames = len / align;
      if (frames == 0) return "empty";
      if (double(frames) > maxSeconds * sr) return "tooLong";
      std::vector<uint8_t> raw(size_t(frames * align));
      if (!f.read(reinterpret_cast<char*>(raw.data()), std::streamsize(raw.size()))) return "notAudio";
      rate = sr;
      const uint32_t use = std::min<uint32_t>(ch, uint32_t(maxChannels));
      out.assign(use, std::vector<float>(size_t(frames)));
      for (uint32_t k = 0; k < use; k++) {
        for (uint64_t i = 0; i < frames; i++) {
          const uint8_t* p = raw.data() + i * align + k * bytes;
          float v = 0;
          if (isFloat && bits == 32) {
            std::memcpy(&v, p, 4);
          } else if (isFloat) {
            double d;
            std::memcpy(&d, p, 8);
            v = float(d);
          } else if (bits == 8) {
            v = (float(p[0]) - 128.f) / 128.f;
          } else if (bits == 16) {
            v = float(int16_t(u16(p))) / 32768.f;
          } else if (bits == 24) {
            v = float(int32_t((uint32_t(p[0]) << 8 | uint32_t(p[1]) << 16 | uint32_t(p[2]) << 24)) / 256) / 8388608.f;
          } else {
            v = float(double(int32_t(u32(p))) / 2147483648.0);
          }
          out[k][size_t(i)] = std::isfinite(v) ? v : 0.f;
        }
      }
      return "";
    }
    pos += len + (len & 1);
  }
  return "notAudio";
}

/** 샘플레이트 바꾸기 (창을 씌운 sinc, 파일 하나를 통째로). 크기는 그대로 */
inline std::vector<float> resample(const std::vector<float>& in, double from, double to) {
  if (in.empty() || std::fabs(from - to) < 0.5) return in;
  constexpr int kZeros = 32, kTable = 512;
  constexpr double kPi = 3.14159265358979323846;
  static const std::vector<float> table = [] {
    auto i0 = [](double x) {
      double s = 1, t = 1;
      for (int k = 1; k < 60; k++) s += t *= (x / (2 * k)) * (x / (2 * k));
      return s;
    };
    std::vector<float> t(size_t(kZeros) * kTable + 2, 0.f);
    for (int i = 0; i <= kZeros * kTable; i++) {
      const double x = double(i) / kTable, u = x / kZeros;
      t[size_t(i)] = float((i == 0 ? 1.0 : std::sin(kPi * x) / (kPi * x)) * i0(9.0 * std::sqrt(std::max(0.0, 1 - u * u))) / i0(9.0));
    }
    return t;
  }();
  const double step = from / to, cut = 0.96 * std::min(1.0, to / from), half = kZeros / cut;
  const long len = long(in.size());
  std::vector<float> out(size_t(std::ceil(double(len) / step)));
  for (size_t n = 0; n < out.size(); n++) {
    const double c = double(n) * step;
    const long a = std::max(0L, long(std::ceil(c - half))), b = std::min(len - 1, long(std::floor(c + half)));
    double s = 0;
    for (long i = a; i <= b; i++) {
      const double p = std::min(std::fabs(double(i) - c) * cut, double(kZeros)) * kTable;
      const size_t k = size_t(p);
      s += double(in[size_t(i)]) * (table[k] + (table[k + 1] - table[k]) * (p - double(k)));
    }
    out[n] = float(s * cut);
  }
  return out;
}

}  // namespace ptone
