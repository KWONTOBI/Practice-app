// 🤖 안드로이드 Rig 엔진의 부품 (기기 기능 없이 순수 계산만 → 컴퓨터에서 테스트: test/run.sh)
// - ChannelPicker: 여러 입력 채널에서 쓸 채널 고르기 (아이폰 PTToneEngine.mm의 pick과 같은 규칙)
// - MonitorRing: 입력 쪽 → 출력 쪽으로 '내 소리'를 넘기는 통. 안드로이드는 두 쪽이 따로 돌아서 조금 모아 두고 냄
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

namespace ptone {

constexpr int kChunk = 4096;    // 한 번에 다루는 가장 큰 개수
constexpr int kMaxInputs = 16;  // 자동 고르기가 살피는 채널 수

/** 입력 채널 고르기. 입력은 채널이 번갈아 든 float (안드로이드 방식) */
class ChannelPicker {
 public:
  static constexpr int kAuto = -2;  // 소리가 들어오는 쪽
  static constexpr int kMix = -1;   // 모든 채널 평균
  void setMode(int m) { mode_.store(m, std::memory_order_relaxed); }
  int chosen() const { return chosen_.load(std::memory_order_relaxed); }
  int channels() const { return channels_.load(std::memory_order_relaxed); }

  /** in: frames × stride개, mono: frames개 */
  void pick(const float* in, int stride, int frames, float* mono) {
    const int count = std::min(std::max(stride, 1), kMaxInputs);
    const int mode = mode_.load(std::memory_order_relaxed);
    channels_.store(count, std::memory_order_relaxed);
    if (count == 1) {
      for (int i = 0; i < frames; i++) mono[i] = in[i * stride];
      chosen_.store(0, std::memory_order_relaxed);
      return;
    }
    if (mode == kMix) {
      for (int i = 0; i < frames; i++) {
        float s = 0;
        for (int c = 0; c < count; c++) s += in[i * stride + c];
        mono[i] = s / float(count);
      }
      chosen_.store(-1, std::memory_order_relaxed);
      return;
    }
    int c0 = mode >= 0 ? std::min(mode, count - 1) : chosen();
    if (mode == kAuto && frames > 0) {
      // 채널별 크기를 부드럽게 따라가다가, 다른 채널이 2배(6dB) 넘게 크면 그쪽으로 (왔다 갔다 방지)
      for (int c = 0; c < count; c++) {
        double s = 0;
        for (int i = 0; i < frames; i++) s += double(in[i * stride + c]) * in[i * stride + c];
        levels_[c] += (float(std::sqrt(s / frames)) - levels_[c]) * 0.25f;
      }
      if (c0 < 0 || c0 >= count) c0 = 0;
      for (int c = 0; c < count; c++)
        if (c != c0 && levels_[c] > 0.001f && levels_[c] > levels_[c0] * 2) c0 = c;
    }
    c0 = std::max(c0, 0);
    chosen_.store(c0, std::memory_order_relaxed);
    for (int i = 0; i < frames; i++) mono[i] = in[i * stride + c0];
  }

 private:
  std::atomic<int> mode_{kAuto}, chosen_{0}, channels_{1};
  float levels_[kMaxInputs] = {};
};

/**
 * 한 쪽은 넣기만(push), 한 쪽은 빼기만(pop) 하는 통 → 잠금이 필요 없음.
 * 두 쪽 박자가 조금씩 어긋나므로 약간 모아 두고 내보냄. 모자라면 모아 두는 양을 늘리고,
 * 너무 쌓이면(내 소리가 늦게 들리면) 앞으로 건너뜀. 끊기거나 건너뛸 때는 '틱' 소리가 안 나게 부드럽게 이음.
 */
class MonitorRing {
 public:
  static constexpr size_t kFrames = 16384;  // 2의 거듭제곱
  static constexpr size_t kMinCushion = 64, kMaxCushion = 1024;

  void push(const float* L, const float* R, int n) {
    if (size_t(n) > pushSize_.load(std::memory_order_relaxed)) pushSize_.store(size_t(n), std::memory_order_relaxed);
    const size_t wi = w_.load(std::memory_order_relaxed), ri = r_.load(std::memory_order_acquire);
    const size_t m = std::min<size_t>(size_t(n), kFrames - (wi - ri));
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
    const size_t target = N + P + cushion_;
    if (!primed_) {
      if (avail < target) {
        std::fill(out, out + N * 2, 0.f);
        return;
      }
      ri += avail - target;
      primed_ = true;
      for (size_t i = 0; i < N; i++) put(out, i, ri + i, float(i + 1) / float(N));  // 부드럽게 시작
      r_.store(ri + N, std::memory_order_release);
      return;
    }
    if (avail < N) {  // 모자람: 부드럽게 끝내고 다시 모으기 (다음엔 조금 더 넉넉히)
      std::fill(out, out + N * 2, 0.f);
      for (size_t i = 0; i < avail; i++) put(out, i, ri + i, 1.f - float(i + 1) / float(avail));
      r_.store(ri + avail, std::memory_order_release);
      primed_ = false;
      cushion_ = std::min(cushion_ * 2, kMaxCushion);
      return;
    }
    if (avail > target + P + 256) {  // 너무 쌓임: 옛 소리에서 새 소리로 부드럽게 건너뜀
      const size_t to = ri + (avail - target);
      for (size_t i = 0; i < N; i++) {
        const float g = float(i + 1) / float(N);
        const size_t a = ((ri + i) & (kFrames - 1)) * 2, b = ((to + i) & (kFrames - 1)) * 2;
        out[i * 2] = data_[a] * (1 - g) + data_[b] * g;
        out[i * 2 + 1] = data_[a + 1] * (1 - g) + data_[b + 1] * g;
      }
      r_.store(to + N, std::memory_order_release);
      return;
    }
    for (size_t i = 0; i < N; i++) put(out, i, ri + i, 1.f);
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
    cushion_ = kMinCushion;
    pushSize_.store(0);
  }
  size_t cushion() const { return cushion_; }
  size_t waiting() const { return w_.load() - r_.load(); }

 private:
  void put(float* out, size_t i, size_t pos, float g) {
    const size_t k = (pos & (kFrames - 1)) * 2;
    out[i * 2] = data_[k] * g;
    out[i * 2 + 1] = data_[k + 1] * g;
  }
  std::vector<float> data_ = std::vector<float>(kFrames * 2, 0.f);
  std::atomic<size_t> w_{0}, r_{0}, pushSize_{0};
  size_t cushion_ = kMinCushion;  // 빼는 쪽만 씀
  bool primed_ = false;           // 빼는 쪽만 씀
};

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
