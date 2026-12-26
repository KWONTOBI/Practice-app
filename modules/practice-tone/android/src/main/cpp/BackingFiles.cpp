#include "BackingFiles.hpp"

#include <fcntl.h>
#include <media/NdkMediaExtractor.h>
#include <sys/stat.h>
#include <unistd.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <memory>
#include <thread>

namespace ptone {

namespace {

template <class T, class F>
std::unique_ptr<T, F> hold(T* p, F f) {
  return {p, f};
}

/** 폰이 아주 바쁘면 안드로이드가 풀개·압축기를 켜다 말 때가 있어(시간 초과) 새로 만들어 두 번 더 해 봄 */
template <class F>
bool again(F open) {
  for (int i = 0; i < 3; i++) {
    if (i > 0) std::this_thread::sleep_for(std::chrono::milliseconds(300 * i));
    if (open()) return true;
  }
  return false;
}

/** 압축을 푼 소리를 샘플레이트에 맞춰 PcmStore에 담음 */
class Sink {
 public:
  Sink(PcmStore& out, const std::string& tmp, int rate, double from, double to, AudioFiles::Decoded& info)
      : out_(out), tmp_(tmp), want_(rate), from_(from), to_(to), info_(info) {}

  /** 소리 모양을 알게 됨. 도중에 바뀌는 파일은 다루지 않음 */
  bool format(int rate, int channels, int encoding) {
    if (rate <= 0 || channels <= 0) return false;
    if (ready_) return rate == own_ && channels == in_ && encoding == enc_;
    own_ = rate;
    in_ = channels;
    enc_ = encoding;
    if (size() == 0) return false;
    ch_ = std::min(channels, 2);
    info_.ownRate = rate;
    info_.rate = want_ > 0 ? want_ : mixRate(rate);
    first_ = int64_t(std::floor(std::max(0.0, from_) * rate));
    last_ = to_ > 1e8 ? INT64_MAX : int64_t(std::ceil(to_ * rate));
    info_.start = double(first_) / rate;
    turn_ = std::make_unique<StreamResampler>(rate, info_.rate, ch_);
    ready_ = out_.open(tmp_, ch_);
    return ready_;
  }
  bool full() const { return ready_ && seen_ >= last_; }

  bool add(const uint8_t* p, size_t bytes) {
    if (!ready_) return false;
    const size_t frames = bytes / (size() * size_t(in_));
    x_.clear();
    for (size_t i = 0; i < frames; i++, seen_++) {
      if (seen_ < first_ || seen_ >= last_) continue;
      for (int c = 0; c < ch_; c++) x_.push_back(sample(p + (i * size_t(in_) + size_t(c)) * size()));
    }
    y_.clear();
    turn_->push(x_.data(), x_.size() / size_t(ch_), y_);
    return flush();
  }
  bool finish() {
    if (!ready_) return false;
    y_.clear();
    turn_->finish(y_);
    return flush() && out_.seal();
  }

 private:
  // MediaFormat의 pcm-encoding: 2 = 16비트, 4 = 소수, 21 = 24비트, 22 = 32비트
  size_t size() const { return enc_ == 2 ? 2 : enc_ == 4 || enc_ == 22 ? 4 : enc_ == 21 ? 3 : 0; }
  float sample(const uint8_t* p) const {
    if (enc_ == 2) {
      int16_t v;
      std::memcpy(&v, p, 2);
      return float(v) / 32768.f;
    }
    if (enc_ == 4) {
      float v;
      std::memcpy(&v, p, 4);
      return std::isfinite(v) ? v : 0.f;
    }
    int32_t v = 0;
    if (enc_ == 22) std::memcpy(&v, p, 4);
    else v = int32_t(uint32_t(p[0]) << 8 | uint32_t(p[1]) << 16 | uint32_t(p[2]) << 24);
    return float(v) / 2147483648.f;
  }
  bool flush() {
    pcm_.resize(y_.size());
    for (size_t i = 0; i < y_.size(); i++) pcm_[i] = int16_t(std::lrint(std::clamp(y_[i] * 32768.f, -32768.f, 32767.f)));
    return out_.add(pcm_.data(), pcm_.size() / size_t(ch_));
  }

