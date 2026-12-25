// 🌐 웹·윈도우용 NAM 입구. 휴대폰과 같은 RigCore(RigDsp.cpp)를 브라우저가 부를 수 있는 단순한 함수로 감쌈.
// 웹은 앞 이펙터 + NAM(A·B 섞기)과 뒤 이펙터만 여기서 하고, 게인·IR·음량은 브라우저 기능으로 함 (src/tone/live.web.ts).
// IR이 가운데 있어서 엔진을 두 개 띄움: 하나는 pt_init(앞 이펙터 + NAM), 하나는 pt_post_init(코러스·딜레이·리버브)
// 다시 만들기: bash modules/practice-tone/web/build.sh → src/tone/namWasm.ts
#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <memory>
#include <string>

#include "../ios/cpp/RigDsp.hpp"

#define API extern "C" __attribute__((used, visibility("default")))

namespace {
constexpr int kMaxFrames = 2048;
std::unique_ptr<ptone::RigCore> core;
std::unique_ptr<ptone::FxPost> post;
double fxIn[ptone::kFxCount];
float fxPost[ptone::kFxCount];
double rate = 48000;
float inBuf[kMaxFrames], outBuf[kMaxFrames], outBuf2[kMaxFrames];
std::string err;
}  // namespace

API void pt_init(double sampleRate) {
  rate = sampleRate;
  core = std::make_unique<ptone::RigCore>(sampleRate);
}
API float* pt_in() { return inBuf; }
API float* pt_out() { return outBuf; }
API float* pt_out2() { return outBuf2; }
API int pt_max_frames() { return kMaxFrames; }
API const char* pt_error() { return err.c_str(); }

/** slot 0·1에 모델 넣기, -1 = 검사만. text는 .nam 파일 내용 (다 쓰면 부른 쪽에서 free).
 *  실패 -1 (이유는 pt_error), 성공 = 1 작은 모델 있음 + 2 반 속도 + 4 샘플레이트 다름 */
API int pt_load(int slot, const char* text, int size, int lite) {
  err.clear();
  if (slot >= 0) core->setNam(slot, nullptr);  // 옛 모델 먼저 비우기 (메모리)
  auto s = ptone::NamStage::loadText(text, size_t(size), lite != 0, rate, err);
  if (!s) return -1;
  const auto& i = s->info();
  const int flags = (i.slimmable ? 1 : 0) | (i.halfRate ? 2 : 0) | (i.rateMismatch ? 4 : 0);
  if (slot >= 0) core->setNam(slot, std::move(s));
  return flags;
}
API void pt_clear(int slot) { core->setNam(slot, nullptr); }
API void pt_set(int on, double mix) {
  core->setNamOn(on != 0);
  core->setNamMix(mix);
}
/** 이펙터 설정값: pt_fx()에 pt_fx_count()개를 적고 pt_fx_apply() */
API double* pt_fx() { return fxIn; }
API int pt_fx_count() { return ptone::kFxCount; }
API void pt_fx_apply() {
  if (core) core->setFx(fxIn, ptone::kChorusOn);  // 코러스부터는 뒤 이펙터 → 이쪽에서는 끔
  for (int i = 0; i < ptone::kFxCount; i++) fxPost[i] = ptone::cleanFx(i, fxIn[i]);
}
/** pt_in()의 n개 → pt_out() n개 (128개 늦게) */
API void pt_process(int n) { core->process(inBuf, outBuf, outBuf2, n); }

/** 뒤 이펙터만 하는 엔진으로 시작 */
API void pt_post_init(double sampleRate) { post = std::make_unique<ptone::FxPost>(sampleRate); }
/** pt_out()·pt_out2()에 적은 왼쪽·오른쪽 n개를 그 자리에서 바꿈 (늦어지지 않음) */
API void pt_post_process(int n) {
  for (int i = 0; i < n; i += ptone::kFxBlock) post->process(outBuf + i, outBuf2 + i, std::min(n - i, ptone::kFxBlock), fxPost);
}
