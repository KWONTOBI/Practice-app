// 🎸 아이폰 Rig 엔진 (설명은 PTToneEngine.h)
// 한 번 켜면 끌 때까지 계속 소리가 남 (Rig 화면을 닫아도, 녹음을 시작·끝내도). 녹음은 켜진 채로 파일만 열고 닫음
// 소리 길: 입력(AVAudioSinkNode) → 채널 고르기 → [AUv3: NAM 앞] → RigCore(입력 게인 → NAM A·B → IR → 음량) → [AUv3: 맨 뒤]
//   → ① 녹음 파일 (ExtAudioFileWriteAsync: 소리 스레드에서 써도 되는 애플 기능)
//   → ② 통(StereoRing) → 이어폰·인터페이스 출력(AVAudioSourceNode)
// 소리 스레드에서는 메모리를 새로 잡지 않음 (RigCore 안 잠금은 try_lock만).
#import "PTToneEngine.h"
#import "PTAudioUnitHost.h"

#import <AVFoundation/AVFoundation.h>
#import <AudioToolbox/AudioToolbox.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstddef>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <mutex>
#include <string>
#include <unistd.h>
#include <vector>

#include "cpp/InputTap.hpp"
#include "cpp/RigDsp.hpp"
#include "cpp/ToneDsp.hpp"

namespace {

constexpr int kChunk = 4096;           // 한 번에 계산하는 최대 개수
constexpr size_t kRingFrames = 16384;  // 이어폰 쪽으로 넘기는 통 크기 (2의 거듭제곱)
constexpr int kMaxInputs = 16;         // 채널 자동 고르기에서 보는 최대 입력 수
NSString *const kDomain = @"PracticeTone";
constexpr NSUInteger kWhySuspended = 1;  // AVAudioSessionInterruptionReasonAppWasSuspended (새 SDK에서 이름이 빠질 수 있어 숫자로)

NSError *makeError(NSInteger code, NSString *message) {
  return [NSError errorWithDomain:kDomain code:code userInfo:@{NSLocalizedDescriptionKey : message}];
}

NSString *reasonText(ptone::IrError e) {
  switch (e) {
    case ptone::IrError::empty: return @"empty";
    case ptone::IrError::tooLong: return @"tooLong";
    case ptone::IrError::silent: return @"silent";
    default: return @"notAudio";
  }
}

// 입력 쪽(넣기)에서 출력 쪽(빼기)으로 소리를 넘기는 통. 한 쪽은 넣기만, 한 쪽은 빼기만 해서 잠금이 필요 없음
struct StereoRing {
  std::vector<float> data = std::vector<float>(kRingFrames * 2, 0.f);
  std::atomic<size_t> w{0}, r{0};

  void push(const float *L, const float *R, int n) {
    const size_t wi = w.load(std::memory_order_relaxed), ri = r.load(std::memory_order_acquire);
    const size_t m = std::min<size_t>(size_t(n), kRingFrames - (wi - ri));
    for (size_t i = 0; i < m; i++) {
      const size_t k = ((wi + i) & (kRingFrames - 1)) * 2;
      data[k] = L[i];
      data[k + 1] = R[i];
    }
    w.store(wi + m, std::memory_order_release);
  }

  /// 빼기. 너무 많이 쌓였으면(내 소리가 늦게 들리면) 오래된 것을 버려 지연을 짧게 유지
  void pop(float *L, float *R, int n) {
    size_t ri = r.load(std::memory_order_relaxed);
    size_t avail = w.load(std::memory_order_acquire) - ri;
    const size_t keep = size_t(n) * 2 + 256;
    if (avail > keep) {
      ri += avail - keep;
      avail = keep;
    }
    const size_t m = std::min<size_t>(size_t(n), avail);
    for (size_t i = 0; i < m; i++) {
      const size_t k = ((ri + i) & (kRingFrames - 1)) * 2;
      L[i] = data[k];
      R[i] = data[k + 1];
    }
    for (size_t i = m; i < size_t(n); i++) L[i] = R[i] = 0.f;
    r.store(ri + m, std::memory_order_release);
  }
};

// 소리 스레드 두 개(입력·출력)가 같이 쓰는 것들
struct State {
  std::unique_ptr<ptone::RigCore> core;
  int fileChannels = 1;  // 녹음 파일 채널 수 (스테레오 IR·이펙터를 켜고 시작했으면 2)
  bool fileDry = false;  // 효과를 거치지 않은 소리로 녹음
  std::vector<float> mono = std::vector<float>(kChunk, 0.f);
  std::vector<float> dry = std::vector<float>(kChunk, 0.f);
  std::vector<float> L = std::vector<float>(kChunk, 0.f);
  std::vector<float> R = std::vector<float>(kChunk, 0.f);
  std::vector<float> spare = std::vector<float>(kChunk, 0.f);  // 출력 채널이 하나뿐일 때 버릴 곳
  StereoRing ring;
  ptone::InputTap tap;             // 튜너가 나눠 듣는 생소리
  std::atomic<uint64_t> heard{0};  // 지금까지 받은 소리 개수
  std::atomic<bool> monitor{false};
  std::atomic<bool> recording{false};
  std::atomic<bool> inWrite{false};
  std::atomic<bool> uiClip{false};
  std::atomic<bool> recClip{false};
  // 🔌 AUv3 효과 (없으면 nullptr). 바꿀 때: 새것을 넣고(exchange) inAu가 false가 될 때까지 기다린 뒤 옛것을 지움
  std::atomic<ptone::AuHost *> au{nullptr};
  std::atomic<bool> inAu{false};
  std::atomic<bool> inMeter{false};
  std::atomic<bool> auOn{true};
  std::atomic<bool> auPost{true};
  std::atomic<bool> auDead{false};
  std::atomic<int> channelMode{int(PTChannelAuto)};
  std::atomic<int> chosen{0};
  std::atomic<int> channels{1};
  float levels[kMaxInputs] = {};
  ExtAudioFileRef file = nullptr;
  AudioBufferList *abl = nullptr;

  ~State() {
    delete au.exchange(nullptr);  // 보통은 stop()에서 이미 비움
    if (file) ExtAudioFileDispose(file);
    if (abl) std::free(abl);
  }

