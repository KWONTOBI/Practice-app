// 🔌 다른 앱의 AUv3 효과(예: 앰프·페달 앱) 하나를 Rig 소리 길 안에서 직접 돌리는 곳.
// PTToneEngine.mm만 씀 (Swift는 이 파일을 보지 않음: C++가 들어 있어서).
// 규칙: 소리 스레드에서는 process()만 부름. 준비(configure)·정리는 소리 스레드가 이 객체를 쓰지 않을 때만.
#pragma once
#import <AVFoundation/AVFoundation.h>

#ifdef __cplusplus
#include <atomic>
#include <memory>
#include <vector>

namespace ptone {

class AuHost {
 public:
  /// 한 번에 넘기는 최대 개수 (효과가 더 작게 원하면 그 크기로 나눠서)
  static constexpr int kMaxFrames = 4096;

  explicit AuHost(AUAudioUnit *au);
  ~AuHost();
  AuHost(const AuHost &) = delete;
  AuHost &operator=(const AuHost &) = delete;

  /// 샘플레이트에 맞춰 소리 모양(스테레오 → 안 되면 모노)을 정하고 계산 준비. 실패하면 이유(영어)를 why에
  bool configure(double rate, NSString *_Nullable *_Nullable why);
  /// 계산 준비 풀기 (샘플레이트가 바뀔 때·끝낼 때)
  void unconfigure();

  /// 소리 스레드: L·R n개를 효과를 거친 소리로 바꿈. 효과가 실패한 조각은 원래 소리 그대로
  /// hostTime: 이 소리가 들어온 시각 (기기 시계, 모르면 0)
  void process(float *L, float *R, int n, uint64_t hostTime);

  /// 지난번 물어본 뒤 효과에 들어간 소리·나온 소리의 최대 크기와 마지막 오류 번호 (0 = 없음). 소리가 안 나는 까닭 찾기용
  void takeLevels(float &in, float &out, int &error);

  AUAudioUnit *unit() const { return au_; }
  /// 효과 앱이 멈췄는지(죽음). 멈추면 더 이상 부르지 않고 원래 소리만 내보냄
  bool isDead() const { return dead_->load(std::memory_order_relaxed); }
  /// 알림 블록이 이 객체보다 오래 살아도 안전하게 '멈춤'을 표시할 수 있도록 따로 나눠 가짐
  std::shared_ptr<std::atomic<bool>> deadFlag() const { return dead_; }

 private:
  bool renderChunk(float *L, float *R, int n, uint64_t hostTime);

  AUAudioUnit *au_;
  std::shared_ptr<std::atomic<bool>> dead_ = std::make_shared<std::atomic<bool>>(false);
  AURenderBlock render_ = nil;
  AURenderPullInputBlock pull_ = nil;
  bool ready_ = false;
  int inCh_ = 2, outCh_ = 2, maxFrames_ = kMaxFrames;
  // 재생 위치·샘플레이트. 효과가 물어보는 블록이 이 객체보다 오래 살 수 있어서 따로 나눠 가짐
  struct Clock {
    std::atomic<double> sample{0};
    std::atomic<double> rate{48000};
  };
  std::shared_ptr<Clock> clock_ = std::make_shared<Clock>();
  double ticksPerFrame_ = 0;  // 소리 한 개가 기기 시계로 몇 칸인지
  std::atomic<float> inPeak_{0}, outPeak_{0};
  std::atomic<int> error_{0};
  // 효과가 가져갈 입력 (pull 블록이 여기서 복사해 감)
  std::vector<float> inL_, inR_;
  int pullFrames_ = 0;
  // 효과가 돌려줄 출력
  std::vector<float> outL_, outR_;
  AudioBufferList *outAbl_ = nullptr;
};

}  // namespace ptone
#endif
