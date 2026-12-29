// RigDsp 테스트 (컴퓨터에서 실행): modules/practice-tone/test/run.sh
// 1) NamStage(Full) 결과 = NAM 원본 코드로 직접 계산한 결과 × 크기 맞춤 숫자 (예시 모델 전부)
// 2) Lite: 작은 모델이 든 파일은 작은 모델, 아니면 반 속도. 반 속도 필터가 낮은 소리는 살리고 높은 소리는 막는지
// 3) RigCore: A만·B만·반반 섞기, NAM 끄기, 입력 게인·음량, 입력 미터
// 4) 잘못된 파일은 이유와 함께 실패
//    + 듣는 사람이 없을 때 쉬기 (rest)
// 5) 빠르게 바꿔 끼운 tanh가 NAM 원본과 같은 소리인지
// 6) 계산 속도 (Full·Lite)
#include "../ios/cpp/RigDsp.hpp"

#include <chrono>
#include <cmath>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <random>

#include "NAM/activations.h"
#include "NAM/dsp.h"
#include "NAM/get_dsp.h"
#include "NAM/slimmable.h"

using namespace ptone;

static int failures = 0;
#define CHECK(cond, ...)                                \
  do {                                                  \
    if (!(cond)) {                                      \
      failures++;                                       \
      std::printf("FAIL %s:%d ", __FILE__, __LINE__);   \
      std::printf(__VA_ARGS__);                         \
      std::printf("\n");                                \
    }                                                   \
  } while (0)

static std::string modelsDir;
static const double kRate = 48000;

static std::vector<float> guitar(size_t n, unsigned seed) {
  // 기타 비슷한 입력: 낮은 음 + 배음 + 약간의 잡음, 크기 -12dB 정도
  std::mt19937 rng(seed);
  std::uniform_real_distribution<float> d(-1, 1);
  std::vector<float> v(n);
  for (size_t i = 0; i < n; i++) {
    const double t = double(i) / kRate;
    v[i] = float(0.2 * std::sin(2 * M_PI * 110 * t) + 0.08 * std::sin(2 * M_PI * 220 * t + 1) +
                 0.04 * std::sin(2 * M_PI * 330 * t + 2) + 0.01 * d(rng));
  }
  return v;
}

static std::vector<float> runStage(NamStage& s, const std::vector<float>& x) {
  std::vector<float> y(x.size());
  for (size_t p = 0; p + NamStage::kBlock <= x.size(); p += NamStage::kBlock) s.processBlock(&x[p], &y[p]);
  return y;
}

static std::vector<float> runDirect(const std::string& path, const std::vector<float>& x, double slimSize, float& norm) {
  nam::DspLoadOptions o;
  o.prewarm = false;
  auto dsp = nam::get_dsp(std::filesystem::path(path), o);
  if (auto* s = dynamic_cast<nam::SlimmableModel*>(dsp.get())) s->SetSlimmableSize(slimSize);
  dsp->ResetAndPrewarm(kRate, NamStage::kBlock);
  norm = dsp->HasLoudness() ? float(std::pow(10.0, (kNamTargetDb - dsp->GetLoudness()) / 20)) : 1.f;
  std::vector<float> y(x.size()), tmp(NamStage::kBlock * 2), in(NamStage::kBlock);
  for (size_t p = 0; p + NamStage::kBlock <= x.size(); p += NamStage::kBlock) {
    std::copy(&x[p], &x[p] + NamStage::kBlock, in.begin());
    float* ins[1] = {in.data()};
    float* outs[2] = {tmp.data(), tmp.data() + NamStage::kBlock};
    dsp->process(ins, outs, NamStage::kBlock);
    std::copy(tmp.begin(), tmp.begin() + NamStage::kBlock, &y[p]);
  }
  return y;
}

static double rms(const std::vector<float>& v, size_t from = 0) {
  double s = 0;
  for (size_t i = from; i < v.size(); i++) s += double(v[i]) * v[i];
  return std::sqrt(s / double(v.size() - from));
}

static std::vector<std::string> models() {
  std::vector<std::string> out;
  for (auto& e : std::filesystem::directory_iterator(modelsDir))
    if (e.path().extension() == ".nam") out.push_back(e.path().string());
  std::sort(out.begin(), out.end());
  return out;
}

