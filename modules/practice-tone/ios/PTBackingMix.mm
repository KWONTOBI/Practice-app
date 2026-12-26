// 🎧 백킹트랙 섞기에서 아이폰이 맡은 부분: 소리 파일 풀기와 AAC 만들기 (ExtAudioFile)
// 애플 부품이 샘플레이트 바꾸기와 '압축하면서 앞에 생긴 빈 소리' 빼기를 알아서 해 줌
#import "PTBackingMix.h"

#import <AudioToolbox/AudioToolbox.h>

#include <algorithm>
#include <cmath>
#include <string>
#include <vector>

#include "cpp/BackingMix.hpp"

namespace {

AudioStreamBasicDescription pcm16(double rate, int channels) {
  AudioStreamBasicDescription f = {};
  f.mSampleRate = rate;
  f.mFormatID = kAudioFormatLinearPCM;
  f.mFormatFlags = kAudioFormatFlagIsSignedInteger | kAudioFormatFlagIsPacked;
  f.mBitsPerChannel = 16;
  f.mChannelsPerFrame = UInt32(channels);
  f.mFramesPerPacket = 1;
  f.mBytesPerFrame = UInt32(2 * channels);
  f.mBytesPerPacket = f.mBytesPerFrame;
  return f;
}

NSURL *fileURL(const std::string &path) { return [NSURL fileURLWithPath:[NSString stringWithUTF8String:path.c_str()]]; }

class AppleAudioFiles : public ptone::AudioFiles {
 public:
  ~AppleAudioFiles() override { close(); }

  bool decode(const std::string &path, const std::string &tmp, int rate, double from, double to, ptone::PcmStore &out,
              Decoded &info) override {
    ExtAudioFileRef f = nullptr;
    if (ExtAudioFileOpenURL((__bridge CFURLRef)fileURL(path), &f) != noErr || !f) return false;
    const bool ok = read(f, tmp, rate, from, to, out, info);
    ExtAudioFileDispose(f);
    return ok;
  }

  bool create(const std::string &path, int rate, int bitRate) override {
    AudioStreamBasicDescription aac = {};
    aac.mSampleRate = rate;
    aac.mFormatID = kAudioFormatMPEG4AAC;
    aac.mChannelsPerFrame = 2;
    if (ExtAudioFileCreateWithURL((__bridge CFURLRef)fileURL(path), kAudioFileM4AType, &aac, nullptr, kAudioFileFlags_EraseFile, &_out) !=
            noErr ||
        !_out)
      return false;
#if TARGET_OS_IPHONE  // 맥(테스트)에는 고를 것이 없음
    UInt32 codec = kAppleSoftwareAudioCodecManufacturer;
    ExtAudioFileSetProperty(_out, kExtAudioFileProperty_CodecManufacturer, sizeof(codec), &codec);
#endif
    const AudioStreamBasicDescription client = pcm16(rate, 2);
    if (ExtAudioFileSetProperty(_out, kExtAudioFileProperty_ClientDataFormat, sizeof(client), &client) != noErr) return false;
    // 압축 크기 정하기. 안 받아 주면 애플이 고른 크기로 둠
    AudioConverterRef conv = nullptr;
    UInt32 size = sizeof(conv);
    if (ExtAudioFileGetProperty(_out, kExtAudioFileProperty_AudioConverter, &size, &conv) == noErr && conv) {
      UInt32 bits = UInt32(bitRate);
      if (AudioConverterSetProperty(conv, kAudioConverterEncodeBitRate, sizeof(bits), &bits) == noErr) {
        CFArrayRef config = nullptr;  // 바뀐 설정을 파일 쪽에도 알림
        ExtAudioFileSetProperty(_out, kExtAudioFileProperty_ConverterConfig, sizeof(config), &config);
      }
    }
    return true;
  }