  /// 입력에서 소리가 들어올 때마다 (소리 스레드)
  void receive(const AudioBufferList *in, UInt32 frames, uint64_t hostTime) {
    UInt32 done = 0;
    heard.fetch_add(frames, std::memory_order_relaxed);
    while (done < frames) {
      const int n = int(std::min<UInt32>(frames - done, kChunk));
      pick(in, done, n);
      std::copy(mono.begin(), mono.begin() + n, dry.begin());
      tap.push(dry.data(), n);
      const uint64_t at = hostTime && done == 0 ? hostTime : 0;  // 보통은 한 번에 다 들어옴
      inAu.store(true);  // 먼저 표시하고 나서 au를 봄 → 효과를 바꾸는 쪽이 쓰는 중인 것을 지우지 않음
      ptone::AuHost *fx = au.load();
      const bool fxOn = fx && auOn.load(std::memory_order_relaxed) && !fx->isDead();
      const bool post = auPost.load(std::memory_order_relaxed);
      if (fxOn && !post) {
        // NAM 앞: 모노 → 효과(두 쪽 같게 넣음) → 두 쪽 평균을 다시 모노로
        std::copy(mono.begin(), mono.begin() + n, L.begin());
        std::copy(mono.begin(), mono.begin() + n, R.begin());
        fx->process(L.data(), R.data(), n, at);
        for (int i = 0; i < n; i++) mono[i] = 0.5f * (L[i] + R[i]);
      }
      core->process(mono.data(), L.data(), R.data(), n);
      bool clipped = core->takeClip();
      if (fxOn && post) {
        fx->process(L.data(), R.data(), n, at);  // 맨 뒤: 스테레오 그대로
        for (int i = 0; i < n && !clipped; i++) clipped = std::fabs(L[i]) >= ptone::kClipLevel || std::fabs(R[i]) >= ptone::kClipLevel;
      }
      inAu.store(false);
      if (clipped) {
        uiClip.store(true);
        if (recording.load()) recClip.store(true);
      }
      if (monitor.load(std::memory_order_relaxed)) ring.push(L.data(), R.data(), n);
      write(n);
      done += UInt32(n);
    }
  }

  /// 채널 c의 n개 (버퍼가 채널별이든 번갈아 들어 있든)
  static bool channelPtr(const AudioBufferList *in, int c, const float *&src, UInt32 &stride, UInt32 &have) {
    int base = 0;
    for (UInt32 b = 0; b < in->mNumberBuffers; b++) {
      const AudioBuffer &buf = in->mBuffers[b];
      const int ch = int(std::max<UInt32>(buf.mNumberChannels, 1));
      if (c < base + ch) {
        if (!buf.mData) return false;
        stride = UInt32(ch);
        src = static_cast<const float *>(buf.mData) + (c - base);
        have = buf.mDataByteSize / UInt32(sizeof(float) * ch);
        return true;
      }
      base += ch;
    }
    return false;
  }

  static int countChannels(const AudioBufferList *in) {
    int n = 0;
    for (UInt32 b = 0; b < in->mNumberBuffers; b++) n += int(std::max<UInt32>(in->mBuffers[b].mNumberChannels, 1));
    return n;
  }

  /// 채널 고르기: 자동(소리가 들어오는 쪽, 튜너와 같은 규칙) / 평균 / 한 채널
  void pick(const AudioBufferList *in, UInt32 offset, int n) {
    const int count = std::min(countChannels(in), kMaxInputs);
    channels.store(count, std::memory_order_relaxed);
    const int mode = channelMode.load(std::memory_order_relaxed);
    std::fill(mono.begin(), mono.begin() + n, 0.f);
    auto add = [&](int c, float gain) {
      const float *src = nullptr;
      UInt32 stride = 1, have = 0;
      if (!channelPtr(in, c, src, stride, have)) return;
      for (int i = 0; i < n && offset + UInt32(i) < have; i++) mono[i] += gain * src[(offset + UInt32(i)) * stride];
    };
    if (count <= 1) {
      add(0, 1);
      chosen.store(0, std::memory_order_relaxed);
      return;
    }
    if (mode == PTChannelMix) {
      for (int c = 0; c < count; c++) add(c, 1.f / float(count));
      chosen.store(-1, std::memory_order_relaxed);
      return;
    }
    int c0 = mode >= 0 ? std::min(mode, count - 1) : chosen.load(std::memory_order_relaxed);
    if (mode == PTChannelAuto) {
      // 채널별 크기를 부드럽게 따라가다가, 다른 채널이 2배(6dB) 넘게 크면 그쪽으로 (왔다 갔다 방지)
      for (int c = 0; c < count; c++) {
        const float *src = nullptr;
        UInt32 stride = 1, have = 0;
        if (!channelPtr(in, c, src, stride, have)) continue;
        double s = 0;
        int m = 0;
        for (int i = 0; i < n && offset + UInt32(i) < have; i++, m++) {
          const float v = src[(offset + UInt32(i)) * stride];
          s += double(v) * v;
        }
        const float level = m > 0 ? float(std::sqrt(s / m)) : 0.f;
        levels[c] += (level - levels[c]) * 0.25f;
      }
      if (c0 < 0 || c0 >= count) c0 = 0;
      for (int c = 0; c < count; c++)
        if (c != c0 && levels[c] > 0.001f && levels[c] > levels[c0] * 2) c0 = c;
    }
    chosen.store(c0, std::memory_order_relaxed);
    add(c0, 1);
  }

