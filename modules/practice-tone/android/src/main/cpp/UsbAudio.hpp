// 🔌 USB 직접 연결 (시험 중): 안드로이드의 소리 길을 거치지 않고 오디오 인터페이스와 바로 주고받기 — 계산 부분
// (기기 기능 없이 순수 계산만 → 컴퓨터에서 테스트: test/usb_audio_test.cpp. 진짜로 주고받는 곳은 UsbDirect.cpp)
// - parseUsbAudio: 인터페이스가 알려 주는 설명표(USB 오디오 규격 1·2)를 읽어서, 소리가 드나드는 곳과 형식을 찾음
// - toFloat·fromFloat: 인터페이스의 숫자 형식(16·24·32비트) ↔ 실수
// - UsbPacer: 소리를 1ms씩 언제 얼마나 내보낼지. 입력과 출력이 같은 시계로 돌므로, 들어온 만큼만 내보내면 어긋나지 않음
#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

namespace ptone {

constexpr int kUsbRate = 48000;     // 엔진과 같은 샘플레이트로만 씀
constexpr int kFramesPerSlot = 6;   // 0.125ms(USB의 가장 작은 칸)마다 6개
constexpr int kSlotsPerMs = 8;
constexpr int kUsbMaxChannels = 16;

/** 소리가 드나드는 곳 하나 (입력 또는 출력) */
struct UsbStream {
  int iface = -1, alt = 0;  // 인터페이스 번호, 켤 때 고르는 상태
  int ep = 0;               // 주소 (0x80이 있으면 입력)
  int maxPacket = 0;        // 한 묶음에 담을 수 있는 바이트
  int interval = 1;         // bInterval 원래 값
  int channels = 0, bytes = 0, bits = 0;  // 채널 수, 숫자 하나의 바이트, 그중 쓰는 비트
  bool isFloat = false;
  bool setRate = false;     // (규격 1) 이 주소로 샘플레이트를 정할 수 있는지
  int terminal = 0;         // (규격 2) 이어진 단자 번호
  int clock = 0;            // (규격 2) 샘플레이트를 정하는 시계 번호 (0 = 모름)
  int frameBytes() const { return channels * bytes; }
  /** 이만큼(0.125ms 단위)마다 한 묶음. 느린 USB(풀 스피드)는 1ms가 가장 작음 */
  int slots(bool highSpeed) const {
    const int k = 1 << std::clamp(interval - 1, 0, 10);
    return highSpeed ? k : k * kSlotsPerMs;
  }
};

struct UsbPlan {
  int control = -1;  // 소리 조절용 인터페이스 번호
  bool v2 = false;   // USB 오디오 규격 2인지
  UsbStream in, out;
  std::vector<int> ifaces;  // 소리와 관련된 인터페이스 번호 모두 (안드로이드에게서 빌렸다가 돌려줄 것)
};

/** 설명표 읽기. 잘 되면 빈 글자, 아니면 까닭(영어): "no audio" / "usb audio 3" / "no input" / "no output" / "no 48k" */
inline std::string parseUsbAudio(const uint8_t* d, size_t size, UsbPlan& plan) {
  plan = {};
  struct Entity { int id, type, source; };  // 규격 2: 단자(2 들어옴, 3 나감)와 시계(10·11·12)가 무엇과 이어졌는지
  std::vector<Entity> entities;
  std::vector<UsbStream> found;
  UsbStream s;
  int cls = 0, sub = 0, configs = 0;
  bool open = false, pcm = false, rate = false, any48 = false, anyIn = false, anyOut = false, v3 = false;
  auto u16 = [](const uint8_t* p) { return p[0] | p[1] << 8; };
  auto u24 = [](const uint8_t* p) { return p[0] | p[1] << 8 | p[2] << 16; };
  auto finish = [&] {
    if (!open) return;
    open = false;
    const bool good = pcm && s.ep && s.maxPacket > 0 && s.channels >= 1 && s.channels <= kUsbMaxChannels && s.bytes >= 2 && s.bytes <= 4;
    if (!good) return;
    (s.ep & 0x80 ? anyIn : anyOut) = true;
    any48 = any48 || rate;
    if (rate) found.push_back(s);
  };
  for (size_t at = 0; at + 2 <= size;) {
    const uint8_t* p = d + at;
    const size_t len = p[0];
    if (len < 2 || at + len > size) break;  // 깨진 설명표: 읽은 데까지만
    at += len;
    if (p[1] == 2 && ++configs > 1) break;  // 처음 구성만 (둘 이상인 것은 거의 없음)
    if (p[1] == 4 && len >= 9) {            // 인터페이스
      finish();
      cls = p[5];
      sub = p[6];
      if (cls != 1) continue;
      if (std::find(plan.ifaces.begin(), plan.ifaces.end(), int(p[2])) == plan.ifaces.end()) plan.ifaces.push_back(p[2]);
      if (p[7] >= 0x30) v3 = true;
      if (sub == 1 && plan.control < 0) {
        plan.control = p[2];
        plan.v2 = p[7] == 0x20;
      }
      if (sub == 2 && p[4] > 0) {
        s = {};
        s.iface = p[2];
        s.alt = p[3];
        open = true;
        pcm = rate = false;
      }
    } else if (cls == 1 && sub == 1 && p[1] == 0x24 && len >= 3 && plan.v2) {
      if (p[2] == 2 && len >= 8) entities.push_back({p[3], 2, p[7]});         // 들어오는 단자 → 시계
      else if (p[2] == 3 && len >= 9) entities.push_back({p[3], 3, p[8]});    // 나가는 단자 → 시계
      else if (p[2] == 10 && len >= 4) entities.push_back({p[3], 10, 0});     // 시계
      else if (p[2] == 11 && len >= 6) entities.push_back({p[3], 11, p[5]});  // 시계 고르기 → 첫 번째
      else if (p[2] == 12 && len >= 5) entities.push_back({p[3], 12, p[4]});  // 시계 곱하기
    } else if (open && p[1] == 0x24 && len >= 3) {
      if (p[2] == 1 && !plan.v2 && len >= 7) {  // 형식 번호: 1 = 정수, 3 = 실수
        const int tag = u16(p + 5);
        pcm = tag == 1 || tag == 3;
        s.isFloat = tag == 3;
      } else if (p[2] == 1 && plan.v2 && len >= 11) {
        const uint32_t f = uint32_t(u24(p + 6)) | uint32_t(p[9]) << 24;
        pcm = p[5] == 1 && (f & 5u);
        s.isFloat = !(f & 1u) && (f & 4u);
        s.terminal = p[3];
        s.channels = p[10];
        rate = true;  // 규격 2는 시계에게 물어봐야 앎 → 켤 때 확인
      } else if (p[2] == 2 && !plan.v2 && len >= 8 && p[3] == 1) {
        s.channels = p[4];
        s.bytes = p[5];
        s.bits = p[6];
        const int n = p[7];
        if (n == 0 && len >= 14) rate = u24(p + 8) <= kUsbRate && u24(p + 11) >= kUsbRate;
        for (int i = 0; i < n && size_t(8 + i * 3 + 3) <= len; i++) rate = rate || u24(p + 8 + i * 3) == kUsbRate;
      } else if (p[2] == 2 && plan.v2 && len >= 6 && p[3] == 1) {
        s.bytes = p[4];
        s.bits = p[5];
      }
    } else if (open && p[1] == 5 && len >= 7) {  // 드나드는 주소
      const int kind = p[3];
      if ((kind & 3) == 1 && ((kind >> 4) & 3) != 1 && !s.ep) {  // 소리 (맞춤용 주소는 빼고)
        const int mps = u16(p + 4);
        s.ep = p[2];
        s.maxPacket = (mps & 0x7ff) * (1 + (mps >> 11 & 3));
        s.interval = std::max<int>(p[6], 1);
      }
    } else if (open && p[1] == 0x25 && len >= 4 && p[2] == 1 && !plan.v2) {
      if (s.ep) s.setRate = p[3] & 1;
    }
  }
  finish();
  if (plan.control < 0) return "no audio";
  if (v3) return "usb audio 3";
  if (!anyIn) return "no input";
  if (!anyOut) return "no output";
  // 점수: 입력은 채널이 많은 쪽(악기를 어디에 꽂았는지 모르므로), 출력은 2채널에 가까운 쪽. 다음은 숫자가 자세한 쪽
  auto score = [](const UsbStream& x) {
    const int ch = x.ep & 0x80 ? x.channels * 100 : x.channels == 1 ? 0 : 5000 - x.channels * 100;
    return ch + std::min(x.bits, 24) - (x.bits > 24 ? 1 : 0);
  };
  for (const auto& x : found) {
    UsbStream& best = x.ep & 0x80 ? plan.in : plan.out;
    if (best.iface < 0 || score(x) > score(best)) best = x;
  }
  if (plan.in.iface < 0 || plan.out.iface < 0) return "no 48k";
  for (UsbStream* x : {&plan.in, &plan.out}) {
    int id = 0;
    for (const auto& e : entities)
      if (e.id == x->terminal && (e.type == 2 || e.type == 3)) id = e.source;
    for (int hops = 0; hops < 8 && id; hops++) {
      const auto it = std::find_if(entities.begin(), entities.end(), [&](const Entity& e) { return e.id == id && e.type >= 10; });
      if (it == entities.end()) { id = 0; break; }
      if (it->type == 10) break;
      id = it->source;
    }
    x->clock = id;
  }
  return "";
}

/** 인터페이스의 숫자 count개 → 실수 */
inline void toFloat(const uint8_t* p, int count, int bytes, bool isFloat, float* out) {
  if (isFloat && bytes == 4) {
    std::memcpy(out, p, size_t(count) * 4);
    for (int i = 0; i < count; i++)
      if (!std::isfinite(out[i])) out[i] = 0.f;
    return;
  }
  for (int i = 0; i < count; i++, p += bytes) {
    uint32_t v = 0;
    for (int b = 0; b < bytes; b++) v |= uint32_t(p[b]) << (8 * (4 - bytes + b));  // 맨 위로 붙임 (빈 아래쪽 비트는 0)
    out[i] = float(double(int32_t(v)) / 2147483648.0);
  }
}

/** 실수 하나 → 인터페이스의 숫자 (너무 크면 자름) */
inline void fromFloat(float x, int bytes, bool isFloat, uint8_t* p) {
  if (!(x >= -1.f)) x = x < -1.f ? -1.f : 0.f;  // 숫자가 아니면 0
  if (x > 1.f) x = 1.f;
  if (isFloat && bytes == 4) {
    std::memcpy(p, &x, 4);
    return;
  }
  const double full = double(int64_t(1) << (8 * bytes - 1));
  const int64_t v = std::min<int64_t>(int64_t(std::llround(double(x) * full)), int64_t(full) - 1);
  for (int b = 0; b < bytes; b++) p[b] = uint8_t(uint64_t(v) >> (8 * b));
}

/**
 * 내보낼 소리를 1ms(또는 인터페이스가 정한 칸)씩 잘라서, 줄 서 있는 개수(depth)를 일정하게 지킴.
 * - 입력이 1ms 들어올 때마다 1ms를 내보냄 → 줄의 길이는 처음에 넣은 조용한 칸의 수 그대로 = 내 소리가 늦는 시간
 * - 폰이 멈칫해서 줄이 비면(끊김) 이번에 멈춘 만큼을 견디게 한 번에 늘림 (한 칸씩 늘리면 그때마다 또 끊김: 갤럭시 A17에서 확인)
 * - 오래 넉넉했으면 두 칸을 겹쳐 한 칸으로 줄임(안 들리게). 줄였다가 또 끊기면 다음에는 두 배 더 기다렸다가 줄임
 */
class UsbPacer {
 public:
  static constexpr int kStart = 4, kMin = 3, kMax = 16;
  static constexpr int kCalmMs = 10000;      // 한 번도 안 끊겼을 때: 이만큼 넉넉했으면 줄임
  static constexpr int kWaryMs = 60000;      // 끊긴 적이 있으면 이만큼부터
  static constexpr int kMostMs = 960000;     // 아무리 늘어도 여기까지
  static constexpr int kJump = 12;           // 한 번에 늘리는 것은 여기까지 (한 번 크게 멈췄다고 확 늦어지지 않게)
  static constexpr int kSpare = 3;       // 늘 이만큼 남아 있었으면 넉넉한 것

