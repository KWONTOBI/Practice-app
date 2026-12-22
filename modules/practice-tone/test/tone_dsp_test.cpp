// ToneDsp 테스트 (컴퓨터에서 실행): modules/practice-tone/test/run.sh
// 1) 컨볼버 결과 = 직접 계산한 컨볼루션 (IR 길이·한 번에 넣는 개수를 여러 가지로)
// 2) 섞는 양·음량, 너무 큰 소리 표시
// 3) prepareIr 결과를 한 줄로 출력 → run.sh가 TypeScript(tone.ts) 결과와 비교
// 4) 10초 스테레오 IR 계산 속도
#include "../ios/cpp/RigDsp.hpp"

#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <random>

using namespace ptone;

// 예전 IR만 있던 계산(ToneCore)과 같은 모양으로 RigCore를 씀 (NAM 없음, IR 켬) → 예전 테스트가 그대로 통과해야 함
struct ToneCore : RigCore {
  ToneCore(const PreparedIr& ir, double rate) : RigCore(rate) { setIr(&ir); }
  void setMix(double m) { setIrMix(m); }
};

static int failures = 0;
#define CHECK(cond, ...)                         \
  do {                                           \
    if (!(cond)) {                               \
      failures++;                                \
      std::printf("FAIL %s:%d ", __FILE__, __LINE__); \
      std::printf(__VA_ARGS__);                  \
      std::printf("\n");                         \
    }                                            \
  } while (0)

static std::vector<float> noise(size_t n, unsigned seed, float amp = 1) {
  std::mt19937 rng(seed);
  std::uniform_real_distribution<float> d(-amp, amp);
  std::vector<float> v(n);
  for (auto& x : v) x = d(rng);
  return v;
}

// IR을 그대로(숫자 곱하기 없이) 쓰는 준비 결과
static PreparedIr raw(std::vector<std::vector<float>> chs) {
  PreparedIr r;
  r.channels = std::move(chs);
  return r;
}

static void testConvolution() {
  const size_t lens[] = {1, 100, 128, 2048, 2049, 5000, 30000};
  const int chunks[] = {1, 37, 128, 256, 1000};
  for (size_t len : lens) {
    for (int chunk : chunks) {
      // 소리가 점점 작아지는 IR (실제 IR처럼)
      auto ir = noise(len, unsigned(len));
      for (size_t i = 0; i < len; i++) ir[i] *= std::exp(-3.0f * float(i) / float(len));
      const int total = 12000;
      const auto x = noise(total, 7, 0.3f);
      ToneCore core(raw({ir}), 48000);
      core.setMix(1);
      core.setLevelDb(0);
      std::vector<float> L(total), R(total);
      for (int pos = 0; pos < total; pos += chunk) {
        const int n = std::min(chunk, total - pos);
        core.process(&x[pos], &L[pos], &R[pos], n);
      }
      // 128개 늦게 나옴 → L[n + 128] = Σ h[m] x[n - m]
      double maxErr = 0, maxRef = 0;
      for (int n = 0; n + ToneCore::kBlock < total; n++) {
        double ref = 0;
        for (size_t m = 0; m < len && m <= size_t(n); m++) ref += double(ir[m]) * x[n - m];
        maxErr = std::max(maxErr, std::fabs(ref - L[n + ToneCore::kBlock]));
        maxRef = std::max(maxRef, std::fabs(ref));
        CHECK(L[n + ToneCore::kBlock] == R[n + ToneCore::kBlock], "mono IR: L==R");
        if (L[n + ToneCore::kBlock] != R[n + ToneCore::kBlock]) break;
      }
      for (int n = 0; n < ToneCore::kBlock; n++) CHECK(L[n] == 0, "first 128 are silent");
      CHECK(maxErr < 1e-4 * std::max(1.0, maxRef), "len=%zu chunk=%d maxErr=%g ref=%g", len, chunk, maxErr, maxRef);
    }
  }
  std::printf("ok  컨볼루션 = 직접 계산 (IR 7가지 × 넣는 개수 5가지)\n");
}

