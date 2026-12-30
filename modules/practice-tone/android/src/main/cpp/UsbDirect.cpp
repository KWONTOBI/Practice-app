#include "UsbDirect.hpp"

#include <linux/usbdevice_fs.h>
#include <poll.h>
#include <sys/ioctl.h>

#include <cerrno>
#include <chrono>
#include <cstdio>
#include <cstdlib>

namespace ptone {

namespace {
constexpr int kInUrbs = 16;                       // 입력을 받을 그릇: 16ms 늦어도 놓치지 않게 (많아도 소리가 늦어지지는 않음)
constexpr int kOutUrbs = UsbPacer::kMax + 6;
constexpr int kSilentMs = 1500;                   // 이만큼 아무 소식이 없거나 다 깨졌으면 끊긴 것으로
std::string errText(const char* what, int e) { return std::string(what) + " " + std::to_string(e); }
}  // namespace

/** 한 번에 맡기는 짐 하나 (1ms어치) */
struct UsbDirect::Urb {
  usbdevfs_urb* u;
  std::vector<uint8_t> buf;
  bool out, busy = false;
  Urb(bool out, int ep, int packets, int packetBytes) : buf(size_t(packets) * size_t(packetBytes), 0), out(out) {
    u = static_cast<usbdevfs_urb*>(std::calloc(1, sizeof(usbdevfs_urb) + size_t(packets) * sizeof(usbdevfs_iso_packet_desc)));
    u->type = USBDEVFS_URB_TYPE_ISO;
    u->endpoint = static_cast<unsigned char>(ep);
    u->flags = USBDEVFS_URB_ISO_ASAP;
    u->buffer = buf.data();
    u->number_of_packets = packets;
    u->usercontext = this;
    for (int i = 0; i < packets; i++) u->iso_frame_desc[i].length = static_cast<unsigned>(packetBytes);
    u->buffer_length = int(buf.size());
  }
  ~Urb() { std::free(u); }
  Urb(const Urb&) = delete;
  Urb& operator=(const Urb&) = delete;
};

UsbDirect::UsbDirect() = default;
UsbDirect::~UsbDirect() { stop(); }

int UsbDirect::call(unsigned long what, void* arg) {
  for (;;) {
    const int r = ioctl(fd_, what, arg);
    if (r >= 0) return r;
    if (errno != EINTR) return -errno;
  }
}

int UsbDirect::control(int type, int request, int value, int index, void* data, int len) {
  usbdevfs_ctrltransfer c{};
  c.bRequestType = uint8_t(type);
  c.bRequest = uint8_t(request);
  c.wValue = uint16_t(value);
  c.wIndex = uint16_t(index);
  c.wLength = uint16_t(len);
  c.timeout = 1000;
  c.data = data;
  return call(USBDEVFS_CONTROL, &c);
}

/// 안드로이드의 소리 드라이버를 떼고 우리가 잡음. 소리 인터페이스를 하나라도 남기면 나중에 돌려줄 때 다시 붙지 못함
std::string UsbDirect::borrow() {
  for (const int i : plan_.ifaces) {
    usbdevfs_getdriver g{};
    g.interface = unsigned(i);
    if (call(USBDEVFS_GETDRIVER, &g) >= 0) {
      usbdevfs_ioctl d{};
      d.ifno = i;
      d.ioctl_code = USBDEVFS_DISCONNECT;
      const int r = call(USBDEVFS_IOCTL, &d);
      if (r < 0 && r != -ENODATA) return errText("detach", -r);
    }
    unsigned n = unsigned(i);
    const int r = call(USBDEVFS_CLAIMINTERFACE, &n);
    if (r < 0) return errText("claim", -r);
    claimed_.push_back(i);
  }
  return "";
}

void UsbDirect::giveBack() {
  for (const UsbStream* s : {&plan_.in, &plan_.out}) {
    usbdevfs_setinterface a{};
    a.interface = unsigned(s->iface);
    a.altsetting = 0;
    if (std::find(claimed_.begin(), claimed_.end(), s->iface) != claimed_.end()) call(USBDEVFS_SETINTERFACE, &a);
  }
  for (const int i : claimed_) {
    unsigned n = unsigned(i);
    call(USBDEVFS_RELEASEINTERFACE, &n);
  }
  claimed_.clear();
  // 다 놓은 다음에, 소리 조절용부터 (안드로이드의 드라이버는 이것을 보고 나머지를 찾아 붙음).
  // 앱이 갑자기 꺼져서 못 돌려준 것이 있으면 이때 같이 돌려줌
  std::vector<int> order = plan_.ifaces;
  std::stable_partition(order.begin(), order.end(), [&](int i) { return i == plan_.control; });
  for (const int i : order) {
    usbdevfs_ioctl d{};
    d.ifno = i;
    d.ioctl_code = USBDEVFS_CONNECT;
    call(USBDEVFS_IOCTL, &d);
  }
  // 정말 안드로이드의 드라이버가 다시 붙었는지 하나씩 물어봄 (소리 조절용이 나머지를 한꺼번에 가져가므로 위의 답으로는 모름)
  back_ = ", back";
  for (const int i : order) {
    usbdevfs_getdriver g{};
    g.interface = unsigned(i);
    const int r = call(USBDEVFS_GETDRIVER, &g);
    g.driver[sizeof g.driver - 1] = 0;
    back_ += " " + std::to_string(i) + (r < 0 ? "x" + std::to_string(-r) : g.driver[0] == 's' ? "s" : g.driver[0] == 'u' ? "u" : "?");
  }
}

/// 샘플레이트를 48kHz로 정하고, 물어볼 수 있으면 정말 그런지 확인
std::string UsbDirect::checkRate(const UsbStream& s, bool ep) {
  uint8_t b[4] = {uint8_t(kUsbRate & 255), uint8_t(kUsbRate >> 8 & 255), uint8_t(kUsbRate >> 16), 0};
  const int len = ep ? 3 : 4, index = ep ? s.ep : s.clock << 8 | plan_.control;
  const int set = control(ep ? 0x22 : 0x21, 1, 0x100, index, b, len);
  uint8_t now[4] = {};
  const int got = control(ep ? 0xa2 : 0xa1, ep ? 0x81 : 1, 0x100, index, now, len);
  if (got == len) {
    const int rate = now[0] | now[1] << 8 | now[2] << 16;
    if (rate && std::abs(rate - kUsbRate) > 50) return "rate " + std::to_string(rate);
  } else if (set < 0 && set != -EPIPE) {  // EPIPE = 바꿀 수 없는 기기 (한 가지로만 도는 것) → 그대로 써 봄
    return errText("rate", -set);
  }
  return "";
}

std::string UsbDirect::setUp() {
  if (plan_.v2) {  // 규격 2: 시계를 먼저
    for (const UsbStream* s : {&plan_.in, &plan_.out})
      if (s->clock && (s == &plan_.in || s->clock != plan_.in.clock))
        if (const auto why = checkRate(*s, false); !why.empty()) return why;
  }
  for (const UsbStream* s : {&plan_.in, &plan_.out}) {
    usbdevfs_setinterface a{};
    a.interface = unsigned(s->iface);
    a.altsetting = 0;
    call(USBDEVFS_SETINTERFACE, &a);
    a.altsetting = unsigned(s->alt);
    const int r = call(USBDEVFS_SETINTERFACE, &a);
    if (r < 0) return errText("alt", -r);
    if (s->setRate)
      if (const auto why = checkRate(*s, true); !why.empty()) return why;
  }
  return "";
}

std::string UsbDirect::start(int fd, const std::vector<uint8_t>& descriptors, Hooks hooks) {
  stop();
  fd_ = fd;
  hooks_ = std::move(hooks);
  if (const auto why = parseUsbAudio(descriptors.data(), descriptors.size(), plan_); !why.empty()) {
    fd_ = -1;
    return why;
  }
  // 2 = 느린 USB(풀 스피드), 3 이상 = 빠른 USB. 물어볼 수 없으면 규격으로 짐작
  const int speed = call(USBDEVFS_GET_SPEED, nullptr);
  high_ = speed > 0 ? speed >= 3 : plan_.v2;
  std::string why = borrow();
  if (why.empty()) why = setUp();
  if (!why.empty()) {
    giveBack();
    fd_ = -1;
    return why;
  }
  const auto packets = [&](const UsbStream& s) { return std::max(kSlotsPerMs / s.slots(high_), 1); };
  for (int i = 0; i < kInUrbs; i++) ins_.push_back(std::make_unique<Urb>(false, plan_.in.ep, packets(plan_.in), plan_.in.maxPacket));
  for (int i = 0; i < kOutUrbs; i++) {
    outs_.push_back(std::make_unique<Urb>(true, plan_.out.ep, packets(plan_.out), plan_.out.maxPacket));
    free_.push_back(outs_.back().get());
  }
  // 껐다 켜거나 다시 꽂아도, 이 폰에 맞게 찾아 둔 줄의 길이에서 시작 (처음부터 또 끊기며 찾지 않게)
  pacer_.reset(plan_.out.slots(high_) * packets(plan_.out), queue_);
  // 밀린 입력을 한꺼번에 받아도 넘치지 않는 크기
  const int most = kInUrbs * packets(plan_.in) * std::max(plan_.in.maxPacket / plan_.in.frameBytes(), plan_.in.slots(high_) * kFramesPerSlot);
  in_.assign(size_t(most) * size_t(plan_.in.channels), 0.f);
  lr_.assign(size_t(most) * 2, 0.f);
  inFrames_ = inSlots_ = inBusy_ = outBusy_ = seenMs_ = badMs_ = 0;
  gone_ = false;
  breaks_ = lost_ = dropped_ = 0;
  delay_ = -1;
  why_ = "";
  stop_ = false;
  thread_ = std::thread([this] { run(); });
  return "";
}

void UsbDirect::stop() {
  if (thread_.joinable()) {
    stop_ = true;
    thread_.join();
    queue_ = pacer_.target();
  }
  if (fd_ >= 0) giveBack();
  fd_ = -1;
  free_.clear();
  ins_.clear();
  outs_.clear();
}

bool UsbDirect::submit(Urb& u) {
  u.u->status = 0;
  u.u->actual_length = u.u->error_count = 0;
  const int r = call(USBDEVFS_SUBMITURB, u.u);
  if (r < 0) {
    if (r == -ENODEV) {
      gone_ = true;
      why_ = "unplugged";
    } else {
      why_ = u.out ? "send refused" : "receive refused";
    }
    return false;
  }
  u.busy = true;
  (u.out ? outBusy_ : inBusy_)++;
  return true;
}

/// 받은 1ms를 실수로 바꿔 쌓음. 깨진 묶음은 같은 길이의 조용한 소리로 (박자가 밀리지 않게)
void UsbDirect::decode(Urb& u) {
  const UsbStream& s = plan_.in;
  const int fb = s.frameBytes(), slots = s.slots(high_), usual = slots * kFramesPerSlot;
  const uint8_t* p = u.buf.data();
  bool bad = false;
  for (int i = 0; i < u.u->number_of_packets; i++, p += s.maxPacket) {
    const auto& d = u.u->iso_frame_desc[i];
    int n = int(std::min(d.actual_length, unsigned(s.maxPacket))) / fb;
    const bool ok = d.status == 0 && n > 0;
    if (!ok) n = usual;
    if (size_t(inFrames_ + n) * size_t(s.channels) > in_.size()) break;
    float* to = in_.data() + size_t(inFrames_) * size_t(s.channels);
    if (ok) toFloat(p, n * s.channels, s.bytes, s.isFloat, to);
    else std::fill(to, to + size_t(n) * size_t(s.channels), 0.f);
    bad = bad || !ok;
    inFrames_ += n;
    inSlots_ += slots;
  }
  const int ms = std::max(u.u->number_of_packets * slots / kSlotsPerMs, 1);
  badMs_ = bad ? badMs_ + ms : 0;
  seenMs_ = std::min(seenMs_ + ms, 1000000);
  if (bad && seenMs_ > 500) lost_.fetch_add(1);  // 켠 직후에는 빈 묶음이 올 수 있음
}

/// 끝난 짐을 모두 거둠. 입력은 쌓고 바로 다시 맡김. 장치가 사라졌으면 false
bool UsbDirect::drain() {
  for (int got = 0;;) {
    void* done = nullptr;
    const int r = call(USBDEVFS_REAPURBNDELAY, &done);
    if (r == -EAGAIN) return true;
    if (r < 0 || !done) {
      gone_ = true;
      why_ = "unplugged";
      return false;
    }
    Urb& u = *static_cast<Urb*>(static_cast<usbdevfs_urb*>(done)->usercontext);
    u.busy = false;
    (u.out ? outBusy_ : inBusy_)--;
    if (u.out) {
      free_.push_back(&u);
    } else if (!stop_.load(std::memory_order_relaxed)) {
      decode(u);
      if (++got == kInUrbs) lost_.fetch_add(1);  // 그릇이 모두 찼었음 → 그 뒤에 온 소리는 놓침
      if (!submit(u)) return false;
    }
  }
}

/// 한 칸 내보내기 (lr = 좌우 번갈아, nullptr = 조용히)
void UsbDirect::send(const float* lr, int frames) {
  if (free_.empty() || gone_) return;
  Urb& u = *free_.back();
  const UsbStream& s = plan_.out;
  const int fb = s.frameBytes(), n = u.u->number_of_packets, most = s.maxPacket / fb;
  uint8_t* p = u.buf.data();
  int at = 0;
  for (int i = 0; i < n; i++) {
    const int share = packetShare(frames, n, i), put = std::min(share, most);
    for (int k = 0; k < put; k++, p += fb) {
      const float l = lr ? lr[(at + k) * 2] : 0.f, r = lr ? lr[(at + k) * 2 + 1] : 0.f;
      for (int c = 0; c < s.channels; c++) fromFloat(s.channels == 1 ? 0.5f * (l + r) : c == 0 ? l : c == 1 ? r : 0.f, s.bytes, s.isFloat, p + c * s.bytes);
    }
    at += share;
    u.u->iso_frame_desc[i].length = unsigned(put * fb);
  }
  u.u->buffer_length = int(p - u.buf.data());
  if (submit(u)) free_.pop_back();
  else gone_ = true;
}

void UsbDirect::run() {
  hooks_.begin();
  for (int i = 0; i < pacer_.target(); i++) send(nullptr, pacer_.frames());
  for (auto& u : ins_)
    if (!gone_ && !submit(*u)) gone_ = true;
  float gain = 0;  // 켤 때 툭 소리가 나지 않게 0.2초 동안 커짐
  int quiet = 0;
  const double slotMs = double(pacer_.slots()) / kSlotsPerMs;
  while (!stop_.load() && !gone_) {
    if (inFrames_ == 0) {
      pollfd p{fd_, POLLOUT, 0};
      if (poll(&p, 1, 100) == 0) {
        if ((quiet += 100) >= kSilentMs) {
          why_ = "no data";
          break;
        }
        continue;
      }
      if (!drain()) break;
      if (inFrames_ == 0) continue;
    }
    quiet = 0;
    if (badMs_ >= kSilentMs) {
      why_ = "bad packets";
      break;
    }
    const int frames = inFrames_, slots = inSlots_;
    inFrames_ = inSlots_ = 0;
    hooks_.receive(in_.data(), plan_.in.channels, frames, lr_.data());
    for (int i = 0; i < frames && gain < 1; i++) {
      gain = std::min(gain + 1.f / (0.2f * kUsbRate), 1.f);
      lr_[size_t(i) * 2] *= gain;
      lr_[size_t(i) * 2 + 1] *= gain;
    }
    pacer_.push(lr_.data(), frames, slots);
    if (!drain()) break;  // 계산하는 동안 줄이 얼마나 줄었는지
    pacer_.pump(outBusy_, [&](const float* lr, int n) { send(lr, n); });
    breaks_.store(pacer_.breaks());
    dropped_.store(pacer_.dropped());
    target_.store(pacer_.target());
    const double now = double(plan_.in.slots(high_) > kSlotsPerMs ? plan_.in.slots(high_) : kSlotsPerMs) / kSlotsPerMs + outBusy_ * slotMs, old = delay_.load();
    delay_.store(old < 0 ? now : old + (now - old) * 0.01);
  }
  const bool asked = stop_.load();
  // 맡긴 짐을 모두 되찾음
  stop_ = true;
  for (auto* list : {&ins_, &outs_})
    for (auto& u : *list)
      if (u->busy) call(USBDEVFS_DISCARDURB, u->u);
  for (int i = 0; i < 100 && inBusy_ + outBusy_ > 0; i++) {
    void* done = nullptr;
    const int r = call(USBDEVFS_REAPURBNDELAY, &done);
    if (r >= 0 && done) {
      Urb& u = *static_cast<Urb*>(static_cast<usbdevfs_urb*>(done)->usercontext);
      if (u.busy) (u.out ? outBusy_ : inBusy_)--;
      u.busy = false;
      i = 0;
    } else if (r == -EAGAIN) {
      std::this_thread::sleep_for(std::chrono::milliseconds(2));
    } else {
      break;
    }
  }
  if (!asked) hooks_.dead();
}

std::string UsbDirect::health() const {
  char s[260];
  auto one = [&](const UsbStream& x) {
    char b[70];
    std::snprintf(b, sizeof b, "ch%d %s%d/%d every %.3gms", x.channels, x.isFloat ? "f" : "", x.bits, x.bytes * 8, double(x.slots(high_)) / kSlotsPerMs);
    return std::string(b);
  };
  std::snprintf(s, sizeof s, "usb%d %s, queue %d, late %d+%d, skip %d, in %s, out %s", plan_.v2 ? 2 : 1, high_ ? "high" : "full", target_.load(),
                breaks_.load(), lost_.load(), dropped_.load(), one(plan_.in).c_str(), one(plan_.out).c_str());
  return s;
}

}  // namespace ptone
