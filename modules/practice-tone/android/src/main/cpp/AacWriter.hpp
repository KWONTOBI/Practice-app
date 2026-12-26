// ⏺ 녹음 파일(.m4a, AAC) 쓰기. 소리 스레드는 통에 넣기만 하고(push), 따로 도는 스레드가 압축해서 파일에 씀
#pragma once

#include <media/NdkMediaCodec.h>
#include <media/NdkMediaMuxer.h>

#include <atomic>
#include <string>
#include <thread>
#include <vector>

namespace ptone {

class AacWriter {
 public:
  ~AacWriter() { close(); }
  /** 실패하면 false. bitRate 0이면 채널 수에 맞춰 고름 */
  bool open(const std::string& path, int sampleRate, int channels, int bitRate = 0);
  /** 소리 스레드: 좌·우 n개 (모노 파일이면 왼쪽만). 기다리지 않음 */
  void push(const float* L, const float* R, int n);
  /** 소리 스레드가 아닌 곳에서: 통에 자리가 날 때까지 기다리며 다 넣음. 파일에 못 쓰게 됐으면 false */
  bool pushAll(const float* L, const float* R, int n);
  /** 남은 소리를 다 쓰고 닫음. 재생할 수 있는 파일이 됐으면 true */
  bool close();
  /** 파일에 못 쓴 소리가 있는지 (저장 공간 부족, 기기가 너무 느림) */
  bool lost() const { return lost_.load(); }

 private:
  static constexpr size_t kFrames = 1 << 18;  // 48kHz에서 약 5초
  void run();
  bool feed(bool end);
  bool drain(bool end);
  void releaseAll();

  int rate_ = 48000, ch_ = 1, fd_ = -1;
  AMediaCodec* codec_ = nullptr;
  AMediaMuxer* muxer_ = nullptr;
  ssize_t track_ = -1;
  int64_t fed_ = 0;
  bool wrote_ = false;
  std::vector<float> ring_;
  std::atomic<size_t> w_{0}, r_{0};
  std::atomic<bool> closing_{false}, lost_{false};
  std::thread thread_;
};

}  // namespace ptone