static void testStereoAndMix() {
  const auto irL = noise(300, 1), irR = noise(3000, 2);
  const int total = 8192;
  const auto x = noise(total, 3, 0.2f);
  ToneCore core(raw({irL, irR}), 48000);
  core.setMix(1);
  core.setLevelDb(0);
  std::vector<float> L(total), R(total);
  core.process(x.data(), L.data(), R.data(), total);
  double errL = 0, errR = 0;
  for (int n = 0; n + 128 < total; n++) {
    double rl = 0, rr = 0;
    for (size_t m = 0; m < irL.size() && m <= size_t(n); m++) rl += double(irL[m]) * x[n - m];
    for (size_t m = 0; m < irR.size() && m <= size_t(n); m++) rr += double(irR[m]) * x[n - m];
    errL = std::max(errL, std::fabs(rl - L[n + 128]));
    errR = std::max(errR, std::fabs(rr - R[n + 128]));
  }
  CHECK(errL < 1e-3 && errR < 1e-3, "stereo errL=%g errR=%g", errL, errR);

  // 섞는 양 0(원래 소리만) + 음량 +6dB → 입력 × 2배, 128개 늦게
  ToneCore dry(raw({irL}), 48000);
  dry.setMix(0);
  dry.setLevelDb(6);
  dry.process(x.data(), L.data(), R.data(), total);
  const float g = std::pow(10.f, 6.f / 20);
  double err = 0;
  for (int n = 0; n + 128 < total; n++) err = std::max(err, double(std::fabs(L[n + 128] - g * x[n])));
  CHECK(err < 1e-5, "dry gain err=%g", err);
  CHECK(!dry.takeClip(), "0.2 × 2 = 0.4 is not too loud");

  // 너무 큰 소리: 표시만 하고 소리는 그대로 (깎지 않음)
  const std::vector<float> loud(1024, 0.8f);
  ToneCore hot(raw({{1.f}}), 48000);
  hot.setMix(0);
  hot.setLevelDb(6);
  hot.process(loud.data(), L.data(), R.data(), 1024);
  CHECK(hot.takeClip(), "0.8 × 2 = 1.6 should be marked as clipping");
  CHECK(!hot.takeClip(), "asking again clears the mark");
  CHECK(std::fabs(L[500] - 0.8f * g) < 1e-5, "not limited: %g", L[500]);
  std::printf("ok  스테레오 IR, 섞는 양·음량, 너무 큰 소리 표시(소리는 안 깎음)\n");
}

static void testPrepareErrors() {
  CHECK(prepareIr({}, 48000).error == IrError::empty, "empty");
  CHECK(prepareIr({std::vector<float>(480001, 0.1f)}, 48000).error == IrError::tooLong, "tooLong");
  CHECK(prepareIr({std::vector<float>(100, 0.f)}, 48000).error == IrError::silent, "silent");
  std::printf("ok  IR 오류 (빈 파일·너무 김·소리 없음)\n");
}

// run.sh가 TypeScript 결과와 비교할 줄 (같은 공식으로 만든 IR)
static void printPrepared() {
  for (int kind = 0; kind < 3; kind++) {
    const double rate = kind == 2 ? 44100 : 48000;
    const int n = kind == 0 ? 480 : kind == 1 ? 9000 : 2000;
    std::vector<std::vector<float>> chs(kind == 1 ? 2 : 1, std::vector<float>(n + 200, 0.f));
    for (size_t c = 0; c < chs.size(); c++)
      for (int i = 0; i < n; i++)
        chs[c][100 + i] = float(std::sin(0.05 * (i + 1) * (c + 1)) * std::exp(-4.0 * i / n) * (kind == 2 ? 3 : 0.5));
    const auto r = prepareIr(chs, rate);
    double first = r.channels[0][0], sum = 0;
    for (float v : r.channels[0]) sum += v;
    std::printf("PREP %d %zu %d %.6g %.6g %.6g\n", kind, r.channels[0].size(), r.ms, r.gain, first, sum);
  }
}

static void benchmark() {
  const double rate = 48000;
  auto irL = noise(size_t(10 * rate), 11), irR = noise(size_t(10 * rate), 12);
  ToneCore core(raw({irL, irR}), rate);
  core.setMix(0.5);
  const int frames = 256, seconds = 10;
  const auto x = noise(frames, 5, 0.1f);
  std::vector<float> L(frames), R(frames);
  double worst = 0;
  const auto t0 = std::chrono::steady_clock::now();
  for (int i = 0; i < int(seconds * rate / frames); i++) {
    const auto a = std::chrono::steady_clock::now();
    core.process(x.data(), L.data(), R.data(), frames);
    worst = std::max(worst, std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - a).count());
  }
  const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
  std::printf("info 10초 스테레오 IR: 소리 1초당 %.1fms 계산 (CPU %.1f%%), 256개 한 번에 가장 오래 %.2fms (허용 %.2fms)\n",
              ms / seconds, ms / seconds / 10, worst, frames / rate * 1000);
}

int main() {
  testConvolution();
  testStereoAndMix();
  testPrepareErrors();
  printPrepared();
  benchmark();
  if (failures) {
    std::printf("%d개 실패\n", failures);
    return 1;
  }
  std::printf("모두 통과\n");
  return 0;
}
