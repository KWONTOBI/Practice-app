// 🔌 USB 직접 연결(안드로이드) 테스트 (컴퓨터에서 실행): modules/practice-tone/test/run.sh
// 1) 설명표 읽기(규격 1·2, 깨진 것) 2) 숫자 형식 바꾸기 3) 줄 세우기(끊김·밀림·줄이기)
// 4) 가짜 인터페이스(리눅스의 usbfs를 흉내)로 진짜 코드를 돌려서: 소리가 그대로 나오는지, 뽑으면 멈추는지, 다 돌려주는지
#include <linux/usbdevice_fs.h>
#include <poll.h>
#include <sys/ioctl.h>

#include <chrono>
#include <cstdarg>
#include <cstdio>
#include <deque>
#include <map>
#include <mutex>
#include <random>
#include <thread>

int fakeIoctl(int fd, unsigned long what, ...);
int fakePoll(pollfd* p, nfds_t n, int ms);
#define ioctl fakeIoctl
#define poll fakePoll
#include "../android/src/main/cpp/UsbDirect.cpp"
#undef ioctl
#undef poll

using namespace ptone;
static int failures = 0;
#define CHECK(cond, ...) \
  do { if (!(cond)) { failures++; std::printf("FAIL %s:%d ", __FILE__, __LINE__); std::printf(__VA_ARGS__); std::printf("\n"); } } while (0)

using Bytes = std::vector<uint8_t>;
static void add(Bytes& b, Bytes x) {
  x[0] = uint8_t(x.size());
  b.insert(b.end(), x.begin(), x.end());
}
static void head(Bytes& b) {
  add(b, Bytes{0, 1, 0, 2, 0, 0, 0, 64, 1, 2, 3, 4, 0, 1, 1, 2, 3, 1});
  add(b, Bytes{0, 2, 0, 0, 4, 1, 0, 0x80, 50});
}
/** 규격 1: 느린 USB, 입력 1채널 24비트, 출력 2채널 16비트와 24비트 */
static Bytes uac1(int inRate = 48000) {
  Bytes b;
  head(b);
  add(b, {0, 4, 0, 0, 0, 1, 1, 0, 0});
  add(b, {0, 0x24, 1, 0, 1, 9, 0, 2, 1, 2});
  auto stream = [&](int i, int alt, int ep, int ch, int bytes, int rate, int mps) {
    add(b, {0, 4, uint8_t(i), 0, 0, 1, 2, 0, 0});
    add(b, {0, 4, uint8_t(i), uint8_t(alt), 1, 1, 2, 0, 0});
    add(b, {0, 0x24, 1, 1, 1, 1, 0});
    add(b, {0, 0x24, 2, 1, uint8_t(ch), uint8_t(bytes), uint8_t(bytes * 8), 2, 0x44, 0xac, 0, uint8_t(rate), uint8_t(rate >> 8), uint8_t(rate >> 16)});
    add(b, {0, 5, uint8_t(ep), 5, uint8_t(mps), uint8_t(mps >> 8), 1, 0, 0});
    add(b, {0, 0x25, 1, 1, 0, 0, 0});
  };
  stream(1, 1, 0x01, 2, 2, 48000, 200);
  stream(1, 2, 0x01, 2, 3, 48000, 300);
  stream(2, 1, 0x82, 1, 3, inRate, 150);
  add(b, {0, 4, 3, 0, 1, 3, 0, 0, 0});  // 소리가 아닌 것 (건드리면 안 됨)
  add(b, {0, 5, 0x83, 3, 8, 0, 10});
  return b;
}
/** 규격 2: 빠른 USB, 입력 4채널·출력 2채널 32비트 칸에 24비트, 시계 고르기를 거침, 맞춤용 주소도 있음 */
static Bytes uac2(int interval = 1) {
  Bytes b;
  head(b);
  add(b, {0, 4, 0, 0, 0, 1, 1, 0x20, 0});
  add(b, {0, 0x24, 1, 0, 2, 8, 60, 0, 0});
  add(b, {0, 0x24, 10, 0x29, 3, 7, 0, 0});
  add(b, {0, 0x24, 11, 0x28, 1, 0x29, 3, 0});
  add(b, {0, 0x24, 2, 2, 1, 1, 0, 0x28, 2, 3, 0, 0, 0, 0, 0, 0, 0});
  add(b, {0, 0x24, 3, 20, 1, 3, 0, 2, 0x28, 0, 0, 0});
  add(b, {0, 0x24, 2, 1, 1, 2, 0, 0x28, 4, 15, 0, 0, 0, 0, 0, 0, 0});
  add(b, {0, 0x24, 3, 22, 1, 1, 0, 1, 0x28, 0, 0, 0});
  auto stream = [&](int i, int term, int ep, int ch, bool feedback) {
    const int mps = ch * 4 * (7 << (interval - 1));
    add(b, {0, 4, uint8_t(i), 0, 0, 1, 2, 0x20, 0});
    add(b, {0, 4, uint8_t(i), 1, uint8_t(feedback ? 2 : 1), 1, 2, 0x20, 0});
    add(b, {0, 0x24, 1, uint8_t(term), 0, 1, 1, 0, 0, 0, uint8_t(ch), 0, 0, 0, 0, 0});
    add(b, {0, 0x24, 2, 1, 4, 24});
    if (feedback) add(b, {0, 5, 0x85, 0x11, 4, 0, 4});
    add(b, {0, 5, uint8_t(ep), 5, uint8_t(mps), uint8_t(mps >> 8), uint8_t(interval)});
    add(b, {0, 0x25, 1, 0, 0, 0, 0, 0});
  };
  stream(1, 2, 0x01, 2, true);
  stream(2, 22, 0x81, 4, false);
  return b;
}

