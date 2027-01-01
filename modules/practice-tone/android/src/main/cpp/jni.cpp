// Kotlin(RigEngine.kt) ↔ C++(RigEngine.hpp) 다리
// 파일 주소는 글자 대신 바이트(UTF-8)로 받음: 이모지가 든 이름도 깨지지 않게
#include <jni.h>

#include <algorithm>
#include <string>
#include <vector>

#include "BackingFiles.hpp"
#include "PlayerMix.hpp"
#include "RigEngine.hpp"

using namespace ptone;

namespace {

std::string bytes(JNIEnv* env, jbyteArray a) {
  if (!a) return "";
  std::string s(size_t(env->GetArrayLength(a)), '\0');
  env->GetByteArrayRegion(a, 0, jsize(s.size()), reinterpret_cast<jbyte*>(s.data()));
  return s;
}

/// 여러 값을 글자 목록으로 돌려줌. 이유(영어)에 이상한 글자가 있으면 ?로 (자바 글자로 바꿀 때 앱이 멈추지 않게)
jobjectArray strings(JNIEnv* env, std::initializer_list<std::string> v) {
  jclass cls = env->FindClass("java/lang/String");
  jobjectArray arr = env->NewObjectArray(jsize(v.size()), cls, nullptr);
  jsize i = 0;
  for (std::string s : v) {
    for (char& c : s)
      if (uint8_t(c) < 0x20 || uint8_t(c) > 0x7e) c = '?';
    jstring j = env->NewStringUTF(s.c_str());
    env->SetObjectArrayElement(arr, i++, j);
    env->DeleteLocalRef(j);
  }
  return arr;
}

std::string flag(bool b) { return b ? "1" : "0"; }
RigEngine* eng(jlong h) { return reinterpret_cast<RigEngine*>(h); }
Devices devices(jint inId, jint inCh, jint outId, jboolean unprocessed, jboolean mono) {
  return {inId, inCh, outId, unprocessed == JNI_TRUE, mono == JNI_TRUE};
}

}  // namespace

