// 🎸 안드로이드 Rig 엔진 (Oboe = 구글의 빠른 소리 입출력 도구)
//   입력(폰 마이크·오디오 인터페이스) → RigCore(NAM·IR, 아이폰과 같은 코드) → 녹음(AacWriter) / 이어폰(MonitorRing)
// - 늘 48kHz로 계산 (NAM 모델 대부분이 48kHz). 장치가 44.1kHz면 Oboe가 바꿔 줌 → 장치를 바꿔도 다시 불러올 필요 없음
// - 장치를 꽂고 빼면 restart(): 파일·모델은 그대로 두고 입출력만 다시 엶
// - 한 번 켜면 끌 때까지 계속 소리가 남. 녹음은 켜진 채로 파일만 열고(prepareRecording) 닫음(finishRecording)
// - load·start·restart·pause·stop·녹음 준비와 끝은 한 줄(queue)에서 차례로만. set·meter·startRecording은 아무 때나
#pragma once

#include <oboe/Oboe.h>

#include <chrono>
#include <memory>
#include <mutex>
#include <optional>
#include <string>

#include "AacWriter.hpp"
#include "InputTap.hpp"
#include "RigDsp.hpp"
#include "RigIo.hpp"
#include "UsbDirect.hpp"

namespace ptone {

struct Devices {
  int inputId = 0;        // 0 = 기기가 알아서
  int inputChannels = 1;  // 이 장치의 입력 채널 수
  int outputId = 0;
  bool unprocessed = false;  // 말소리용 처리를 끈 마이크를 쓸 수 있는 기기인지
  bool mono = true;          // 채널 하나로 열어도 되는지 (둘짜리 장치를 하나로 열면 2번 단자 소리가 사라질 수 있음)
  bool operator==(const Devices&) const = default;
};

/** IR 파일 읽기 + 준비 (rate > 0이면 그 샘플레이트로 바꿔서). 실패하면 이유 */
std::string loadIrFile(const std::string& path, double rate, PreparedIr& ir);

class RigEngine {
 public:
  static constexpr int kRate = 48000;
  static constexpr int kStep = 240;  // 한 번에 계산하는 개수 (5ms)
  RigEngine();
  ~RigEngine();

  RigCore& core() { return core_; }
  std::string loadIr(const std::string& path, PreparedIr& ir);
  void clearIr();
  /** fx = 기본 이펙터 설정 (값 순서는 FxDsp.hpp의 FxParam, 모자라면 끔) */
  void setParams(double inputGainDb, bool namOn, double namMix, bool irOn, double irMix, double levelDb, bool monitor, int channel,
                 const double* fx, int fxCount);

  /** 켜기. 실패하면 이유 */
  std::string start(const Devices& d);
  /** 입출력 다시 열기 (장치가 바뀜·끊김, 잠깐 멈췄다가 이어 갈 때) */
  bool restart(const Devices& d);
  /** 🔌 다음 start·restart에서 한 번만: 이 USB 파일로 인터페이스와 직접 주고받아 봄 (안 되면 원래 방식으로 켜고 까닭을 directWhy에).
   *  fd는 다음 restart·pause·stop이 끝난 뒤에 Kotlin이 닫음 */
  /// 🧪 (시험판) USB 입력의 샘플레이트 때문에 다른 앱 소리가 망가지는지 귀로 가려 봄. 다음에 열 때부터.
  /// 입력만: 1 = 44100, 2 = 96000, 3 = 32000, 4 = 폰 마이크(mic), 5 = 48000((17)의 1번과 같음) · 입력+출력: 6 = 44100, 7 = 96000
  void setTrial(int n, int mic) {
    mic_.store(mic);
    trial_.store(n);
  }
  void setDirect(int fd, std::vector<uint8_t> descriptors) {
    directFd_ = fd;
    directDesc_ = std::move(descriptors);
  }
  bool direct() const { return directOn_.load(); }
  /** 직접 연결이 안 됐거나 끊긴 까닭 (영어. 없으면 빈 글자). start·restart와 같은 줄에서만 */
  std::string directWhy() const { return directOn_.load() ? usb_.why() : directWhy_; }
  int directChannels() const { return directOn_.load() ? usb_.channels() : 0; }
  /** 잠깐 멈춤: 입출력만 닫음 (이어 갈 때는 restart) */
  void pause();
  /** 켜진 채로 녹음 파일 준비. dry = 효과를 거치지 않은 소리로 */
  bool prepareRecording(const std::string& path, bool dry);
  void startRecording();
  /** 녹음 마무리 (소리는 계속 남). 재생할 수 있는 녹음 파일이 만들어졌으면 true */
  bool finishRecording();
  void stop();

