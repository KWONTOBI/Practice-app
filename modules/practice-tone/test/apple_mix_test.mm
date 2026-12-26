// 🎧 아이폰 쪽 백킹트랙 섞기를 맥에서 진짜로 돌려 보는 테스트 (.github/workflows/ios-app.yml의 '컴파일 확인'이 부름)
// 노래: 1초마다 삑 (왼쪽 500Hz, 오른쪽 900Hz) / 녹음: 0.25초부터 0.5초마다 삑 (3000Hz, 모노)
#import <AVFoundation/AVFoundation.h>
#import <AudioToolbox/AudioToolbox.h>
#import <Foundation/Foundation.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

#import "PTBackingMix.h"

#define OK(c, ...)                                      \
  do {                                                  \
    if (!(c)) {                                         \
      std::printf("실패(%d줄): ", __LINE__);            \
      std::printf(__VA_ARGS__), std::printf("\n");      \
      std::exit(1);                                     \
    }                                                   \
  } while (0)

static NSURL *url(const std::string &p) { return [NSURL fileURLWithPath:@(p.c_str())]; }
static AudioStreamBasicDescription floats(double rate, int ch) {
  AudioStreamBasicDescription f = {};
  f.mSampleRate = rate;
  f.mFormatID = kAudioFormatLinearPCM;
  f.mFormatFlags = kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked;
  f.mBitsPerChannel = 32;
  f.mChannelsPerFrame = UInt32(ch);
  f.mFramesPerPacket = 1;
  f.mBytesPerFrame = f.mBytesPerPacket = UInt32(4 * ch);
  return f;
}

/** 소리 파일 만들기 (aac면 .m4a, 아니면 .wav) */
static void make(const std::string &path, bool aac, double rate, int ch, double sec, float (*f)(double, int)) {
  AudioStreamBasicDescription d = {};
  d.mSampleRate = rate;
  d.mChannelsPerFrame = UInt32(ch);
  d.mFormatID = aac ? kAudioFormatMPEG4AAC : kAudioFormatLinearPCM;
  if (!aac) {
    d.mFormatFlags = kAudioFormatFlagIsSignedInteger | kAudioFormatFlagIsPacked;
    d.mBitsPerChannel = 16;
    d.mFramesPerPacket = 1;
    d.mBytesPerFrame = d.mBytesPerPacket = UInt32(2 * ch);
  }
  ExtAudioFileRef o = nullptr;
  OK(ExtAudioFileCreateWithURL((__bridge CFURLRef)url(path), aac ? kAudioFileM4AType : kAudioFileWAVEType, &d, nullptr, kAudioFileFlags_EraseFile, &o) == noErr, "만들기 %s", path.c_str());
  const auto c = floats(rate, ch);
  OK(ExtAudioFileSetProperty(o, kExtAudioFileProperty_ClientDataFormat, sizeof(c), &c) == noErr, "모양 정하기");
  std::vector<float> x(size_t(sec * rate) * size_t(ch));
  for (size_t i = 0; i < x.size(); i++) x[i] = f(double(i / size_t(ch)) / rate, int(i % size_t(ch)));
  for (size_t i = 0; i < x.size(); i += 1024 * size_t(ch)) {
    const size_t n = std::min(x.size() - i, 1024 * size_t(ch));
    AudioBufferList b = {1, {{UInt32(ch), UInt32(n * 4), &x[i]}}};
    OK(ExtAudioFileWrite(o, UInt32(n / size_t(ch)), &b) == noErr, "쓰기");
  }
  OK(ExtAudioFileDispose(o) == noErr, "닫기");
}
/** 파일을 48kHz 스테레오로 풀기 (우리가 쓰는 방법과 같은 ExtAudioFile) */
static std::vector<float> decode(const std::string &path) {
  ExtAudioFileRef f = nullptr;
  OK(ExtAudioFileOpenURL((__bridge CFURLRef)url(path), &f) == noErr, "열기 %s", path.c_str());
  const auto c = floats(48000, 2);
  OK(ExtAudioFileSetProperty(f, kExtAudioFileProperty_ClientDataFormat, sizeof(c), &c) == noErr, "모양 정하기");
  std::vector<float> out, b(8192);
  for (;;) {
    AudioBufferList l = {1, {{2, UInt32(b.size() * 4), b.data()}}};
    UInt32 n = 4096;
    OK(ExtAudioFileRead(f, &n, &l) == noErr, "읽기");
    if (n == 0) break;
    out.insert(out.end(), b.begin(), b.begin() + n * 2);
  }
  ExtAudioFileDispose(f);
  return out;
}
/** 재생기(AVPlayer)와 같은 시계로 풀기 */
static std::vector<float> asPlayer(const std::string &path) {
  AVURLAsset *a = [AVURLAsset URLAssetWithURL:url(path) options:@{AVURLAssetPreferPreciseDurationAndTimingKey : @YES}];
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
  AVAssetTrack *t = [a tracksWithMediaType:AVMediaTypeAudio].firstObject;
#pragma clang diagnostic pop
  AVAssetReader *r = [AVAssetReader assetReaderWithAsset:a error:nil];
  AVAssetReaderTrackOutput *o = [AVAssetReaderTrackOutput
      assetReaderTrackOutputWithTrack:t
                       outputSettings:@{AVFormatIDKey : @(kAudioFormatLinearPCM), AVSampleRateKey : @48000, AVNumberOfChannelsKey : @2, AVLinearPCMBitDepthKey : @32, AVLinearPCMIsFloatKey : @YES, AVLinearPCMIsNonInterleaved : @NO, AVLinearPCMIsBigEndianKey : @NO}];
  [r addOutput:o];
  OK([r startReading], "재생기처럼 읽기");
  std::vector<float> out;
  while (CMSampleBufferRef s = [o copyNextSampleBuffer]) {
    if (out.empty()) std::printf("   (첫 조각 시각 %.4f초) ", CMTimeGetSeconds(CMSampleBufferGetOutputPresentationTimeStamp(s)));
    CMBlockBufferRef b = CMSampleBufferGetDataBuffer(s);
    const size_t n = b ? CMBlockBufferGetDataLength(b) : 0, at = out.size();
    out.resize(at + n / 4);
    if (n) CMBlockBufferCopyDataBytes(b, 0, n, &out[at]);
    CFRelease(s);
  }
  return out;
}
/** 좌우가 다른 소리(노래)·같은 소리(녹음)가 시작하는 곳들(초) */
static std::vector<double> onsets(const std::vector<float> &x, bool song, float th, double from = 0, double to = 1e9) {
  std::vector<double> o;
  double last = -1;
  for (size_t i = 0; i + 1 < x.size(); i += 2) {
    const double t = double(i / 2) / 48000;
    if (t < from || t > to) continue;
    if (std::abs(song ? x[i] - x[i + 1] : (x[i] + x[i + 1]) / 2) > th) {
      if (t - last > 0.2) o.push_back(t);
      last = t;
    }
  }
  return o;
}
static float songAt(double t, int c) { return std::fmod(t + 1e-9, 1.0) < 0.02 ? float(0.5 * std::sin(2 * M_PI * (c ? 900 : 500) * std::fmod(t, 1.0))) : 0; }
static float takeAt(double t, int) { return t >= 0.25 && std::fmod(t - 0.25 + 1e-9, 0.5) < 0.02 ? float(0.4 * std::sin(2 * M_PI * 3000 * std::fmod(t - 0.25, 0.5))) : 0; }

