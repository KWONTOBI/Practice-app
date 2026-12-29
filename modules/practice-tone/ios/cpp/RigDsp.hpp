// 🎸 Rig 소리 계산 (C++). 기기 기능 없이 순수 계산만 (아이폰·안드로이드·웹이 같이 씀).
// 신호 순서: 입력 게인 → 앞 이펙터(FxPre) → NAM (A·B 섞기, 끄면 그대로) → IR (끄면 그대로) → 뒤 이펙터(FxPost) → 음량 → 너무 크면 표시만
// - NamStage: .nam 파일 하나. Full = 원래대로, Lite = 파일 안에 작은 모델이 있으면 그것,
//   없으면 반 속도(샘플 절반)로 계산 → CPU 약 절반, 소리는 조금 달라짐
// - NAM 출력 크기는 파일에 적힌 loudness로 -18dB에 맞춤 (A·B 바꿔도 크기가 비슷하게. 소리 모양은 그대로)
// 실시간 규칙: process()는 메모리를 새로 잡지 않고, 잠금은 try_lock만 (못 잡으면 그 순간만 조용히).
// load()·setNam()·setIr()는 소리 스레드 밖에서만.
// 테스트: modules/practice-tone/test/run.sh
#pragma once

#include <atomic>
#include <functional>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

#include "FxDsp.hpp"
#include "ToneDsp.hpp"

namespace nam { class DSP; }

namespace ptone {

constexpr double kNamTargetDb = -18;  // NAM 플러그인의 '출력 맞추기'와 같은 기준

/** 2배 줄이기·늘리기 필터 (Lite 반 속도용). 31탭 하프밴드 */
class HalfBand {
 public:
  HalfBand();
  /** in 2n개 → out n개 */
  void down(const float* in, float* out, int n);
  /** in n개 → out 2n개 */
  void up(const float* in, float* out, int n);

 private:
  static constexpr int kTaps = 31;
  float h_[kTaps];
  float dHist_[kTaps * 2] = {};  // 같은 값을 두 번 적어서 돌림 버퍼를 한 줄로 읽음
  float uHist_[kTaps * 2] = {};
  int dPos_ = 0, uPos_ = 0;
  float push(float* hist, int& pos, float x, float gain);
};

struct NamInfo {
  double modelRate = 48000;  // 모델이 배운 샘플레이트
  bool slimmable = false;    // 파일 안에 크기별 모델이 들어 있음
  bool halfRate = false;     // Lite인데 작은 모델이 없어서 반 속도로 계산
  bool rateMismatch = false; // 기기 샘플레이트가 모델과 달라 소리가 조금 다를 수 있음
  double loudness = 0;       // 파일에 적힌 크기 (dB), 없으면 0
  bool hasLoudness = false;
};

/** NAM 모델 하나 (블록 kBlock개 단위) */
class NamStage {
 public:
  static constexpr int kBlock = 128;
  /** 실패하면 nullptr, err에 이유 ('file' 읽기 실패 · 'channels' 모노 아님) */
  static std::unique_ptr<NamStage> load(const std::string& path, bool lite, double engineRate, std::string& err);
  /** 파일 대신 내용(JSON 글자)으로 열기. 파일을 못 여는 웹용 */
  static std::unique_ptr<NamStage> loadText(const char* text, size_t size, bool lite, double engineRate, std::string& err);
  ~NamStage();
  const NamInfo& info() const { return info_; }
  /** in·out kBlock개 (같은 버퍼여도 됨) */
  void processBlock(const float* in, float* out);

 private:
  NamStage() = default;
  static std::unique_ptr<NamStage> build(const std::function<std::unique_ptr<nam::DSP>()>& make, bool lite, double engineRate, std::string& err);
  std::unique_ptr<nam::DSP> dsp_;
  NamInfo info_;
  float norm_ = 1;
  HalfBand hb_;
  std::vector<float> a_, b_;  // 작업 버퍼 kBlock개
};

/**
 * Rig 전체. 입력 모노 → 출력 2채널 (IR이 스테레오면 좌우 다름).
 * 128개씩 모아서 계산하므로 128개(48kHz에서 약 2.7ms) 늦게 나옴.
 */
class RigCore {
 public:
  static constexpr int kBlock = NamStage::kBlock;
  explicit RigCore(double sampleRate);
  ~RigCore();

  // 소리 스레드 밖에서: 모델·IR 바꾸기 (nullptr = 비우기). 옛것은 잠금 밖에서 지움
  void setNam(int slot, std::unique_ptr<NamStage> stage);
  void setIr(const PreparedIr* ir);
  bool hasNam(int slot) const { return hasNam_[slot & 1].load(); }
  bool hasIr() const { return hasIr_.load(); }

  // 아무 스레드에서나 (20ms 동안 부드럽게 바뀜)
  void setInputGainDb(double db);
  void setNamOn(bool on) { namOnT_.store(on); }
  /** 0 = A만, 1 = B만, 그 사이 = 섞기 */
  void setNamMix(double m);
  void setIrOn(bool on) { irOnT_.store(on); }
  void setIrMix(double mix);
  void setLevelDb(double db);
  /** 기본 이펙터 설정 (FxParam 순서, 모자란 칸은 0 = 끔) */
  void setFx(const double* v, int n);
  /** 좌우가 다른 소리를 내는 이펙터가 켜져 있는지 */
  bool fxStereo() const;

  /** 소리 스레드: in 모노 frames개 → outL·outR frames개 */
  void process(const float* in, float* outL, float* outR, int frames);
  /** 소리 스레드: 듣는 사람도 녹음도 없을 때 process 대신. 입력 크기만 재고 무거운 계산은 쉼 */
  void rest(const float* in, int frames);

  /** 지난번 물어본 뒤로 출력이 너무 컸던 적이 있는지 (물어보면 지워짐) */
  bool takeClip() { return clip_.exchange(false); }
  /** 지난번 물어본 뒤 입력(게인 전) 가장 큰 값·평균 크기(RMS). 물어보면 지워짐 */
  void takeInputLevel(float& peak, float& rms);

 private:
  void measure(const float* in, int frames);
  void runBlock();
  static_assert(kBlock == kFxBlock);
  FxPre pre_;
  FxPost post_;
  std::atomic<float> fxT_[kFxCount] = {};
  double rate_;
  float smooth_;
  std::mutex lock_;
  std::unique_ptr<NamStage> nam_[2];
  std::vector<std::unique_ptr<Convolver>> conv_;
  std::atomic<bool> hasNam_[2] = {false, false};
  std::atomic<bool> hasIr_{false};

  std::atomic<float> inGainT_{1}, mixT_{0}, dryT_{0}, wetT_{1}, levelT_{1};
  std::atomic<bool> namOnT_{true}, irOnT_{true};
  float inGain_ = 1, mix_ = 0, namK_ = 0, irK_ = 0, dry_ = 0, wet_ = 1, level_ = 1;
  bool first_ = true;
  bool rested_ = false;  // 소리 스레드만 씀

  std::vector<float> in_, x_, a_, b_, amp_;
  std::vector<float> wetBuf_[kMaxChannels];
  std::vector<float> outBuf_[kMaxChannels];
  int fill_ = 0;
  std::atomic<bool> clip_{false};
  std::atomic<float> peak_{0}, sumSq_{0};
  std::atomic<int> count_{0};
};

}  // namespace ptone