static void testParse() {
  UsbPlan p;
  auto b = uac1();
  std::string why = parseUsbAudio(b.data(), b.size(), p);
  CHECK(why.empty() && !p.v2 && p.control == 0 && p.ifaces == (std::vector<int>{0, 1, 2}), "규격 1: %s", why.c_str());
  CHECK(p.in.iface == 2 && p.in.alt == 1 && p.in.ep == 0x82 && p.in.channels == 1 && p.in.bytes == 3 && p.in.setRate && p.in.slots(false) == 8, "규격 1 입력");
  CHECK(p.out.iface == 1 && p.out.alt == 2 && p.out.ep == 1 && p.out.channels == 2 && p.out.bits == 24 && p.out.maxPacket == 300, "규격 1 출력은 24비트로");
  b = uac1(44100);
  CHECK(parseUsbAudio(b.data(), b.size(), p) == "no 48k", "48kHz가 안 되면 안 씀");
  b = uac2();
  why = parseUsbAudio(b.data(), b.size(), p);
  CHECK(why.empty() && p.v2 && p.in.clock == 0x29 && p.out.clock == 0x29, "규격 2 시계 %x %x %s", p.in.clock, p.out.clock, why.c_str());
  CHECK(p.in.channels == 4 && p.in.bytes == 4 && p.in.bits == 24 && p.out.ep == 1 && p.out.channels == 2 && p.in.slots(true) == 1, "규격 2 형식");
  CHECK(parseUsbAudio(b.data(), 18, p) == "no audio" && parseUsbAudio(nullptr, 0, p) == "no audio", "소리 기기가 아님");
  // 잘리거나 깨진 설명표에도 죽지 않음 (주소 검사와 함께)
  std::mt19937 rng(7);
  for (const auto& good : {uac1(), uac2()}) {
    for (size_t n = 0; n <= good.size(); n++) {
      const Bytes cut(good.begin(), good.begin() + long(n));
      parseUsbAudio(cut.data(), cut.size(), p);
    }
    for (int k = 0; k < 20000; k++) {
      Bytes x = good;
      for (int j = 0; j < 4; j++) x[rng() % x.size()] = uint8_t(rng());
      if (parseUsbAudio(x.data(), x.size(), p).empty()) CHECK(p.in.frameBytes() > 0 && p.out.frameBytes() > 0 && p.in.maxPacket > 0, "이상한 계획");
    }
  }
}

