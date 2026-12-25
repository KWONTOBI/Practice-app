// 🔌 AUv3 효과 하나 돌리기 (설명은 PTAudioUnitHost.h)
// 효과 앱은 따로 떨어진 프로세스에서 돌고, 우리는 소리 스레드에서 renderBlock으로 조각(최대 4096개)씩 넘겨 받음.
// - 입력은 pull 블록(한 번만 만듦)으로 넘김: 효과가 버퍼를 안 주면(mData == nil) 우리 버퍼를 가리키게 함
// - 효과가 출력 버퍼를 자기 것으로 바꿔 돌려줘도 거기서 읽음
// - 효과가 빠르기·재생 상태를 물으면 '♩=120, 4/4, 재생 중'이라고 답함: 재생 중이 아니면 소리를 안 내는 효과가 있음
// - 실패한 조각은 원래 소리 그대로, 이상한 숫자(NaN·무한대)는 0으로
#import "PTAudioUnitHost.h"

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstdlib>
#include <cstring>
#include <mach/mach_time.h>

namespace ptone {

AuHost::AuHost(AUAudioUnit *au)
    : au_(au), inL_(kMaxFrames, 0.f), inR_(kMaxFrames, 0.f), outL_(kMaxFrames, 0.f), outR_(kMaxFrames, 0.f) {
  outAbl_ = static_cast<AudioBufferList *>(std::calloc(1, offsetof(AudioBufferList, mBuffers) + sizeof(AudioBuffer) * 2));
  AuHost *host = this;  // 이 객체가 사라지기 전에 항상 unconfigure()로 효과를 먼저 멈춤
  pull_ = ^AUAudioUnitStatus(AudioUnitRenderActionFlags *, const AudioTimeStamp *, AUAudioFrameCount frames, NSInteger,
                             AudioBufferList *data) {
    const UInt32 total = std::min<UInt32>(frames, UInt32(kMaxFrames));
    const UInt32 n = std::min<UInt32>(total, UInt32(std::max(host->pullFrames_, 0)));
    for (UInt32 b = 0; b < data->mNumberBuffers; b++) {
      AudioBuffer &buf = data->mBuffers[b];
      float *src = b == 0 ? host->inL_.data() : host->inR_.data();
      if (!buf.mData) buf.mData = src;  // 효과가 '버퍼를 달라'고 하면 우리 것을 가리킴
      else if (buf.mData != src) std::memcpy(buf.mData, src, n * sizeof(float));
      if (total > n) std::memset(static_cast<float *>(buf.mData) + n, 0, (total - n) * sizeof(float));
      buf.mDataByteSize = UInt32(total * sizeof(float));
    }
    return noErr;
  };
  // 계산 준비(allocate) 전에 넣어야 효과가 가져감
  constexpr double kTempo = 120;
  std::shared_ptr<Clock> clock = clock_;
  au_.musicalContextBlock = ^BOOL(double *tempo, double *num, NSInteger *den, double *beat, NSInteger *toNext, double *downbeat) {
    const double perBeat = clock->rate.load(std::memory_order_relaxed) * 60 / kTempo;
    const double pos = clock->sample.load(std::memory_order_relaxed) / perBeat;
    if (tempo) *tempo = kTempo;
    if (num) *num = 4;
    if (den) *den = 4;
    if (beat) *beat = pos;
    if (toNext) *toNext = NSInteger(std::lround((std::ceil(pos) - pos) * perBeat));
    if (downbeat) *downbeat = std::floor(pos / 4) * 4;
    return YES;
  };
  au_.transportStateBlock = ^BOOL(AUHostTransportStateFlags *flags, double *sample, double *cycleStart, double *cycleEnd) {
    if (flags) *flags = AUHostTransportStateMoving;
    if (sample) *sample = clock->sample.load(std::memory_order_relaxed);
    if (cycleStart) *cycleStart = 0;
    if (cycleEnd) *cycleEnd = 0;
    return YES;
  };
}

AuHost::~AuHost() {
  unconfigure();
  au_.musicalContextBlock = nil;
  au_.transportStateBlock = nil;
  std::free(outAbl_);
}

bool AuHost::configure(double rate, NSString **why) {
  unconfigure();
  if (au_.inputBusses.count == 0 || au_.outputBusses.count == 0) {
    if (why) *why = @"noInput";  // 소리를 받지 않는 것(악기 등)은 Rig에 끼울 수 없음
    return false;
  }
  au_.maximumFramesToRender = AUAudioFrameCount(kMaxFrames);
  if (au_.shouldBypassEffect) au_.shouldBypassEffect = NO;  // '그냥 지나가기'로 저장된 채 열리지 않게
  mach_timebase_info_data_t tb = {1, 1};
  mach_timebase_info(&tb);
  ticksPerFrame_ = rate > 0 ? 1e9 * double(tb.denom) / double(tb.numer) / rate : 0;
  clock_->rate.store(rate);
  AVAudioFormat *stereo = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:rate channels:2];
  AVAudioFormat *mono = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:rate channels:1];
  AUAudioUnitBus *inBus = au_.inputBusses[0];
  AUAudioUnitBus *outBus = au_.outputBusses[0];
  // 버스를 켜 둠: 꺼진 채로 만들어지는 효과는 그대로 돌리면 매번 실패하고 원래 소리만 나옴
  if (!inBus.enabled) inBus.enabled = YES;
  if (!outBus.enabled) outBus.enabled = YES;
  // 앰프 앱마다 받는 모양이 달라서 차례로 해 봄 (들어가는 쪽 → 나오는 쪽).
  // 모양은 받아 놓고 준비(allocate)에서 거절하는 앱도 있어서, 준비까지 된 것을 씀
  const int shapes[][2] = {{2, 2}, {1, 2}, {1, 1}, {2, 1}};
  NSString *failed = @"format";
  bool allocated = false;
  for (const auto &shape : shapes) {
    AVAudioFormat *inFormat = shape[0] == 2 ? stereo : mono;
    AVAudioFormat *outFormat = shape[1] == 2 ? stereo : mono;
    NSError *err = nil;
    if (!inFormat || !outFormat || ![inBus setFormat:inFormat error:&err] || ![outBus setFormat:outFormat error:&err]) continue;
    if (![au_ allocateRenderResourcesAndReturnError:&err]) {
      failed = err.localizedDescription ?: @"allocate";
      continue;
    }
    inCh_ = shape[0];
    outCh_ = shape[1];
    allocated = true;
    break;
  }
  if (!allocated) {
    if (why) *why = failed;
    return false;
  }
  // 효과가 한 번에 받을 수 있는 개수를 줄였으면 그 크기로 나눔
  maxFrames_ = std::clamp(int(au_.maximumFramesToRender), 1, kMaxFrames);
  render_ = au_.renderBlock;
  clock_->sample.store(0);
  error_.store(0);
  ready_ = render_ != nil;
  if (!ready_ && why) *why = @"render";
  return ready_;
}