  void write(int n) {
    inWrite.store(true);  // 먼저 표시하고 나서 recording을 봄 → stop()이 파일을 닫는 순간과 겹치지 않음
    if (recording.load() && file) {
      // 모노로 시작한 녹음 도중에 스테레오 효과를 켬 → 두 쪽을 합쳐서 (핑퐁 딜레이 한쪽이 사라지지 않게). 같은 소리면 그대로
      if (fileChannels == 1 && !fileDry)
        for (int i = 0; i < n; i++) L[size_t(i)] = 0.5f * (L[size_t(i)] + R[size_t(i)]);
      abl->mBuffers[0].mData = fileDry ? dry.data() : L.data();
      abl->mBuffers[0].mDataByteSize = UInt32(n * sizeof(float));
      if (fileChannels > 1) {
        abl->mBuffers[1].mData = R.data();
        abl->mBuffers[1].mDataByteSize = UInt32(n * sizeof(float));
      }
      ExtAudioFileWriteAsync(file, UInt32(n), abl);
    }
    inWrite.store(false);
  }
};

/// IR 파일 읽기 (targetRate > 0이면 그 샘플레이트로 바꿔서). 실패하면 이유를 돌려줌
NSString *readIr(NSString *path, double targetRate, std::vector<std::vector<float>> &out, double &rate) {
  NSError *err = nil;
  AVAudioFile *file = [[AVAudioFile alloc] initForReading:[NSURL fileURLWithPath:path]
                                             commonFormat:AVAudioPCMFormatFloat32
                                              interleaved:NO
                                                    error:&err];
  if (!file) return @"notAudio";
  AVAudioFormat *fmt = file.processingFormat;
  rate = fmt.sampleRate;
  const AVAudioFramePosition len = file.length;
  if (len <= 0 || fmt.channelCount == 0 || rate <= 0) return @"empty";
  if (double(len) > ptone::kMaxIrSeconds * rate) return @"tooLong";
  AVAudioPCMBuffer *buf = [[AVAudioPCMBuffer alloc] initWithPCMFormat:fmt frameCapacity:AVAudioFrameCount(len)];
  if (!buf || ![file readIntoBuffer:buf error:&err] || buf.frameLength == 0) return @"notAudio";

  if (targetRate > 0 && std::fabs(targetRate - rate) > 0.5) {
    AVAudioFormat *to = [[AVAudioFormat alloc] initWithCommonFormat:AVAudioPCMFormatFloat32
                                                         sampleRate:targetRate
                                                           channels:fmt.channelCount
                                                        interleaved:NO];
    AVAudioConverter *conv = [[AVAudioConverter alloc] initFromFormat:fmt toFormat:to];
    if (!to || !conv) return @"notAudio";
    conv.sampleRateConverterQuality = AVAudioQualityMax;
    const AVAudioFrameCount cap = AVAudioFrameCount(std::ceil(double(buf.frameLength) * targetRate / rate)) + 4096;
    AVAudioPCMBuffer *res = [[AVAudioPCMBuffer alloc] initWithPCMFormat:to frameCapacity:cap];
    __block BOOL given = NO;
    AVAudioPCMBuffer *source = buf;
    const AVAudioConverterOutputStatus st =
        [conv convertToBuffer:res
                        error:&err
           withInputFromBlock:^AVAudioBuffer *(AVAudioPacketCount, AVAudioConverterInputStatus *status) {
             if (given) {
               *status = AVAudioConverterInputStatus_EndOfStream;
               return nil;
             }
             given = YES;
             *status = AVAudioConverterInputStatus_HaveData;
             return source;
           }];
    if (st == AVAudioConverterOutputStatus_Error || res.frameLength == 0) return @"notAudio";
    buf = res;
    rate = targetRate;
  }

  const AVAudioChannelCount chs = std::min<AVAudioChannelCount>(buf.format.channelCount, ptone::kMaxChannels);
  out.assign(chs, {});
  for (AVAudioChannelCount c = 0; c < chs; c++) {
    const float *p = buf.floatChannelData[c];
    out[c].assign(p, p + buf.frameLength);
  }
  return nil;
}

NSString *portType(AVAudioSessionPort t) {
  if ([t isEqualToString:AVAudioSessionPortBuiltInMic] || [t isEqualToString:AVAudioSessionPortBuiltInSpeaker]) return @"builtIn";
  if ([t isEqualToString:AVAudioSessionPortBuiltInReceiver]) return @"receiver";
  if ([t isEqualToString:AVAudioSessionPortUSBAudio]) return @"usb";
  if ([t isEqualToString:AVAudioSessionPortHeadsetMic] || [t isEqualToString:AVAudioSessionPortHeadphones] ||
      [t isEqualToString:AVAudioSessionPortLineIn] || [t isEqualToString:AVAudioSessionPortLineOut])
    return @"wired";
  if ([t isEqualToString:AVAudioSessionPortBluetoothA2DP] || [t isEqualToString:AVAudioSessionPortBluetoothHFP] ||
      [t isEqualToString:AVAudioSessionPortBluetoothLE])
    return @"bluetooth";
  return @"other";
}

/// 오디오 인터페이스(USB)가 있으면 그것을 입력으로 (출력도 iOS가 같은 장치로 보냄). 채널은 있는 만큼 다
void preferInterface() {
  AVAudioSession *session = AVAudioSession.sharedInstance;
  for (AVAudioSessionPortDescription *p in session.availableInputs) {
    if ([p.portType isEqualToString:AVAudioSessionPortUSBAudio]) {
      if (![session.currentRoute.inputs.firstObject.UID isEqualToString:p.UID]) [session setPreferredInput:p error:nil];
      break;
    }
  }
  const NSInteger maxCh = session.maximumInputNumberOfChannels;
  if (maxCh > 1) [session setPreferredInputNumberOfChannels:std::min<NSInteger>(maxCh, kMaxInputs) error:nil];
}

/// 앱의 소리 설정을 Rig에 맞게: 마이크 + 스피커, 48kHz, 짧은 지연. 다른 화면이 바꿔 놓았을 수도 있어서 다시 켤 때마다 부름
bool claimSession(NSError **error) {
  AVAudioSession *session = AVAudioSession.sharedInstance;
  NSError *err = nil;
  const AVAudioSessionCategoryOptions options = AVAudioSessionCategoryOptionDefaultToSpeaker | AVAudioSessionCategoryOptionAllowBluetoothA2DP |
                                                AVAudioSessionCategoryOptionMixWithOthers;
  // 이미 맞으면 건드리지 않음 (다른 앱을 보는 동안 다시 켤 때 방식을 바꾸면 iOS가 거절할 수 있음)
  const bool same = [session.category isEqualToString:AVAudioSessionCategoryPlayAndRecord] &&
                    [session.mode isEqualToString:AVAudioSessionModeMeasurement] && (session.categoryOptions & options) == options;
  // .measurement: 말소리용 처리(자동 음량 등)를 꺼서 악기 소리 그대로.
  // 이어폰이 없으면 스피커로, 블루투스 이어폰은 듣기만 (입력은 폰 마이크·오디오 인터페이스).
  // MixWithOthers: 계속 켜 두는 것이라 다른 앱의 반주 음악을 끄지 않음
  BOOL ok = same || [session setCategory:AVAudioSessionCategoryPlayAndRecord mode:AVAudioSessionModeMeasurement options:options error:&err];
  if (ok) {
    [session setPreferredSampleRate:48000 error:nil];        // NAM 모델 대부분이 48kHz로 배움
    [session setPreferredIOBufferDuration:0.005 error:nil];  // 약 256개 = 5ms (내 소리가 늦게 들리지 않게)
    ok = [session setActive:YES error:&err];
  }
  if (!ok) {
    if (error) *error = err ?: makeError(1, @"audio session");
    return false;
  }
  preferInterface();
  return true;
}

/// 폰 마이크로 받아 폰 스피커로 내보내는 중인지 (삐- 하고 하울링이 남)
bool routeLoops() {
  AVAudioSessionRouteDescription *route = AVAudioSession.sharedInstance.currentRoute;
  AVAudioSessionPortDescription *in = route.inputs.firstObject, *out = route.outputs.firstObject;
  if (!in || !out || ![portType(in.portType) isEqualToString:@"builtIn"]) return false;
  NSString *to = portType(out.portType);
  return [to isEqualToString:@"builtIn"] || [to isEqualToString:@"receiver"];
}

/// AUv3 효과 이름표: 종류-세부-만든 곳 (16진수 8자리씩). 파일 이름으로도 씀
NSString *auIdString(const AudioComponentDescription &d) {
  return [NSString stringWithFormat:@"%08x-%08x-%08x", unsigned(d.componentType), unsigned(d.componentSubType),
                                    unsigned(d.componentManufacturer)];
}

bool parseAuId(NSString *ident, AudioComponentDescription &d) {
  unsigned t = 0, st = 0, m = 0;
  if (ident.length != 26 || std::sscanf(ident.UTF8String, "%8x-%8x-%8x", &t, &st, &m) != 3) return false;
  d = {};
  d.componentType = t;
  d.componentSubType = st;
  d.componentManufacturer = m;
  return true;
}

/// 효과마다 노브 설정을 기억하는 파일 (문서 폴더/AudioUnitStates/이름표.plist)
NSString *auStatePath(NSString *ident) {
  NSURL *docs = [NSFileManager.defaultManager URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject;
  if (!docs.path) return nil;
  NSString *dir = [docs.path stringByAppendingPathComponent:@"AudioUnitStates"];
  [NSFileManager.defaultManager createDirectoryAtPath:dir withIntermediateDirectories:YES attributes:nil error:nil];
  return [dir stringByAppendingPathComponent:[ident stringByAppendingString:@".plist"]];
}

/// 톤마다 따로 기억하는 노브 설정 파일 (AudioUnitStates/tone-이름표.plist). 이름표가 이상하면 nil
NSString *toneStatePath(NSString *key) {
  if (key.length == 0 || key.length > 64) return nil;
  for (NSUInteger i = 0; i < key.length; i++) {
    const unichar c = [key characterAtIndex:i];
    if (!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-')) return nil;
  }
  return auStatePath([@"tone-" stringByAppendingString:key]);
}

}  // namespace

@implementation PTToneEngine {
  AVAudioEngine *_engine;
  AVAudioSinkNode *_sink;
  AVAudioSourceNode *_source;
  std::shared_ptr<State> _state;
  double _rate;
  AVAudioSessionCategory _oldCategory;
  AVAudioSessionMode _oldMode;
  AVAudioSessionCategoryOptions _oldOptions;
  BOOL _stopped;
  BOOL _started;
  std::atomic<bool> _paused;       // 다른 앱을 보는 동안 오래 조용해서 쉬는 중
  int _retry;                      // 소리를 빼앗긴 동안 keepAlive가 불린 횟수 (화면 스레드)
  std::atomic<bool> _interrupted;  // 전화·다른 앱이 소리를 가져간 동안
  BOOL _cut;                       // 녹음 중에 끊긴 적이 있음
  std::atomic<bool> _wantMonitor;
  std::atomic<bool> _loop;         // 폰 마이크 → 폰 스피커: 하울링이 나므로 내 소리를 내보내지 않음
  id _configObserver;
  id _interruptObserver;
  id _routeObserver;
  // 샘플레이트가 바뀌면(인터페이스를 꽂고 빼면) 다시 불러오려고 기억
  NSString *_namPath[2];
  BOOL _namLite[2];
  NSString *_irPath;
  BOOL _irStereo;
  double _inGain, _namMix, _irMix, _level;
  BOOL _namOn, _irOn;
  double _fx[ptone::kFxCount];  // 기본 이펙터 (처음엔 모두 0 = 끔)
  NSString *_auId;  // 불러온 AUv3 효과 이름표
  id _auObserver;   // 효과 앱이 멈췄다는 알림
  NSString *_problem;      // 마지막으로 소리가 멈춘 까닭 (_paramMutex로 지킴)
  std::mutex _paramMutex;  // 설정값만 지킴 (NAM 불러오는 긴 잠금과 따로 → 슬라이더가 멈추지 않게)
}

+ (NSDictionary<NSString *, id> *)checkIrAtPath:(NSString *)path {
  std::vector<std::vector<float>> chs;
  double rate = 0;
  NSString *why = readIr(path, 0, chs, rate);
  if (why) return @{@"ok" : @NO, @"reason" : why};
  const ptone::PreparedIr ir = ptone::prepareIr(chs, rate);
  if (ir.error != ptone::IrError::none) return @{@"ok" : @NO, @"reason" : reasonText(ir.error)};
  return @{@"ok" : @YES, @"ms" : @(ir.ms), @"channels" : @(ir.channels.size())};
}

+ (NSDictionary<NSString *, id> *)checkNamAtPath:(NSString *)path {
  std::string err;
  auto st = ptone::NamStage::load(path.UTF8String, false, 48000, err);
  // detail: 실패한 진짜 이유 (영어, 화면에 "자세히"로 보여 줘서 원인을 찾을 수 있게)
  if (!st) return @{@"ok" : @NO, @"reason" : err == "channels" ? @"channels" : @"notNam", @"detail" : @(err.c_str()) ?: @""};
  return @{@"ok" : @YES, @"slimmable" : @(st->info().slimmable), @"rate" : @(st->info().modelRate)};
}

+ (NSDictionary<NSString *, id> *)currentRoute {
  AVAudioSession *session = AVAudioSession.sharedInstance;
  AVAudioSessionRouteDescription *route = session.currentRoute;
  AVAudioSessionPortDescription *in = route.inputs.firstObject, *out = route.outputs.firstObject;
  return @{
    @"input" : in ? @{@"type" : portType(in.portType), @"name" : in.portName ?: @"", @"channels" : @(session.inputNumberOfChannels)}
                  : @{@"type" : @"none", @"name" : @"", @"channels" : @0},
    @"output" : out ? @{@"type" : portType(out.portType), @"name" : out.portName ?: @""} : @{@"type" : @"none", @"name" : @""},
  };
}

// ⚠️ 앱에 inter-app-audio 권한(app.json의 ios.entitlements)이 없으면 iOS가 다른 회사 효과를 숨겨서 늘 빈 목록이 됨
+ (NSArray<NSDictionary<NSString *, id> *> *)audioUnits {
  // 앱을 켠 뒤 처음 물으면 목록이 아직 안 채워졌을 수 있어서, 비어 있으면 잠깐씩 기다렸다가 다시 물음 (최대 1.5초)
  NSArray<NSDictionary<NSString *, id> *> *list = [self scanAudioUnits];
  for (int i = 0; i < 5 && list.count == 0 && !NSThread.isMainThread; i++) {
    usleep(300 * 1000);
    list = [self scanAudioUnits];
  }
  return list;
}

+ (NSArray<NSDictionary<NSString *, id> *> *)scanAudioUnits {
  NSMutableArray<NSDictionary<NSString *, id> *> *list = [NSMutableArray array];
  const OSType types[] = {kAudioUnitType_Effect, kAudioUnitType_MusicEffect};
  for (OSType type : types) {
    AudioComponentDescription want = {};
    want.componentType = type;  // 나머지 0 = 모두
    for (AVAudioUnitComponent *c in [[AVAudioUnitComponentManager sharedAudioUnitComponentManager] componentsMatchingDescription:want]) {
      const AudioComponentDescription d = c.audioComponentDescription;
      // 애플 기본 효과는 뺌 (화면이 기기에 따라 앱을 멈추게 할 수 있고, Rig에 이미 있는 기능과 겹침)
      if (d.componentManufacturer == kAudioUnitManufacturer_Apple) continue;
      [list addObject:@{
        @"id" : auIdString(d),
        @"name" : c.name ?: @"",
        @"maker" : c.manufacturerName ?: @"",
        @"kind" : type == kAudioUnitType_Effect ? @"effect" : @"music",
      }];
    }
  }
  return list;
}

- (instancetype)initAndReturnError:(NSError **)error {
  self = [super init];
  if (!self) return nil;
  _stopped = YES;  // 준비가 끝나기 전에 실패하면 stop()이 할 일 없음
  _inGain = 0; _namMix = 0; _irMix = 1; _level = 0; _namOn = YES; _irOn = YES;

  AVAudioSession *session = AVAudioSession.sharedInstance;
  _oldCategory = session.category;
  _oldMode = session.mode;
  _oldOptions = session.categoryOptions;
  if (!claimSession(error)) {
    [self restoreSession];
    return nil;
  }

  _engine = [AVAudioEngine new];
  AVAudioFormat *inFmt = [_engine.inputNode outputFormatForBus:0];
  if (inFmt.sampleRate <= 0 || inFmt.channelCount == 0) {
    [self restoreSession];
    if (error) *error = makeError(2, @"no microphone");
    return nil;
  }
  _rate = inFmt.sampleRate;
  _state = std::make_shared<State>();
  _state->core = std::make_unique<ptone::RigCore>(_rate);
  [self applyParams];

  std::shared_ptr<State> st = _state;  // 소리 스레드 블록은 self 대신 이것만 잡음
  _sink = [[AVAudioSinkNode alloc] initWithReceiverBlock:^OSStatus(const AudioTimeStamp *when, AVAudioFrameCount frames,
                                                                   const AudioBufferList *data) {
    st->receive(data, frames, when && (when->mFlags & kAudioTimeStampHostTimeValid) ? when->mHostTime : 0);
    return noErr;
  }];
  _source = [[AVAudioSourceNode alloc] initWithRenderBlock:^OSStatus(BOOL *isSilence, const AudioTimeStamp *,
                                                                    AVAudioFrameCount frames, AudioBufferList *out) {
    float *L = out->mNumberBuffers > 0 ? static_cast<float *>(out->mBuffers[0].mData) : nullptr;
    float *R = out->mNumberBuffers > 1 ? static_cast<float *>(out->mBuffers[1].mData) : nullptr;
    if (!L || frames > AVAudioFrameCount(kChunk) || !st->monitor.load(std::memory_order_relaxed)) {
      for (UInt32 b = 0; b < out->mNumberBuffers; b++)
        if (out->mBuffers[b].mData) std::memset(out->mBuffers[b].mData, 0, out->mBuffers[b].mDataByteSize);
      *isSilence = YES;
      return noErr;
    }
    st->ring.pop(L, R ? R : st->spare.data(), int(frames));
    return noErr;
  }];
  [_engine attachNode:_sink];
  [_engine attachNode:_source];
  [self connectWithInputFormat:inFmt];
  _stopped = NO;
  [self observe];
  return self;
}

- (void)connectWithInputFormat:(AVAudioFormat *)inFmt {
  AVAudioFormat *outFmt = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:_rate channels:2];
  [_engine disconnectNodeInput:_sink];
  [_engine disconnectNodeOutput:_source];
  [_engine connect:_engine.inputNode to:_sink format:inFmt];
  [_engine connect:_source to:_engine.mainMixerNode format:outFmt];
  [_engine prepare];
}

- (void)dealloc {
  [self stop];
}

- (void)applyParams {
  std::lock_guard<std::mutex> g(_paramMutex);
  ptone::RigCore &c = *_state->core;
  c.setInputGainDb(_inGain);
  c.setNamOn(_namOn);
  c.setNamMix(_namMix);
  c.setIrOn(_irOn);
  c.setIrMix(_irMix);
  c.setLevelDb(_level);
  c.setFx(_fx, ptone::kFxCount);
}

- (NSDictionary<NSString *, id> *)loadNamSlot:(NSInteger)slot path:(NSString *)path lite:(BOOL)lite {
  @synchronized(self) {
    if (_stopped || !_state) return @{@"ok" : @NO, @"reason" : @"stopped"};
    const int s = int(slot & 1);
    if (!path) {
      _state->core->setNam(s, nullptr);
      _namPath[s] = nil;
      return @{@"ok" : @YES};
    }
    std::string err;
    auto stage = ptone::NamStage::load(path.UTF8String, lite, _rate, err);
    if (!stage) return @{@"ok" : @NO, @"reason" : err == "channels" ? @"channels" : @"notNam", @"detail" : @(err.c_str()) ?: @""};
    const ptone::NamInfo info = stage->info();
    _state->core->setNam(s, std::move(stage));
    _namPath[s] = [path copy];
    _namLite[s] = lite;
    return @{@"ok" : @YES, @"slimmable" : @(info.slimmable), @"halfRate" : @(info.halfRate), @"rateMismatch" : @(info.rateMismatch)};
  }
}

- (NSDictionary<NSString *, id> *)loadIrPath:(NSString *)path {
  @synchronized(self) {
    if (_stopped || !_state) return @{@"ok" : @NO, @"reason" : @"stopped"};
    if (!path) {
      _state->core->setIr(nullptr);
      _irPath = nil;
      _irStereo = NO;
      return @{@"ok" : @YES};
    }
    // 이 기기의 샘플레이트로 바꿔서 준비 (웹과 같은 규칙: 무음만 빼고 숫자 하나만 곱함)
    std::vector<std::vector<float>> chs;
    double rate = 0;
    NSString *why = readIr(path, _rate, chs, rate);
    ptone::PreparedIr ir;
    if (!why) {
      ir = ptone::prepareIr(chs, rate);
      if (ir.error != ptone::IrError::none) why = reasonText(ir.error);
    }
    if (why) return @{@"ok" : @NO, @"reason" : why};
    _state->core->setIr(&ir);
    _irPath = [path copy];
    _irStereo = ir.channels.size() > 1;
    return @{@"ok" : @YES, @"ms" : @(ir.ms), @"channels" : @(ir.channels.size())};
  }
}

// ---------- 🔌 AUv3 효과

- (NSDictionary<NSString *, id> *)loadAudioUnit:(NSString *)ident {
  // 효과 앱이 뜰 때까지 여기서 기다림: 화면 스레드면 앱이 멈춘 것처럼 보이고, 완료 알림이 화면 스레드로 오면 영영 못 받음
  if (NSThread.isMainThread) return @{@"ok" : @NO, @"reason" : @"failed", @"detail" : @"called on main thread"};
  @synchronized(self) {
    if (_stopped || !_state) return @{@"ok" : @NO, @"reason" : @"stopped"};
    if (!ident) {
      [self detachAudioUnit];
      return @{@"ok" : @YES};
    }
  }
  AudioComponentDescription desc = {};
  if (!parseAuId(ident, desc)) return @{@"ok" : @NO, @"reason" : @"failed", @"detail" : @"bad id"};

  __block AUAudioUnit *made = nil;
  __block NSError *madeError = nil;
  dispatch_semaphore_t done = dispatch_semaphore_create(0);
  [AUAudioUnit instantiateWithComponentDescription:desc
                                           options:0
                                 completionHandler:^(AUAudioUnit *unit, NSError *err) {
    made = unit;
    madeError = err;
    dispatch_semaphore_signal(done);
  }];
  if (dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, int64_t(15 * NSEC_PER_SEC))) != 0)
    return @{@"ok" : @NO, @"reason" : @"timeout"};
  if (!made) return @{@"ok" : @NO, @"reason" : @"failed", @"detail" : madeError.localizedDescription ?: @"not found"};

  @synchronized(self) {
    if (_stopped || !_state) return @{@"ok" : @NO, @"reason" : @"stopped"};
    [self detachAudioUnit];  // 옛 효과는 노브 설정을 저장하고 정리
    // 지난번 노브 설정 되살리기 (계산 준비 전에)
    NSString *path = auStatePath(ident);
    NSData *data = path ? [NSData dataWithContentsOfFile:path] : nil;
    id saved = data ? [NSPropertyListSerialization propertyListWithData:data options:0 format:nil error:nil] : nil;
    if ([saved isKindOfClass:[NSDictionary class]]) made.fullState = saved;

    auto *host = new ptone::AuHost(made);
    NSString *why = nil;
    if (!host->configure(_rate, &why)) {
      delete host;
      const BOOL noInput = [why isEqualToString:@"noInput"];
      return @{@"ok" : @NO, @"reason" : noInput ? @"noInput" : @"format", @"detail" : why ?: @""};
    }
    _auId = [ident copy];
    _state->auDead.store(false);
    [self watchAudioUnit:host];
    _state->au.store(host);
    return @{@"ok" : @YES, @"name" : made.audioUnitName ?: @""};
  }
}

