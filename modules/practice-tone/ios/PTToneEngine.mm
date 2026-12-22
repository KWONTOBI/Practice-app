// 🎛 아이폰 톤 엔진 (설명은 PTToneEngine.h)
// 소리 길: 마이크(AVAudioSinkNode) → 모노로 합치기 → ToneCore(원래 소리 + IR, 음량)
//   → ① 녹음 파일 (ExtAudioFileWriteAsync: 소리 스레드에서 써도 되는 애플 기능)
//   → ② 통(StereoRing) → 이어폰(AVAudioSourceNode)
// 소리 스레드에서는 메모리를 새로 잡거나 잠그지 않음.
#import "PTToneEngine.h"

#import <AVFoundation/AVFoundation.h>
#import <AudioToolbox/AudioToolbox.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstddef>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <unistd.h>
#include <vector>

#include "cpp/ToneDsp.hpp"

namespace {

constexpr int kChunk = 4096;           // 한 번에 계산하는 최대 개수
constexpr size_t kRingFrames = 16384;  // 이어폰 쪽으로 넘기는 통 크기 (2의 거듭제곱)
NSString *const kDomain = @"PracticeTone";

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

// 마이크 쪽(넣기)에서 이어폰 쪽(빼기)으로 소리를 넘기는 통. 한 쪽은 넣기만, 한 쪽은 빼기만 해서 잠금이 필요 없음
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

// 소리 스레드 두 개(마이크·이어폰)가 같이 쓰는 것들
struct State {
  std::unique_ptr<ptone::ToneCore> core;
  int fileChannels = 1;  // 녹음 파일 채널 수 = IR 채널 수 (모노 IR이면 모노 파일)
  std::vector<float> mono = std::vector<float>(kChunk, 0.f);
  std::vector<float> L = std::vector<float>(kChunk, 0.f);
  std::vector<float> R = std::vector<float>(kChunk, 0.f);
  std::vector<float> spare = std::vector<float>(kChunk, 0.f);  // 이어폰 채널이 하나뿐일 때 버릴 곳
  StereoRing ring;
  std::atomic<bool> monitor{false};
  std::atomic<bool> recording{false};
  std::atomic<bool> inWrite{false};
  std::atomic<bool> uiClip{false};
  std::atomic<bool> recClip{false};
  ExtAudioFileRef file = nullptr;
  AudioBufferList *abl = nullptr;

  ~State() {
    if (file) ExtAudioFileDispose(file);
    if (abl) std::free(abl);
  }

  /// 마이크에서 소리가 들어올 때마다 (소리 스레드)
  void receive(const AudioBufferList *in, UInt32 frames) {
    UInt32 done = 0;
    while (done < frames) {
      const int n = int(std::min<UInt32>(frames - done, kChunk));
      downmix(in, done, n);
      core->process(mono.data(), L.data(), R.data(), n);
      if (core->takeClip()) {
        uiClip.store(true);
        if (recording.load()) recClip.store(true);
      }
      if (monitor.load(std::memory_order_relaxed)) ring.push(L.data(), R.data(), n);
      write(n);
      done += UInt32(n);
    }
  }

  /// 채널 여러 개(오디오 인터페이스 1·2번 입력 등)를 평균내서 하나로 (웹 버전과 같은 방식)
  void downmix(const AudioBufferList *in, UInt32 offset, int n) {
    std::fill(mono.begin(), mono.begin() + n, 0.f);
    int count = 0;
    for (UInt32 b = 0; b < in->mNumberBuffers; b++) {
      const AudioBuffer &buf = in->mBuffers[b];
      const float *src = static_cast<const float *>(buf.mData);
      const UInt32 ch = std::max<UInt32>(buf.mNumberChannels, 1);
      if (!src) continue;
      const UInt32 have = buf.mDataByteSize / UInt32(sizeof(float) * ch);
      for (UInt32 c = 0; c < ch; c++) {
        for (int i = 0; i < n && offset + UInt32(i) < have; i++) mono[i] += src[(offset + i) * ch + c];
        count++;
      }
    }
    if (count > 1) {
      const float s = 1.f / float(count);
      for (int i = 0; i < n; i++) mono[i] *= s;
    }
  }