  /** 장치가 빠져서 입력이나 출력이 멈춤 → restart 해야 함 */
  bool dead() const { return deadGen_->load() == gen_.load(); }
  bool interrupted() const { return interrupted_.load(); }
  /// 녹음 파일에 빠진 자리가 있음 (그 뒤는 시각이 앞당겨짐 → 노래를 섞으면 어긋남). 조용하기만 했던 녹음은 아님
  bool gap() const { return gap_.load(); }
  bool recordClipped() const { return recClip_.load(); }
  bool takeClip() { return uiClip_.exchange(false); }
  const ChannelPicker& picker() const { return picker_; }
  bool howling() const { return howl_.tripped(); }
  /** 🎤 튜너가 나눠 듣는 생소리 */
  InputTap& tap() { return tap_; }
  int inputDevice() const { return inputId_.load(); }
  int outputDevice() const { return outputId_.load(); }
  /** 소리 계산이 얼마나 벅찬지 (1 = 겨우 따라감) */
  float load() const { return load_.load(); }
  /** 녹음하는 동안 계산이 벅찬 적이 있는지 → 끊겼을 수 있음 */
  bool recordOverloaded() const { return recHeavy_.load(); }
  /** 켠 뒤로 소리가 끊긴 횟수 (이어폰으로 나가는 소리 + 놓친 입력) */
  int breaks() const { return ring_.breaks() + inLost_.load() + outLost_.load() + (directOn_.load() ? usb_.breaks() : 0); }
  /** 끊기거나 늦는 까닭 찾기용 한 줄 (영어). 한 스레드에서만 (화면이 1초에 한 번) */
  std::string health();

 private:
  struct Input : oboe::AudioStreamDataCallback {
    explicit Input(RigEngine& e) : e(e) {}
    oboe::DataCallbackResult onAudioReady(oboe::AudioStream* s, void* data, int32_t frames) override;
    RigEngine& e;
  };
  struct Output : oboe::AudioStreamDataCallback {
    explicit Output(RigEngine& e) : e(e) {}
    oboe::DataCallbackResult onAudioReady(oboe::AudioStream* s, void* data, int32_t frames) override;
    RigEngine& e;
  };
  /// 장치가 빠졌다는 알림. 엔진을 끈 뒤에 늦게 올 수도 있어서 엔진을 직접 가리키지 않음.
  /// 몇 번째로 연 입출력의 알림인지도 적어서, 이미 다시 연 뒤에 온 옛 알림은 무시
  struct Errors : oboe::AudioStreamErrorCallback {
    Errors(std::shared_ptr<std::atomic<int>> d, int g) : deadGen(std::move(d)), gen(g) {}
    void onErrorAfterClose(oboe::AudioStream*, oboe::Result) override { deadGen->store(gen); }
    std::shared_ptr<std::atomic<int>> deadGen;
    int gen;
  };

  /** out이 있으면(USB 직접 연결) 내 소리를 통에 넣는 대신 바로 거기에 (좌우 번갈아 frames쌍) */
  void receive(const float* in, int stride, int frames, float* out = nullptr);
  bool openDirect();
  void preferFastCores(int frames);
  bool openStreams(const Devices& d);
  void closeStreams();
  void closeAll();  // io_를 이미 잠갔을 때
  void measureDelay();

  RigCore core_{double(kRate)};
  ChannelPicker picker_;
  HowlGuard howl_;
  std::atomic<int> channel_{ChannelPicker::kAuto};
  MonitorRing ring_;
  InputTap tap_;
  std::vector<float> wide_ = std::vector<float>(size_t(kChunk) * kMaxInputs, 0.f);  // 정수로 받은 소리를 옮겨 담는 곳
  std::vector<float> mono_ = std::vector<float>(kChunk, 0.f);
  std::vector<float> L_ = std::vector<float>(kChunk, 0.f);
  std::vector<float> R_ = std::vector<float>(kChunk, 0.f);
  int silentRun_ = 0;  // 입력이 완전히 0인 채로 지난 개수

