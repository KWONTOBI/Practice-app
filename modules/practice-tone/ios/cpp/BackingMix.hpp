// 🎧 녹음에 백킹트랙(노래) 섞기: 아이폰·안드로이드가 같이 쓰는 계산 (파일을 풀고 다시 압축하는 일은 각 폰의 부품이 함)
//  - 노래와 녹음은 압축을 풀어 임시 파일(PcmStore)에 두고 필요한 만큼만 읽음 → 긴 노래도 메모리를 안 씀
//  - 느리게·빠르게 튼 노래는 음 높이는 그대로 두고 길이만 바꿈 (WSOLA: 비슷한 모양끼리 겹쳐 잇기)
#pragma once

#include <cstddef>
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

namespace ptone {

/** 노래 조각: 녹음의 at초부터 len초 동안, 노래의 from초부터 rate배 빠르기로 */
struct BackingPart {
  double at, from, len, rate;
};
/** [at, from, len, rate]×n → 조각들. 이상한 숫자(없는 수, 0 이하 길이, 0.25~4배 밖)는 뺌 */
std::vector<BackingPart> readParts(const double* v, size_t n);

/** 노래에서 실제로 쓰는 곳 (초). 이 바깥은 풀어 둘 필요가 없음 */
struct Span {
  double from = 0, to = 0;
};
Span neededSpan(const std::vector<BackingPart>& parts);

/** 16비트 소리를 담는 임시 파일. 열자마자 이름을 지워서, 앱이 꺼져도 찌꺼기가 안 남음 */
class PcmStore {
 public:
  PcmStore() = default;
  ~PcmStore();
  PcmStore(const PcmStore&) = delete;
  PcmStore& operator=(const PcmStore&) = delete;
  /** channels: 1 또는 2 */
  bool open(const std::string& path, int channels);
  /** 채널이 번갈아 든 소리 frames개 */
  bool add(const int16_t* x, size_t frames);
  /** 다 넣었으면 읽을 수 있게 함 */
  bool seal();
  size_t frames() const { return frames_; }
  int channels() const { return ch_; }
  /** 바깥은 조용함. c는 0·1 (모노면 둘 다 같은 소리) */
  float at(int64_t i, int c) const {
    if (i < 0 || size_t(i) >= frames_) return 0.f;
    return float(map_[size_t(i) * size_t(ch_) + size_t(ch_ > 1 ? c : 0)]) * (1.f / 32768.f);
  }

 private:
  bool flush();
  int fd_ = -1, ch_ = 1;
  size_t frames_ = 0;
  std::vector<int16_t> buf_;
  const int16_t* map_ = nullptr;
};

/** 샘플레이트 바꾸기 (조금씩 넣어도 이어짐). 안드로이드에서 씀, 아이폰은 애플 부품이 함 */
class StreamResampler {
 public:
  StreamResampler(double inRate, double outRate, int channels);
  /** x: 채널이 번갈아 든 소리. 나온 소리를 out 뒤에 붙임 */
  void push(const float* x, size_t frames, std::vector<float>& out);
  void finish(std::vector<float>& out);

 private:
  void make(std::vector<float>& out, int64_t have);
  static constexpr int kPhases = 256;
  int ch_, half_;
  double step_, pos_ = 0;     // 다음에 만들 소리가 원래 소리의 몇 번째인지
  int64_t base_ = 0, in_ = 0;  // hist_의 맨 앞이 몇 번째인지, 지금까지 받은 개수
  std::vector<float> table_, hist_;
  bool same_;
};

/** 노래 조각들을 녹음의 시간에 맞춰 차례로 만들어 냄 */
class BackingReader {
 public:
  /** songStart: song의 맨 앞이 노래의 몇 초인지. offset: 조각의 시계 0초가 녹음 파일의 몇 초인지 */
  BackingReader(const PcmStore& song, double songStart, int rate, const std::vector<BackingPart>& parts, double offset);
  /** 다음 n개를 L·R에 씀 (노래가 없는 곳은 0) */
  void next(float* L, float* R, int n);