/// 효과 앱이 멈추면(죽으면) 그 효과는 더 부르지 않음 → 원래 소리로 계속 (화면에는 meter의 auDead로 알림)
- (void)watchAudioUnit:(ptone::AuHost *)host {
  __weak AUAudioUnit *weakUnit = host->unit();
  std::shared_ptr<std::atomic<bool>> dead = host->deadFlag();
  std::shared_ptr<State> st = _state;
  _auObserver = [NSNotificationCenter.defaultCenter
      addObserverForName:(__bridge NSString *)kAudioComponentInstanceInvalidationNotification
                  object:nil
                   queue:nil
              usingBlock:^(NSNotification *note) {
    AUAudioUnit *mine = weakUnit;
    id who = note.object;
    if ([who isKindOfClass:[AUAudioUnit class]] && who != mine) return;  // 다른 효과 이야기
    dead->store(true);
    st->auDead.store(true);
  }];
}

/// 지금 효과를 빼고 정리 (@synchronized(self) 안에서만)
- (void)detachAudioUnit {
  if (!_state) return;
  ptone::AuHost *old = _state->au.exchange(nullptr);
  while (_state->inAu.load() || _state->inMeter.load()) usleep(200);  // 소리 스레드가 쓰던 중이면 끝날 때까지 (아주 잠깐)
  if (_auObserver) [NSNotificationCenter.defaultCenter removeObserver:_auObserver];
  _auObserver = nil;
  if (old) {
    [self writeAudioUnitState:old];
    delete old;
  }
  _auId = nil;
  _state->auDead.store(false);
}

