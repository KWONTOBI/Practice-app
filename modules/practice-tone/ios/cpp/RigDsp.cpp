#include "RigDsp.hpp"

#include <algorithm>
#include <cmath>
#include <filesystem>
#include <mutex>
#include <stdexcept>
#include <utility>

#include "NAM/activations.h"
#include "NAM/container.h"
#include "NAM/convnet.h"
#include "NAM/dsp.h"
#include "NAM/get_dsp.h"
#include "NAM/linear.h"
#include "NAM/lstm.h"
#include "NAM/model_config.h"
#include "NAM/sequential.h"
#include "NAM/slimmable.h"
#include "NAM/wavenet/model.h"

namespace ptone {

namespace {
constexpr float kEps = 1e-5f;
inline float dbToGain(double db) { return float(std::pow(10.0, db / 20)); }
inline void approach(float& cur, float target, float k) {
  cur += (target - cur) * k;
  if (std::fabs(target - cur) < kEps) cur = target;  // 끝에서는 정확히 목표값 (0이면 계산을 쉴 수 있게)
}
double besselI0(double x) {
  double sum = 1, term = 1;
  for (int k = 1; k < 30; k++) {
    term *= (x / (2 * k)) * (x / (2 * k));
    sum += term;
  }
  return sum;
}
}  // namespace

// ---------- HalfBand ----------
HalfBand::HalfBand() {
  constexpr int mid = kTaps / 2;
  constexpr double beta = 8;
  double sum = 0;
  for (int n = 0; n < kTaps; n++) {
    const double t = (n - mid) / 2.0;
    const double sinc = t == 0 ? 1 : std::sin(M_PI * t) / (M_PI * t);
    const double r = double(n - mid) / mid;
    const double w = besselI0(beta * std::sqrt(std::max(0.0, 1 - r * r))) / besselI0(beta);
    h_[n] = float(0.5 * sinc * w);
    sum += h_[n];
  }
  for (float& v : h_) v = float(v / sum);  // 낮은 소리는 크기 그대로
}

float HalfBand::push(float* hist, int& pos, float x, float gain) {
  pos = (pos + kTaps - 1) % kTaps;
  hist[pos] = hist[pos + kTaps] = x;
  if (gain == 0) return 0;
  const float* p = hist + pos;
  float y = 0;
  for (int j = 0; j < kTaps; j++) y += h_[j] * p[j];
  return y * gain;
}

void HalfBand::down(const float* in, float* out, int n) {
  for (int k = 0; k < n; k++) {
    push(dHist_, dPos_, in[2 * k], 0);
    out[k] = push(dHist_, dPos_, in[2 * k + 1], 1);
  }
}

void HalfBand::up(const float* in, float* out, int n) {
  for (int k = 0; k < n; k++) {
    out[2 * k] = push(uHist_, uPos_, in[k], 2);
    out[2 * k + 1] = push(uHist_, uPos_, 0, 2);
  }
}

// ---------- NamStage ----------
NamStage::~NamStage() = default;

namespace {
/// tanh(소리를 둥글게 누르는 계산)를 네 개씩 한꺼번에. NAM에서 가장 오래 걸리는 부분이라 전체가 3배쯤 빨라지고,
/// 소리 차이는 -120dB라 들리지 않음. NAM 원본을 고치지 않고, 이름으로 찾아 쓰는 표에서 이것만 바꿔 끼움
/// (NAM에 있는 '빠른 tanh'는 소리가 -30~-55dB만큼 달라져서 쓰지 않음)
struct WideTanh : nam::activations::Activation {
  using Activation::apply;
  void apply(float* data, long size) override {
    Eigen::Map<Eigen::ArrayXf> v(data, size);
    v = v.tanh();
  }
  static void install() { _activations["Tanh"] = std::make_shared<WideTanh>(); }
};

/// NAM 모델 종류(WaveNet·LSTM·SlimmableContainer …)를 꼭 등록.
/// NAM은 각 .cpp 안의 static 변수로 스스로 등록하는데, 아이폰 빌드(정적 라이브러리)는 아무도 부르지 않는
/// .cpp 조각을 통째로 빼 버려서 등록도 같이 사라짐 → "No config parser registered for architecture: SlimmableContainer"
/// (2026-12-22 아이폰에서 발견). 여기서 함수 이름을 직접 불러 조각이 꼭 들어가게 하고, 빠졌으면 직접 등록함.
void ensureArchitectures() {
  static std::once_flag once;
  std::call_once(once, [] {
    WideTanh::install();
    struct Arch {
      const char* name;
      nam::ConfigParserFunction parse;
    };
    const Arch all[] = {
        {"WaveNet", nam::wavenet::create_config},      {"LSTM", nam::lstm::create_config},
        {"ConvNet", nam::convnet::create_config},      {"Linear", nam::linear::create_config},
        {"SlimmableContainer", nam::container::create_config}, {"Sequential", nam::sequential::create_config},
    };
    auto& reg = nam::ConfigParserRegistry::instance();
    for (const auto& a : all)
      if (!reg.has(a.name)) reg.registerParser(a.name, a.parse);
  });
}
}  // namespace

std::unique_ptr<NamStage> NamStage::load(const std::string& path, bool lite, double engineRate, std::string& err) {
  return build([&] {
    nam::DspLoadOptions opts;
    opts.prewarm = false;
    return nam::get_dsp(std::filesystem::path(path), opts);
  }, lite, engineRate, err);
}

std::unique_ptr<NamStage> NamStage::loadText(const char* text, size_t size, bool lite, double engineRate, std::string& err) {
  return build([&] {
    const auto j = nlohmann::json::parse(text, text + size);
    // 파일로 열 때 NAM이 해 주는 검사(validate_nam_file)와 같게
    if (!j.is_object()) throw std::runtime_error("root JSON value must be an object");
    for (const char* key : {"version", "architecture", "config", "weights"})
      if (!j.contains(key)) throw std::runtime_error(std::string("missing required key \"") + key + "\"");
    nam::DspLoadOptions opts;
    opts.prewarm = false;
    return nam::get_dsp(j, opts);
  }, lite, engineRate, err);
}

std::unique_ptr<NamStage> NamStage::build(const std::function<std::unique_ptr<nam::DSP>()>& make, bool lite, double engineRate, std::string& err) {
  std::unique_ptr<NamStage> s(new NamStage());
  try {
    ensureArchitectures();
    s->dsp_ = make();
  } catch (const std::exception& e) {
    err = std::string("file: ") + e.what();
    return nullptr;
  }
  if (!s->dsp_) {
    err = "file";
    return nullptr;
  }
  if (s->dsp_->NumInputChannels() != 1 || s->dsp_->NumOutputChannels() < 1) {
    err = "channels";
    return nullptr;
  }
  NamInfo& info = s->info_;
  const double expected = s->dsp_->GetExpectedSampleRate();
  info.modelRate = expected > 0 ? expected : 48000;
  if (auto* slim = dynamic_cast<nam::SlimmableModel*>(s->dsp_.get())) {
    info.slimmable = true;
    slim->SetSlimmableSize(lite ? 0.0 : 1.0);
  }
  info.halfRate = lite && !info.slimmable;
  info.rateMismatch = std::fabs(engineRate - info.modelRate) > 1;
  if (s->dsp_->HasLoudness()) {
    info.hasLoudness = true;
    info.loudness = s->dsp_->GetLoudness();
    s->norm_ = dbToGain(kNamTargetDb - info.loudness);
  }
  try {
    s->dsp_->ResetAndPrewarm(info.halfRate ? engineRate / 2 : engineRate, kBlock);
  } catch (const std::exception& e) {
    err = std::string("file: ") + e.what();
    return nullptr;
  }
  s->a_.assign(kBlock, 0.f);
  s->b_.assign(kBlock * s->dsp_->NumOutputChannels(), 0.f);
  return s;
}

void NamStage::processBlock(const float* in, float* out) {
  const int n = info_.halfRate ? kBlock / 2 : kBlock;
  float* src = a_.data();
  if (info_.halfRate) hb_.down(in, src, n);
  else std::copy(in, in + n, src);
  float* outs[kMaxChannels] = {b_.data(), b_.data() + kBlock};  // 출력 채널이 2개인 모델도 첫 채널만 씀
  float* ins[1] = {src};
  dsp_->process(ins, outs, n);
  if (info_.halfRate) hb_.up(b_.data(), out, n);
  else std::copy(b_.data(), b_.data() + n, out);
  for (int i = 0; i < kBlock; i++) out[i] *= norm_;
}

// ---------- RigCore ----------
RigCore::RigCore(double sampleRate)
    : pre_(sampleRate), post_(sampleRate), rate_(sampleRate),
      smooth_(float(1 - std::exp(-1 / (0.02 * sampleRate)))),
      in_(kBlock, 0.f), x_(kBlock, 0.f), a_(kBlock, 0.f), b_(kBlock, 0.f), amp_(kBlock, 0.f) {
  for (int c = 0; c < kMaxChannels; c++) {
    wetBuf_[c].assign(kBlock, 0.f);
    outBuf_[c].assign(kBlock, 0.f);
  }
}

RigCore::~RigCore() = default;

void RigCore::setNam(int slot, std::unique_ptr<NamStage> stage) {
  slot &= 1;
  const bool has = stage != nullptr;
  {
    std::lock_guard<std::mutex> g(lock_);
    std::swap(nam_[slot], stage);
    hasNam_[slot].store(has);
  }
  // stage(옛 모델)는 여기서 잠금 밖에서 지워짐
}

void RigCore::setIr(const PreparedIr* ir) {
  std::vector<std::unique_ptr<Convolver>> next;
  if (ir && ir->error == IrError::none)
    for (const auto& ch : ir->channels) next.push_back(std::make_unique<Convolver>(ch));
  const bool has = !next.empty();
  {
    std::lock_guard<std::mutex> g(lock_);
    std::swap(conv_, next);
    hasIr_.store(has);
  }
}

void RigCore::setInputGainDb(double db) { inGainT_.store(dbToGain(db)); }
void RigCore::setNamMix(double m) { mixT_.store(float(std::clamp(m, 0.0, 1.0))); }
void RigCore::setIrMix(double mix) {
  float d, w;
  mixGains(mix, d, w);
  dryT_.store(d);
  wetT_.store(w);
}
void RigCore::setLevelDb(double db) { levelT_.store(dbToGain(db)); }
void RigCore::setFx(const double* v, int n) {
  for (int i = 0; i < kFxCount; i++) fxT_[i].store(cleanFx(i, i < n ? v[i] : 0));
}
bool RigCore::fxStereo() const {
  float fx[kFxCount];
  for (int i = 0; i < kFxCount; i++) fx[i] = fxT_[i].load();
  return ptone::fxStereo(fx);
}

void RigCore::takeInputLevel(float& peak, float& rms) {
  peak = peak_.exchange(0);
  const float s = sumSq_.exchange(0);
  const int n = count_.exchange(0);
  rms = n > 0 ? std::sqrt(s / n) : 0;
}

/// 입력 크기 재기 (데시벨 미터용, 게인 전 소리)
void RigCore::measure(const float* in, int frames) {
  float pk = 0, sq = 0;
  for (int i = 0; i < frames; i++) {
    const float v = std::fabs(in[i]);
    pk = std::max(pk, v);
    sq += in[i] * in[i];
  }
  float old = peak_.load();
  while (pk > old && !peak_.compare_exchange_weak(old, pk)) {}
  float os = sumSq_.load();
  while (!sumSq_.compare_exchange_weak(os, os + sq)) {}  // float fetch_add는 아이폰 libc++에 없을 수 있어서
  count_.fetch_add(frames);
}

void RigCore::rest(const float* in, int frames) {
  measure(in, frames);
  rested_ = true;
}

void RigCore::process(const float* in, float* outL, float* outR, int frames) {
  measure(in, frames);
  std::unique_lock<std::mutex> g(lock_, std::try_to_lock);
  if (!g.owns_lock()) {  // 모델을 바꾸는 아주 짧은 순간: 조용히
    std::fill(outL, outL + frames, 0.f);
    std::fill(outR, outR + frames, 0.f);
    return;
  }
  if (rested_) {  // 쉬다가 다시: 쉬기 전 소리(메아리·울림)가 이제 와서 들리지 않게 처음부터
    rested_ = false;
    first_ = true;
    fill_ = 0;
    for (auto& b : outBuf_) std::fill(b.begin(), b.end(), 0.f);
    for (auto& c : conv_) c->clear();
    post_.restart();
  }
  for (int i = 0; i < frames; i++) {
    outL[i] = outBuf_[0][fill_];
    outR[i] = outBuf_[1][fill_];
    in_[fill_] = in[i];
    if (++fill_ == kBlock) {
      runBlock();
      fill_ = 0;
    }
  }
}

void RigCore::runBlock() {
  const bool hasA = nam_[0] != nullptr, hasB = nam_[1] != nullptr;
  const bool hasIr = !conv_.empty();
  // 목표값 (한쪽만 있으면 그쪽만)
  const float mixT = hasA && hasB ? mixT_.load() : (hasB ? 1.f : 0.f);
  const float namT = namOnT_.load() && (hasA || hasB) ? 1.f : 0.f;
  const float irT = irOnT_.load() && hasIr ? 1.f : 0.f;
  const float gT = inGainT_.load(), dT = dryT_.load(), wT = wetT_.load(), lT = levelT_.load();
  if (first_) {
    inGain_ = gT; mix_ = mixT; namK_ = namT; irK_ = irT; dry_ = dT; wet_ = wT; level_ = lT;
    first_ = false;
  }
  const float k = smooth_;
  float fx[kFxCount];
  for (int i = 0; i < kFxCount; i++) fx[i] = fxT_[i].load();

  // 1) 입력 게인 (게인은 샘플마다 부드럽게) → 게이트·컴프레서·오토와우
  for (int i = 0; i < kBlock; i++) {
    approach(inGain_, gT, k);
    x_[i] = in_[i] * inGain_;
  }
  pre_.process(x_.data(), kBlock, fx);

  // 2) NAM: 이번 블록에 소리가 조금이라도 필요한 모델만 계산
  const bool namActive = namK_ > 0 || namT > 0;
  const bool runA = namActive && hasA && (mix_ < 1 || mixT < 1);
  const bool runB = namActive && hasB && (mix_ > 0 || mixT > 0);
  if (runA) nam_[0]->processBlock(x_.data(), a_.data());
  if (runB) nam_[1]->processBlock(x_.data(), b_.data());
  if (namActive) {
    for (int i = 0; i < kBlock; i++) {
      approach(namK_, namT, k);
      approach(mix_, mixT, k);
      const float a = runA ? a_[i] : 0.f, b = runB ? b_[i] : 0.f;
      amp_[i] = (1 - namK_) * x_[i] + namK_ * ((1 - mix_) * a + mix_ * b);
    }
  } else {
    mix_ = mixT;
    std::copy(x_.begin(), x_.end(), amp_.begin());
  }

  // 3) IR
  const bool irActive = (irK_ > 0 || irT > 0) && hasIr;
  const size_t nc = conv_.size();
  if (irActive)
    for (size_t c = 0; c < nc; c++) conv_[c]->processBlock(amp_.data(), wetBuf_[c].data());
  const float* wetL = wetBuf_[0].data();
  const float* wetR = nc > 1 ? wetBuf_[1].data() : wetL;

  // 4) 섞기
  for (int i = 0; i < kBlock; i++) {
    approach(dry_, dT, k);
    approach(wet_, wT, k);
    float l = amp_[i], r = amp_[i];
    if (irActive) {
      approach(irK_, irT, k);
      const float x = dry_ * amp_[i];
      l = (1 - irK_) * amp_[i] + irK_ * (x + wet_ * wetL[i]);
      r = (1 - irK_) * amp_[i] + irK_ * (x + wet_ * wetR[i]);
    } else {
      irK_ = irT;
    }
    outBuf_[0][i] = l;
    outBuf_[1][i] = r;
  }

  // 5) 코러스·딜레이·리버브 → 음량 → 너무 크면 표시만
  post_.process(outBuf_[0].data(), outBuf_[1].data(), kBlock, fx);
  bool clip = false;
  for (int i = 0; i < kBlock; i++) {
    approach(level_, lT, k);
    const float l = outBuf_[0][i] *= level_, r = outBuf_[1][i] *= level_;
    if (std::fabs(l) >= kClipLevel || std::fabs(r) >= kClipLevel) clip = true;
  }
  if (clip) clip_.store(true);
}

}  // namespace ptone
