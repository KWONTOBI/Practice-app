// 맥 전용 도우미: 한 장치(A)에 사인파를 틀고, 동시에 다른 장치(B)에서 나오는 소리를 받아 '끊긴 자리'를 셈
//   loop list | loop default-in <이름> | loop default-out <이름> | loop run <A 이름> <B 이름> <초> <wav>
#import <AudioToolbox/AudioToolbox.h>
#import <CoreAudio/CoreAudio.h>
#import <Foundation/Foundation.h>
#include <cmath>
#include <string>
#include <vector>

static std::vector<AudioDeviceID> devices() {
  AudioObjectPropertyAddress a = {kAudioHardwarePropertyDevices, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain};
  UInt32 size = 0;
  AudioObjectGetPropertyDataSize(kAudioObjectSystemObject, &a, 0, nullptr, &size);
  std::vector<AudioDeviceID> d(size / sizeof(AudioDeviceID));
  AudioObjectGetPropertyData(kAudioObjectSystemObject, &a, 0, nullptr, &size, d.data());
  return d;
}
static std::string nameOf(AudioDeviceID d) {
  AudioObjectPropertyAddress a = {kAudioObjectPropertyName, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain};
  CFStringRef s = nullptr;
  UInt32 size = sizeof s;
  if (AudioObjectGetPropertyData(d, &a, 0, nullptr, &size, &s) || !s) return "?";
  return ((__bridge_transfer NSString *)s).UTF8String;
}
static AudioDeviceID find(const char *n) {
  for (AudioDeviceID d : devices()) if (nameOf(d) == n) return d;
  std::fprintf(stderr, "장치 없음: %s\n", n);
  std::exit(2);
}
static UInt32 prop(AudioDeviceID d, AudioObjectPropertySelector s) {
  AudioObjectPropertyAddress a = {s, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain};
  UInt32 v = 0, size = sizeof v;
  AudioObjectGetPropertyData(d, &a, 0, nullptr, &size, &v);
  return v;
}
static double phase = 0;
static std::vector<float> got;
static OSStatus play(AudioObjectID, const AudioTimeStamp *, const AudioBufferList *, const AudioTimeStamp *, AudioBufferList *out, const AudioTimeStamp *, void *) {
  double p = phase;
  for (UInt32 b = 0; b < out->mNumberBuffers; b++) {
    float *f = static_cast<float *>(out->mBuffers[b].mData);
    const UInt32 ch = out->mBuffers[b].mNumberChannels, n = out->mBuffers[b].mDataByteSize / (4 * ch);
    p = phase;
    for (UInt32 i = 0; i < n; i++, p += 2 * M_PI * 440 / 48000)
      for (UInt32 c = 0; c < ch; c++) f[i * ch + c] = 0.25f * float(std::sin(p));
  }
  phase = std::fmod(p, 2 * M_PI);
  return noErr;
}
static OSStatus take(AudioObjectID, const AudioTimeStamp *, const AudioBufferList *in, const AudioTimeStamp *, AudioBufferList *, const AudioTimeStamp *, void *) {
  const AudioBuffer &b = in->mBuffers[0];
  const UInt32 ch = b.mNumberChannels, n = b.mDataByteSize / (4 * ch);
  const float *f = static_cast<const float *>(b.mData);
  for (UInt32 i = 0; i < n && got.size() < got.capacity(); i++) got.push_back(f[i * ch]);
  return noErr;
}
int main(int argc, char **argv) {
  const std::string what = argc > 1 ? argv[1] : "list";
  if (what == "list") {
    for (AudioDeviceID d : devices())
      std::printf("%u  %s  버퍼 %u  종류 %.4s\n", d, nameOf(d).c_str(), prop(d, kAudioDevicePropertyBufferFrameSize),
                  [&] { static UInt32 t; t = CFSwapInt32HostToBig(prop(d, kAudioDevicePropertyTransportType)); return reinterpret_cast<char *>(&t); }());
    return 0;
  }
  if (what == "default-in" || what == "default-out") {
    AudioDeviceID d = find(argv[2]);
    AudioObjectPropertyAddress a = {what == "default-in" ? kAudioHardwarePropertyDefaultInputDevice : kAudioHardwarePropertyDefaultOutputDevice,
                                    kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain};
    const OSStatus st = AudioObjectSetPropertyData(kAudioObjectSystemObject, &a, 0, nullptr, sizeof d, &d);
    std::printf("%s → %s (%d)\n", what.c_str(), argv[2], int(st));
    return st ? 1 : 0;
  }
  const AudioDeviceID A = find(argv[2]), B = find(argv[3]);
  const double sec = std::atof(argv[4]);
  got.reserve(size_t(sec * 48000) + 48000);
  AudioDeviceIOProcID pa, pb;
  OSStatus e1 = AudioDeviceCreateIOProcID(A, play, nullptr, &pa), e2 = AudioDeviceCreateIOProcID(B, take, nullptr, &pb);
  OSStatus e3 = AudioDeviceStart(A, pa), e4 = AudioDeviceStart(B, pb);
  std::printf("loop 시작 %d %d %d %d\n", int(e1), int(e2), int(e3), int(e4));
  std::fflush(stdout);
  [NSThread sleepForTimeInterval:sec];
  AudioDeviceStop(A, pa);
  AudioDeviceStop(B, pb);
  // 440Hz 사인파라면 x[i+1] = 2cos(w)x[i] - x[i-1]. 어긋난 만큼이 '딱' 소리
  const double k = 2 * std::cos(2 * M_PI * 440 / 48000);
  double peak = 0, worst = 0;
  size_t first = got.size(), last = 0;
  for (size_t i = 0; i < got.size(); i++) if (std::fabs(got[i]) > 0.01) { first = std::min(first, i); last = i; peak = std::max(peak, double(std::fabs(got[i]))); }
  int jumps = 0;
  size_t quietUntil = 0;
  const size_t from = first + 24000, to = last > 24000 ? last - 24000 : 0;  // 켜고 끄는 순간은 빼고 봄
  for (size_t i = from + 1; i + 1 < to; i++) {
    const double e = std::fabs(got[i + 1] - k * got[i] + got[i - 1]);
    worst = std::max(worst, e);
    if (e > 0.004 && i > quietUntil) { jumps++; quietUntil = i + 48; }
  }
  const double span = to > from ? double(to - from) / 48000 : 0;
  std::printf("받은 소리 %.2f초 (들린 곳 %.2f초), 가장 큰 값 %.3f, 끊긴 자리 %d번 (1초에 %.1f번), 가장 큰 '딱' %.4f\n", double(got.size()) / 48000, span, peak,
              jumps, span > 0 ? jumps / span : 0, worst);
  if (argc > 5) {
    if (FILE *f = std::fopen(argv[5], "wb")) { std::fwrite(got.data(), 4, got.size(), f); std::fclose(f); }
  }
  return 0;
}