 private:
  struct Voice {
    int64_t start, len;  // 녹음의 몇 번째 소리부터 몇 개
    double from, rate;   // 노래의 몇 번째 소리부터
    bool plain;          // 빠르기가 그대로면 바로 복사
    int64_t hops = 0, seg = 0;
    std::vector<float> l, r;
  };
  void hop(Voice& v);
  int64_t match(int64_t natural, int64_t want) const;
  float mono(int64_t i) const { return song_.at(i, 0) + song_.at(i, 1); }

  const PcmStore& song_;
  int hop_, seek_, fade_;
  int64_t now_ = 0;
  std::vector<float> win_;
  std::vector<Voice> voices_;
};

/**
 * 녹음 + 노래들×gain → sink(L, R, n)로 차례로 내보냄. 더한 소리가 너무 크면 둘을 같은 비율로 줄여서 찢어지지 않게 함.
 * sink가 false를 돌려주면(저장 공간 부족 등) 그만두고 false.
 */
struct SongPcm {
  const PcmStore* pcm = nullptr;
  double start = 0;  // pcm의 맨 앞이 노래의 몇 초인지
  std::vector<BackingPart> parts;
};
bool mixBacking(const PcmStore& take, const std::vector<SongPcm>& songs, int rate, double offset, float gain,
                const std::function<bool(const float*, const float*, int)>& sink);

/** 폰마다 다른 부분: 소리 파일 풀기와 AAC(.m4a) 만들기 */
class AudioFiles {
 public:
  struct Decoded {
    int rate = 0;      // out에 담긴 소리의 샘플레이트
    int ownRate = 0;   // 파일의 원래 샘플레이트
    double start = 0;  // out의 맨 앞이 파일의 몇 초인지
  };
  virtual ~AudioFiles() = default;
  /** path를 풀어서 out에 담음 (임시 파일은 tmp 자리에). from~to초만 있으면 됨.
   *  rate 0이면 원래 샘플레이트 그대로 (단, mixRate로 고른 값) */
  virtual bool decode(const std::string& path, const std::string& tmp, int rate, double from, double to, PcmStore& out, Decoded& info) = 0;
  /** 스테레오 AAC 파일 만들기 → 차례로 쓰기 → 닫기 */
  virtual bool create(const std::string& path, int rate, int bitRate) = 0;
  virtual bool write(const float* L, const float* R, int n) = 0;
  virtual bool close() = 0;
  /** 이 폰의 녹음 파일을 풀면 맨 앞에 붙어 나오는 빈 소리(초). 압축하면서 생김 */
  virtual double leadIn(const std::string& /*tmp*/, int /*rate*/, int /*channels*/) { return 0; }
};

/** 섞은 파일의 샘플레이트: 블루투스 마이크처럼 낮은 녹음은 노래가 먹먹해지지 않게 48kHz로 올림 */
int mixRate(int own);

/**
 * 녹음 파일(take)에 노래들(녹음 도중에 다른 노래로 바꿨으면 여러 개)을 섞어서 같은 이름으로 바꿔치기함. 잘 되면 "", 아니면 까닭(영어).
 * 새 파일을 다 만든 뒤에 이름만 바꾸므로, 도중에 실패하거나 앱이 꺼져도 원래 녹음이 남음.
 * endSec > 0: 조각의 시계에서 녹음이 끝난 시각 (시작한 순간을 모르는 녹음기). 0이면 조각의 0초 = 녹음을 시작한 순간
 */
struct SongFile {
  std::string path;
  std::vector<BackingPart> parts;
};
std::string mixIntoTake(AudioFiles& files, const std::string& take, const std::vector<SongFile>& songs, float gain, double endSec,
                        const std::string& tmpDir);

/** 스테레오 AAC 크기: 되도록 160kbps, 길면 응원 올리기 한도(16MB)를 넘지 않게 128kbps */
int mixBitRate(double seconds);

}  // namespace ptone