  void write(int n) {
    inWrite.store(true);  // 먼저 표시하고 나서 recording을 봄 → stop()이 파일을 닫는 순간과 겹치지 않음
    if (recording.load() && file) {
      abl->mBuffers[0].mData = L.data();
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
  id _configObserver;
  id _interruptObserver;
}

+ (NSDictionary<NSString *, id> *)checkIrAtPath:(NSString *)path {
  std::vector<std::vector<float>> chs;
  double rate = 0;
  NSString *why = readIr(path, 0, chs, rate);
  if (why) return @{@"ok" : @NO, @"reason" : why};
  const ptone::PreparedIr ir = ptone::prepareIr(chs, rate);
  if (ir.error != ptone::IrError::none) return @{@"ok" : @NO, @"reason" : reasonText(ir.error)};
  return @{@"ok" : @YES, @"ms" : @(ir.ms)};
}

- (instancetype)initWithIrPath:(NSString *)irPath recordPath:(NSString *)recordPath error:(NSError **)error {
  self = [super init];
  if (!self) return nil;
  _stopped = YES;  // 준비가 끝나기 전에 실패하면 stop()이 할 일 없음

  AVAudioSession *session = AVAudioSession.sharedInstance;
  _oldCategory = session.category;
  _oldMode = session.mode;
  _oldOptions = session.categoryOptions;
  NSError *err = nil;
  // .measurement: 말소리용 처리(자동 음량 등)를 꺼서 악기 소리 그대로.
  // 이어폰이 없으면 스피커로, 블루투스 이어폰은 듣기만 (마이크는 폰·오디오 인터페이스 것)
  if (![session setCategory:AVAudioSessionCategoryPlayAndRecord
                       mode:AVAudioSessionModeMeasurement
                    options:AVAudioSessionCategoryOptionDefaultToSpeaker | AVAudioSessionCategoryOptionAllowBluetoothA2DP
                      error:&err]) {
    if (error) *error = err ?: makeError(1, @"audio session");
    return nil;
  }
  [session setPreferredSampleRate:48000 error:nil];
  [session setPreferredIOBufferDuration:0.005 error:nil];  // 약 256개 = 5ms (내 소리가 늦게 들리지 않게)
  if (![session setActive:YES error:&err]) {
    [self restoreSession];
    if (error) *error = err ?: makeError(1, @"audio session");
    return nil;
  }

  _engine = [AVAudioEngine new];
  AVAudioInputNode *input = _engine.inputNode;
  AVAudioFormat *inFmt = [input outputFormatForBus:0];
  if (inFmt.sampleRate <= 0 || inFmt.channelCount == 0) {
    [self restoreSession];
    if (error) *error = makeError(2, @"no microphone");
    return nil;
  }
  _rate = inFmt.sampleRate;

  // IR: 이 기기의 샘플레이트로 바꿔서 준비 (웹과 같은 규칙: 무음만 빼고 숫자 하나만 곱함)
  std::vector<std::vector<float>> chs;
  double rate = 0;
  NSString *why = readIr(irPath, _rate, chs, rate);
  ptone::PreparedIr ir;
  if (!why) {
    ir = ptone::prepareIr(chs, rate);
    if (ir.error != ptone::IrError::none) why = reasonText(ir.error);
  }
  if (why) {
    [self restoreSession];
    if (error) *error = makeError(3, why);
    return nil;
  }

  _state = std::make_shared<State>();
  _state->core = std::make_unique<ptone::ToneCore>(ir, _rate);
  _state->fileChannels = int(std::max<size_t>(1, ir.channels.size()));
  if (recordPath && ![self openFile:recordPath error:error]) {
    [self restoreSession];
    return nil;
  }

  std::shared_ptr<State> st = _state;  // 소리 스레드 블록은 self 대신 이것만 잡음
  _sink = [[AVAudioSinkNode alloc] initWithReceiverBlock:^OSStatus(const AudioTimeStamp *, AVAudioFrameCount frames,
                                                                   const AudioBufferList *data) {
    st->receive(data, frames);
    return noErr;
  }];
  AVAudioFormat *outFmt = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:_rate channels:2];
  _source = [[AVAudioSourceNode alloc] initWithFormat:outFmt
                                          renderBlock:^OSStatus(BOOL *isSilence, const AudioTimeStamp *,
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
  [_engine connect:input to:_sink format:inFmt];
  [_engine connect:_source to:_engine.mainMixerNode format:outFmt];
  [_engine prepare];
  _stopped = NO;
  [self observe];
  return self;
}

- (void)dealloc {
  [self stop];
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
  AudioStreamBasicDescription client = {};
  client.mSampleRate = _rate;
  client.mFormatID = kAudioFormatLinearPCM;
  client.mFormatFlags = kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked | kAudioFormatFlagIsNonInterleaved;
  client.mBitsPerChannel = 32;
  client.mChannelsPerFrame = ch;
  client.mFramesPerPacket = 1;
  client.mBytesPerFrame = 4;
  client.mBytesPerPacket = 4;
  s = ExtAudioFileSetProperty(f, kExtAudioFileProperty_ClientDataFormat, sizeof(client), &client);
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

/// 이어폰을 꽂거나 빼면(장치 바뀜) 엔진이 멈춤 → 같은 샘플레이트면 다시 연결해서 이어 감. 전화가 끝나도 다시 켬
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
    if (type.unsignedIntegerValue == AVAudioSessionInterruptionTypeEnded) [weakSelf restart];
  }];
}

- (void)restart {
  if (_stopped || _engine.isRunning) return;
  AVAudioFormat *f = [_engine.inputNode outputFormatForBus:0];
  if (std::fabs(f.sampleRate - _rate) > 0.5 || f.channelCount == 0) return;  // 샘플레이트가 바뀌면 이어 갈 수 없음
  [_engine disconnectNodeInput:_sink];
  [_engine connect:_engine.inputNode to:_sink format:f];
  [[AVAudioSession sharedInstance] setActive:YES error:nil];
  [_engine startAndReturnError:nil];
}

- (void)setMix:(double)mix levelDb:(double)levelDb monitor:(BOOL)monitor {
  if (!_state) return;
  _state->core->setMix(mix);
  _state->core->setLevelDb(levelDb);
  _state->monitor.store(monitor);
}

- (BOOL)startAndReturnError:(NSError **)error {
  if (_stopped) {
    if (error) *error = makeError(5, @"stopped");
    return NO;
  }
  return [_engine startAndReturnError:error];
}

- (void)startRecording {
  if (_state && _state->file) _state->recording.store(true);
}

- (BOOL)takeClip {
  return _state ? _state->uiClip.exchange(false) : NO;
}

- (void)restoreSession {
  [[AVAudioSession sharedInstance] setCategory:_oldCategory mode:_oldMode options:_oldOptions error:nil];
}

- (BOOL)stop {
  if (_stopped) return _state ? _state->recClip.load() : NO;
  _stopped = YES;
  if (_configObserver) [NSNotificationCenter.defaultCenter removeObserver:_configObserver];
  if (_interruptObserver) [NSNotificationCenter.defaultCenter removeObserver:_interruptObserver];
  _configObserver = nil;
  _interruptObserver = nil;
  State &st = *_state;
  st.recording.store(false);
  while (st.inWrite.load()) usleep(200);  // 마지막 쓰기가 끝날 때까지 (아주 잠깐)
  [_engine stop];
  if (st.file) {
    ExtAudioFileDispose(st.file);  // 남은 소리를 파일에 다 쓰고 닫음
    st.file = nullptr;
  }
  [self restoreSession];
  return st.recClip.load();
}

@end