- (void)writeAudioUnitState:(ptone::AuHost *)host {
  if (!_auId || host->isDead()) return;  // 멈춘 효과에는 묻지 않음 (대답이 안 옴)
  NSDictionary<NSString *, id> *full = host->unit().fullState;
  if (!full) return;
  NSData *data = [NSPropertyListSerialization dataWithPropertyList:full format:NSPropertyListBinaryFormat_v1_0 options:0 error:nil];
  NSString *path = auStatePath(_auId);
  if (data.length > 0 && path) [data writeToFile:path atomically:YES];
}

- (AUAudioUnit *)audioUnit {
  @synchronized(self) {
    ptone::AuHost *host = _state ? _state->au.load() : nullptr;
    return host && !host->isDead() ? host->unit() : nil;  // 멈춘 효과는 화면도 못 띄움 (대답이 안 옴)
  }
}

- (void)setAudioUnitOn:(BOOL)on post:(BOOL)post {
  if (!_state) return;
  _state->auOn.store(on);
  _state->auPost.store(post);
}

- (void)saveAudioUnitState {
  @synchronized(self) {
    ptone::AuHost *host = _state ? _state->au.load() : nullptr;
    if (host) [self writeAudioUnitState:host];
  }
}

// ---------- 🎚 내 톤: 톤마다 따로 기억하는 노브 설정