static void testConvert() {
  for (const int bytes : {2, 3, 4}) {
    for (const float x : {0.f, 0.5f, -0.5f, 0.999f, -1.f, 0.0123f}) {
      uint8_t b[4] = {};
      float y = 9;
      fromFloat(x, bytes, false, b);
      toFloat(b, 1, bytes, false, &y);
      CHECK(std::fabs(x - y) < 4e-5f, "%d바이트 %f → %f", bytes, double(x), double(y));
    }
    uint8_t b[4] = {};
    float y = 0;
    fromFloat(3.f, bytes, false, b);
    toFloat(b, 1, bytes, false, &y);
    CHECK(y > 0.99f && y <= 1.f, "너무 크면 뒤집히지 않고 잘림 %f", double(y));
    fromFloat(NAN, bytes, false, b);
    toFloat(b, 1, bytes, false, &y);
    CHECK(y == 0.f, "숫자가 아니면 0");
  }
  uint8_t b[4];
  float y = 0;
  fromFloat(0.25f, 4, true, b);
  toFloat(b, 1, 4, true, &y);
  CHECK(y == 0.25f, "실수 형식");
  int sum = 0;
  for (int i = 0; i < 8; i++) sum += packetShare(49, 8, i);
  CHECK(sum == 49, "나눠 담은 합 %d", sum);
}

/** 1ms마다 하나씩 나가는 줄을 흉내. late(t) = 그때 계산이 늦은 ms */
struct PaceSim {
  UsbPacer p;
  int busy = 4, silent = 0, emitted = 0, maxBusy = 0;
  float want = 0;
  bool jump = false;
  std::vector<float> in = std::vector<float>(96 * 200);
  void step(int ms) {  // ms어치가 한꺼번에 들어옴 (그동안 ms개가 나감)
    busy = std::max(busy - ms, 0);
    std::fill(in.begin(), in.begin() + ms * 96, 0.5f);
    p.push(in.data(), ms * 48, ms * 8);
    p.pump(busy, [&](const float* lr, int n) {
      busy++;
      emitted += n;
      if (!lr) silent++;
      else for (int i = 0; i < n * 2; i++) jump = jump || std::fabs(lr[i] - 0.5f) > 1e-5f;
    });
    maxBusy = std::max(maxBusy, busy);
  }
};
static void testPacer() {
  PaceSim s;
  s.p.reset(8);
  for (int i = 0; i < 9000; i++) s.step(1);
  CHECK(s.p.breaks() == 0 && s.busy == 4 && s.silent == 0 && s.emitted == 9000 * 48, "늘 같은 길이: 끊김 %d 줄 %d", s.p.breaks(), s.busy);
  for (int i = 0; i < 30000; i++) s.step(1);
  CHECK(s.busy == 3 && s.p.target() == 3 && s.p.breaks() == 0 && !s.jump, "넉넉하면 3까지 줄고 튀지 않음 → %d", s.busy);
  s.step(6);  // 6ms 늦음
  CHECK(s.p.breaks() == 1 && s.busy == 7 && s.p.target() == 7, "끊기면 멈춘 만큼 늘림: %d번 %d", s.p.breaks(), s.busy);
  for (int i = 0; i < 100; i++) s.step(1);
  CHECK(s.busy == 7 && s.p.breaks() == 1, "그 뒤로 안정");
  s.step(200);  // 앱이 통째로 멈춘 것
  CHECK(s.p.target() == 8, "아주 크게 멈춘 것에는 맞추지 않음 %d", s.p.target());
  // 갤럭시 A17에서 본 모양: 20초에 한 번쯤 8ms 멈칫 (20분)
  PaceSim a;
  a.p.reset(8);
  for (int i = 0; i < 60; i++) { for (int k = 0; k < 20000; k++) a.step(1); a.step(8); }
  CHECK(a.p.breaks() <= 2 && a.busy <= 10 && !a.jump, "가끔 멈칫해도 한두 번만 끊김: %d번 줄 %d", a.p.breaks(), a.busy);
  // 드물게(90초에 한 번) 멈칫하면 줄였다가 또 끊기기를 되풀이하지 않아야 함 (1시간)
  PaceSim r;
  r.p.reset(8);
  for (int i = 0; i < 40; i++) { for (int k = 0; k < 90000; k++) r.step(1); r.step(8); }
  std::printf("     8ms 멈칫: 20초마다 20분 %d번, 90초마다 1시간 %d번 끊김\n", a.p.breaks(), r.p.breaks());
  CHECK(r.p.breaks() <= 4, "드물게 멈칫 1시간: %d번", r.p.breaks());
  // 껐다 켜면 찾아 둔 길이에서 시작하고, 바로 줄이지 않음
  PaceSim g;
  g.p.reset(8, 9);
  g.busy = 9;
  for (int i = 0; i < 30000; i++) g.step(1);
  CHECK(g.busy == 9 && g.p.breaks() == 0, "기억한 길이로 시작 %d", g.busy);
  // 다시 조용해지면 결국 줄어듦
  for (int i = 0; i < 6000000; i++) r.step(1);
  CHECK(r.busy <= 5, "오래 조용하면 줄어듦 %d", r.busy);
  for (int i = 0; i < 40; i++) { s.step(9); for (int k = 0; k < 50; k++) s.step(1); }
  CHECK(s.p.target() >= 10 && s.p.target() <= UsbPacer::kMax && s.maxBusy <= UsbPacer::kMax + 2, "계속 늦으면 버틸 만큼 늘어남 %d", s.p.target());
  const int b = s.p.breaks();
  for (int i = 0; i < 40; i++) { s.step(9); for (int k = 0; k < 50; k++) s.step(1); }
  CHECK(s.p.breaks() <= b + 1, "늘어난 뒤에는 안 끊김 %d → %d", b, s.p.breaks());
}

