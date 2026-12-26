#include "BackingMix.hpp"

#include <fcntl.h>
#include <sys/mman.h>
#include <unistd.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <memory>

namespace ptone {

namespace {
constexpr double kPi = 3.14159265358979323846;
constexpr float kCeil = 0.98f;  // 다시 압축하면 조금 넘칠 수 있어서 남겨 두는 자리
}  // namespace

std::vector<BackingPart> readParts(const double* v, size_t n) {
  std::vector<BackingPart> out;
  for (size_t i = 0; i + 4 <= n; i += 4) {
    const BackingPart p{v[i], v[i + 1], v[i + 2], v[i + 3]};
    if (!std::isfinite(p.at) || !std::isfinite(p.from) || !std::isfinite(p.len) || !std::isfinite(p.rate)) continue;
    if (std::abs(p.at) > 1e6 || p.from < 0 || p.from > 1e6 || p.len <= 0 || p.len > 1e6 || p.rate < 0.25 || p.rate > 4) continue;
    out.push_back(p);
  }
  return out;
}

Span neededSpan(const std::vector<BackingPart>& parts) {
  if (parts.empty()) return {};
  Span s{parts[0].from, 0};
  for (const auto& p : parts) {
    s.from = std::min(s.from, p.from);
    s.to = std::max(s.to, p.from + p.len * p.rate);
  }
  s.from = std::max(0.0, s.from - 0.2);  // 겹쳐 이을 때 조금 앞뒤를 봄
  s.to += 0.2;
  return s;
}

int mixBitRate(double seconds) { return seconds < 13 * 60 ? 160000 : 128000; }

// ---------- PcmStore

PcmStore::~PcmStore() {
  if (map_) ::munmap(const_cast<int16_t*>(map_), frames_ * size_t(ch_) * sizeof(int16_t));
  if (fd_ >= 0) ::close(fd_);
}

bool PcmStore::open(const std::string& path, int channels) {
  if (fd_ >= 0) return false;
  ch_ = channels > 1 ? 2 : 1;
  fd_ = ::open(path.c_str(), O_CREAT | O_TRUNC | O_RDWR | O_CLOEXEC, 0600);
  if (fd_ < 0) return false;
  ::unlink(path.c_str());
  buf_.reserve(1 << 16);
  return true;
}

bool PcmStore::flush() {
  const char* p = reinterpret_cast<const char*>(buf_.data());
  size_t left = buf_.size() * sizeof(int16_t);
  while (left > 0) {
    const ssize_t w = ::write(fd_, p, left);
    if (w <= 0) return false;
    p += w;
    left -= size_t(w);
  }
  buf_.clear();
  return true;
}

bool PcmStore::add(const int16_t* x, size_t frames) {
  if (fd_ < 0 || map_) return false;
  buf_.insert(buf_.end(), x, x + frames * size_t(ch_));
  frames_ += frames;
  return buf_.size() < (1 << 15) || flush();
}

bool PcmStore::seal() {
  if (fd_ < 0 || map_ || !flush()) return false;
  buf_.shrink_to_fit();
  if (frames_ == 0) return true;
  void* m = ::mmap(nullptr, frames_ * size_t(ch_) * sizeof(int16_t), PROT_READ, MAP_PRIVATE, fd_, 0);
  if (m == MAP_FAILED) {
    frames_ = 0;
    return false;
  }
  map_ = static_cast<const int16_t*>(m);
  return true;
}

// ---------- 샘플레이트 바꾸기 (창을 씌운 sinc)

StreamResampler::StreamResampler(double inRate, double outRate, int channels)
    : ch_(channels > 1 ? 2 : 1), step_(inRate / outRate), same_(inRate == outRate) {
  const double cut = std::min(1.0, outRate / inRate) * 0.95;  // 새 샘플레이트가 못 담는 높은 소리는 미리 뺌
  half_ = int(std::ceil(24 / cut));
  if (same_) return;
  // 한 칸을 256으로 나눈 위치마다 미리 계산해 두고 사이는 이어 줌
  table_.resize(size_t(kPhases + 1) * size_t(2 * half_));
  for (int p = 0; p <= kPhases; p++) {
    double sum = 0;
    float* t = &table_[size_t(p) * size_t(2 * half_)];
    for (int k = 0; k < 2 * half_; k++) {
      const double d = double(k - half_ + 1) - double(p) / kPhases, x = d * cut * kPi;
      const double u = d / half_;
      const double w = std::abs(u) >= 1 ? 0 : 0.42 + 0.5 * std::cos(kPi * u) + 0.08 * std::cos(2 * kPi * u);
      const double v = (std::abs(x) < 1e-9 ? 1.0 : std::sin(x) / x) * w;
      t[k] = float(v);
      sum += v;
    }
    for (int k = 0; k < 2 * half_; k++) t[k] = float(t[k] / sum);
  }
  hist_.assign(size_t(half_) * size_t(ch_), 0.f);  // 시작하기 전은 조용함
  base_ = -half_;
}

void StreamResampler::make(std::vector<float>& out, int64_t have) {
  const int taps = 2 * half_;
  while (int64_t(std::floor(pos_)) + half_ < have) {
    const int64_t i = int64_t(std::floor(pos_));
    const double f = (pos_ - double(i)) * kPhases;
    const int p = std::min(kPhases - 1, int(f));
    const float mix = float(f - p);
    const float *a = &table_[size_t(p) * size_t(taps)], *b = a + taps;
    const float* x = &hist_[size_t(i - half_ + 1 - base_) * size_t(ch_)];
    for (int c = 0; c < ch_; c++) {
      float s = 0;
      for (int k = 0; k < taps; k++) s += x[k * ch_ + c] * (a[k] + (b[k] - a[k]) * mix);
      out.push_back(s);
    }
    pos_ += step_;
  }
  // 이제 안 볼 앞쪽은 버림
  const int64_t keep = int64_t(std::floor(pos_)) - half_ + 1;
  const int64_t drop = std::min<int64_t>(keep - base_, int64_t(hist_.size()) / ch_);
  if (drop > 4096) {
    hist_.erase(hist_.begin(), hist_.begin() + drop * ch_);
    base_ += drop;
  }
}

void StreamResampler::push(const float* x, size_t frames, std::vector<float>& out) {
  if (same_) {
    out.insert(out.end(), x, x + frames * size_t(ch_));
    return;
  }
  hist_.insert(hist_.end(), x, x + frames * size_t(ch_));
  in_ += int64_t(frames);
  make(out, in_);
}

void StreamResampler::finish(std::vector<float>& out) {
  if (same_ || in_ == 0) return;
  hist_.insert(hist_.end(), size_t(half_ + 1) * size_t(ch_), 0.f);
  const size_t want = out.size() + size_t(std::max(0.0, std::ceil((double(in_) - pos_) / step_))) * size_t(ch_);
  make(out, in_ + half_ + 1);
  if (out.size() > want) out.resize(want);
}

// ---------- 노래 조각 읽기

BackingReader::BackingReader(const PcmStore& song, double songStart, int rate, const std::vector<BackingPart>& parts, double offset)
    : song_(song), hop_(rate / 40), seek_(rate * 12 / 1000), fade_(rate / 200) {
  win_.resize(size_t(hop_));
  for (int i = 0; i < hop_; i++) win_[size_t(i)] = float(0.5 - 0.5 * std::cos(kPi * (i + 0.5) / hop_));
  for (const auto& p : parts) {
    Voice v{};
    v.start = std::llround((p.at + offset) * rate);
    v.len = std::llround(p.len * rate);
    v.from = (p.from - songStart) * rate;
    v.rate = p.rate;
    v.plain = std::abs(p.rate - 1) < 5e-4;
    if (v.start < 0) {  // 녹음보다 먼저 시작한 앞부분은 건너뜀
      v.len += v.start;
      v.from -= double(v.start) * v.rate;
      v.start = 0;
    }
    if (v.len <= 0) continue;
    v.l.resize(size_t(hop_));
    v.r.resize(size_t(hop_));
    voices_.push_back(std::move(v));
  }
}

/** want 근처(±12ms)에서, 앞 토막이 자연스럽게 이어질 모양(natural)과 가장 닮은 자리 */
int64_t BackingReader::match(int64_t natural, int64_t want) const {
  auto score = [&](int64_t at, int step) {
    double xy = 0, yy = 1e-9;
    for (int i = 0; i < hop_; i += step) {
      const double a = mono(natural + i), b = mono(at + i);
      xy += a * b;
      yy += b * b;
    }
    const double d = double(at - want) / seek_;
    return xy / std::sqrt(yy) * (1 - 0.05 * d * d);  // 비슷하면 가운데를 고름 (시간이 덜 흔들림)
  };
  constexpr int kCoarse = 6;
  int64_t best = want;
  double top = score(want, kCoarse);
  for (int64_t at = want - seek_; at <= want + seek_; at += kCoarse / 2) {
    const double s = score(at, kCoarse);
    if (s > top) top = s, best = at;
  }
  const int64_t mid = best;
  top = -1e30;
  for (int64_t at = mid - kCoarse / 2; at <= mid + kCoarse / 2; at++) {
    const double s = score(at, 1);
    if (s > top) top = s, best = at;
  }
  return best;
}

/** 늘이거나 줄인 소리 한 토막(25ms)을 만듦 */
void BackingReader::hop(Voice& v) {
  // 토막은 가운데(가장 크게 들리는 곳)가 제 시간에 오게 놓음. 처음에 맞추면 느리게 튼 노래가 조금씩 밀려 들림
  const int64_t want = std::llround(v.from + double(v.hops + 1) * hop_ * v.rate) - hop_;
  const int64_t natural = v.hops == 0 ? std::llround(v.from) : v.seg + hop_;
  const int64_t seg = match(natural, want);
  for (int i = 0; i < hop_; i++) {
    const float up = win_[size_t(i)], down = 1 - up;
    v.l[size_t(i)] = song_.at(natural + i, 0) * down + song_.at(seg + i, 0) * up;
    v.r[size_t(i)] = song_.at(natural + i, 1) * down + song_.at(seg + i, 1) * up;
  }
  v.seg = seg;
  v.hops++;
}

void BackingReader::next(float* L, float* R, int n) {
  std::fill(L, L + n, 0.f);
  std::fill(R, R + n, 0.f);
  for (auto& v : voices_) {
    const int64_t a = std::max(now_, v.start), b = std::min(now_ + n, v.start + v.len);
    for (int64_t t = a; t < b; t++) {
      const int64_t k = t - v.start;
      // 조각의 앞뒤 5ms는 살짝 줄여서 '틱' 소리가 안 나게
      const float g = std::min(1.f, float(std::min(k + 1, v.len - k)) / float(fade_));
      float l, r;
      if (v.plain) {
        const int64_t i = std::llround(v.from) + k;
        l = song_.at(i, 0);
        r = song_.at(i, 1);
      } else {
        while (v.hops * hop_ <= k) hop(v);
        const size_t i = size_t(k % hop_);
        l = v.l[i];
        r = v.r[i];
      }
      L[t - now_] += l * g;
      R[t - now_] += r * g;
    }
  }
  now_ += n;
}

// ---------- 섞기

bool mixBacking(const PcmStore& take, const std::vector<SongPcm>& songs, int rate, double offset, float gain,
                const std::function<bool(const float*, const float*, int)>& sink) {
  constexpr int kBlock = 1024;
  std::vector<float> L(kBlock), R(kBlock), a(kBlock), b(kBlock);
  const int64_t total = int64_t(take.frames());
  float peak = 0;
  // 첫 번째는 얼마나 큰지 재기만 하고, 두 번째에 내보냄
  for (int pass = 0; pass < 2; pass++) {
    const float scale = peak > kCeil ? kCeil / peak : 1.f;
    std::vector<std::unique_ptr<BackingReader>> readers;
    for (const auto& s : songs) readers.push_back(std::make_unique<BackingReader>(*s.pcm, s.start, rate, s.parts, offset));
    for (int64_t i = 0; i < total; i += kBlock) {
      const int n = int(std::min<int64_t>(kBlock, total - i));
      std::fill(L.begin(), L.end(), 0.f);
      std::fill(R.begin(), R.end(), 0.f);
      for (auto& reader : readers) {
        reader->next(a.data(), b.data(), n);
        for (size_t k = 0; k < size_t(n); k++) L[k] += a[k], R[k] += b[k];
      }
      for (int k = 0; k < n; k++) {
        const float l = take.at(i + k, 0) + L[size_t(k)] * gain, r = take.at(i + k, 1) + R[size_t(k)] * gain;
        if (pass == 0) peak = std::max({peak, std::abs(l), std::abs(r)});
        L[size_t(k)] = l * scale;
        R[size_t(k)] = r * scale;
      }
      if (pass == 1 && !sink(L.data(), R.data(), n)) return false;
    }
  }
  return total > 0;
}

int mixRate(int own) { return own < 32000 || own > 48000 ? 48000 : own; }

std::string mixIntoTake(AudioFiles& files, const std::string& take, const std::vector<SongFile>& songs, float gain, double endSec,
                        const std::string& tmpDir) {
  if (!(gain >= 0 && gain <= 4) || !std::isfinite(endSec)) return "bad numbers";
  const std::string tmp = tmpDir + "/ptmix.pcm", out = tmpDir + "/ptmix.m4a";
  PcmStore t;
  AudioFiles::Decoded ti;
  if (!files.decode(take, tmp, 0, 0, 1e9, t, ti) || t.frames() == 0) return "cannot read take";
  std::vector<std::unique_ptr<PcmStore>> stores;
  std::vector<SongPcm> pcm;
  for (const auto& s : songs) {
    if (s.parts.empty()) continue;
    const Span need = neededSpan(s.parts);
    AudioFiles::Decoded si;
    stores.push_back(std::make_unique<PcmStore>());
    if (!files.decode(s.path, tmp, ti.rate, need.from, need.to, *stores.back(), si) || si.rate != ti.rate) return "cannot read song";
    pcm.push_back({stores.back().get(), si.start, s.parts});
  }
  if (pcm.empty()) return "no parts";
  const double dur = double(t.frames()) / ti.rate;
  const double offset = endSec > 0 ? dur - endSec : files.leadIn(tmp, ti.ownRate, t.channels());
  std::string why;
  if (!files.create(out, ti.rate, mixBitRate(dur))) why = "cannot create file";
  else {
    const bool wrote = mixBacking(t, pcm, ti.rate, offset, gain,
                                  [&](const float* L, const float* R, int n) { return files.write(L, R, n); });
    if (!files.close() || !wrote) why = "cannot write file";
  }
  if (why.empty()) {
    const int fd = ::open(out.c_str(), O_RDONLY | O_CLOEXEC);  // 이름을 바꾸기 전에 저장 장치까지 확실히 씀
    if (fd < 0 || ::fsync(fd) != 0) why = "cannot save file";
    if (fd >= 0) ::close(fd);
  }
  if (why.empty() && std::rename(out.c_str(), take.c_str()) != 0) why = "cannot replace take";
  if (!why.empty()) ::unlink(out.c_str());
  return why;
}

}  // namespace ptone