  /// 입력을 여는 방식 하나
  struct InputWay {
    int id, channels;
    oboe::InputPreset preset;
    bool session = false;  // 효과용 번호를 받아서 열기: 안드로이드가 '가공 안 한 소리(RAW)' 조건을 빼고 찾음
    bool int16 = false;    // 소리를 정수 16비트로 받기
  };
  std::optional<InputWay> way_;  // 찾아 둔 가장 빠른 방식과, 어느 장치에서 찾았는지
  Devices wayFor_;
  std::string tried_;  // 열어 본 방식들: 채널/방식(e 효과용 번호, i 정수)=한 번에 주는 개수(f 빠름, s 느림, x 안 열림)
  int hwStep(const InputWay& w);
  std::mutex io_;  // 장치를 여닫는 동안 measureDelay가 들여다보지 않게
  double inDelay_ = -1, ringDelay_ = -1, outDelay_ = -1;

  UsbDirect usb_;  // 🔌 직접 연결 (시험 중)
  std::atomic<bool> directOn_{false};
  int directFd_ = -1;
  std::vector<uint8_t> directDesc_;
  std::string directWhy_;
  bool gaveBack_ = false;  // 방금 안드로이드에게 돌려줬음
  double usbBusy_ = 0;  // 직접 연결의 소리 스레드에서만
  int usbFrames_ = 0;

  LoadMeter load_;
  const uint64_t fast_;     // 빠른 CPU 코어들 (0 = 고르지 않음)
  int untilPin_ = 0;        // 입력 스레드만: 다음에 코어를 살펴볼 때까지
  int inSeen_ = 0, outSeen_ = 0;  // 이번에 연 입출력에서 이미 센 것 (소리 스레드만)
  std::atomic<int> trial_{1}, mic_{0};
  std::string seen_;  // 🧪 번호마다 안드로이드가 실제로 연 모양
  std::atomic<uint32_t> inCount_{0}, outCount_{0};  // 주고받은 개수 (health가 5초마다 1초에 몇 개였는지 셈)
  uint32_t inFrom_ = 0, outFrom_ = 0;  // 아래 셋도 health에서만
  double rateFrom_ = 0;
  int rateOpen_ = 0;
  std::string rate_;
  std::atomic<float> sent_{0.f};  // 요즘 안드로이드에 넘긴 소리의 가장 큰 값 (health가 볼 때마다 0으로)
  std::atomic<int> inLost_{0}, outLost_{0}, opens_{0}, cpu_{-1};
  std::atomic<int> inBurst_{0}, inChannels_{0}, inPreset_{0}, outBurst_{0}, outBuffer_{0};
  std::atomic<bool> inFast_{false}, outFast_{false}, mmap_{false};

  std::shared_ptr<Input> inputCb_;
  std::shared_ptr<Output> outputCb_;
  std::shared_ptr<std::atomic<int>> deadGen_ = std::make_shared<std::atomic<int>>(-1);
  std::atomic<int> gen_{0};
  std::shared_ptr<oboe::AudioStream> in_, out_;
  std::unique_ptr<oboe::LatencyTuner> tuner_;
  std::unique_ptr<AacWriter> writer_;
  bool recDry_ = false, recStereo_ = false;

  std::atomic<bool> monitor_{false}, recording_{false}, inWrite_{false}, irOn_{true}, irStereo_{false};
  std::atomic<bool> armed_{false};  // 효과를 거친 소리로 녹음하려고 준비했거나 녹음 중 → 아무도 안 들어도 계산해야 함
  std::atomic<bool> interrupted_{false}, gap_{false}, uiClip_{false}, recClip_{false}, recHeavy_{false};
  std::atomic<int> inputId_{0}, outputId_{0};
  std::atomic<int64_t> lastInputMs_{0};
  bool started_ = false;
};

}  // namespace ptone
