#include "RigEngine.hpp"

#include <sched.h>
#include <unistd.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <thread>

namespace ptone {

namespace {

int64_t nowMs() {
  return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

/// 아주아주 작은 숫자(0에 가까운 값)를 0으로 봄 → 조용할 때 계산이 갑자기 느려지는 것을 막음 (소리는 그대로)
void flushTinyNumbers() {
#if defined(__aarch64__)
  uint64_t v;
  __asm__ __volatile__("mrs %0, fpcr" : "=r"(v));
  if (!(v & (uint64_t(1) << 24))) __asm__ __volatile__("msr fpcr, %0" : : "r"(v | (uint64_t(1) << 24)));
#endif
}

/// 코어마다의 힘. 앱이 읽을 수 있는 곳에 폰이 적어 둠. 힘(capacity)이 없으면 가장 빠른 속도로
std::vector<long> coreSpeeds() {
  const long n = std::clamp(sysconf(_SC_NPROCESSORS_CONF), 0L, 64L);
  for (const char* what : {"cpu_capacity", "cpufreq/cpuinfo_max_freq"}) {
    std::vector<long> v(size_t(n), 0);
    for (long i = 0; i < n; i++) std::ifstream("/sys/devices/system/cpu/cpu" + std::to_string(i) + "/" + what) >> v[size_t(i)];
    if (fastCores(v)) return v;
  }
  return {};
}

const char* reasonText(IrError e) {
  switch (e) {
    case IrError::none: return "";
    case IrError::empty: return "empty";
    case IrError::tooLong: return "tooLong";
    case IrError::silent: return "silent";
  }
  return "notAudio";
}

}  // namespace

std::string loadIrFile(const std::string& path, double rate, PreparedIr& ir) {
  std::vector<std::vector<float>> chs;
  double fileRate = 0;
  const std::string why = readWav(path, kMaxIrSeconds, kMaxChannels, chs, fileRate);
  if (!why.empty()) return why;
  if (rate > 0) {
    for (auto& c : chs) c = resample(c, fileRate, rate);
    fileRate = rate;
  }
  ir = prepareIr(chs, fileRate);
  return reasonText(ir.error);
}

RigEngine::RigEngine()
    : fast_(fastCores(coreSpeeds())), inputCb_(std::make_shared<Input>(*this)), outputCb_(std::make_shared<Output>(*this)) {}

RigEngine::~RigEngine() { stop(); }

std::string RigEngine::loadIr(const std::string& path, PreparedIr& ir) {
  const std::string why = loadIrFile(path, kRate, ir);
  if (!why.empty()) return why;
  core_.setIr(&ir);
  irStereo_.store(ir.channels.size() > 1);
  return "";
}

void RigEngine::clearIr() {
  core_.setIr(nullptr);
  irStereo_.store(false);
}

void RigEngine::setParams(double inputGainDb, bool namOn, double namMix, bool irOn, double irMix, double levelDb, bool monitor,
                          int channel, const double* fx, int fxCount) {
  core_.setInputGainDb(inputGainDb);
  core_.setNamOn(namOn);
  core_.setNamMix(namMix);
  core_.setIrOn(irOn);
  core_.setIrMix(irMix);
  core_.setLevelDb(levelDb);
  core_.setFx(fx, fxCount);
  irOn_.store(irOn);
  monitor_.store(monitor);
  if (channel_.exchange(channel) != channel) howl_.reset();  // 다른 채널을 골랐으니 다시 들어 봄
  picker_.setMode(channel);
}

// ---------- 소리 스레드

/// 입력에서 소리가 들어올 때마다. 녹음은 이쪽에서 하므로 출력 장치에 문제가 있어도 끊기지 않음
oboe::DataCallbackResult RigEngine::Input::onAudioReady(oboe::AudioStream* s, void* data, int32_t frames) {
  const auto began = std::chrono::steady_clock::now();
  flushTinyNumbers();
  e.preferFastCores(frames);
  e.receive(static_cast<const float*>(data), std::max(s->getChannelCount(), 1), frames);
  const auto lost = s->getXRunCount();  // 계산이 늦어서 놓친 입력
  if (lost && lost.value() > e.inSeen_) {
    e.inLost_.fetch_add(lost.value() - e.inSeen_);
    e.inSeen_ = lost.value();
  }
  e.load_.add(std::chrono::duration<double>(std::chrono::steady_clock::now() - began).count(), frames, kRate);
  if (e.load_.heavy() && e.recording_.load(std::memory_order_relaxed)) e.recHeavy_.store(true);
  return oboe::DataCallbackResult::Continue;
}

/// NAM 계산은 느린(절전용) 코어에서는 제때 못 끝내는 폰이 많음 → 빠른 코어에서만 돌게 부탁.
/// 앱이 뒤로 가면 안드로이드가 쓸 수 있는 코어를 바꾸므로 가끔 다시 봄. 안 들어줘도 그대로 계속
void RigEngine::preferFastCores(int frames) {
  if ((untilPin_ -= frames) > 0) return;
  untilPin_ = kRate / 2;
  const int now = sched_getcpu();
  cpu_.store(now, std::memory_order_relaxed);
  if (!fast_ || now < 0 || (fast_ >> now & 1u)) return;
  cpu_set_t set;
  CPU_ZERO(&set);
  for (int i = 0; i < 64; i++)
    if (fast_ >> i & 1u) CPU_SET(i, &set);
  sched_setaffinity(0, sizeof set, &set);  // 0 = 지금 이 스레드만
}

void RigEngine::receive(const float* in, int stride, int frames) {
  lastInputMs_.store(nowMs(), std::memory_order_relaxed);
  const bool rec = recording_.load();
  // 전화·마이크 차단·앱이 뒤로 감: 안드로이드는 입력을 멈추지 않고 완전한 0을 줌. 1.5초 넘게 이어지면 끊긴 녹음으로 봄
  const bool allZero = std::all_of(in, in + size_t(frames) * size_t(stride), [](float v) { return v == 0.f; });
  silentRun_ = allZero && rec ? std::min(silentRun_ + frames, kRate * 10) : 0;
  if (silentRun_ > kRate * 3 / 2) interrupted_.store(true);

  for (int done = 0; done < frames;) {
    const int n = std::min(frames - done, kChunk);
    picker_.pick(in + size_t(done) * size_t(stride), stride, n, mono_.data());
    tap_.push(mono_.data(), n);
    // 폰 스피커라서 내 소리를 막아 둔 때처럼 듣는 사람도 녹음도 없으면, 무거운 NAM 계산을 쉼 (노래·화면이 CPU를 쓰게)
    if (monitor_.load(std::memory_order_relaxed) || armed_.load()) {
      core_.process(mono_.data(), L_.data(), R_.data(), n);
    } else {
      core_.rest(mono_.data(), n);
      std::fill(L_.begin(), L_.begin() + n, 0.f);
      std::fill(R_.begin(), R_.begin() + n, 0.f);
    }
    if (core_.takeClip()) {
      uiClip_.store(true);
      if (rec) recClip_.store(true);
    }
    // 내보낸 소리가 되돌아와 끝없이 커지면 끔 (ChannelRule.hpp)
    if (monitor_.load(std::memory_order_relaxed) && !howl_.watch(L_.data(), R_.data(), n, kRate)) ring_.push(L_.data(), R_.data(), n);
    inWrite_.store(true);  // 먼저 표시하고 나서 recording_을 봄 → 파일을 닫는 순간과 겹치지 않음
    if (recording_.load() && writer_) {
      // 모노로 시작한 녹음 도중에 스테레오 효과를 켬 → 두 쪽을 합쳐서 (핑퐁 딜레이 한쪽이 사라지지 않게). 같은 소리면 그대로
      if (!recDry_ && !recStereo_)
        for (size_t i = 0; i < size_t(n); i++) L_[i] = 0.5f * (L_[i] + R_[i]);
      writer_->push(recDry_ ? mono_.data() : L_.data(), recDry_ ? mono_.data() : R_.data(), n);
    }
    inWrite_.store(false);
    done += n;
  }
}

oboe::DataCallbackResult RigEngine::Output::onAudioReady(oboe::AudioStream* s, void* data, int32_t frames) {
  auto* out = static_cast<float*>(data);
  if (!e.monitor_.load(std::memory_order_relaxed)) {
    std::fill(out, out + size_t(frames) * 2, 0.f);
    e.ring_.drain();
  } else {
    for (int done = 0; done < frames;) {
      const int n = std::min(frames - done, kChunk);
      e.ring_.pop(out + size_t(done) * 2, n);
      done += n;
    }
  }
  if (e.tuner_) e.tuner_->tune();  // 끊기면 버퍼를 조금 늘림 (늦어짐과 끊김 사이 균형)
  const auto lost = s->getXRunCount();
  if (lost && lost.value() > e.outSeen_) {
    e.outLost_.fetch_add(lost.value() - e.outSeen_);
    e.outSeen_ = lost.value();
    e.outBuffer_.store(s->getBufferSizeInFrames());
  }
  return oboe::DataCallbackResult::Continue;
}

// ---------- 켜기·끄기

bool RigEngine::openStreams(const Devices& d) {
  const auto errors = std::make_shared<Errors>(deadGen_, gen_.fetch_add(1) + 1);
  ring_.reset();
  howl_.reset();
  silentRun_ = 0;
  untilPin_ = inSeen_ = outSeen_ = 0;
  load_.reset();
  opens_.fetch_add(1);

  // 출력 먼저. 출력을 못 열어도 입력 확인·녹음은 할 수 있게 계속함
  oboe::AudioStreamBuilder ob;
  ob.setDirection(oboe::Direction::Output)
      ->setPerformanceMode(oboe::PerformanceMode::LowLatency)
      ->setSharingMode(oboe::SharingMode::Exclusive)
      ->setFormat(oboe::AudioFormat::Float)
      ->setFormatConversionAllowed(true)
      ->setChannelCount(2)
      ->setChannelConversionAllowed(true)
      ->setSampleRate(kRate)
      ->setSampleRateConversionQuality(oboe::SampleRateConversionQuality::High)
      ->setUsage(oboe::Usage::Media)
      ->setContentType(oboe::ContentType::Music)
      ->setDataCallback(outputCb_)
      ->setErrorCallback(errors);
  ob.setDeviceId(d.outputId);
  oboe::Result r = ob.openStream(out_);
  if (r != oboe::Result::OK && d.outputId != 0) {
    ob.setDeviceId(0);
    r = ob.openStream(out_);
  }
  if (r == oboe::Result::OK) {
    out_->setBufferSizeInFrames(out_->getFramesPerBurst() * 2);
    tuner_ = std::make_unique<oboe::LatencyTuner>(*out_);
  } else {
    out_.reset();
  }

  // 입력: 장치의 채널 수대로 → 안 되면 2개 → 1개 → 기본 장치
  const auto preset = d.unprocessed ? oboe::InputPreset::Unprocessed : oboe::InputPreset::VoiceRecognition;
  auto tryInput = [&](int id, int channels) {
    oboe::AudioStreamBuilder ib;
    ib.setDirection(oboe::Direction::Input)
        ->setPerformanceMode(oboe::PerformanceMode::LowLatency)
        ->setSharingMode(oboe::SharingMode::Exclusive)
        ->setFormat(oboe::AudioFormat::Float)
        ->setFormatConversionAllowed(true)
        ->setChannelCount(channels)
        ->setSampleRate(kRate)
        ->setSampleRateConversionQuality(oboe::SampleRateConversionQuality::High)
        ->setInputPreset(preset)
        ->setDataCallback(inputCb_)
        ->setErrorCallback(errors);
    ib.setDeviceId(id);
    if (ib.openStream(in_) == oboe::Result::OK) return true;
    in_.reset();
    return false;
  };
  const int ch = std::clamp(d.inputChannels, 1, kMaxInputs);
  bool ok = tryInput(d.inputId, ch);
  if (!ok && ch > 2) ok = tryInput(d.inputId, 2);
  if (!ok && ch > 1) ok = tryInput(d.inputId, 1);
  if (!ok && d.inputId != 0) ok = tryInput(0, 1);
  if (!ok) {
    closeStreams();
    return false;
  }
  in_->setPerformanceHintEnabled(true);  // NAM 계산이 무거워서, CPU를 미리 빠르게 해 달라고 부탁 (안드로이드 12+)
  if (in_->requestStart() != oboe::Result::OK) {
    closeStreams();
    return false;
  }
  if (out_ && out_->requestStart() != oboe::Result::OK) {
    out_->close();
    tuner_.reset();
    out_.reset();
  }
  inBurst_.store(in_->getFramesPerBurst());
  inFast_.store(in_->getPerformanceMode() == oboe::PerformanceMode::LowLatency);
  outBurst_.store(out_ ? out_->getFramesPerBurst() : 0);
  outBuffer_.store(out_ ? out_->getBufferSizeInFrames() : 0);
  outFast_.store(out_ && out_->getPerformanceMode() == oboe::PerformanceMode::LowLatency);
  inputId_.store(in_->getDeviceId());
  outputId_.store(out_ ? out_->getDeviceId() : 0);
  return true;
}

/// close()가 끝나면 소리 스레드는 더 부르지 않음
void RigEngine::closeStreams() {
  if (in_) {
    in_->stop();
    in_->close();
  }
  if (out_) {
    out_->stop();
    out_->close();
  }
  in_.reset();
  tuner_.reset();
  out_.reset();
}

std::string RigEngine::start(const Devices& d) {
  if (!openStreams(d)) return "no microphone";
  started_ = true;
  return "";
}

bool RigEngine::restart(const Devices& d) {
  if (!started_) return false;
  if (recording_.load()) gap_.store(true);  // 다시 켜는 동안은 짧아도 파일에 안 담김
  closeStreams();
  const bool ok = openStreams(d);
  if (!ok) {
    deadGen_->store(gen_.load());  // 잠시 뒤 다시 시도
    return false;
  }
  // 1.5초 넘게 비었으면 끊긴 녹음으로 봄
  if (recording_.load() && nowMs() - lastInputMs_.load() > 1500) interrupted_.store(true);
  return true;
}

void RigEngine::pause() {
  if (recording_.load()) {
    interrupted_.store(true);
    gap_.store(true);
  }
  closeStreams();
}

bool RigEngine::prepareRecording(const std::string& path, bool dry) {
  finishRecording();
  writer_ = std::make_unique<AacWriter>();
  recDry_ = dry;
  // 스테레오 IR·이펙터(코러스·딜레이·리버브)를 켜고 시작하면 스테레오로 녹음 (아이폰과 같음)
  recStereo_ = !dry && ((irStereo_.load() && irOn_.load()) || core_.fxStereo());
  if (writer_->open(path, kRate, recStereo_ ? 2 : 1)) {
    armed_.store(!dry);
    return true;
  }
  writer_.reset();
  return false;
}

void RigEngine::startRecording() {
  interrupted_.store(false);
  gap_.store(false);
  recClip_.store(false);
  recHeavy_.store(false);
  recording_.store(true);
}

bool RigEngine::finishRecording() {
  if (recording_.load() && (!in_ || dead())) {  // 멈춘 채로 다시 켜지지 못했음
    interrupted_.store(true);
    gap_.store(true);
  }
  recording_.store(false);
  armed_.store(false);
  while (inWrite_.load()) std::this_thread::sleep_for(std::chrono::microseconds(200));  // 마지막 쓰기가 끝날 때까지 (아주 잠깐)
  if (!writer_) return false;
  const bool ok = writer_->close();
  if (writer_->lost()) {
    interrupted_.store(true);
    gap_.store(true);
  }
  writer_.reset();
  return ok;
}

std::string RigEngine::health() const {
  char s[200];
  std::snprintf(s, sizeof s, "load %.0f/%.0f, late %d+%d+%d, in %d%s, out %d/%d%s, cushion %d, cpu %d/%llx, open %d",
                double(load_.load()) * 100, double(load_.peak()) * 100, ring_.breaks(), inLost_.load(), outLost_.load(),
                inBurst_.load(), inFast_.load() ? "" : " slow", outBurst_.load(), outBuffer_.load(), outFast_.load() ? "" : " slow",
                int(ring_.cushion()), cpu_.load(), static_cast<unsigned long long>(fast_), opens_.load());
  return s;
}

void RigEngine::stop() {
  finishRecording();
  closeStreams();
  started_ = false;
}

}  // namespace ptone