+ (void)keepAudioUnit:(NSString *)ident forTone:(NSString *)key engine:(PTToneEngine *)engine {
  AudioComponentDescription desc = {};
  NSString *to = toneStatePath(key);
  if (!to || !parseAuId(ident, desc)) return;
  [engine saveAudioUnitState];  // 지금 끼워져 있는 효과의 노브 자리를 먼저 파일로
  NSString *from = auStatePath(ident);
  NSData *data = from ? [NSData dataWithContentsOfFile:from] : nil;
  if (data.length > 0) [data writeToFile:to atomically:YES];
  else [NSFileManager.defaultManager removeItemAtPath:to error:nil];  // 기억한 것이 없으면 옛 톤 것을 남기지 않음
}

+ (void)useAudioUnit:(NSString *)ident forTone:(NSString *)key engine:(PTToneEngine *)engine {
  AudioComponentDescription desc = {};
  NSString *from = toneStatePath(key);
  if (!from || !parseAuId(ident, desc)) return;
  NSData *data = [NSData dataWithContentsOfFile:from];
  NSString *to = auStatePath(ident);
  if (data.length == 0 || !to) return;  // 저장해 둔 것이 없으면 지금 노브 자리 그대로
  if (![engine applyAudioUnitState:data ident:ident]) [data writeToFile:to atomically:YES];
}

+ (void)dropAudioUnitForTone:(NSString *)key {
  NSString *path = toneStatePath(key);
  if (path) [NSFileManager.defaultManager removeItemAtPath:path error:nil];
}

/// 끼워져 있는 효과가 ident면 노브 설정을 바로 바꾸고 기억. 다른 효과거나 없으면 NO
- (BOOL)applyAudioUnitState:(NSData *)data ident:(NSString *)ident {
  @synchronized(self) {
    ptone::AuHost *host = _state ? _state->au.load() : nullptr;
    if (!host || host->isDead() || ![_auId isEqualToString:ident]) return NO;
    id saved = [NSPropertyListSerialization propertyListWithData:data options:0 format:nil error:nil];
    if ([saved isKindOfClass:[NSDictionary class]]) host->unit().fullState = saved;
    NSString *path = auStatePath(ident);
    if (path) [data writeToFile:path atomically:YES];
    return YES;
  }
}

- (void)setInputGainDb:(double)inputGainDb
                 namOn:(BOOL)namOn
                namMix:(double)namMix
                  irOn:(BOOL)irOn
                 irMix:(double)irMix
               levelDb:(double)levelDb
               monitor:(BOOL)monitor
               channel:(NSInteger)channel {
  {
    std::lock_guard<std::mutex> g(_paramMutex);
    _inGain = inputGainDb; _namOn = namOn; _namMix = namMix; _irOn = irOn; _irMix = irMix; _level = levelDb;
  }
  if (!_state) return;
  [self applyParams];
  _wantMonitor.store(monitor);
  [self applyMonitor];
  _state->channelMode.store(int(channel));
}

- (void)setFx:(NSArray<NSNumber *> *)values {
  {
    std::lock_guard<std::mutex> g(_paramMutex);
    for (int i = 0; i < ptone::kFxCount; i++) _fx[i] = NSUInteger(i) < values.count ? values[NSUInteger(i)].doubleValue : 0;
  }
  if (_state) [self applyParams];
}

+ (NSInteger)fxCount {
  return ptone::kFxCount;
}

- (void)applyMonitor {
  if (_state) _state->monitor.store(_wantMonitor.load() && !_loop.load());
}

- (void)checkLoop {
  _loop.store(routeLoops());
  [self applyMonitor];
}