/// 예시 모델이 모두 열리는지 (2채널 입력 모델만 빼고). 아이폰처럼 정적 라이브러리로 연결해도 모델 종류 등록이 남아 있어야 함
static void testAllLoad() {
  int loaded = 0;
  for (const auto& path : models()) {
    std::string err;
    auto st = NamStage::load(path, false, kRate, err);
    const auto name = std::filesystem::path(path).filename().string();
    CHECK(st || err == "channels", "%s 못 엶: %s", name.c_str(), err.c_str());
    if (st) loaded++;
  }
  CHECK(loaded >= 8, "열린 모델 수 %d", loaded);
  std::printf("ok  예시 모델 %d개 열림 (SlimmableContainer·LSTM 포함, 정적 라이브러리 연결)\n", loaded);
}

static void testFullMatchesDirect() {
  const auto x = guitar(48000, 1);
  for (const auto& path : models()) {
    std::string err;
    auto st = NamStage::load(path, false, kRate, err);
    const auto name = std::filesystem::path(path).filename().string();
    if (!st) {
      std::printf("skip %-32s (%s)\n", name.c_str(), err.c_str());  // 2채널 입력 모델 등
      continue;
    }
    float norm = 1;
    const auto ref = runDirect(path, x, 1.0, norm);
    const auto y = runStage(*st, x);
    double maxErr = 0;
    for (size_t i = 0; i < x.size(); i++) maxErr = std::max(maxErr, double(std::fabs(y[i] - ref[i] * norm)));
    CHECK(maxErr < 1e-6, "%s full != direct (%g)", name.c_str(), maxErr);
    CHECK(std::isfinite(rms(y)) && rms(y) > 1e-4, "%s output silent/NaN", name.c_str());
    std::printf("ok  %-32s Full = NAM 원본 × %.3f (loudness %s, slim %d, rms %.3f)\n", name.c_str(), norm,
                st->info().hasLoudness ? std::to_string(st->info().loudness).c_str() : "-", st->info().slimmable,
                rms(y));
  }
}

/// NAM이 이름으로 찾아 쓰는 표를 들여다보고 바꿔 끼우는 창구
struct Table : nam::activations::Activation {
  static Ptr get() { return _activations["Tanh"]; }
  static void put(Ptr p) { _activations["Tanh"] = std::move(p); }
};

/** 빠른 tanh: 숫자 하나하나도, 모델을 통째로 돌린 소리도 원본과 같은지. original = 바꿔 끼우기 전 */
static void testTanh(const nam::activations::Activation::Ptr& original) {
  const auto fast = Table::get();
  CHECK(fast != original, "바꿔 끼워져 있어야 함");
  std::vector<float> a, b;
  for (int i = -300000; i <= 300000; i++) a.push_back(float(i) * 1e-4f);  // -30 ~ 30
  for (float v : {1e-30f, -1e-30f, 1e-8f, 1e30f, -1e30f, INFINITY, -INFINITY}) a.push_back(v);
  b = a;
  original->apply(a.data(), long(a.size()));
  fast->apply(b.data(), long(b.size()));
  double worst = 0;
  for (size_t i = 0; i < a.size(); i++) worst = std::max(worst, double(std::fabs(a[i] - b[i])));
  CHECK(worst < 1e-6, "tanh 오차 %g", worst);
  for (long n = 0; n < 10; n++) {  // 네 개씩 떨어지지 않는 개수: 뒤쪽을 건드리지 않아야 함
    std::vector<float> v(12, 0.5f);
    fast->apply(v.data() + 1, n);
    for (long i = 0; i < 12; i++) CHECK(std::fabs(v[size_t(i)] - (i >= 1 && i <= n ? std::tanh(0.5f) : 0.5f)) < 1e-6, "개수 %ld, %ld번째", n, i);
  }
  const auto x = guitar(48000, 5);
  double worstDb = -300;
  for (const auto& path : models()) {
    std::string err;
    if (!NamStage::load(path, false, kRate, err)) continue;
    float norm = 1;
    Table::put(original);
    const auto ref = runDirect(path, x, 1.0, norm);
    Table::put(fast);
    auto y = runDirect(path, x, 1.0, norm);
    for (size_t i = 0; i < y.size(); i++) y[i] -= ref[i];
    const double db = 20 * std::log10(rms(y) / rms(ref) + 1e-15);
    CHECK(db < -100, "%s 원본과 %.1fdB 다름", std::filesystem::path(path).filename().c_str(), db);
    worstDb = std::max(worstDb, db);
  }
  std::printf("ok  빠른 tanh = NAM 원본 (숫자 오차 %.1e, 소리 차이 %.0fdB)\n", worst, worstDb);
}