int main(int argc, char **argv) {
  @autoreleasepool {
    OK(argc == 3, "쓰는 법: apple_mix_test <작업 폴더> <clicks.mp3>");
    const std::string dir = argv[1], wav = dir + "/song.wav", m4a = dir + "/노래 1.m4a", mp3 = argv[2];
    make(wav, false, 44100, 2, 8, songAt);
    make(m4a, true, 44100, 2, 8, songAt);
    for (const auto &s : {wav, m4a, mp3}) {
      const auto a = onsets(decode(s), true, 0.15f, 0.5), b = onsets(asPlayer(s), true, 0.15f, 0.5);
      OK(a.size() >= 6 && b.size() >= 6, "노래 풀기 %s (%zu, %zu)", s.c_str(), a.size(), b.size());
      std::printf("노래 %-10s 1초 삑: 섞을 때 %.4f초, 재생기 %.4f초\n", s.substr(s.size() - 4).c_str(), a[0], b[0]);
    }
    for (int rate : {48000, 44100, 24000})
      for (const auto &song : {wav, m4a, mp3}) {
        const std::string take = dir + "/take.m4a";
        make(take, true, rate, 1, 9, takeAt);
        const auto t0 = std::chrono::steady_clock::now();
        NSString *why = [PTBackingMix mixTake:@(take.c_str()) songs:@[ @(song.c_str()), @(wav.c_str()) ] parts:@[ @[ @1.4, @3.5, @2, @1 ], @[ @5.15, @0.5, @9, @1 ] ] gain:0.8 endSec:0];
        OK(why == nil, "섞기: %s", why.UTF8String);
        const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
        const auto y = decode(take);
        const auto s = onsets(y, true, 0.12f), t = onsets(y, false, 0.12f, 0, 1);
        std::printf("녹음 %dHz + %s: %.3f초, %.0fms, 노래", rate, song.substr(song.size() - 4).c_str(), double(y.size()) / 96000, ms);
        for (double v : s) std::printf(" %.4f", v);
        std::printf(" / 녹음");
        for (double v : t) std::printf(" %.4f", v);
        std::printf("\n");
        OK(std::abs(double(y.size()) / 96000 - 9) < 0.03, "길이");
        const double want[] = {1.9, 2.9, 5.65, 6.65, 7.65, 8.65};
        OK(s.size() == 6 && t.size() == 2, "삑 개수");
        for (size_t i = 0; i < 6; i++) OK(std::abs(s[i] - want[i]) < 0.03, "노래 자리");
        OK(std::abs(t[0] - 0.25) < 0.005 && std::abs(t[1] - 0.75) < 0.005, "녹음 자리");
      }
    // 없는 노래: 까닭을 돌려주고 녹음은 그대로
    const std::string take = dir + "/keep.m4a";
    make(take, true, 48000, 1, 3, takeAt);
    NSData *before = [NSData dataWithContentsOfURL:url(take)];
    NSString *bad = [PTBackingMix mixTake:@(take.c_str()) songs:@[ @"/no/such.mp3" ] parts:@[ @[ @0, @0, @2, @1 ] ] gain:1 endSec:0];
    OK(bad != nil, "실패를 알려야 함");
    OK([before isEqualToData:[NSData dataWithContentsOfURL:url(take)]], "녹음이 그대로여야 함");
    std::printf("ok  아이폰 백킹트랙 섞기\n");
  }
}