  PcmStore& out_;
  const std::string tmp_;
  const int want_;
  const double from_, to_;
  AudioFiles::Decoded& info_;
  int own_ = 0, in_ = 0, enc_ = 0, ch_ = 1;
  int64_t first_ = 0, last_ = 0, seen_ = 0;
  bool ready_ = false;
  std::unique_ptr<StreamResampler> turn_;
  std::vector<float> x_, y_;
  std::vector<int16_t> pcm_;
};

}  // namespace

bool AndroidAudioFiles::decode(const std::string& path, const std::string& tmp, int rate, double from, double to, PcmStore& out, Decoded& info) {
  const int fd = ::open(path.c_str(), O_RDONLY | O_CLOEXEC);
  if (fd < 0) return false;
  auto ex = hold(AMediaExtractor_new(), AMediaExtractor_delete);
  struct stat st {};
  const bool opened = ::fstat(fd, &st) == 0 && ex && AMediaExtractor_setDataSourceFd(ex.get(), fd, 0, st.st_size) == AMEDIA_OK;
  ::close(fd);
  if (!opened) return false;

  auto codec = hold(static_cast<AMediaCodec*>(nullptr), AMediaCodec_delete);
  for (size_t i = 0; i < AMediaExtractor_getTrackCount(ex.get()) && !codec; i++) {
    auto fmt = hold(AMediaExtractor_getTrackFormat(ex.get(), i), AMediaFormat_delete);
    const char* mime = nullptr;
    if (!fmt || !AMediaFormat_getString(fmt.get(), AMEDIAFORMAT_KEY_MIME, &mime) || !mime || std::strncmp(mime, "audio/", 6) != 0) continue;
    // 앨범 그림이 든 노래도 소리 줄만 고름. fmt에 든 '앞뒤 빈 소리' 길이는 풀개가 알아서 잘라 줌
    if (AMediaExtractor_selectTrack(ex.get(), i) != AMEDIA_OK) return false;
    const bool started = again([&] {
      codec.reset(AMediaCodec_createDecoderByType(mime));
      return codec && AMediaCodec_configure(codec.get(), fmt.get(), nullptr, nullptr, 0) == AMEDIA_OK && AMediaCodec_start(codec.get()) == AMEDIA_OK;
    });
    if (!started) return false;
  }
  if (!codec) return false;

  Sink sink(out, tmp, rate, from, to, info);
  bool fed = false, ok = false;
  auto moved = std::chrono::steady_clock::now();
  for (;;) {
    if (!fed) {
      const ssize_t idx = AMediaCodec_dequeueInputBuffer(codec.get(), 2000);
      if (idx >= 0) {
        size_t cap = 0;
        uint8_t* buf = AMediaCodec_getInputBuffer(codec.get(), size_t(idx), &cap);
        const ssize_t n = buf ? AMediaExtractor_readSampleData(ex.get(), buf, cap) : -1;
        fed = n < 0;
        const int64_t t = fed ? 0 : AMediaExtractor_getSampleTime(ex.get());
        if (AMediaCodec_queueInputBuffer(codec.get(), size_t(idx), 0, fed ? 0 : size_t(n), uint64_t(std::max<int64_t>(0, t)),
                                         fed ? AMEDIACODEC_BUFFER_FLAG_END_OF_STREAM : 0) != AMEDIA_OK)
          break;
        if (!fed) AMediaExtractor_advance(ex.get());
        moved = std::chrono::steady_clock::now();
      }
    }
    AMediaCodecBufferInfo bi;
    const ssize_t idx = AMediaCodec_dequeueOutputBuffer(codec.get(), &bi, fed ? 5000 : 0);
    if (idx >= 0) {
      moved = std::chrono::steady_clock::now();
      size_t size = 0;
      const uint8_t* buf = AMediaCodec_getOutputBuffer(codec.get(), size_t(idx), &size);
      bool good = true;
      if (bi.size > 0) {
        auto fmt = hold(AMediaCodec_getOutputFormat(codec.get()), AMediaFormat_delete);
        int32_t r = 0, c = 0, e = 2;  // 알려 주지 않으면 16비트
        AMediaFormat_getInt32(fmt.get(), AMEDIAFORMAT_KEY_SAMPLE_RATE, &r);
        AMediaFormat_getInt32(fmt.get(), AMEDIAFORMAT_KEY_CHANNEL_COUNT, &c);
        AMediaFormat_getInt32(fmt.get(), "pcm-encoding", &e);
        good = buf && sink.format(r, c, e) && sink.add(buf + bi.offset, size_t(bi.size));
      }
      AMediaCodec_releaseOutputBuffer(codec.get(), size_t(idx), false);
      if (!good) break;
      if (sink.full() || (bi.flags & AMEDIACODEC_BUFFER_FLAG_END_OF_STREAM)) {
        ok = sink.finish();
        break;
      }
    } else if (idx != AMEDIACODEC_INFO_TRY_AGAIN_LATER && idx != AMEDIACODEC_INFO_OUTPUT_FORMAT_CHANGED && idx != AMEDIACODEC_INFO_OUTPUT_BUFFERS_CHANGED) {
      break;
    }
    if (std::chrono::steady_clock::now() - moved > std::chrono::seconds(10)) break;  // 풀개가 멈춤
  }
  AMediaCodec_stop(codec.get());
  return ok;
}

bool AndroidAudioFiles::create(const std::string& path, int rate, int bitRate) {
  return again([&] { return aac_.open(path, rate, 2, bitRate); });
}

/** 같은 압축기로 '딱' 소리를 압축했다 풀어서 얼마나 밀렸는지 잼 (폰마다 다름) */
double AndroidAudioFiles::leadIn(const std::string& tmp, int rate, int channels) {
  const double usual = 2048.0 / rate;
  const std::string path = tmp + ".m4a";
  const int n = rate / 2, at = rate / 4;
  std::vector<float> x(size_t(n), 0.f);
  for (int i = 0; i < 24; i++) x[size_t(at + i)] = i < 12 ? 0.8f : -0.8f;
  AacWriter w;
  if (!again([&] { return w.open(path, rate, channels); })) return usual;
  const bool wrote = w.pushAll(x.data(), x.data(), n);
  PcmStore back;
  Decoded info;
  const bool ok = w.close() && wrote && decode(path, tmp, rate, 0, 1e9, back, info);
  ::unlink(path.c_str());
  if (!ok) return usual;
  // 가운데(+에서 -로 넘어가는 곳)를 닮은 정도로 찾음
  double best = 0;
  int64_t where = -1;
  for (int64_t i = 0; i + 24 < int64_t(back.frames()); i++) {
    double s = 0;
    for (int k = 0; k < 24; k++) s += back.at(i + k, 0) * (k < 12 ? 1 : -1);
    if (s > best) best = s, where = i;
  }
  const double lag = double(where - at) / rate;
  return best > 4 && lag >= 0 && lag < 0.2 ? lag : usual;
}

}  // namespace ptone
