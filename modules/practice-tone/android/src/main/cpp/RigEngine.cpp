#include "RigEngine.hpp"

#include <sched.h>
#include <sys/resource.h>
#include <unistd.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <thread>
#include <utility>

#include "PlayerMix.hpp"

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
  const int ch = std::max(s->getChannelCount(), 1);
  if (s->getFormat() == oboe::AudioFormat::I16) {
    const auto* in = static_cast<const int16_t*>(data);
    const int most = int(e.wide_.size()) / ch;
    for (int done = 0; done < frames;) {
      const int n = std::min(frames - done, most);
      for (int i = 0; i < n * ch; i++) e.wide_[size_t(i)] = float(in[done * ch + i]) / 32768.f;
      e.receive(e.wide_.data(), ch, n);
      done += n;
    }
  } else {
    e.receive(static_cast<const float*>(data), ch, frames);
  }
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

void RigEngine::receive(const float* in, int stride, int frames, float* out) {
  lastInputMs_.store(nowMs(), std::memory_order_relaxed);
  inCount_.fetch_add(uint32_t(frames), std::memory_order_relaxed);
  const bool rec = recording_.load();
  // 전화·마이크 차단·앱이 뒤로 감: 안드로이드는 입력을 멈추지 않고 완전한 0을 줌. 1.5초 넘게 이어지면 끊긴 녹음으로 봄
  const bool allZero = std::all_of(in, in + size_t(frames) * size_t(stride), [](float v) { return v == 0.f; });
  silentRun_ = allZero && rec ? std::min(silentRun_ + frames, kRate * 10) : 0;
  if (silentRun_ > kRate * 3 / 2) interrupted_.store(true);

  // 한꺼번에 많이 들어와도(느린 길은 960개씩) 잘게 나눠 계산하고 바로바로 내보냄 → 다 계산할 때까지 기다리지 않아서 덜 늦음
  for (int done = 0; done < frames;) {
    const int n = std::min(frames - done, kStep);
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
    const bool hear = monitor_.load(std::memory_order_relaxed) && !howl_.watch(L_.data(), R_.data(), n, kRate);
    if (out) {
      for (int i = 0; i < n; i++) {
        out[(done + i) * 2] = hear ? L_[size_t(i)] : 0.f;
        out[(done + i) * 2 + 1] = hear ? R_[size_t(i)] : 0.f;
      }
    } else if (hear) {
      ring_.push(L_.data(), R_.data(), n, frames);
    }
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
  e.outCount_.fetch_add(uint32_t(frames), std::memory_order_relaxed);
  if (!e.monitor_.load(std::memory_order_relaxed)) {
    std::fill(out, out + size_t(frames) * 2, 0.f);
    e.ring_.drain();
  } else {
    for (int done = 0; done < frames;) {
      const int n = std::min(frames - done, kChunk);
      e.ring_.pop(out + size_t(done) * 2, n);
      done += n;
    }
    float top = e.sent_.load(std::memory_order_relaxed);
    for (size_t i = 0; i < size_t(frames) * 2; i++) top = std::max(top, std::fabs(out[i]));
    e.sent_.store(top, std::memory_order_relaxed);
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
  std::lock_guard<std::mutex> lock(io_);
  const auto errors = std::make_shared<Errors>(deadGen_, gen_.fetch_add(1) + 1);
  ring_.reset();
  howl_.reset();
  silentRun_ = 0;
  untilPin_ = inSeen_ = outSeen_ = 0;
  load_.reset();
  opens_.fetch_add(1);
  if (openDirect()) return true;

  const int trial = trial_.load();
  const bool inputOnly = trial <= 5;
  const int rate = trial == 1 || trial == 6 ? 44100 : trial == 2 || trial == 7 ? 96000 : trial == 3 ? 32000 : kRate;

  // 출력 먼저. 출력을 못 열어도 입력 확인·녹음은 할 수 있게 계속함
  oboe::AudioStreamBuilder ob;
  ob.setDirection(oboe::Direction::Output)
      ->setPerformanceMode(oboe::PerformanceMode::None)
      ->setSharingMode(oboe::SharingMode::Shared)
      ->setFormat(oboe::AudioFormat::Float)
      ->setFormatConversionAllowed(true)
      ->setChannelCount(2)
      ->setChannelConversionAllowed(true)
      ->setSampleRate(rate)
      ->setSampleRateConversionQuality(oboe::SampleRateConversionQuality::None)
      ->setUsage(oboe::Usage::Media)
      ->setContentType(oboe::ContentType::Music)
      ->setDataCallback(outputCb_)
      ->setErrorCallback(errors);
  ob.setDeviceId(d.outputId);
  oboe::Result r = inputOnly ? oboe::Result::ErrorUnavailable : ob.openStream(out_);
  if (r != oboe::Result::OK && d.outputId != 0 && !inputOnly) {
    ob.setDeviceId(0);
    r = ob.openStream(out_);
  }
  if (r == oboe::Result::OK && trial >= 6) {
    // 버퍼도 안드로이드가 정한 그대로
  } else if (r == oboe::Result::OK) {
    // 한 번 반만큼만 채워 두고 시작 (두 번이면 5ms쯤 더 늦음). 내보내는 일은 가벼워서 괜찮고, 끊기면 tuner_가 반 번씩 늘림
    const int burst = std::max(out_->getFramesPerBurst(), 1);
    tuner_ = std::make_unique<oboe::LatencyTuner>(*out_);
    tuner_->setMinimumBufferSize(burst + burst / 2);
    tuner_->setBufferSizeIncrement(std::max(burst / 2, 1));
    out_->setBufferSizeInFrames(burst + burst / 2);
  } else {
    out_.reset();
  }

  // 입력: 안드로이드는 채널 수나 방식이 장치와 딱 맞을 때만 '빠른 길'을 내줌 (아니면 20ms씩 모아서 줌 → 내 소리가 늦음).
  // 무엇이 맞는지는 폰마다 달라서, 빠른 길이 열릴 때까지 바꿔 가며 열어 보고 없으면 그중 가장 잘게 주는 것으로
  auto tryInput = [&](const InputWay& w) {
    oboe::AudioStreamBuilder ib;
    ib.setDirection(oboe::Direction::Input)
        ->setPerformanceMode(oboe::PerformanceMode::None)
        ->setSharingMode(oboe::SharingMode::Shared)
        ->setFormat(w.int16 ? oboe::AudioFormat::I16 : oboe::AudioFormat::Float)
        ->setFormatConversionAllowed(true)
        ->setSessionId(w.session ? oboe::SessionId::Allocate : oboe::SessionId::None)
        ->setChannelCount(w.channels)
        ->setSampleRate(rate)
        ->setSampleRateConversionQuality(oboe::SampleRateConversionQuality::None)
        ->setInputPreset(w.preset)
        ->setDataCallback(inputCb_)
        ->setErrorCallback(errors);
    ib.setDeviceId(w.id);
    if (ib.openStream(in_) == oboe::Result::OK) return true;
    in_.reset();
    return false;
  };
  auto closeInput = [&] {
    in_->close();
    in_.reset();
  };
  bool ok = false;
  // 전에 찾아 둔 방식이 있으면 그대로 (장치를 다시 열 때마다 헤매지 않게)
  if (trial <= 7) {  // 이것저것 열어 보지 않고 한 번만
    way_.reset();
    tried_.clear();
    const int from = trial == 4 ? mic_.load() : d.inputId;
    ok = tryInput({from, trial == 4 ? 1 : std::clamp(d.inputChannels, 1, kMaxInputs), oboe::InputPreset::VoiceRecognition});
    const auto shape = [](oboe::AudioStream& a) {
      return std::to_string(a.getSampleRate()) + ">" + std::to_string(a.getHardwareSampleRate()) + "/" + std::to_string(a.getHardwareChannelCount()) + "/f" + std::to_string(int(a.getHardwareFormat()));
    };
    if (seen_.size() > 400) seen_.clear();
    seen_ += " " + std::to_string(trial) + ":" + (ok ? shape(*in_) : "x") + (out_ ? "+" + shape(*out_) : "");
  } else if (way_ && wayFor_ == d) {
    ok = tryInput(*way_);
  }
  if (!ok && trial > 7) {
    way_.reset();
    const auto usual = d.unprocessed ? oboe::InputPreset::Unprocessed : oboe::InputPreset::VoiceRecognition;
    const auto other = d.unprocessed ? oboe::InputPreset::VoiceRecognition : oboe::InputPreset::Unprocessed;
    const int ch = std::clamp(d.inputChannels, 1, kMaxInputs);
    std::vector<InputWay> ways;
    // 장치의 채널 수대로 먼저, 다음은 1개 ↔ 2개 (채널이 더 많은 장치는 뒤 채널을 잃으므로 그대로)
    for (const int c : {ch, ch == 1 ? 2 : ch == 2 && d.mono ? 1 : 0}) {
      if (c == 0) continue;
      for (const auto preset : {usual, oboe::InputPreset::VoicePerformance, other})
        if (preset != oboe::InputPreset::Unprocessed || d.unprocessed || d.inputId != 0) ways.push_back({d.inputId, c, preset});
    }
    // 그래도 없으면: 조건을 하나씩 더 바꿔 봄 (폰 회사마다 빠른 길을 내주는 조건이 다름)
    ways.push_back({d.inputId, ch, usual, true});
    ways.push_back({d.inputId, ch, oboe::InputPreset::VoicePerformance, true});
    ways.push_back({d.inputId, ch, usual, false, true});
    ways.push_back({d.inputId, ch, usual, true, true});
    if (d.inputId != 0) {  // 폰 마이크에서는 소리 크기를 멋대로 바꾸는 방식들이라 인터페이스에서만
      ways.push_back({d.inputId, ch, oboe::InputPreset::Generic});
      ways.push_back({d.inputId, ch, oboe::InputPreset::Camcorder});
    }
    tried_.clear();
    const int64_t began = nowMs();
    int best = 0;  // 가장 잘게 주는 개수
    for (const auto& w : ways) {
      if (nowMs() - began > 3000) {  // 여는 데 오래 걸리는 폰: 너무 기다리게 하지 않음
        tried_ += " …";
        break;
      }
      const std::string name = " " + std::to_string(w.channels) + "/" + std::to_string(int(w.preset)) +
                               (w.session ? "e" : "") + (w.int16 ? "i" : "") + "=";
      if (!tryInput(w)) {
        tried_ += name + "x";
        continue;
      }
      const int burst = in_->getFramesPerBurst();
      const bool fast = in_->getPerformanceMode() == oboe::PerformanceMode::LowLatency;
      tried_ += name + std::to_string(burst) + (fast ? "f" : "s");
      if (fast || !way_ || burst < best) {
        way_ = w;
        best = burst;
      }
      if (fast) {
        ok = true;
        break;
      }
      closeInput();
    }
    if (!ok && way_) tried_ += " hw" + std::to_string(hwStep(*way_));
    tried_ += " " + std::to_string(nowMs() - began) + "ms";
    if (!ok && way_) ok = tryInput(*way_);
    if (!ok && ch > 1) ok = tryInput({d.inputId, 2, usual}) || tryInput({d.inputId, 1, usual});
    if (!ok && d.inputId != 0) ok = tryInput({0, 1, usual});
    wayFor_ = d;
  }
  if (!ok) {
    way_.reset();
    closeAll();
    return false;
  }
  in_->setPerformanceHintEnabled(true);  // NAM 계산이 무거워서, CPU를 미리 빠르게 해 달라고 부탁 (안드로이드 12+)
  if (in_->requestStart() != oboe::Result::OK) {
    way_.reset();
    closeAll();
    return false;
  }
  if (out_ && out_->requestStart() != oboe::Result::OK) {
    out_->close();
    tuner_.reset();
    out_.reset();
  }
  inBurst_.store(in_->getFramesPerBurst());
  inFast_.store(in_->getPerformanceMode() == oboe::PerformanceMode::LowLatency);
  inChannels_.store(in_->getChannelCount());
  inPreset_.store(int(in_->getInputPreset()));
  inDelay_ = ringDelay_ = outDelay_ = -1;
  outBurst_.store(out_ ? out_->getFramesPerBurst() : 0);
  outBuffer_.store(out_ ? out_->getBufferSizeInFrames() : 0);
  outFast_.store(out_ && out_->getPerformanceMode() == oboe::PerformanceMode::LowLatency);
  auto mmap = [](oboe::AudioStream* s) { return s && s->getAudioApi() == oboe::AudioApi::AAudio && oboe::OboeExtensions::isMMapUsed(s); };
  mmap_.store(mmap(in_.get()) || mmap(out_.get()));
  inputId_.store(in_->getDeviceId());
  outputId_.store(out_ ? out_->getDeviceId() : 0);
  return true;
}

/// 🔌 USB 직접 연결. setDirect로 받은 것이 있을 때만, 한 번만. io_를 이미 잠갔을 때
bool RigEngine::openDirect() {
  const int fd = std::exchange(directFd_, -1);
  directWhy_.clear();
  const bool gaveBack = std::exchange(gaveBack_, false);
  // 안드로이드가 돌려받은 인터페이스를 다시 준비할 시간
  const auto wait = [] { std::this_thread::sleep_for(std::chrono::milliseconds(400)); };
  if (fd < 0) {
    if (gaveBack) wait();
    return false;
  }
  UsbDirect::Hooks h;
  h.begin = [] { setpriority(PRIO_PROCESS, 0, -19); };  // 소리 스레드가 먼저 돌게 (안드로이드의 '급한 소리' 단계)
  h.receive = [this](const float* in, int channels, int frames, float* out) {
    const auto began = std::chrono::steady_clock::now();
    flushTinyNumbers();
    preferFastCores(frames);
    receive(in, channels, frames, out);
    PlayerMix::shared().mix(out, frames);  // 노래·메트로놈. 안드로이드는 지금 이 인터페이스를 못 쓰므로 우리가 직접 섞어 보냄
    // 1ms씩 들어와도 NAM은 2.7ms어치를 한꺼번에 계산함 → 5ms어치를 모아서 재야 맞음
    usbBusy_ += std::chrono::duration<double>(std::chrono::steady_clock::now() - began).count();
    usbFrames_ += frames;
    if (usbFrames_ < RigCore::kBlock * 2) return;
    load_.add(usbBusy_, usbFrames_, kRate);
    usbBusy_ = 0;
    usbFrames_ = 0;
    if (load_.heavy() && recording_.load(std::memory_order_relaxed)) recHeavy_.store(true);
  };
  usbBusy_ = 0;
  usbFrames_ = 0;
  h.dead = [dead = deadGen_, g = gen_.load()] { dead->store(g); };
  PlayerMix::shared().run(true);
  directWhy_ = usb_.start(fd, directDesc_, std::move(h));
  if (!directWhy_.empty()) {
    PlayerMix::shared().run(false);
    wait();
    return false;
  }
  inputId_.store(0);
  outputId_.store(0);
  directOn_.store(true);
  return true;
}

/// 까닭 찾기용: 느린 길일 때 폰이 속으로는 소리를 몇 개씩 가져오는지 (1ms마다 들여다봄, 0.2초쯤). 못 재면 0
/// 960보다 작으면 직접 들여다보는 방식으로 더 빠르게 할 수 있고, 960이면 폰이 원래 20ms씩만 주는 것
int RigEngine::hwStep(const InputWay& w) {
  std::shared_ptr<oboe::AudioStream> s;
  oboe::AudioStreamBuilder ib;
  ib.setDirection(oboe::Direction::Input)
      ->setPerformanceMode(oboe::PerformanceMode::LowLatency)
      ->setSharingMode(oboe::SharingMode::Exclusive)
      ->setFormat(oboe::AudioFormat::Float)
      ->setChannelCount(w.channels)
      ->setSampleRate(kRate)
      ->setInputPreset(w.preset);
  ib.setDeviceId(w.id);
  if (ib.openStream(s) != oboe::Result::OK) return 0;
  std::vector<int> got;
  if (s->requestStart() == oboe::Result::OK) {
    std::vector<float> buf(size_t(kChunk) * size_t(std::max(s->getChannelCount(), 1)));
    for (const int64_t end = nowMs() + 250; nowMs() < end;) {
      const auto r = s->read(buf.data(), kChunk, 0);
      if (!r) break;
      if (r.value() > 0) got.push_back(r.value());
      std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
  }
  s->stop();
  s->close();
  if (got.empty()) return 0;
  std::nth_element(got.begin(), got.begin() + long(got.size() / 2), got.end());
  return got[got.size() / 2];
}

/// close()가 끝나면 소리 스레드는 더 부르지 않음
void RigEngine::closeStreams() {
  std::lock_guard<std::mutex> lock(io_);
  closeAll();
}

void RigEngine::closeAll() {
  if (directOn_.exchange(false)) {
    usb_.stop();
    PlayerMix::shared().run(false);
    gaveBack_ = true;
  }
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
  if (recording_.load() && ((!in_ && !directOn_.load()) || dead())) {  // 멈춘 채로 다시 켜지지 못했음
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

/// 내 소리가 얼마나 늦게 들리는지(ms) = 입력 + 기다리는 통 + 출력. 폰이 알려 준 값으로 어림한 것이고, 인터페이스 안에서 걸리는 시간은 빠짐
void RigEngine::measureDelay() {
  if (oboe::getSdkVersion() < 30) return;  // 안드로이드 10까지는 다른 스레드에서 물어보면 앱이 꺼질 수 있음 (Oboe 문서)
  std::unique_lock<std::mutex> lock(io_, std::try_to_lock);  // 장치를 여닫는 중이면 다음에
  if (!lock || !in_ || !out_) return;
  auto smooth = [](double& v, const oboe::ResultWithValue<double>& r) {
    if (r && r.value() >= 0 && r.value() < 2000) v = v < 0 ? r.value() : v + (r.value() - v) * 0.3;
  };
  smooth(inDelay_, in_->calculateLatencyMillis());
  smooth(outDelay_, out_->calculateLatencyMillis());
  const double w = double(ring_.waiting()) * 1000 / kRate;
  ringDelay_ = ringDelay_ < 0 ? w : ringDelay_ + (w - ringDelay_) * 0.3;
}

std::string RigEngine::health() {
  if (directOn_.load()) {
    std::unique_lock<std::mutex> lock(io_, std::try_to_lock);
    if (!lock || !directOn_.load()) return "";
    char s[160];
    std::snprintf(s, sizeof s, "direct %.1f = %.1f+%.1f, load %.0f/%.0f, cpu %d/%llx, open %d, ", usb_.delayMs() + double(RigCore::kBlock) * 1000 / kRate,
                  usb_.delayMs(), double(RigCore::kBlock) * 1000 / kRate, double(load_.load()) * 100, double(load_.peak()) * 100, cpu_.load(),
                  static_cast<unsigned long long>(fast_), opens_.load());
    const std::string why = usb_.why();
    const auto& songs = PlayerMix::shared();
    return s + usb_.health() + ", songs " + std::to_string(songs.used()) + " short " + std::to_string(songs.shorts()) + (why.empty() ? "" : ", " + why);
  }
  measureDelay();
  char s[320], late[60] = "";
  if (inDelay_ >= 0 && outDelay_ >= 0)
    std::snprintf(late, sizeof late, "delay %.0f = %.0f+%.0f+%.0f, ", inDelay_ + ringDelay_ + outDelay_, inDelay_, ringDelay_, outDelay_);
  std::snprintf(s, sizeof s, "%sload %.0f/%.0f, late %d+%d+%d, in %d%s ch%d p%d, out %d/%d%s%s, cushion %d, cpu %d/%llx, open %d", late,
                double(load_.load()) * 100, double(load_.peak()) * 100, ring_.breaks(), inLost_.load(), outLost_.load(),
                inBurst_.load(), inFast_.load() ? "" : " slow", inChannels_.load(), inPreset_.load(), outBurst_.load(), outBuffer_.load(),
                outFast_.load() ? "" : " slow", mmap_.load() ? " mmap" : "", int(ring_.cushion()), cpu_.load(), static_cast<unsigned long long>(fast_), opens_.load());
  // 1초에 실제로 몇 개씩 오가는지. 둘 다 48000에 가까워야 정상 (한쪽만 다르면 통이 자꾸 비거나 넘쳐서 끊김)
  const double now = double(nowMs());
  if (rateOpen_ != opens_.load() || now - rateFrom_ >= 5000) {
    const uint32_t i = inCount_.load(), o = outCount_.load();
    if (rateOpen_ == opens_.load()) rate_ = ", rate " + std::to_string(int((i - inFrom_) * 1000.0 / (now - rateFrom_))) + "/" + std::to_string(int((o - outFrom_) * 1000.0 / (now - rateFrom_)));
    else rate_.clear();
    rateOpen_ = opens_.load();
    rateFrom_ = now;
    inFrom_ = i;
    outFrom_ = o;
  }
  // 우리가 넘긴 소리(sent)는 큰데 안 들리면 폰 볼륨이나 안드로이드 쪽, sent가 -100이면 우리 쪽이 까닭
  std::snprintf(s + std::strlen(s), sizeof s - std::strlen(s), ", sent %.0fdB", 20.0 * std::log10(std::max(double(sent_.exchange(0.f)), 1e-5)));
  std::unique_lock<std::mutex> lock(io_, std::try_to_lock);  // 장치를 여는 동안 화면이 기다리며 멈추지 않게
  return lock ? s + rate_ + ", test " + std::to_string(trial_.load()) + (", seen" + seen_) + usb_.gaveBack() : s + rate_;
}

void RigEngine::stop() {
  finishRecording();
  closeStreams();
  started_ = false;
}

}  // namespace ptone
