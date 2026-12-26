// 🎧 백킹트랙 섞기에서 안드로이드가 맡은 부분: 소리 파일 풀기(MediaExtractor+MediaCodec)와 AAC 만들기(AacWriter)
#pragma once

#include "AacWriter.hpp"
#include "BackingMix.hpp"

namespace ptone {

class AndroidAudioFiles : public AudioFiles {
 public:
  bool decode(const std::string& path, const std::string& tmp, int rate, double from, double to, PcmStore& out, Decoded& info) override;
  bool create(const std::string& path, int rate, int bitRate) override { return aac_.open(path, rate, 2, bitRate); }
  bool write(const float* L, const float* R, int n) override { return aac_.pushAll(L, R, n); }
  bool close() override { return aac_.close() && !aac_.lost(); }
  double leadIn(const std::string& tmp, int rate, int channels) override;

 private:
  AacWriter aac_;
};

}  // namespace ptone