static void testLite() {
  const auto x = guitar(48000, 2);
  for (const auto& path : models()) {
    const auto name = std::filesystem::path(path).filename().string();
    std::string err;
    auto lite = NamStage::load(path, true, kRate, err);
    if (!lite) continue;
    const auto y = runStage(*lite, x);
    CHECK(std::isfinite(rms(y)), "%s lite NaN", name.c_str());
    if (lite->info().slimmable) {
      float norm = 1;
      const auto ref = runDirect(path, x, 0.0, norm);
      double maxErr = 0;
      for (size_t i = 0; i < x.size(); i++) maxErr = std::max(maxErr, double(std::fabs(y[i] - ref[i] * norm)));
      CHECK(maxErr < 1e-6, "%s lite != smallest submodel (%g)", name.c_str(), maxErr);
      CHECK(!lite->info().halfRate, "slimmable must not use half rate");
      std::printf("ok  %-32s Lite = 파일 안 작은 모델\n", name.c_str());
    } else {
      CHECK(lite->info().halfRate, "%s should be half rate", name.c_str());
      std::printf("ok  %-32s Lite = 반 속도 (rms %.3f)\n", name.c_str(), rms(y, 4800));
    }
  }
}

static void testHalfBand() {
  // 1kHz는 거의 그대로 (2배 줄였다 늘려도), 20kHz는 줄일 때 막힘
  auto tone = [](double f, int n) {
    std::vector<float> v(n);
    for (int i = 0; i < n; i++) v[i] = float(0.5 * std::sin(2 * M_PI * f * i / kRate));
    return v;
  };
  const int n = 9600;
  for (double f : {200.0, 1000.0, 5000.0}) {
    HalfBand hb;
    auto x = tone(f, n);
    std::vector<float> lo(n / 2), y(n);
    hb.down(x.data(), lo.data(), n / 2);
    hb.up(lo.data(), y.data(), n / 2);
    // 필터 때문에 몇 개 늦게 나옴 → 가장 잘 맞는 지연을 찾아서 비교 (지연은 모든 주파수에서 같아야 함)
    double maxErr = 1e9;
    int best = 0;
    for (int d = 20; d <= 40; d++) {
      double e = 0;
      for (int i = 2000; i < n; i++) e = std::max(e, double(std::fabs(y[i] - x[i - d])));
      if (e < maxErr) { maxErr = e; best = d; }
    }
    CHECK(best == 29, "halfband delay %d", best);  // 줄일 때 15 + 늘릴 때 15 − 짝수·홀수 위치 1
    CHECK(maxErr < 0.02, "halfband %gHz err %g (delay %d)", f, maxErr, best);
  }
  {
    HalfBand hb;
    auto x = tone(20000, n);
    std::vector<float> lo(n / 2);
    hb.down(x.data(), lo.data(), n / 2);
    double peak = 0;
    for (int i = 1000; i < n / 2; i++) peak = std::max(peak, double(std::fabs(lo[i])));
    CHECK(peak < 0.5 * 0.01, "20kHz should be blocked (-40dB), got %g", peak);
  }
  std::printf("ok  반 속도 필터: 200Hz·1kHz·5kHz 그대로, 20kHz 막힘\n");
}

static std::string pick(const char* want) {
  for (const auto& p : models())
    if (p.find(want) != std::string::npos) return p;
  return "";
}

