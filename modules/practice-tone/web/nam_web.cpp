// 🌐 웹·윈도우용 NAM 입구. 휴대폰과 같은 RigCore(RigDsp.cpp)를 브라우저가 부를 수 있는 단순한 함수로 감쌈.
// 웹은 NAM(A·B 섞기)만 여기서 하고, 게인·IR·음량은 브라우저 기능으로 함 (src/tone/live.web.ts).
// 다시 만들기: bash modules/practice-tone/web/build.sh → src/tone/namWasm.ts
#include <cmath>
#include <cstdlib>
#include <memory>
#include <string>

#include "../ios/cpp/RigDsp.hpp"

#define API extern "C" __attribute__((used, visibility("default")))

namespace {
constexpr int kMaxFrames = 2048;
std::unique_ptr<ptone::RigCore> core;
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
/** pt_in()의 n개 → pt_out() n개 (128개 늦게) */
API void pt_process(int n) { core->process(inBuf, outBuf, outBuf2, n); }
