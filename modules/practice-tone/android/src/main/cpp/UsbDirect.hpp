// 🔌 USB 직접 연결 (시험 중): 오디오 인터페이스를 안드로이드에게서 잠깐 빌려서 소리를 바로 주고받음
// - Kotlin이 이용자에게 허락을 받고 연 USB 파일 번호(fd)로, 리눅스가 원래 가진 기능(usbfs)만 씀 (새로 설치한 것 없음)
// - 소리 스레드 하나가 1ms마다: 입력 받기 → 계산(receive) → 출력 보내기. 순서와 박자는 UsbAudio.hpp의 UsbPacer
// - stop()하면 인터페이스를 안드로이드에게 돌려줌. fd는 Kotlin이 닫음 (stop 뒤에)
#pragma once

#include <atomic>
#include <functional>
#include <memory>
#include <string>
#include <thread>
#include <vector>

#include "UsbAudio.hpp"

namespace ptone {

class UsbDirect {
 public:
  struct Hooks {
    /** 소리 스레드: 입력(채널이 번갈아 든 frames개) → 내보낼 소리(좌우 번갈아 frames쌍) */
    std::function<void(const float* in, int channels, int frames, float* out)> receive;
    std::function<void()> begin;  // 소리 스레드가 시작할 때
    std::function<void()> dead;   // 끊겼을 때 (stop으로 끝난 것이 아니면)
  };
  UsbDirect();
  ~UsbDirect();

  /** 빌려서 켜기. 잘 되면 빈 글자, 아니면 까닭(영어. 이때는 이미 돌려준 뒤) */
  std::string start(int fd, const std::vector<uint8_t>& descriptors, Hooks hooks);
  void stop();

  int channels() const { return plan_.in.channels; }
  /** 끊긴 횟수: 내보낼 것이 제때 안 된 것 + 놓치거나 깨진 입력 */
  int breaks() const { return breaks_.load() + lost_.load(); }
  /** 내 소리가 앱과 인터페이스 사이에서 늦는 시간(ms): 들어올 때 1칸 + 나갈 때 줄. 계산(2.7ms)과 인터페이스 안의 시간은 빠짐 */
  double delayMs() const { return delay_.load(); }
  /** 끊겼으면 까닭 */
  std::string why() const { return why_.load(); }
  /** 까닭 찾기용 한 줄 (영어) */
  std::string health() const;
  /** 까닭 찾기용: 안드로이드에게 돌려줬을 때 다시 붙은 것 (영어. 돌려준 적이 없으면 빈 글자). start·stop과 같은 자물쇠 안에서만 */
  std::string gaveBack() const { return back_; }

 private:
  struct Urb;
  int call(unsigned long what, void* arg);
  int control(int type, int request, int value, int index, void* data, int len);
  std::string borrow();
  std::string setUp();
  std::string checkRate(const UsbStream& s, bool ep);
  void giveBack();
  void run();
  bool submit(Urb& u);
  bool drain();
  void decode(Urb& u);
  void send(const float* lr, int frames);

  int fd_ = -1;
  bool high_ = false;
  UsbPlan plan_;
  Hooks hooks_;
  std::thread thread_;
  std::atomic<bool> stop_{false};
  std::vector<int> claimed_;

  std::vector<std::unique_ptr<Urb>> ins_, outs_;
  std::vector<Urb*> free_;
  UsbPacer pacer_;
  inline static int queue_ = UsbPacer::kStart;  // start·stop에서만 (엔진이 새로 만들어져도 기억)
  std::vector<float> in_, lr_;
  int inFrames_ = 0, inSlots_ = 0, inBusy_ = 0, outBusy_ = 0, seenMs_ = 0, badMs_ = 0;
  bool gone_ = false;
  std::string back_;

  std::atomic<int> breaks_{0}, lost_{0}, target_{0}, dropped_{0};
  std::atomic<double> delay_{-1};
  std::atomic<const char*> why_{""};
};

}  // namespace ptone