static void testRigMix() {
  const auto x = guitar(24000, 3);
  const auto pa = pick("lstm.nam"), pb = pick("my_model.nam");
  std::string err;
  auto sa = NamStage::load(pa, false, kRate, err), sb = NamStage::load(pb, false, kRate, err);
  const auto refA = runStage(*sa, x), refB = runStage(*sb, x);
  auto run = [&](double mix, bool loadA, bool loadB, bool namOn, double gainDb, double levelDb) {
    RigCore core(kRate);
    if (loadA) core.setNam(0, NamStage::load(pa, false, kRate, err));
    if (loadB) core.setNam(1, NamStage::load(pb, false, kRate, err));
    core.setNamMix(mix);
    core.setNamOn(namOn);
    core.setInputGainDb(gainDb);
    core.setLevelDb(levelDb);
    std::vector<float> L(x.size()), R(x.size());
    for (size_t p = 0; p < x.size(); p += 100) {
      const int n = int(std::min<size_t>(100, x.size() - p));
      core.process(&x[p], &L[p], &R[p], n);
    }
    return L;
  };
  auto maxDiff = [&](const std::vector<float>& L, auto ref) {
    double m = 0;
    for (size_t i = 0; i + RigCore::kBlock < x.size(); i++) m = std::max(m, double(std::fabs(L[i + RigCore::kBlock] - ref(i))));
    return m;
  };
  CHECK(maxDiff(run(0, true, true, true, 0, 0), [&](size_t i) { return refA[i]; }) < 1e-6, "mix 0 = A");
  CHECK(maxDiff(run(1, true, true, true, 0, 0), [&](size_t i) { return refB[i]; }) < 1e-6, "mix 1 = B");
  CHECK(maxDiff(run(0.5, true, true, true, 0, 0), [&](size_t i) { return 0.5f * (refA[i] + refB[i]); }) < 1e-6, "mix .5");
  CHECK(maxDiff(run(0, false, true, true, 0, 0), [&](size_t i) { return refB[i]; }) < 1e-6, "only B loaded → B");
  CHECK(maxDiff(run(0, true, true, false, 0, 0), [&](size_t i) { return x[i]; }) < 1e-6, "NAM off = 그대로");
  CHECK(maxDiff(run(0, false, false, true, 6, -6), [&](size_t i) { return x[i]; }) < 1e-5, "+6dB -6dB = 그대로");
  CHECK(maxDiff(run(0, false, false, true, 0, -6), [&](size_t i) { return x[i] * 0.501187f; }) < 1e-5, "level -6dB");
  std::printf("ok  RigCore: A만·B만·반반·한쪽만 있음·NAM 끄기·게인·음량\n");

  // 기본 이펙터: 끄면 부르지 않은 것과 비트까지 같고, NAM 앞·IR 뒤 자리에서 일하고, 켜면 좌우가 갈라짐
  {
    double fx[kFxCount] = {};
    auto runFx = [&](const double* v, bool nam) {
      RigCore core(kRate);
      if (nam) core.setNam(0, NamStage::load(pa, false, kRate, err));
      if (v) core.setFx(v, kFxCount);
      std::vector<float> L(x.size()), R(x.size());
      for (size_t p = 0; p < x.size(); p += 128) core.process(&x[p], &L[p], &R[p], int(std::min<size_t>(128, x.size() - p)));
      return std::pair(L, R);
    };
    const auto plain = runFx(nullptr, true);
    CHECK(runFx(fx, true) == plain, "이펙터를 다 끄면 소리가 그대로여야 함");
    fx[kGateOn] = 1;
    {
      RigCore core(kRate);
      core.setFx(fx, kFxCount);
      CHECK(!core.fxStereo(), "게이트는 모노");
      fx[kReverbType] = kHall;
      core.setFx(fx, kFxCount);
      CHECK(core.fxStereo(), "리버브는 스테레오");
      core.setFx(fx, 2);  // 모자란 칸은 끔
      CHECK(!core.fxStereo(), "모자란 칸은 0");
    }
    fx[kReverbMix] = 1;
    const auto wide = runFx(fx, false);
    double diff = 0;
    for (size_t i = 0; i < x.size(); i++) diff = std::max(diff, double(std::fabs(wide.first[i] - wide.second[i])));
    CHECK(diff > 0.01, "리버브를 켜면 좌우가 달라야 함 %g", diff);
    std::printf("ok  RigCore + 기본 이펙터: 끄면 그대로 · 켜면 좌우 갈라짐\n");
  }

  // 입력 미터: 크기 0.5 사인 → peak 0.5, rms 0.354
  RigCore core(kRate);
  std::vector<float> s(4800), L(4800), R(4800);
  for (int i = 0; i < 4800; i++) s[i] = float(0.5 * std::sin(2 * M_PI * 1000 * i / kRate));
  core.process(s.data(), L.data(), R.data(), 4800);
  float pk, r;
  core.takeInputLevel(pk, r);
  CHECK(std::fabs(pk - 0.5f) < 1e-3 && std::fabs(r - 0.3536f) < 2e-3, "meter %g %g", pk, r);
  core.takeInputLevel(pk, r);
  CHECK(pk == 0 && r == 0, "meter resets");
  std::printf("ok  입력 미터: peak 0.5, rms 0.354, 읽으면 지워짐\n");
}

static void testBadFiles() {
  const auto dir = std::filesystem::temp_directory_path();
  const auto bad = (dir / "pt_bad.nam").string();
  { std::ofstream(bad) << "not json"; }
  std::string err;
  CHECK(!NamStage::load(bad, false, kRate, err) && err.rfind("file", 0) == 0, "bad json: %s", err.c_str());
  CHECK(!NamStage::load((dir / "pt_missing.nam").string(), false, kRate, err), "missing file");
  std::printf("ok  잘못된 파일·없는 파일 → 실패 (%s)\n", err.substr(0, 40).c_str());
}