extern "C" {

#define FN(name) JNICALL Java_expo_modules_practicetone_RigEngine_##name

/** 기기의 기본값 (옛 안드로이드에서 빠른 길을 쓰려면 필요) */
JNIEXPORT void FN(nativeDefaults)(JNIEnv*, jclass, jint rate, jint burst) {
  if (rate > 0) oboe::DefaultStreamValues::SampleRate = rate;
  if (burst > 0) oboe::DefaultStreamValues::FramesPerBurst = burst;
}

/** [이유, ms, 채널 수] */
JNIEXPORT jobjectArray FN(nativeCheckIr)(JNIEnv* env, jclass, jbyteArray path) {
  PreparedIr ir;
  const std::string why = loadIrFile(bytes(env, path), 0, ir);
  return strings(env, {why, std::to_string(ir.ms), std::to_string(ir.channels.size())});
}

/** [이유, 자세히, slimmable, 샘플레이트] */
JNIEXPORT jobjectArray FN(nativeCheckNam)(JNIEnv* env, jclass, jbyteArray path) {
  std::string err;
  const auto st = NamStage::load(bytes(env, path), false, RigEngine::kRate, err);
  if (!st) return strings(env, {err == "channels" ? "channels" : "notNam", err, "0", "0"});
  return strings(env, {"", "", flag(st->info().slimmable), std::to_string(st->info().modelRate)});
}

JNIEXPORT jlong FN(nativeCreate)(JNIEnv*, jclass) { return reinterpret_cast<jlong>(new RigEngine()); }
JNIEXPORT void FN(nativeDestroy)(JNIEnv*, jclass, jlong h) { delete eng(h); }

/** [이유, 자세히, slimmable, halfRate, rateMismatch] */
JNIEXPORT jobjectArray FN(nativeLoadNam)(JNIEnv* env, jclass, jlong h, jint slot, jbyteArray path, jboolean lite) {
  if (!path) {
    eng(h)->core().setNam(slot & 1, nullptr);
    return strings(env, {"", "", "0", "0", "0"});
  }
  std::string err;
  auto st = NamStage::load(bytes(env, path), lite == JNI_TRUE, RigEngine::kRate, err);
  if (!st) return strings(env, {err == "channels" ? "channels" : "notNam", err, "0", "0", "0"});
  const NamInfo info = st->info();
  eng(h)->core().setNam(slot & 1, std::move(st));
  return strings(env, {"", "", flag(info.slimmable), flag(info.halfRate), flag(info.rateMismatch)});
}

/** [이유, ms, 채널 수] */
JNIEXPORT jobjectArray FN(nativeLoadIr)(JNIEnv* env, jclass, jlong h, jbyteArray path) {
  PreparedIr ir;
  std::string why;
  if (path) why = eng(h)->loadIr(bytes(env, path), ir);
  else eng(h)->clearIr();
  return strings(env, {why, std::to_string(ir.ms), std::to_string(ir.channels.size())});
}

JNIEXPORT void FN(nativeSet)(JNIEnv* env, jclass, jlong h, jdouble gain, jboolean namOn, jdouble namMix, jboolean irOn, jdouble irMix,
                             jdouble level, jboolean monitor, jint channel, jdoubleArray fx) {
  double v[kFxCount] = {};
  const int n = fx ? std::min(int(env->GetArrayLength(fx)), int(kFxCount)) : 0;
  if (n > 0) env->GetDoubleArrayRegion(fx, 0, n, v);
  eng(h)->setParams(gain, namOn == JNI_TRUE, namMix, irOn == JNI_TRUE, irMix, level, monitor == JNI_TRUE, channel, v, n);
}

/** 기본 이펙터 설정값 개수 */
JNIEXPORT jint FN(nativeFxCount)(JNIEnv*, jclass) { return kFxCount; }

/** 실패한 이유 (성공이면 빈 글자) */
JNIEXPORT jstring FN(nativeStart)(JNIEnv* env, jclass, jlong h, jint inId, jint inCh, jint outId, jboolean unprocessed, jboolean mono) {
  return env->NewStringUTF(eng(h)->start(devices(inId, inCh, outId, unprocessed, mono)).c_str());
}

JNIEXPORT jboolean FN(nativeRestart)(JNIEnv*, jclass, jlong h, jint inId, jint inCh, jint outId, jboolean unprocessed, jboolean mono) {
  return eng(h)->restart(devices(inId, inCh, outId, unprocessed, mono)) ? JNI_TRUE : JNI_FALSE;
}

/** 🔌 다음에 켤 때 이 USB 파일로 직접 연결해 봄 */
JNIEXPORT void FN(nativeSetDirect)(JNIEnv* env, jclass, jlong h, jint fd, jbyteArray descriptors) {
  const std::string d = bytes(env, descriptors);
  eng(h)->setDirect(fd, {d.begin(), d.end()});
}
/** [직접 연결로 켜져 있는지, 안 됐거나 끊긴 까닭, 입력 채널 수] */
JNIEXPORT void FN(nativeTrial)(JNIEnv*, jclass, jlong h, jint n, jint mic) { eng(h)->setTrial(n, mic); }

JNIEXPORT jobjectArray FN(nativeDirect)(JNIEnv* env, jclass, jlong h) { return strings(env, {flag(eng(h)->direct()), eng(h)->directWhy(), std::to_string(eng(h)->directChannels())}); }

JNIEXPORT void FN(nativePause)(JNIEnv*, jclass, jlong h) { eng(h)->pause(); }

JNIEXPORT jboolean FN(nativePrepareRecording)(JNIEnv* env, jclass, jlong h, jbyteArray path, jboolean dry) {
  return eng(h)->prepareRecording(bytes(env, path), dry == JNI_TRUE) ? JNI_TRUE : JNI_FALSE;
}
JNIEXPORT void FN(nativeStartRecording)(JNIEnv*, jclass, jlong h) { eng(h)->startRecording(); }
JNIEXPORT jboolean FN(nativeFinishRecording)(JNIEnv*, jclass, jlong h) { return eng(h)->finishRecording() ? JNI_TRUE : JNI_FALSE; }
JNIEXPORT void FN(nativeStop)(JNIEnv*, jclass, jlong h) { eng(h)->stop(); }

/** 🎧 녹음에 노래 섞기 (오래 걸리므로 전용 줄에서). 잘 되면 "", 아니면 까닭 */
JNIEXPORT jstring FN(nativeMixBacking)(JNIEnv* env, jclass, jbyteArray take, jobjectArray songs, jobjectArray parts, jdouble gain,
                                       jdouble endSec, jbyteArray tmpDir) {
  std::vector<SongFile> list;
  for (jsize i = 0; i < std::min(env->GetArrayLength(songs), env->GetArrayLength(parts)); i++) {
    auto song = static_cast<jbyteArray>(env->GetObjectArrayElement(songs, i));
    auto nums = static_cast<jdoubleArray>(env->GetObjectArrayElement(parts, i));
    std::vector<double> v(size_t(env->GetArrayLength(nums)));
    env->GetDoubleArrayRegion(nums, 0, jsize(v.size()), v.data());
    list.push_back({bytes(env, song), readParts(v.data(), v.size())});
    env->DeleteLocalRef(song);
    env->DeleteLocalRef(nums);
  }
  AndroidAudioFiles files;
  const std::string why = mixIntoTake(files, bytes(env, take), list, float(gain), endSec, bytes(env, tmpDir));
  return env->NewStringUTF(why.c_str());
}

/** [가장 큰 값, 평균 크기, 너무 컸는지, 고른 채널, 채널 수, 되울림, 다른 채널, 계산이 벅찬 정도, 끊긴 횟수] */
JNIEXPORT jdoubleArray FN(nativeMeter)(JNIEnv* env, jclass, jlong h) {
  float peak = 0, rms = 0;
  eng(h)->core().takeInputLevel(peak, rms);
  const jdouble v[] = {peak, rms, eng(h)->takeClip() ? 1.0 : 0.0, double(eng(h)->picker().chosen()), double(eng(h)->picker().channels()),
                       eng(h)->howling() ? 1.0 : 0.0, double(eng(h)->picker().elsewhere()), double(eng(h)->load()), double(eng(h)->breaks())};
  jdoubleArray arr = env->NewDoubleArray(9);
  env->SetDoubleArrayRegion(arr, 0, 9, v);
  return arr;
}

/** 끊기는 까닭 찾기용 한 줄 */
JNIEXPORT jstring FN(nativeHealth)(JNIEnv* env, jclass, jlong h) { return env->NewStringUTF(eng(h)->health().c_str()); }

JNIEXPORT void FN(nativeTap)(JNIEnv*, jclass, jlong h, jboolean on) { eng(h)->tap().set(on == JNI_TRUE); }

/** 튜너가 나눠 듣는 소리: float32 [샘플레이트, 소리…] */
JNIEXPORT jbyteArray FN(nativeReadTap)(JNIEnv* env, jclass, jlong h) {
  std::vector<float> v(eng(h)->tap().available() + 1);
  v[0] = float(RigEngine::kRate);
  eng(h)->tap().read(v.data() + 1, v.size() - 1);
  const jsize bytes = jsize(v.size() * sizeof(float));
  jbyteArray arr = env->NewByteArray(bytes);
  if (arr) env->SetByteArrayRegion(arr, 0, bytes, reinterpret_cast<const jbyte*>(v.data()));
  return arr;
}

/** [멈췄는지, 녹음이 끊겼는지, 녹음 중 너무 컸는지, 입력 장치 번호, 출력 장치 번호, 녹음에 빠진 자리가 있는지, 녹음 중 계산이 벅찼는지] */
JNIEXPORT jintArray FN(nativeStatus)(JNIEnv* env, jclass, jlong h) {
  const jint v[] = {eng(h)->dead(), eng(h)->interrupted(), eng(h)->recordClipped(), eng(h)->inputDevice(), eng(h)->outputDevice(),
                    eng(h)->gap(), eng(h)->recordOverloaded()};
  jintArray arr = env->NewIntArray(7);
  env->SetIntArrayRegion(arr, 0, 7, v);
  return arr;
}

// ---------- 🎵 노래·메트로놈을 직접 연결로 (PlayerMix.hpp, Kotlin의 PlayerRoute)

/** 자리 번호. 못 받는 소리거나 자리가 없으면 -1 */
JNIEXPORT jint FN(nativePlayerOpen)(JNIEnv*, jclass, jint rate, jint format, jint channels) { return PlayerMix::shared().open(rate, format, channels); }
/** 받은 바이트 수 (가득 차면 0) */
JNIEXPORT jint FN(nativePlayerWrite)(JNIEnv* env, jclass, jint slot, jobject buffer, jint from, jint bytes) {
  const auto* p = static_cast<const uint8_t*>(env->GetDirectBufferAddress(buffer));
  if (!p || from < 0 || bytes <= 0 || jlong(from) + bytes > env->GetDirectBufferCapacity(buffer)) return -1;
  return jint(PlayerMix::shared().write(slot, p + from, size_t(bytes)));
}
JNIEXPORT void FN(nativePlayerSet)(JNIEnv*, jclass, jint slot, jboolean playing, jfloat volume) { PlayerMix::shared().set(slot, playing == JNI_TRUE, volume); }
JNIEXPORT void FN(nativePlayerEnd)(JNIEnv*, jclass, jint slot) { PlayerMix::shared().end(slot); }
JNIEXPORT jlong FN(nativePlayerPositionUs)(JNIEnv*, jclass, jint slot) { return PlayerMix::shared().positionUs(slot); }
JNIEXPORT void FN(nativePlayerClose)(JNIEnv*, jclass, jint slot) { PlayerMix::shared().close(slot); }

}  // extern "C"