// ---------- 가짜 인터페이스
struct FakeUsb {
  std::mutex m;
  Bytes desc;
  bool high = true, unplugged = false, noDriver = false, stallRate = false, silent = false;
  int rate = 48000, refuseClaim = -1;
  std::map<int, int> driver, claimed, alt;  // 인터페이스 → 안드로이드가 잡음 / 우리가 잡음 / 상태
  std::vector<std::string> log;
  std::deque<usbdevfs_urb*> in, out, done;
  std::chrono::steady_clock::time_point t0;
  long ms = 0;
  float phase = 0;
  int inCh = 0, inBytes = 0, outCh = 0, outBytes = 0, inFrames = 0, starved = 0, sent = 0;
  std::vector<float> heard;
  std::chrono::steady_clock::time_point firstIn{}, firstOut{};

  void reset(Bytes d, bool hs) {
    UsbPlan p;
    parseUsbAudio(d.data(), d.size(), p);
    desc = std::move(d);
    high = hs;
    unplugged = noDriver = stallRate = silent = false;
    rate = 48000;
    refuseClaim = -1;
    driver.clear();
    claimed.clear();
    alt.clear();
    log.clear();
    in.clear();
    out.clear();
    done.clear();
    heard.clear();
    ms = 0;
    phase = 0;
    starved = sent = 0;
    inCh = p.in.channels;
    inBytes = p.in.bytes;
    outCh = p.out.channels;
    outBytes = p.out.bytes;
    for (int i : p.ifaces) driver[i] = 1;
    t0 = std::chrono::steady_clock::now();
  }
  /** 지난 시간만큼 1ms씩 진행: 입력 그릇 하나를 채우고 출력 하나를 내보냄 */
  void advance() {
    const long now = long(std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - t0).count());
    for (; ms < now; ms++) {
      if (silent) continue;
      if (!in.empty()) {
        auto* u = in.front();
        in.pop_front();
        auto* p = static_cast<uint8_t*>(u->buffer);
        const int per = 48 / u->number_of_packets;
        for (int k = 0; k < u->number_of_packets; k++) {
          for (int i = 0; i < per; i++, phase += 1.f)
            for (int c = 0; c < inCh; c++) fromFloat(c == 0 ? 0.5f * std::sin(phase * 0.05f) : 0.f, inBytes, false, p + (i * inCh + c) * inBytes);
          u->iso_frame_desc[k].actual_length = unsigned(per * inCh * inBytes);
          u->iso_frame_desc[k].status = 0;
          p += u->iso_frame_desc[k].length;
        }
        done.push_back(u);
      }
      if (!out.empty()) {
        auto* u = out.front();
        out.pop_front();
        const int n = u->buffer_length / (outCh * outBytes);
        unsigned total = 0;
        for (int k = 0; k < u->number_of_packets; k++) total += u->iso_frame_desc[k].length;
        CHECK(int(total) == u->buffer_length, "묶음의 합과 전체 길이가 다름");
        std::vector<float> f(size_t(n * outCh));
        toFloat(static_cast<uint8_t*>(u->buffer), n * outCh, outBytes, false, f.data());
        for (int i = 0; i < n; i++) heard.push_back(f[size_t(i * outCh)]);
        sent++;
        done.push_back(u);
      } else if (sent) {
        starved++;
      }
    }
  }
};
static FakeUsb usb;