/** 듣는 사람도 녹음도 없으면 쉼: 입력 크기는 그대로 재고, 다시 켜면 쉬기 전의 메아리가 나오지 않음 */
static void testRest() {
  const auto x = guitar(48000, 6);
  double fx[kFxCount] = {};
  fx[kDelayType] = kPingPong; fx[kDelayMs] = 400; fx[kDelayRepeat] = 0.9; fx[kDelayMix] = 1;
  fx[kReverbType] = kHall; fx[kReverbSize] = 1; fx[kReverbMix] = 1;
  std::string err;
  std::vector<float> ir(20000);
  for (size_t i = 0; i < ir.size(); i++) ir[i] = float(std::exp(-double(i) / 6000) * ((i * 7919) % 13 - 6.0));
  const PreparedIr prepared = prepareIr({ir}, kRate);
  for (const bool nam : {false, true}) {
    RigCore used(kRate), fresh(kRate);
    for (RigCore* c : {&used, &fresh}) {
      if (nam) c->setNam(0, NamStage::load(pick("wavenet_a1_standard.nam"), false, kRate, err));
      c->setIr(&prepared);
      if (!nam) c->setFx(fx, kFxCount);
    }
    std::vector<float> L(x.size()), R(x.size()), L2(x.size()), R2(x.size());
    for (size_t p = 0; p < x.size(); p += 100) used.process(&x[p], &L[p], &R[p], int(std::min<size_t>(100, x.size() - p)));
    CHECK(rms(L, 24000) > 1e-3, "소리가 나야 함");
    float peak = 0, level = 0;
    used.takeInputLevel(peak, level);
    used.rest(x.data(), 4800);
    used.takeInputLevel(peak, level);
    CHECK(peak > 0.1f && level > 0.05f, "쉬는 동안에도 입력 크기를 잼 %f %f", peak, level);
    // 다시 켜고 조용한 입력: 처음 켠 것과 같아야 함. NAM은 방금 들은 0.1초쯤을 기억하므로 그 뒤(+IR 길이)부터 비교
    const std::vector<float> quiet(x.size(), 0.f);
    for (size_t p = 0; p < x.size(); p += 100) {
      const int n = int(std::min<size_t>(100, x.size() - p));
      used.process(&quiet[p], &L[p], &R[p], n);
      fresh.process(&quiet[p], &L2[p], &R2[p], n);
    }
    double worst = 0;
    for (size_t i = nam ? 32000 : 0; i < x.size(); i++)
      worst = std::max({worst, double(std::fabs(L[i] - L2[i])), double(std::fabs(R[i] - R2[i]))});
    CHECK(worst < 1e-5, "쉬기 전 소리가 남음 (NAM %d) %g", nam, worst);
    for (float v : L) CHECK(std::isfinite(v), "쉬었다 켠 뒤 이상한 숫자");
  }
  std::printf("ok  쉬기: 입력 크기는 재고, 다시 켜면 옛 메아리·울림 없음\n");
}

static void bench() {
  const auto x = guitar(48000 * 2, 4);
  for (const auto& path : models()) {
    for (bool lite : {false, true}) {
      std::string err;
      auto st = NamStage::load(path, lite, kRate, err);
      if (!st) continue;
      std::vector<float> y(NamStage::kBlock);
      const auto t0 = std::chrono::steady_clock::now();
      for (size_t p = 0; p + NamStage::kBlock <= x.size(); p += NamStage::kBlock) st->processBlock(&x[p], y.data());
      const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count() / 2;
      std::printf("BENCH %-32s %-4s %7.1f ms / 1초 소리 (CPU %4.1f%%)\n", std::filesystem::path(path).filename().c_str(),
                  lite ? "Lite" : "Full", ms, ms / 10);
    }
  }
}

int main(int argc, char** argv) {
  modelsDir = argc > 1 ? argv[1] : "example_models";
  const auto original = Table::get();  // NamStage가 바꿔 끼우기 전
  testAllLoad();
  testTanh(original);
  testFullMatchesDirect();
  testLite();
  testHalfBand();
  testRigMix();
  testRest();
  testBadFiles();
  bench();
  if (failures) {
    std::printf("%d FAILED\n", failures);
    return 1;
  }
  std::printf("RigDsp 테스트 통과 ✅\n");
  return 0;
}