/// 녹음 파일(.m4a AAC) 열기. 소리 스레드에서 쓸 수 있게 여기서 미리 한 번 준비해 둠
- (BOOL)openFile:(NSString *)path error:(NSError **)error {
  const UInt32 ch = UInt32(_state->fileChannels);
  AudioStreamBasicDescription aac = {};
  aac.mSampleRate = _rate;
  aac.mFormatID = kAudioFormatMPEG4AAC;
  aac.mChannelsPerFrame = ch;
  ExtAudioFileRef f = nullptr;
  OSStatus s = ExtAudioFileCreateWithURL((__bridge CFURLRef)[NSURL fileURLWithPath:path], kAudioFileM4AType, &aac, nullptr,
                                         kAudioFileFlags_EraseFile, &f);
  if (s != noErr || !f) {
    if (error) *error = makeError(4, @"cannot create recording file");
    return NO;
  }
  UInt32 codec = kAppleSoftwareAudioCodecManufacturer;
  ExtAudioFileSetProperty(f, kExtAudioFileProperty_CodecManufacturer, sizeof(codec), &codec);
  s = [self setClientFormat:f];
  if (s == noErr) s = ExtAudioFileWriteAsync(f, 0, nullptr);
  if (s != noErr) {
    ExtAudioFileDispose(f);
    if (error) *error = makeError(4, @"cannot prepare recording file");
    return NO;
  }
  AudioBufferList *abl = static_cast<AudioBufferList *>(std::calloc(1, offsetof(AudioBufferList, mBuffers) + sizeof(AudioBuffer) * 2));
  abl->mNumberBuffers = ch;
  for (UInt32 b = 0; b < ch; b++) abl->mBuffers[b].mNumberChannels = 1;
  _state->abl = abl;
  _state->file = f;
  return YES;
}

/// 엔진이 주는 소리 모양(샘플레이트 _rate, float, 채널별). 샘플레이트가 바뀌어도 파일은 처음 것으로 바꿔서 씀
- (OSStatus)setClientFormat:(ExtAudioFileRef)f {
  AudioStreamBasicDescription client = {};
  client.mSampleRate = _rate;
  client.mFormatID = kAudioFormatLinearPCM;
  client.mFormatFlags = kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked | kAudioFormatFlagIsNonInterleaved;
  client.mBitsPerChannel = 32;
  client.mChannelsPerFrame = UInt32(_state->fileChannels);
  client.mFramesPerPacket = 1;
  client.mBytesPerFrame = 4;
  client.mBytesPerPacket = 4;
  return ExtAudioFileSetProperty(f, kExtAudioFileProperty_ClientDataFormat, sizeof(client), &client);
}

/// 이어폰·인터페이스를 꽂거나 빼면(장치 바뀜) 엔진이 멈춤 → 다시 연결해서 이어 감. 전화가 끝나도 다시 켬
- (void)observe {
  __weak PTToneEngine *weakSelf = self;
  NSNotificationCenter *nc = NSNotificationCenter.defaultCenter;
  _configObserver = [nc addObserverForName:AVAudioEngineConfigurationChangeNotification
                                    object:_engine
                                     queue:NSOperationQueue.mainQueue
                                usingBlock:^(NSNotification *) { [weakSelf restart]; }];
  _interruptObserver = [nc addObserverForName:AVAudioSessionInterruptionNotification
                                       object:nil
                                        queue:NSOperationQueue.mainQueue
                                   usingBlock:^(NSNotification *note) {
    NSNumber *type = note.userInfo[AVAudioSessionInterruptionTypeKey];
    if (type.unsignedIntegerValue == AVAudioSessionInterruptionTypeBegan) {
      const NSUInteger why = [note.userInfo[AVAudioSessionInterruptionReasonKey] unsignedIntegerValue];
      [weakSelf note:[NSString stringWithFormat:@"interrupted %lu", (unsigned long)why]];
      // 앱이 멈춰 있다가 깨어났다는 뒤늦은 알림: 끝났다는 알림이 따로 안 오므로 바로 다시 켬
      if (why == kWhySuspended) [weakSelf restart];
      else [weakSelf markInterrupted];
    }
    if (type.unsignedIntegerValue == AVAudioSessionInterruptionTypeEnded) [weakSelf restart];
  }];
  _routeObserver = [nc addObserverForName:AVAudioSessionRouteChangeNotification
                                   object:nil
                                    queue:NSOperationQueue.mainQueue
                               usingBlock:^(NSNotification *note) {
    NSNumber *reason = note.userInfo[AVAudioSessionRouteChangeReasonKey];
    if (reason.unsignedIntegerValue == AVAudioSessionRouteChangeReasonNewDeviceAvailable) [weakSelf deviceAdded];
    [weakSelf checkLoop];  // 이어폰을 뺀 순간 스피커에서 하울링이 나지 않게 (다시 꽂으면 저절로 다시 들림)
  }];
}

- (void)note:(NSString *)problem {
  std::lock_guard<std::mutex> g(_paramMutex);
  if (!_problem) _problem = [problem copy];  // 처음 문제가 진짜 까닭 (그 뒤는 다시 켜 보다 난 것)
}

- (NSString *)lastProblem {
  std::lock_guard<std::mutex> g(_paramMutex);
  return _problem ?: @"";
}

- (void)clearProblem {
  std::lock_guard<std::mutex> g(_paramMutex);
  _problem = nil;
}

- (double)heardSeconds {
  return _state && _rate > 0 ? double(_state->heard.load(std::memory_order_relaxed)) / _rate : 0;
}

- (BOOL)isPaused {
  return _paused.load();
}

- (void)deviceAdded {
  if (!_paused.load()) preferInterface();
}

- (void)markInterrupted {
  _interrupted.store(true);
  @synchronized(self) {
    if (_state && _state->recording.load()) _cut = YES;
  }
}

- (void)restart {
  _interrupted.store(false);
  [self wake:nil];
}

/// 지금 제대로 돌고 있는지 (다른 화면이 앱의 소리 설정을 '듣기만'으로 바꾸면 마이크가 끊기므로 그것도 봄)
- (BOOL)healthy {
  return _engine.isRunning && [AVAudioSession.sharedInstance.category isEqualToString:AVAudioSessionCategoryPlayAndRecord];
}

- (void)keepAlive {
  if (_paused.load() || [self healthy]) return;
  // 전화·알람이 끝났다고 안 알려 줄 때가 있음 → 3초마다 한 번씩 다시 켜 봄 (통화 중이면 iOS가 거절할 뿐 해가 없음)
  if (_interrupted.load() && ++_retry % 6 != 0) return;
  if ([self wake:nil]) _interrupted.store(false);
}

- (BOOL)wake:(NSError **)error {
  NSError *err = nil;
  const BOOL ok = [self wakeUp:&err];
  if (err) [self note:[NSString stringWithFormat:@"%@ %ld", err.domain, (long)err.code]];
  if (error) *error = err;
  return ok;
}

- (BOOL)wakeUp:(NSError **)error {
  @synchronized(self) {
    if (_stopped || !_started || _paused.load()) return NO;
    if ([self healthy]) return YES;
    if (_state->recording.load()) _cut = YES;
    if (_engine.isRunning) [_engine stop];
    if (!claimSession(error)) return NO;
    AVAudioFormat *f = [_engine.inputNode outputFormatForBus:0];
    if (f.sampleRate <= 0 || f.channelCount == 0) {  // 입력이 없음 (다음 변화 때 다시)
      if (error) *error = makeError(2, @"no microphone");
      return NO;
    }
    if (std::fabs(f.sampleRate - _rate) > 0.5) [self rebuildAtRate:f.sampleRate];
    [self connectWithInputFormat:f];
    [self checkLoop];
    return [_engine startAndReturnError:error];
  }
}