int fakePoll(pollfd*, nfds_t, int wait) {
  for (int i = 0; i <= wait * 5; i++) {
    {
      std::lock_guard<std::mutex> l(usb.m);
      usb.advance();
      if (usb.unplugged || !usb.done.empty()) return 1;
    }
    std::this_thread::sleep_for(std::chrono::microseconds(200));
  }
  return 0;
}
int fakeIoctl(int, unsigned long what, ...) {
  va_list va;
  va_start(va, what);
  void* arg = va_arg(va, void*);
  va_end(va);
  std::lock_guard<std::mutex> l(usb.m);
  auto fail = [](int e) { errno = e; return -1; };
  if (usb.unplugged && what != USBDEVFS_REAPURBNDELAY) return fail(ENODEV);
  switch (what) {
    case USBDEVFS_GET_SPEED: return usb.high ? 3 : 2;
    case USBDEVFS_GETDRIVER: return usb.driver[int(static_cast<usbdevfs_getdriver*>(arg)->interface)] ? 0 : fail(ENODATA);
    case USBDEVFS_IOCTL: {
      auto* d = static_cast<usbdevfs_ioctl*>(arg);
      const bool connect = d->ioctl_code == USBDEVFS_CONNECT;
      if (connect) CHECK(!usb.claimed[d->ifno], "잡은 채로 돌려줌 %d", d->ifno);
      if (connect && usb.driver[0] == 0) CHECK(d->ifno == 0, "소리 조절용부터 돌려줘야 함");
      usb.log.push_back((connect ? "+" : "-") + std::to_string(d->ifno));
      usb.driver[d->ifno] = connect;
      return connect;
    }
    case USBDEVFS_CLAIMINTERFACE: {
      const int i = int(*static_cast<unsigned*>(arg));
      if (usb.driver[i] || usb.refuseClaim == i) return fail(EBUSY);
      usb.claimed[i] = 1;
      return 0;
    }
    case USBDEVFS_RELEASEINTERFACE: usb.claimed[int(*static_cast<unsigned*>(arg))] = 0; return 0;
    case USBDEVFS_SETINTERFACE: {
      auto* a = static_cast<usbdevfs_setinterface*>(arg);
      if (!usb.claimed[int(a->interface)]) return fail(EINVAL);
      usb.alt[int(a->interface)] = int(a->altsetting);
      return 0;
    }
    case USBDEVFS_CONTROL: {
      auto* c = static_cast<usbdevfs_ctrltransfer*>(arg);
      if (usb.stallRate) return fail(EPIPE);
      if (c->bRequestType & 0x80)
        for (int i = 0; i < c->wLength; i++) static_cast<uint8_t*>(c->data)[i] = uint8_t(i < 3 ? usb.rate >> (8 * i) : 0);
      return c->wLength;
    }
    case USBDEVFS_SUBMITURB: {
      usb.advance();
      auto* u = static_cast<usbdevfs_urb*>(arg);
      (u->endpoint & 0x80 ? usb.in : usb.out).push_back(u);
      return 0;
    }
    case USBDEVFS_DISCARDURB: {
      auto* u = static_cast<usbdevfs_urb*>(arg);
      for (auto* q : {&usb.in, &usb.out}) {
        const auto it = std::find(q->begin(), q->end(), u);
        if (it == q->end()) continue;
        q->erase(it);
        usb.done.push_back(u);
        return 0;
      }
      return fail(EINVAL);
    }
    case USBDEVFS_REAPURBNDELAY: {
      if (!usb.unplugged) usb.advance();
      if (usb.done.empty()) return fail(usb.unplugged ? ENODEV : EAGAIN);
      *static_cast<void**>(arg) = usb.done.front();
      usb.done.pop_front();
      return 0;
    }
    default: return fail(ENOTTY);
  }
}

static bool allBack() {
  std::lock_guard<std::mutex> l(usb.m);
  for (auto& [i, v] : usb.claimed)
    if (v) return false;
  for (auto& [i, v] : usb.driver)
    if (!v && i < 3) return false;
  return usb.in.empty() && usb.out.empty();
}
static void nap(int ms) { std::this_thread::sleep_for(std::chrono::milliseconds(ms)); }