void AuHost::unconfigure() {
  if (au_.renderResourcesAllocated) [au_ deallocateRenderResources];
  ready_ = false;
  render_ = nil;
}

void AuHost::takeLevels(float &in, float &out, int &error) {
  in = inPeak_.exchange(0);
  out = outPeak_.exchange(0);
  error = error_.exchange(0);
}

namespace {
float peakOf(const float *L, const float *R, int n) {
  float p = 0;
  for (int i = 0; i < n; i++) p = std::max(p, std::max(std::fabs(L[i]), std::fabs(R[i])));
  return p;
}
void keepMax(std::atomic<float> &slot, float v) {
  if (v > slot.load(std::memory_order_relaxed)) slot.store(v, std::memory_order_relaxed);
}
}  // namespace

void AuHost::process(float *L, float *R, int n, uint64_t hostTime) {
  if (!ready_ || isDead()) return;
  for (int off = 0; off < n;) {
    const int m = std::min(maxFrames_, n - off);
    renderChunk(L + off, R + off, m, hostTime ? hostTime + uint64_t(off * ticksPerFrame_) : 0);
    off += m;
  }
}

bool AuHost::renderChunk(float *L, float *R, int n, uint64_t hostTime) {
  keepMax(inPeak_, peakOf(L, R, n));
  if (inCh_ == 1) {
    for (int i = 0; i < n; i++) inL_[i] = 0.5f * (L[i] + R[i]);  // 모노만 받는 효과: 두 쪽 평균
  } else {
    std::memcpy(inL_.data(), L, size_t(n) * sizeof(float));
    std::memcpy(inR_.data(), R, size_t(n) * sizeof(float));
  }
  pullFrames_ = n;
  const UInt32 bytes = UInt32(size_t(n) * sizeof(float));
  outAbl_->mNumberBuffers = UInt32(outCh_);
  for (int c = 0; c < outCh_; c++) {
    outAbl_->mBuffers[c].mNumberChannels = 1;
    outAbl_->mBuffers[c].mDataByteSize = bytes;
    outAbl_->mBuffers[c].mData = c == 0 ? outL_.data() : outR_.data();
  }
  AudioUnitRenderActionFlags flags = 0;
  AudioTimeStamp ts = {};
  const double pos = clock_->sample.load(std::memory_order_relaxed);
  ts.mSampleTime = pos;
  ts.mFlags = kAudioTimeStampSampleTimeValid;
  if (hostTime) {
    ts.mHostTime = hostTime;
    ts.mFlags |= kAudioTimeStampHostTimeValid;
  }
  const AUAudioUnitStatus status = render_(&flags, &ts, AUAudioFrameCount(n), 0, outAbl_, pull_);
  clock_->sample.store(pos + n, std::memory_order_relaxed);
  if (status != noErr) {
    error_.store(int(status), std::memory_order_relaxed);
    return false;  // 원래 소리 그대로
  }
  // 효과가 출력 버퍼를 자기 것으로 바꿨을 수도 있어서 돌려받은 주소에서 읽음
  const float *o0 = static_cast<const float *>(outAbl_->mBuffers[0].mData);
  const float *o1 = outCh_ > 1 ? static_cast<const float *>(outAbl_->mBuffers[1].mData) : o0;
  if (!o0 || !o1) return false;
  for (int i = 0; i < n; i++) {
    const float a = o0[i], b = o1[i];
    L[i] = std::isfinite(a) ? a : 0.f;
    R[i] = std::isfinite(b) ? b : 0.f;
  }
  keepMax(outPeak_, peakOf(L, R, n));
  return true;
}

}  // namespace ptone