- (void)pause {
  _paused.store(true);
  @synchronized(self) {
    if (!_stopped) [_engine stop];
  }
}

- (BOOL)resumeAndReturnError:(NSError **)error {
  _paused.store(false);
  _interrupted.store(false);
  return [self wake:error];
}

/// 샘플레이트가 바뀜 (예: 44.1kHz 인터페이스). 엔진이 멈춰 있는 동안 계산기를 새로 만들고 NAM·IR을 다시 불러옴
- (void)rebuildAtRate:(double)rate {
  _rate = rate;
  State &st = *_state;
  const bool wasRecording = st.recording.exchange(false);
  while (st.inWrite.load()) usleep(200);
  auto fresh = std::make_unique<ptone::RigCore>(_rate);
  {
    std::lock_guard<std::mutex> g(_paramMutex);  // 설정을 바꾸는 쪽이 옛 계산기를 쓰는 중에 지우지 않게
    st.core.swap(fresh);
  }
  fresh.reset();
  [self applyParams];
  for (int s = 0; s < 2; s++) {
    if (!_namPath[s]) continue;
    std::string err;
    st.core->setNam(s, ptone::NamStage::load(_namPath[s].UTF8String, _namLite[s], _rate, err));
  }
  if (_irPath) {
    std::vector<std::vector<float>> chs;
    double r = 0;
    if (!readIr(_irPath, _rate, chs, r)) {
      const ptone::PreparedIr ir = ptone::prepareIr(chs, r);
      if (ir.error == ptone::IrError::none) st.core->setIr(&ir);
    }
  }
  // AUv3 효과도 새 샘플레이트로 다시 준비 (안 되면 그 효과만 쉼)
  if (ptone::AuHost *fx = st.au.load()) {
    if (!fx->configure(_rate, nil)) fx->deadFlag()->store(true);
  }
  // 녹음 파일은 그대로 두고, 새 샘플레이트로 넣는다고 알려 줌 (애플이 바꿔서 씀). 안 되면 녹음은 여기까지
  if (st.file && wasRecording && [self setClientFormat:st.file] == noErr) st.recording.store(true);
}

- (BOOL)startAndReturnError:(NSError **)error {
  @synchronized(self) {
    if (_stopped) {
      if (error) *error = makeError(5, @"stopped");
      return NO;
    }
    [self checkLoop];
    if (![_engine startAndReturnError:error]) return NO;
    _started = YES;
    return YES;
  }
}

- (BOOL)prepareRecordingAtPath:(NSString *)path dry:(BOOL)dry error:(NSError **)error {
  @synchronized(self) {
    if (_stopped) {
      if (error) *error = makeError(5, @"stopped");
      return NO;
    }
    [self closeFile];
    // 스테레오 IR·이펙터(코러스·딜레이·리버브)나 맨 뒤 AUv3 효과(대부분 스테레오)가 있으면 스테레오로 녹음
    const bool auStereo = _state->au.load() != nullptr && _state->auOn.load() && _state->auPost.load();
    _state->fileDry = dry;
    _state->fileChannels = !dry && ((_irStereo && _irOn) || auStereo || _state->core->fxStereo()) ? 2 : 1;
    return [self openFile:path error:error];
  }
}

- (void)startRecording {
  @synchronized(self) {
    if (!_state || !_state->file) return;
    _cut = NO;
    _state->recClip.store(false);
    _state->recording.store(true);
  }
}

- (NSDictionary<NSString *, id> *)finishRecording {
  @synchronized(self) {
    if (!_state) return @{@"clipped" : @NO, @"interrupted" : @NO};
    if (_state->recording.load() && !_engine.isRunning) _cut = YES;  // 멈춘 채로 다시 켜지지 못했음 (녹음이 중간에 끊김)
    [self closeFile];
    return @{@"clipped" : @(_state->recClip.load()), @"interrupted" : @(_cut)};
  }
}

/// 녹음을 멈추고 남은 소리를 파일에 다 쓰고 닫음 (@synchronized(self) 안에서만)
- (void)closeFile {
  State &st = *_state;
  st.recording.store(false);
  while (st.inWrite.load()) usleep(200);  // 마지막 쓰기가 끝날 때까지 (아주 잠깐)
  if (st.file) ExtAudioFileDispose(st.file);
  if (st.abl) std::free(st.abl);
  st.file = nullptr;
  st.abl = nullptr;
}

/// 화면 스레드에서만 부름 (계산기를 새로 만드는 rebuild도 화면 스레드라 겹치지 않음)
- (NSDictionary<NSString *, id> *)takeMeter {
  if (!_state || !_state->core) return @{@"peak" : @0, @"rms" : @0, @"clip" : @NO, @"channel" : @0, @"channels" : @0};
  float peak = 0, rms = 0;
  _state->core->takeInputLevel(peak, rms);
  float auIn = 0, auOut = 0;
  int auError = 0;
  _state->inMeter.store(true);  // 효과를 바꾸는 쪽이 재는 중인 것을 지우지 않게
  if (ptone::AuHost *fx = _state->au.load()) fx->takeLevels(auIn, auOut, auError);
  _state->inMeter.store(false);
  return @{
    @"peak" : @(peak),
    @"rms" : @(rms),
    @"clip" : @(_state->uiClip.exchange(false)),
    @"channel" : @(_state->chosen.load()),
    @"channels" : @(_state->channels.load()),
    @"auDead" : @(_state->auDead.load()),
    @"auIn" : @(auIn),
    @"auOut" : @(auOut),
    @"auError" : @(auError),
  };
}

- (void)setTap:(BOOL)on {
  if (_state) _state->tap.set(on);
}

- (NSData *)readTap {
  const size_t n = _state ? _state->tap.available() : 0;
  NSMutableData *data = [NSMutableData dataWithLength:(n + 1) * sizeof(float)];
  float *p = static_cast<float *>(data.mutableBytes);
  p[0] = float(_rate);
  if (n > 0) _state->tap.read(p + 1, n);
  return data;
}

- (void)restoreSession {
  AVAudioSession *session = AVAudioSession.sharedInstance;
  [session setPreferredInput:nil error:nil];
  [session setCategory:_oldCategory mode:_oldMode options:_oldOptions error:nil];
}

- (void)stop {
  @synchronized(self) {
    if (_stopped) return;
    _stopped = YES;
    NSNotificationCenter *nc = NSNotificationCenter.defaultCenter;
    if (_configObserver) [nc removeObserver:_configObserver];
    if (_interruptObserver) [nc removeObserver:_interruptObserver];
    if (_routeObserver) [nc removeObserver:_routeObserver];
    _configObserver = nil;
    _interruptObserver = nil;
    _routeObserver = nil;
    [self closeFile];
    [_engine stop];
    [self detachAudioUnit];  // 노브 설정 저장 + 효과 정리
    [self restoreSession];
  }
}

@end