  bool write(const float *L, const float *R, int n) override {
    if (!_out) return false;
    _buf.resize(size_t(n) * 2);
    for (int i = 0; i < n; i++) {
      _buf[size_t(i) * 2] = int16_t(std::lrint(std::clamp(L[i], -1.f, 1.f) * 32767.f));
      _buf[size_t(i) * 2 + 1] = int16_t(std::lrint(std::clamp(R[i], -1.f, 1.f) * 32767.f));
    }
    AudioBufferList abl = {};
    abl.mNumberBuffers = 1;
    abl.mBuffers[0].mNumberChannels = 2;
    abl.mBuffers[0].mDataByteSize = UInt32(_buf.size() * sizeof(int16_t));
    abl.mBuffers[0].mData = _buf.data();
    return ExtAudioFileWrite(_out, UInt32(n), &abl) == noErr;
  }

  bool close() override {
    if (!_out) return false;
    const OSStatus s = ExtAudioFileDispose(_out);
    _out = nullptr;
    return s == noErr;
  }

 private:
  bool read(ExtAudioFileRef f, const std::string &tmp, int rate, double from, double to, ptone::PcmStore &out, Decoded &info) {
    AudioStreamBasicDescription own = {};
    UInt32 size = sizeof(own);
    if (ExtAudioFileGetProperty(f, kExtAudioFileProperty_FileDataFormat, &size, &own) != noErr || own.mSampleRate <= 0 ||
        own.mChannelsPerFrame == 0)
      return false;
    info.ownRate = int(std::lrint(own.mSampleRate));
    info.rate = rate > 0 ? rate : ptone::mixRate(info.ownRate);
    const int ch = own.mChannelsPerFrame > 1 ? 2 : 1;
    const AudioStreamBasicDescription client = pcm16(info.rate, ch);
    if (ExtAudioFileSetProperty(f, kExtAudioFileProperty_ClientDataFormat, sizeof(client), &client) != noErr || !out.open(tmp, ch)) return false;
    // 처음부터 풀면서 필요한 곳만 담음 (중간으로 건너뛰면 MP3는 자리가 조금 어긋날 수 있음)
    const int64_t first = int64_t(std::floor(std::max(0.0, from) * info.rate));
    const int64_t last = to > 1e8 ? INT64_MAX : int64_t(std::ceil(to * info.rate));
    info.start = double(first) / info.rate;
    constexpr UInt32 kFrames = 8192;
    std::vector<int16_t> buf(size_t(kFrames) * size_t(ch));
    for (int64_t seen = 0; seen < last;) {
      AudioBufferList abl = {};
      abl.mNumberBuffers = 1;
      abl.mBuffers[0].mNumberChannels = UInt32(ch);
      abl.mBuffers[0].mDataByteSize = UInt32(buf.size() * sizeof(int16_t));
      abl.mBuffers[0].mData = buf.data();
      UInt32 n = kFrames;
      if (ExtAudioFileRead(f, &n, &abl) != noErr) return false;
      if (n == 0) break;
      const int64_t a = std::clamp<int64_t>(first - seen, 0, n), b = std::clamp<int64_t>(last - seen, 0, n);
      if (b > a && !out.add(&buf[size_t(a) * size_t(ch)], size_t(b - a))) return false;
      seen += n;
    }
    return out.seal();
  }

  ExtAudioFileRef _out = nullptr;
  std::vector<int16_t> _buf;
};

}  // namespace

@implementation PTBackingMix

+ (NSString *)mixTake:(NSString *)take
                songs:(NSArray<NSString *> *)songs
                parts:(NSArray<NSArray<NSNumber *> *> *)parts
                 gain:(double)gain
               endSec:(double)endSec {
  if (songs.count != parts.count) return @"bad numbers";
  std::vector<ptone::SongFile> list;
  for (NSUInteger i = 0; i < songs.count; i++) {
    std::vector<double> v;
    for (NSNumber *n in parts[i]) v.push_back(n.doubleValue);
    list.push_back({songs[i].UTF8String, ptone::readParts(v.data(), v.size())});
  }
  AppleAudioFiles files;
  const std::string why = ptone::mixIntoTake(files, take.UTF8String, list, float(gain), endSec, NSTemporaryDirectory().UTF8String);
  return why.empty() ? nil : [NSString stringWithUTF8String:why.c_str()];
}

@end