  /** slots: 한 칸의 길이(0.125ms 단위), start: 처음 줄의 길이 */
  void reset(int slots, int start = kStart) {
    slots_ = std::max(slots, 1);
    frames_ = slots_ * kFramesPerSlot;
    ms_ = std::max(slots_ / kSlotsPerMs, 1);
    target_ = std::clamp(start, kMin, kMax);
    wait_ = target_ > kStart ? kWaryMs : kCalmMs;  // 전에 끊겨서 늘려 둔 길이면 천천히 줄임
    shrunk_ = false;
    breaks_ = dropped_ = 0;
    owed_ = calm_ = warm_ = 0;
    low_ = kMax;
    fifo_.clear();
  }

  /** 들어온 소리를 다 계산한 것 (좌우 번갈아 frames쌍), 그 소리가 차지한 시간(0.125ms 단위) */
  void push(const float* lr, int frames, int slots) {
    fifo_.insert(fifo_.end(), lr, lr + size_t(frames) * 2);
    owed_ += slots;
  }

  /** 지금 줄에 waiting칸이 남아 있을 때 더 내보낼 칸들. emit(좌우 번갈아 든 소리 또는 nullptr = 조용히, 쌍의 수) */
  template <class Emit>
  void pump(int waiting, Emit&& emit) {
    int k = owed_ / slots_;
    if (k <= 0) return;
    owed_ -= k * slots_;
    const bool warming = warm_ < 300;  // 켠 직후에는 박자를 맞추는 중 → 끊김으로 세지 않음
    warm_ = std::min(warm_ + k * ms_, 300);
    if (waiting <= 0) {
      if (!warming) {
        breaks_++;
        // k칸이 한꺼번에 밀렸음 = 그만큼 멈췄음. 아주 크게 멈춘 것(버틸 수 없는 것)에는 맞추지 않음
        target_ = std::min(std::max(target_ + 1, k < kMax ? std::min(k + 1, kJump) : 0), kMax);
        wait_ = shrunk_ ? std::min(wait_ * 2, kMostMs) : std::max(wait_, kWaryMs);
        shrunk_ = false;
      }
      calm_ = 0;
      low_ = kMax;
      // 줄이 비었음: 조용한 칸으로 다시 채우고, 밀려 있던 옛 소리는 버림 (안 버리면 그만큼 계속 늦음)
      for (int i = 0; i < target_ - 1; i++) emit(static_cast<const float*>(nullptr), frames_);
      drop(k - 1);
      k = 1;
      waiting = target_ - 1;
    }
    while (k > 1 && waiting + k > target_ + 2) {
      drop(1);
      k--;
    }
    // 넉넉한지 보기
    low_ = std::min(low_, waiting);
    calm_ += k * ms_;
    bool shrink = false;
    if (calm_ >= wait_) {
      shrink = low_ >= kSpare && target_ > kMin;
      calm_ = 0;
      low_ = kMax;
    }
    for (; k > 0; k--) {
      const int have = int(fifo_.size() / 2);
      // 인터페이스가 조금 많이·적게 줄 수도 있음 → 받은 만큼 그대로 내보내서 박자를 맞춤
      int n = std::min(k == 1 ? have : have / k, frames_ + std::max(frames_ / 8, 1));
      if (n <= 0) {
        emit(static_cast<const float*>(nullptr), frames_);
        continue;
      }
      if (shrink && k == 1) {  // 이번 칸은 내보내지 않고 다음 칸과 겹침
        fade_.assign(fifo_.begin(), fifo_.begin() + long(n) * 2);
        fifo_.erase(fifo_.begin(), fifo_.begin() + long(n) * 2);
        target_--;
        shrunk_ = true;
        break;
      }
      if (!fade_.empty()) {
        const int m = std::min(n, int(fade_.size() / 2));
        for (int i = 0; i < m; i++) {
          const float g = float(i + 1) / float(m + 1);
          for (int c = 0; c < 2; c++) fifo_[size_t(i * 2 + c)] = fade_[size_t(i * 2 + c)] * (1 - g) + fifo_[size_t(i * 2 + c)] * g;
        }
        fade_.clear();
      }
      emit(fifo_.data(), n);
      fifo_.erase(fifo_.begin(), fifo_.begin() + long(n) * 2);
    }
    if (int(fifo_.size() / 2) > frames_ * 2) drop(1);  // 남는 것이 쌓이지 않게
  }

  int target() const { return target_; }
  int breaks() const { return breaks_; }
  int dropped() const { return dropped_; }
  int frames() const { return frames_; }
  int slots() const { return slots_; }

 private:
  void drop(int k) {
    if (k <= 0) return;
    const size_t n = std::min(fifo_.size(), size_t(k) * size_t(frames_) * 2);
    fifo_.erase(fifo_.begin(), fifo_.begin() + long(n));
    dropped_ += k;
  }
  int slots_ = kSlotsPerMs, frames_ = 48, ms_ = 1, target_ = kStart, breaks_ = 0, dropped_ = 0;
  int owed_ = 0, calm_ = 0, warm_ = 0, low_ = kMax, wait_ = kCalmMs;
  bool shrunk_ = false;
  std::vector<float> fifo_, fade_;
};

/** frames쌍을 묶음 packets개로 고르게 나눌 때 i번째 묶음의 개수 */
inline int packetShare(int frames, int packets, int i) { return frames * (i + 1) / packets - frames * i / packets; }

}  // namespace ptone