static void testStream(const char* name, const Bytes& desc, bool high) {
  usb.reset(desc, high);
  UsbDirect d;
  std::atomic<int> died{0}, began{0};
  UsbDirect::Hooks h;
  h.receive = [](const float* in, int ch, int frames, float* out) {
    for (int i = 0; i < frames; i++) out[i * 2] = out[i * 2 + 1] = in[i * ch];
  };
  h.begin = [&] { began++; };
  h.dead = [&] { died++; };
  const std::string why = d.start(3, desc, h);
  CHECK(why.empty(), "%s 켜기: %s", name, why.c_str());
  nap(1200);
  const double delay = d.delayMs();
  const std::string health = d.health();
  d.stop();
  CHECK(began == 1 && died == 0 && allBack(), "%s 끄기: 다 돌려줘야 함", name);
  // 들은 소리가 넣은 사인파 그대로인지 (켜지는 0.2초 뒤, 이웃한 셋의 관계로)
  int wrong = 0, seen = 0;
  for (size_t i = 48 * 500; i + 2 < usb.heard.size(); i++, seen++)
    if (std::fabs(usb.heard[i + 2] - 2 * std::cos(0.05f) * usb.heard[i + 1] + usb.heard[i]) > 1e-3f) wrong++;
  // 컴퓨터가 바빠서 진짜로 늦을 수 있음 → 끊긴 횟수만큼은 봐줌
  CHECK(seen > 48 * 300 && wrong <= 12 * (d.breaks() + usb.starved), "%s 소리: %d개 가운데 %d개 다름 (끊김 %d)", name, seen, wrong, d.breaks());
  CHECK(delay > 2 && delay < 20, "%s 늦음 %.1fms", name, delay);
  std::printf("     %s: %.1fms, %s\n", name, delay, health.c_str());
}

static void testTrouble() {
  const Bytes desc = uac2();
  UsbDirect::Hooks h;
  std::atomic<int> died{0};
  h.receive = [](const float*, int, int frames, float* out) { std::fill(out, out + frames * 2, 0.f); };
  h.begin = [] {};
  h.dead = [&] { died++; };
  UsbDirect d;
  usb.reset(desc, true);
  usb.refuseClaim = 2;
  CHECK(d.start(3, desc, h) == "claim 16" && allBack(), "못 잡으면 다 돌려줌");
  usb.reset(desc, true);
  usb.rate = 44100;
  CHECK(d.start(3, desc, h) == "rate 44100" && allBack(), "48kHz로 안 바뀌면 안 씀");
  usb.reset(desc, true);
  usb.stallRate = true;
  CHECK(d.start(3, desc, h).empty(), "샘플레이트를 바꿀 수 없는 기기도 써 봄");
  d.stop();
  CHECK(allBack(), "돌려줌");
  usb.reset(desc, true);
  CHECK(d.start(3, desc, h).empty(), "켜기");
  nap(100);
  { std::lock_guard<std::mutex> l(usb.m); usb.unplugged = true; }
  for (int i = 0; i < 100 && !died; i++) nap(10);
  CHECK(died == 1 && d.why() == "unplugged", "뽑으면 알림: %s", d.why().c_str());
  d.stop();
  died = 0;
  usb.reset(desc, true);
  CHECK(d.start(3, desc, h).empty(), "뽑은 뒤 다시 켜기");
  nap(50);
  { std::lock_guard<std::mutex> l(usb.m); usb.silent = true; }
  for (int i = 0; i < 300 && !died; i++) nap(10);
  CHECK(died == 1 && d.why() == "no data", "소식이 없으면 알림: %s", d.why().c_str());
  d.stop();
  CHECK(allBack(), "돌려줌");
}

int main() {
  testParse();
  testConvert();
  testPacer();
  testStream("규격 1", uac1(), false);
  testStream("규격 2", uac2(), true);
  testStream("규격 2, 1ms씩", uac2(4), true);
  testTrouble();
  std::printf(failures ? "usb_audio_test: 실패 %d개\n" : "ok  USB 직접 연결 (설명표·형식·줄 세우기·가짜 인터페이스)\n", failures);
  return failures ? 1 : 0;
}
