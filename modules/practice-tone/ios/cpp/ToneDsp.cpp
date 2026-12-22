// 🎛 톤 소리 계산 (설명은 ToneDsp.hpp)
#include "ToneDsp.hpp"

#include <algorithm>
#include <cmath>

namespace ptone {

namespace {
using cf = std::complex<float>;
constexpr double kPi = 3.14159265358979323846;

// std::complex 곱셈은 NaN 검사 때문에 느려서 직접 계산
inline cf mul(cf a, cf b) {
  return {a.real() * b.real() - a.imag() * b.imag(), a.real() * b.imag() + a.imag() * b.real()};
}

constexpr double kSilentDb = -100;  // tone.ts SILENT_DB
constexpr double kBandLow = 100, kBandHigh = 4000;
constexpr int kBandPoints = 24;
}  // namespace

// ---------- IR 준비 (tone.ts와 같은 규칙)
double bandGain(const std::vector<std::vector<float>>& channels, double sampleRate) {
  double best = 0;
  for (const auto& h : channels) {
    double sum = 0;
    for (int k = 0; k < kBandPoints; k++) {
      const double f = kBandLow * std::pow(kBandHigh / kBandLow, double(k) / (kBandPoints - 1));
      if (f >= sampleRate / 2) continue;
      const double w = 2 * kPi * f / sampleRate;
      const double cw = std::cos(w), sw = std::sin(w);
      double re = 0, im = 0, pr = 1, pi = 0;
      for (float v : h) {
        re += v * pr;
        im -= v * pi;
        const double nr = pr * cw - pi * sw;
        pi = pr * sw + pi * cw;
        pr = nr;
      }
      sum += re * re + im * im;
    }
    best = std::max(best, std::sqrt(sum / kBandPoints));
  }
  return best;
}

PreparedIr prepareIr(const std::vector<std::vector<float>>& channels, double sampleRate) {
  PreparedIr r;
  const size_t count = std::min<size_t>(channels.size(), kMaxChannels);
  size_t len = 0;
  for (size_t c = 0; c < count; c++) len = std::max(len, channels[c].size());
  if (count == 0 || len == 0 || !(sampleRate > 0)) { r.error = IrError::empty; return r; }
  if (double(len) > kMaxIrSeconds * sampleRate) { r.error = IrError::tooLong; return r; }

  double peak = 0;
  for (size_t c = 0; c < count; c++)
    for (float v : channels[c]) peak = std::max(peak, double(std::fabs(v)));
  if (!(peak > 1e-4)) { r.error = IrError::silent; return r; }

  const double silent = peak * std::pow(10.0, kSilentDb / 20);
  size_t start = len, end = 0;
  for (size_t c = 0; c < count; c++) {
    const auto& ch = channels[c];
    for (size_t i = 0; i < ch.size(); i++) if (std::fabs(ch[i]) > silent) { start = std::min(start, i); break; }
    for (size_t i = ch.size(); i-- > 0;) if (std::fabs(ch[i]) > silent) { end = std::max(end, i + 1); break; }
  }
  const size_t n = end > start ? end - start : 1;

  r.channels.assign(count, std::vector<float>(n, 0.f));
  for (size_t c = 0; c < count; c++)
    for (size_t i = 0; i < n; i++)
      if (start + i < channels[c].size()) r.channels[c][i] = channels[c][start + i];

  const double band = bandGain(r.channels, sampleRate);
  double scale;
  if (band > 1e-6) {
    scale = 1 / band;
  } else {
    double energy = 0;  // 그 대역에 소리가 거의 없는 특이한 IR: 전체 에너지로 맞춤
    for (const auto& o : r.channels) {
      double e = 0;
      for (float v : o) e += double(v) * v;
      energy = std::max(energy, e);
    }
    scale = 1 / std::sqrt(energy);
  }
  for (auto& o : r.channels) for (float& v : o) v = float(v * scale);
  r.ms = int(std::lround(double(n) / sampleRate * 1000));
  r.gain = scale;
  return r;
}

void mixGains(double mix, float& dry, float& wet) {
  const double m = std::min(1.0, std::max(0.0, mix));
  const double d = std::cos(m * kPi / 2);
  dry = std::fabs(d) < 1e-9 ? 0.f : float(d);
  wet = float(std::sin(m * kPi / 2));
}

// ---------- FFT
Fft::Fft(int n) : n_(n), rev_(n), tw_(n / 2) {
  int bits = 0;
  while ((1 << bits) < n) bits++;
  for (int i = 0; i < n; i++) {
    int r = 0;
    for (int b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
    rev_[i] = r;
  }
  for (int k = 0; k < n / 2; k++) tw_[k] = std::polar(1.f, float(-2 * kPi * k / n));
}

void Fft::run(cf* x, bool inv) const {
  for (int i = 0; i < n_; i++) if (i < rev_[i]) std::swap(x[i], x[rev_[i]]);
  for (int len = 2; len <= n_; len <<= 1) {
    const int half = len / 2, step = n_ / len;
    for (int i = 0; i < n_; i += len) {
      for (int j = 0; j < half; j++) {
        cf w = tw_[j * step];
        if (inv) w = std::conj(w);
        const cf u = x[i + j], v = mul(x[i + j + half], w);
        x[i + j] = u + v;
        x[i + j + half] = u - v;
      }
    }
  }
  if (inv) {
    const float s = 1.f / n_;
    for (int i = 0; i < n_; i++) x[i] *= s;
  }
}

// ---------- 한 크기로 나눈 컨볼루션 (overlap-save)
Partitioned::Partitioned(const float* h, size_t len, int block)
    : b_(block),
      parts_(int((len + block - 1) / block)),
      fft_(2 * block),
      spectra_(size_t(parts_) * (block + 1)),
      history_(size_t(parts_) * (block + 1)),
      last_(block, 0.f),
      work_(2 * block),
      acc_(block + 1) {
  for (int p = 0; p < parts_; p++) {
    std::fill(work_.begin(), work_.end(), cf{});
    for (int i = 0; i < b_ && size_t(p) * b_ + i < len; i++) work_[i] = h[size_t(p) * b_ + i];
    fft_.forward(work_.data());
    std::copy(work_.begin(), work_.begin() + b_ + 1, spectra_.begin() + size_t(p) * (b_ + 1));
  }
}

void Partitioned::clear() {
  std::fill(history_.begin(), history_.end(), cf{});
  std::fill(last_.begin(), last_.end(), 0.f);
  head_ = 0;
}

void Partitioned::process(const float* in, float* out) {
  const int bins = b_ + 1;
  for (int i = 0; i < b_; i++) {
    work_[i] = last_[i];
    work_[b_ + i] = in[i];
  }
  std::copy(in, in + b_, last_.begin());
  fft_.forward(work_.data());
  head_ = (head_ + 1) % parts_;
  std::copy(work_.begin(), work_.begin() + bins, history_.begin() + size_t(head_) * bins);

  std::fill(acc_.begin(), acc_.end(), cf{});
  for (int p = 0; p < parts_; p++) {
    const int slot = (head_ - p + parts_) % parts_;
    const cf* x = &history_[size_t(slot) * bins];
    const cf* h = &spectra_[size_t(p) * bins];
    for (int k = 0; k < bins; k++) acc_[k] += mul(x[k], h[k]);
  }
  // 실수 신호라 절반만 계산했음 → 나머지 절반은 켤레로 채우고 되돌림
  work_[0] = acc_[0];
  work_[b_] = acc_[b_];
  for (int k = 1; k < b_; k++) {
    work_[k] = acc_[k];
    work_[2 * b_ - k] = std::conj(acc_[k]);
  }
  fft_.inverse(work_.data());
  for (int i = 0; i < b_; i++) out[i] += work_[b_ + i].real();
}

// ---------- IR 한 채널 컨볼버 (앞 128 조각 + 뒤 2048 조각)
Convolver::Convolver(const std::vector<float>& ir) {
  const size_t headLen = std::min<size_t>(ir.size(), kLarge);
  head_ = std::make_unique<Partitioned>(ir.data(), std::max<size_t>(headLen, 1), kSmall);
  if (ir.size() > size_t(kLarge)) {
    tail_ = std::make_unique<Partitioned>(ir.data() + kLarge, ir.size() - kLarge, kLarge);
    tailIn_.assign(kLarge, 0.f);
    tailOut_.assign(kLarge, 0.f);
  }
}

void Convolver::clear() {
  head_->clear();
  if (tail_) {
    tail_->clear();
    std::fill(tailIn_.begin(), tailIn_.end(), 0.f);
    std::fill(tailOut_.begin(), tailOut_.end(), 0.f);
  }
  tailPos_ = 0;
}

void Convolver::processBlock(const float* in, float* out) {
  std::fill(out, out + kSmall, 0.f);
  head_->process(in, out);
  if (!tail_) return;
  // 뒷부분: 2048개 모일 때마다 계산해서 다음 2048개 동안 조금씩 더함 (IR 2048번째부터라 딱 맞음)
  std::copy(in, in + kSmall, tailIn_.begin() + tailPos_);
  for (int i = 0; i < kSmall; i++) out[i] += tailOut_[tailPos_ + i];
  tailPos_ += kSmall;
  if (tailPos_ == kLarge) {
    std::fill(tailOut_.begin(), tailOut_.end(), 0.f);
    tail_->process(tailIn_.data(), tailOut_.data());
    tailPos_ = 0;
  }
}

// ---------- 섞기 → 음량
ToneCore::ToneCore(const PreparedIr& ir, double sampleRate)
    : smooth_(float(1 - std::exp(-1 / (0.02 * sampleRate)))), in_(kBlock, 0.f) {
  for (const auto& ch : ir.channels) conv_.push_back(std::make_unique<Convolver>(ch));
  for (int c = 0; c < kMaxChannels; c++) {
    wetBuf_[c].assign(kBlock, 0.f);
    outBuf_[c].assign(kBlock, 0.f);
  }
}

void ToneCore::setMix(double mix) {
  float d, w;
  mixGains(mix, d, w);
  dryT_.store(d);
  wetT_.store(w);
}

void ToneCore::setLevelDb(double db) { levelT_.store(float(std::pow(10.0, db / 20))); }

void ToneCore::process(const float* in, float* outL, float* outR, int frames) {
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

void ToneCore::runBlock() {
  const size_t n = conv_.size();
  for (size_t c = 0; c < n; c++) conv_[c]->processBlock(in_.data(), wetBuf_[c].data());
  const float* wetL = wetBuf_[0].data();
  const float* wetR = n > 1 ? wetBuf_[1].data() : wetL;
  const float dT = dryT_.load(), wT = wetT_.load(), lT = levelT_.load();
  if (first_) {  // 처음엔 부드럽게 바꿀 필요 없이 바로 목표 값
    dry_ = dT; wet_ = wT; level_ = lT;
    first_ = false;
  }
  bool clip = false;
  for (int i = 0; i < kBlock; i++) {
    dry_ += (dT - dry_) * smooth_;  // 바로 바꾸면 '툭' 소리가 나서 살짝 부드럽게
    wet_ += (wT - wet_) * smooth_;
    level_ += (lT - level_) * smooth_;
    const float x = in_[i] * dry_;
    const float l = level_ * (x + wet_ * wetL[i]);
    const float r = level_ * (x + wet_ * wetR[i]);
    outBuf_[0][i] = l;
    outBuf_[1][i] = r;
    if (std::fabs(l) >= kClipLevel || std::fabs(r) >= kClipLevel) clip = true;
  }
  if (clip) clip_.store(true);
}

}  // namespace ptone
