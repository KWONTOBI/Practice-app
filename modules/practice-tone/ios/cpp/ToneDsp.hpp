// 🎛 톤 소리 계산 (C++). 아이폰(지금)·안드로이드(나중)가 같이 쓸 수 있게 기기 기능 없이 순수 계산만.
// - prepareIr: src/tone/tone.ts의 prepareIr와 같은 규칙 (앞뒤 완전 무음만 빼고, 숫자 하나만 곱함)
// - Convolver: IR 울림 입히기. 앞부분은 작은 조각(128), 뒷부분은 큰 조각(2048)으로 나눠 FFT로 빠르게 계산
// - ToneCore: 원래 소리 + IR 소리 섞기 → 음량 → 너무 크면 표시만 (소리는 안 깎음)
// 실시간 규칙: process()는 메모리를 새로 잡거나 잠그지 않음. setIr()·prepare()는 소리 스레드 밖에서만.
// 테스트: modules/practice-tone/test/run.sh
#pragma once

#include <atomic>
#include <complex>
#include <cstddef>
#include <memory>
#include <vector>

namespace ptone {

constexpr double kMaxIrSeconds = 10;     // tone.ts MAX_IR_SECONDS와 같게
constexpr float kClipLevel = 0.99f;      // tone.ts CLIP_LEVEL과 같게
constexpr int kMaxChannels = 2;

enum class IrError { none, empty, tooLong, silent };

struct PreparedIr {
  IrError error = IrError::none;
  std::vector<std::vector<float>> channels;
  int ms = 0;
  double gain = 1;
};

/** IR이 100Hz~4kHz 소리를 평균 몇 배로 키우는지 (tone.ts bandGain과 같음) */
double bandGain(const std::vector<std::vector<float>>& channels, double sampleRate);
/** IR 준비 (tone.ts prepareIr와 같음) */
PreparedIr prepareIr(const std::vector<std::vector<float>>& channels, double sampleRate);

/** 길이 n(2의 거듭제곱) 복소수 FFT. 미리 표를 만들어 두고 process()에서 메모리 할당 없음 */
class Fft {
 public:
  explicit Fft(int n);
  int size() const { return n_; }
  void forward(std::complex<float>* x) const { run(x, false); }
  /** 거꾸로 (1/n 포함) */
  void inverse(std::complex<float>* x) const { run(x, true); }

 private:
  void run(std::complex<float>* x, bool inv) const;
  int n_;
  std::vector<int> rev_;
  std::vector<std::complex<float>> tw_;
};

/** 한 크기(B)로 나눈 overlap-save 컨볼루션. IR 조각 h를 받음. 입력 B개 → 출력 B개 (지연 없음) */
class Partitioned {
 public:
  Partitioned(const float* h, size_t len, int block);
  int block() const { return b_; }
  /** in: B개, out: B개에 더함 */
  void process(const float* in, float* out);
  void clear();

 private:
  int b_;
  int parts_;
  Fft fft_;
  std::vector<std::complex<float>> spectra_;  // parts_ × (b_+1)
  std::vector<std::complex<float>> history_;  // parts_ × (b_+1), 돌림 버퍼
  int head_ = 0;
  std::vector<float> last_;                   // 직전 입력 B개
  std::vector<std::complex<float>> work_;     // 2B
  std::vector<std::complex<float>> acc_;      // b_+1
};

/** IR 하나(채널 하나)를 입히는 컨볼버. 처리 단위 128개, 128개 늦게 나옴 없이 블록 안에서 계산 */
class Convolver {
 public:
  static constexpr int kSmall = 128;
  static constexpr int kLarge = 2048;
  explicit Convolver(const std::vector<float>& ir);
  /** in·out: kSmall개 */
  void processBlock(const float* in, float* out);
  void clear();

 private:
  std::unique_ptr<Partitioned> head_;  // IR 0 ~ 2048
  std::unique_ptr<Partitioned> tail_;  // IR 2048 ~ 끝 (없을 수도)
  std::vector<float> tailIn_;          // 큰 조각 입력 모으기
  std::vector<float> tailOut_;         // 다음 2048개 동안 내보낼 뒷부분 결과
  int tailPos_ = 0;
};

/** 0~1 사이 섞는 양 → 원래 소리·톤 소리 크기 (tone.ts mixGains와 같음) */
void mixGains(double mix, float& dry, float& wet);

/**
 * 한 번에 한 IR 세트(채널 1~2개)로 소리를 만드는 핵심.
 * 입력은 모노(합친 소리), 출력은 채널 2개(IR이 모노면 양쪽 같음).
 * 아무 길이(frames)나 받음. 안에서 128개씩 모아서 계산하므로 128개(약 2.7ms) 늦게 나옴.
 */
class ToneCore {
 public:
  static constexpr int kBlock = Convolver::kSmall;
  ToneCore(const PreparedIr& ir, double sampleRate);
  /** 다음 소리부터 바뀜 (20ms 동안 부드럽게). 아무 스레드에서나 */
  void setMix(double mix);
  void setLevelDb(double db);
  /** in: 모노 frames개 → outL·outR frames개 */
  void process(const float* in, float* outL, float* outR, int frames);
  /** 지난번 물어본 뒤로 소리가 너무 컸던 적이 있는지 (물어보면 지워짐) */
  bool takeClip() { return clip_.exchange(false); }

 private:
  void runBlock();
  std::vector<std::unique_ptr<Convolver>> conv_;
  std::atomic<float> dryT_{0}, wetT_{1}, levelT_{1};
  float dry_ = 0, wet_ = 1, level_ = 1;
  float smooth_;  // 한 샘플마다 목표로 다가가는 비율
  std::vector<float> in_;       // kBlock
  std::vector<float> wetBuf_[kMaxChannels];
  std::vector<float> outBuf_[kMaxChannels];
  int fill_ = 0;
  bool first_ = true;
  std::atomic<bool> clip_{false};
};

}  // namespace ptone
