#include "AacWriter.hpp"

#include <fcntl.h>
#include <unistd.h>

#include <algorithm>
#include <chrono>
#include <cmath>

namespace ptone {

bool AacWriter::open(const std::string& path, int sampleRate, int channels, int bitRate) {
  rate_ = sampleRate;
  ch_ = channels > 1 ? 2 : 1;
  fd_ = ::open(path.c_str(), O_CREAT | O_TRUNC | O_RDWR | O_CLOEXEC, 0600);
  if (fd_ < 0) return false;
  muxer_ = AMediaMuxer_new(fd_, AMEDIAMUXER_OUTPUT_FORMAT_MPEG_4);
  codec_ = AMediaCodec_createEncoderByType("audio/mp4a-latm");
  AMediaFormat* fmt = AMediaFormat_new();
  AMediaFormat_setString(fmt, AMEDIAFORMAT_KEY_MIME, "audio/mp4a-latm");
  AMediaFormat_setInt32(fmt, AMEDIAFORMAT_KEY_SAMPLE_RATE, rate_);
  AMediaFormat_setInt32(fmt, AMEDIAFORMAT_KEY_CHANNEL_COUNT, ch_);
  AMediaFormat_setInt32(fmt, AMEDIAFORMAT_KEY_BIT_RATE, bitRate > 0 ? bitRate : ch_ > 1 ? 192000 : 128000);
  AMediaFormat_setInt32(fmt, AMEDIAFORMAT_KEY_AAC_PROFILE, 2);  // AAC-LC
  AMediaFormat_setInt32(fmt, AMEDIAFORMAT_KEY_MAX_INPUT_SIZE, 16384);
  const bool ok = muxer_ && codec_ &&
                  AMediaCodec_configure(codec_, fmt, nullptr, nullptr, AMEDIACODEC_CONFIGURE_FLAG_ENCODE) == AMEDIA_OK &&
                  AMediaCodec_start(codec_) == AMEDIA_OK;
  AMediaFormat_delete(fmt);
  if (!ok) {
    releaseAll();
    return false;
  }
  ring_.assign(kFrames * size_t(ch_), 0.f);
  thread_ = std::thread([this] { run(); });
  return true;
}

void AacWriter::push(const float* L, const float* R, int n) {
  const size_t wi = w_.load(std::memory_order_relaxed), ri = r_.load(std::memory_order_acquire);
  const size_t m = std::min<size_t>(size_t(n), kFrames - (wi - ri));
  if (m < size_t(n)) lost_.store(true);
  for (size_t i = 0; i < m; i++) {
    const size_t k = ((wi + i) & (kFrames - 1)) * size_t(ch_);
    ring_[k] = L[i];
    if (ch_ > 1) ring_[k + 1] = R[i];
  }
  w_.store(wi + m, std::memory_order_release);
}

bool AacWriter::pushAll(const float* L, const float* R, int n) {
  while (kFrames - (w_.load(std::memory_order_relaxed) - r_.load(std::memory_order_acquire)) < size_t(n)) {
    if (lost_.load()) return false;
    std::this_thread::sleep_for(std::chrono::milliseconds(2));
  }
  push(L, R, n);
  return !lost_.load();
}

/** 통에 있는 소리를 압축기에 넣음. end면 마지막 표시까지. 더 넣을 것이 없으면 false */
bool AacWriter::feed(bool end) {
  const size_t avail = w_.load(std::memory_order_acquire) - r_.load(std::memory_order_relaxed);
  if (avail == 0 && !end) return false;
  const ssize_t idx = AMediaCodec_dequeueInputBuffer(codec_, 5000);
  if (idx < 0) return true;
  size_t cap = 0;
  uint8_t* buf = AMediaCodec_getInputBuffer(codec_, size_t(idx), &cap);
  if (!buf) {
    lost_.store(true);
    return false;
  }
  auto* pcm = reinterpret_cast<int16_t*>(buf);
  const size_t m = std::min(avail, cap / (sizeof(int16_t) * size_t(ch_))), ri = r_.load(std::memory_order_relaxed);
  for (size_t i = 0; i < m; i++) {
    const size_t k = ((ri + i) & (kFrames - 1)) * size_t(ch_);
    for (int c = 0; c < ch_; c++)
      pcm[i * size_t(ch_) + size_t(c)] = int16_t(std::lrint(std::clamp(ring_[k + size_t(c)], -1.f, 1.f) * 32767.f));
  }
  r_.store(ri + m, std::memory_order_release);
  const bool last = end && m == avail;
  AMediaCodec_queueInputBuffer(codec_, size_t(idx), 0, m * sizeof(int16_t) * size_t(ch_), uint64_t(fed_ * 1000000 / rate_),
                               last ? AMEDIACODEC_BUFFER_FLAG_END_OF_STREAM : 0);
  fed_ += int64_t(m);
  return !last;
}

/** 압축된 소리를 파일에 씀. end면 마지막 조각까지 기다림. 못 쓰면 false */
bool AacWriter::drain(bool end) {
  const auto until = std::chrono::steady_clock::now() + std::chrono::seconds(3);
  for (;;) {
    AMediaCodecBufferInfo info;
    const ssize_t idx = AMediaCodec_dequeueOutputBuffer(codec_, &info, end ? 10000 : 0);
    if (idx == AMEDIACODEC_INFO_OUTPUT_FORMAT_CHANGED) {
      AMediaFormat* fmt = AMediaCodec_getOutputFormat(codec_);
      track_ = AMediaMuxer_addTrack(muxer_, fmt);
      AMediaFormat_delete(fmt);
      if (track_ < 0 || AMediaMuxer_start(muxer_) != AMEDIA_OK) {
        track_ = -1;
        return false;
      }
      continue;
    }
    if (idx == AMEDIACODEC_INFO_OUTPUT_BUFFERS_CHANGED) continue;
    if (idx == AMEDIACODEC_INFO_TRY_AGAIN_LATER) {
      if (!end) return true;
      if (std::chrono::steady_clock::now() > until) return false;
      continue;
    }
    if (idx < 0) return false;
    size_t size = 0;
    const uint8_t* buf = AMediaCodec_getOutputBuffer(codec_, size_t(idx), &size);
    bool ok = true;
    if (buf && info.size > 0 && !(info.flags & AMEDIACODEC_BUFFER_FLAG_CODEC_CONFIG) && track_ >= 0) {
      ok = AMediaMuxer_writeSampleData(muxer_, size_t(track_), buf, &info) == AMEDIA_OK;
      wrote_ = wrote_ || ok;
    }
    AMediaCodec_releaseOutputBuffer(codec_, size_t(idx), false);
    if (!ok) return false;
    if (info.flags & AMEDIACODEC_BUFFER_FLAG_END_OF_STREAM) return true;
  }
}

void AacWriter::run() {
  for (;;) {
    const bool closing = closing_.load();
    while (feed(false))
      if (!drain(false)) {
        lost_.store(true);
        return;
      }
    if (!drain(false)) {
      lost_.store(true);
      return;
    }
    if (closing) break;
    std::this_thread::sleep_for(std::chrono::milliseconds(10));
  }
  const auto until = std::chrono::steady_clock::now() + std::chrono::seconds(3);
  while (feed(true)) {
    if (!drain(false) || std::chrono::steady_clock::now() > until) {
      lost_.store(true);
      return;
    }
  }
  if (!drain(true)) lost_.store(true);
}

bool AacWriter::close() {
  if (!codec_) return false;
  closing_.store(true);
  if (thread_.joinable()) thread_.join();
  AMediaCodec_stop(codec_);
  // 중간에 못 쓰게 됐어도(저장 공간 부족) 그때까지 쓴 것은 살려 봄
  const bool ok = track_ >= 0 && AMediaMuxer_stop(muxer_) == AMEDIA_OK && wrote_;
  releaseAll();
  return ok;
}

void AacWriter::releaseAll() {
  if (codec_) AMediaCodec_delete(codec_);
  if (muxer_) AMediaMuxer_delete(muxer_);
  if (fd_ >= 0) ::close(fd_);
  codec_ = nullptr;
  muxer_ = nullptr;
  fd_ = -1;
}

}  // namespace ptone
