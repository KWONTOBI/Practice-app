// 안드로이드 Rig 부품(RigIo.hpp) 테스트 (컴퓨터에서 실행): modules/practice-tone/test/run.sh
// 1) 채널 고르기 2) 내 소리 듣기 통: 박자가 어긋나도·장치 시계가 달라도 끊기지 않고 지연이 늘지 않는지
//    + 소리 계산이 벅찬지 재기, 빠른 CPU 코어 고르기
// 3) wav 읽기 (모든 비트 수, 깨진 파일) 4) 샘플레이트 바꾸기 5) 튜너가 나눠 듣는 통(InputTap)
#include "../android/src/main/cpp/RigIo.hpp"
#include "../ios/cpp/InputTap.hpp"

#include <cstdio>
#include <filesystem>
#include <random>
#include <thread>

using namespace ptone;
static int failures = 0;
#define CHECK(cond, ...) \
  do { if (!(cond)) { failures++; std::printf("FAIL %s:%d ", __FILE__, __LINE__); std::printf(__VA_ARGS__); std::printf("\n"); } } while (0)

static void testPicker() {
  const int n = 256;
  std::vector<float> in(n * 4), mono(n);
  auto fill = [&](float a, float b, float c, float d) {
    for (int i = 0; i < n; i++) { const float s = (i & 1) ? 1.f : -1.f; in[i * 4] = a * s; in[i * 4 + 1] = b * s; in[i * 4 + 2] = c * s; in[i * 4 + 3] = d * s; }
  };
  ChannelPicker p;
  fill(0, 0.5f, 0, 0);
  for (int k = 0; k < 10; k++) p.pick(in.data(), 4, n, mono.data());
  CHECK(p.chosen() == 1 && p.channels() == 4 && std::fabs(mono[1] - 0.5f) < 1e-6, "auto → %d", p.chosen());
  fill(0, 0.3f, 0.5f, 0);  // 2배가 안 되면 그대로
  for (int k = 0; k < 50; k++) p.pick(in.data(), 4, n, mono.data());
  CHECK(p.chosen() == 1, "왔다 갔다 하면 안 됨 → %d", p.chosen());
  fill(0, 0, 0.5f, 0);
  for (int k = 0; k < 50; k++) p.pick(in.data(), 4, n, mono.data());
  CHECK(p.chosen() == 1, "3번부터는 내보낸 소리가 돌아오는 자리일 수 있어서 자동으로 안 감 → %d", p.chosen());
  CHECK(p.elsewhere() == 2, "3번에 소리가 있다고 알려 줌 → %d", p.elsewhere());
  fill(0.5f, 0, 0.5f, 0);
  for (int k = 0; k < 50; k++) p.pick(in.data(), 4, n, mono.data());
  CHECK(p.chosen() == 0, "소리 나는 쪽으로 → %d", p.chosen());
  p.setMode(ChannelPicker::kMix);
  fill(0.4f, 0.4f, 0.4f, 0.4f);
  p.pick(in.data(), 4, n, mono.data());
  CHECK(p.chosen() == -1 && std::fabs(mono[1] - 0.4f) < 1e-6, "이름을 모르면 네 채널 다 섞음 %f", mono[1]);
  p.setMode(ChannelPicker::kAuto);  // 평균 → 자동으로 돌아와도 안전
  p.pick(in.data(), 4, n, mono.data());
  CHECK(p.chosen() >= 0, "자동 %d", p.chosen());
  p.setMode(9);  // 없는 채널 → 마지막 채널
  p.pick(in.data(), 4, n, mono.data());
  CHECK(p.chosen() == 3, "없는 채널 %d", p.chosen());
  p.setMode(3);  // 채널이 하나뿐인 장치로 바뀜
  p.pick(in.data(), 1, n, mono.data());
  CHECK(p.chosen() == 0 && p.channels() == 1, "하나 %d", p.chosen());
}

// 두 장치를 흉내: 입력 burst개씩, 출력 burst개씩. ppm = 시계 차이, jitter = 늦게 도착하는 시간(초)
// stall = 켠 지 10초에 한 번 크게 늦음(초). endDelayMs = 마지막 20초 동안 기다리는 소리의 가장 큰 값
static void simulate(const char* name, int inN, int outN, double ppm, double jitter, int maxGaps, double maxDelayMs, double stall = 0, double endDelayMs = 0) {
  MonitorRing ring;
  std::mt19937 rng(7);
  std::uniform_real_distribution<double> d(0, 1);
  const double rate = 48000, secs = stall > 0 ? 260 : 60, f = 220;
  bool stalled = false;
  double endWait = 0;
  std::vector<float> L(inN), out(outN * 2);
  long sent = 0;
  double tIn = 0, tOut = 0.0007, inReady = 0;
  int gaps = 0;
  double maxJump = 0, last = 0, maxWait = 0;
  bool wasSilent = true;
  while (tOut < secs) {
    if (inReady <= tOut) {
      for (int i = 0; i < inN; i++) L[i] = float(0.5 * std::sin(2 * M_PI * f * double(sent + i) / rate));
      sent += inN;
      ring.push(L.data(), L.data(), inN);
      tIn += inN / (rate * (1 + ppm * 1e-6));
      inReady = std::max(tIn + jitter * d(rng), inReady);
      if (stall > 0 && !stalled && tIn > 10) { stalled = true; inReady += stall; }
    } else {
      ring.pop(out.data(), outN);
      if (tOut > 5) maxWait = std::max(maxWait, double(ring.waiting()) / rate * 1000);
      if (tOut > secs - 20) endWait = std::max(endWait, double(ring.waiting()) / rate * 1000);
      bool silent = true;
      for (int i = 0; i < outN; i++) {
        const double v = out[i * 2];
        maxJump = std::max(maxJump, std::fabs(v - last));
        last = v;
        if (v != 0) silent = false;
      }
      if (silent && !wasSilent && tOut > 1) gaps++;
      wasSilent = silent;
      tOut += outN / rate;
    }
  }
  std::printf("    %-34s 끊김 %d, 기다리는 소리 최대 %.1fms, 끝날 때 %.1fms, 가장 큰 튐 %.3f, 여유 %ld\n", name, gaps, maxWait, endWait, maxJump, ring.cushion());
  CHECK(gaps <= maxGaps, "%s 끊김 %d", name, gaps);
  CHECK(ring.breaks() >= gaps, "%s 끊긴 횟수 %d", name, ring.breaks());
  CHECK(maxWait <= maxDelayMs, "%s 지연 %.1fms", name, maxWait);
  if (endDelayMs > 0) CHECK(endWait <= endDelayMs, "%s 끝날 때 지연 %.1fms", name, endWait);
  // 220Hz 0.5 크기 사인의 가장 큰 한 칸 변화 = 0.0144. 부드럽게 이으면 이것보다 조금 큰 정도 ('틱' 소리면 0.3 넘게 튐)
  CHECK(maxJump < 0.06, "%s 튐 %f", name, maxJump);
}

static void testRing() {
  simulate("96/96 정확", 96, 96, 0, 0, 0, 12);
  simulate("96/96 늦게 도착 2ms", 96, 96, 0, 0.002, 4, 16);
  simulate("96/192 시계 +200ppm", 96, 192, 200, 0.0005, 2, 20);
  simulate("192/96 시계 -200ppm", 192, 96, -200, 0.0005, 6, 24);
  simulate("960/240 (느린 길)", 960, 240, 50, 0.003, 1, 30);
  simulate("960/240 입력 시계 -500ppm", 960, 240, -500, 0.003, 2, 32);
  simulate("960/240 입력 시계 +500ppm", 960, 240, 500, 0.003, 1, 34);
  // 한 번 크게 끊겨도 늦어진 채로 굳지 않고 다시 줄어듦 (갤럭시 A17에서 1024개 = 21ms가 그대로 남았음)
  simulate("960/256 한 번 60ms 늦음", 960, 256, 0, 0.002, 1, 90, 0.06, 24);
  simulate("960/256 한 번 15ms 늦음", 960, 256, 0, 0.002, 1, 45, 0.015, 24);
  simulate("240/256 한 번 60ms 늦음", 240, 256, 0, 0.001, 1, 80, 0.06, 10);
  simulate("960/256 자주 10ms 늦음", 960, 256, 0, 0.010, 1, 40);
  // 듣기를 껐다 켜면 옛 소리가 나오지 않음
  MonitorRing r;
  std::vector<float> one(512, 1.f), two(512, 0.25f), out(256);
  for (int i = 0; i < 4; i++) r.push(one.data(), one.data(), 512);
  r.drain();
  for (int i = 0; i < 4; i++) r.push(two.data(), two.data(), 512);
  for (int i = 0; i < 4; i++) { r.pop(out.data(), 128); for (float v : out) CHECK(v <= 0.2501f, "옛 소리 %f", v); }
  // 스레드 두 개: 순서가 섞이거나 깨진 값이 없는지
  MonitorRing t;
  std::atomic<bool> done{false};
  std::thread th([&] {
    std::vector<float> a(64);
    float k = 1;
    for (int j = 0; j < 20000; j++) { for (auto& v : a) v = k++; t.push(a.data(), a.data(), 64); if (j % 8 == 0) std::this_thread::yield(); }
    done = true;
  });
  std::vector<float> o(128);
  bool same = true;
  while (!done) { t.pop(o.data(), 64); for (int i = 0; i < 64; i++) if (o[i * 2] != o[i * 2 + 1]) same = false; }
  th.join();
  CHECK(same, "좌우가 달라짐");
}

static void testLoad() {
  LoadMeter m;
  // 128개씩 계산하는데 96개씩 들어옴 → 한 번은 0, 한 번은 오래. 평균은 40%
  for (int i = 0, fill = 0; i < 2000; i++) {
    fill += 96;
    const int blocks = fill / 128;
    fill %= 128;
    m.add(blocks * 128 / 48000. * 0.4, 96, 48000);
  }
  CHECK(std::fabs(m.load() - 0.4) < 0.02 && !m.heavy(), "평균 %f", m.load());
  m.add(0.05, 96, 48000);  // 어쩌다 한 번 50ms 늦음 → 놀라지 않음
  CHECK(!m.heavy(), "한 번 늦음 %f", m.load());
  for (int i = 0; i < 1000; i++) m.add(0.0018, 96, 48000);  // 계속 90%
  CHECK(m.heavy() && std::fabs(m.load() - 0.9) < 0.02, "벅참 %f", m.load());
  for (int i = 0; i < 2000; i++) m.add(0.0001, 96, 48000);
  CHECK(!m.heavy() && m.peak() > 0.85f, "다시 가벼움 %f, 가장 벅찼던 때 %f", m.load(), m.peak());
  m.add(1, 0, 48000);  // 빈 호출
  m.reset();
  CHECK(m.load() == 0 && m.peak() == 0, "처음부터");

  CHECK(fastCores({400, 400, 400, 400, 400, 400, 1024, 1024}) == 0xC0, "작은 코어 6 + 큰 코어 2");
  CHECK(fastCores({300, 300, 300, 300, 800, 800, 800, 1024}) == 0xF0, "작은 4 + 큰 3 + 가장 큰 1");
  CHECK(fastCores({1024, 1024, 400, 400}) == 0x3, "큰 코어가 앞 번호");
  CHECK(fastCores({500, 500, 500, 500}) == 0, "다 같으면 고르지 않음");
  CHECK(fastCores({400, 400, 400, 1024}) == 0, "빠른 코어가 하나뿐이면 고르지 않음 (그 코어가 바쁘면 더 끊김)");
  CHECK(fastCores({0, 0, 1024, 1024}) == 0 && fastCores({}) == 0, "못 읽었으면 고르지 않음");
}

static std::string dir;
static void le(std::string& s, uint64_t v, int n) { for (int i = 0; i < n; i++) s += char(v >> (8 * i)); }
static std::string wav(int tag, int ch, int sr, int bits, const std::string& data, bool ext = false, uint32_t fakeLen = 0) {
  std::string s = "RIFF";
  le(s, 1000, 4);
  s += "WAVE";
  s += "LIST"; le(s, 3, 4); s += "abc"; s += '\0';  // 홀수 길이 조각은 한 칸 채움
  s += "fmt "; le(s, ext ? 40 : 16, 4);
  le(s, ext ? 0xFFFE : tag, 2); le(s, ch, 2); le(s, sr, 4); le(s, uint64_t(sr) * ch * bits / 8, 4); le(s, ch * bits / 8, 2); le(s, bits, 2);
  if (ext) { le(s, 22, 2); le(s, bits, 2); le(s, 0, 4); le(s, tag, 2); s += std::string(14, 'x'); }
  s += "data"; le(s, fakeLen ? fakeLen : data.size(), 4);
  return s + data;
}
static std::string save(const std::string& s) { const std::string p = dir + "/한글 이름.wav"; std::ofstream(p, std::ios::binary) << s; return p; }

static void testWav() {
  std::vector<std::vector<float>> o;
  double sr = 0;
  const double vals[] = {0.5, -0.5, -1.0, 0.25};
  struct { int tag, bits; } kinds[] = {{1, 8}, {1, 16}, {1, 24}, {1, 32}, {3, 32}, {3, 64}};
  for (auto k : kinds) for (bool ext : {false, true}) {
    std::string d;
    for (double v : vals) for (int c = 0; c < 2; c++) {
      const double x = c ? v / 2 : v;
      if (k.tag == 3 && k.bits == 32) { float f = float(x); d.append(reinterpret_cast<char*>(&f), 4); }
      else if (k.tag == 3) d.append(reinterpret_cast<const char*>(&x), 8);
      else if (k.bits == 8) le(d, uint64_t(std::lround(x * 128) + 128), 1);
      else le(d, uint64_t(int64_t(std::llround(x * std::pow(2.0, k.bits - 1)))), k.bits / 8);
    }
    const std::string why = readWav(save(wav(k.tag, 2, 44100, k.bits, d, ext)), 10, 2, o, sr);
    CHECK(why.empty() && sr == 44100 && o.size() == 2 && o[0].size() == 4, "%d비트 tag %d: %s", k.bits, k.tag, why.c_str());
    if (why.empty()) for (int i = 0; i < 4; i++) CHECK(std::fabs(o[0][i] - vals[i]) < 1e-6 && std::fabs(o[1][i] - vals[i] / 2) < 1e-6, "%d비트 값 %d: %f %f", k.bits, i, o[0][i], o[1][i]);
  }
  const std::string two(8, '\1');
  CHECK(readWav(save(wav(1, 1, 48000, 16, two, false, 0xFFFFFFFF)), 10, 2, o, sr).empty() && o[0].size() == 4, "길이가 잘못 적힌 파일");
  CHECK(readWav(save(wav(1, 1, 48000, 16, "")), 10, 2, o, sr) == "empty", "빈 파일");
  CHECK(readWav(save(wav(1, 1, 4, 16, std::string(200, '\1'))), 10, 2, o, sr) == "tooLong", "너무 김");
  CHECK(readWav(save(wav(85, 1, 48000, 16, two)), 10, 2, o, sr) == "notAudio", "압축 wav");
  CHECK(readWav(save(wav(1, 0, 48000, 16, two)), 10, 2, o, sr) == "notAudio", "채널 0");
  CHECK(readWav(save("ID3 mp3"), 10, 2, o, sr) == "notAudio", "mp3");
  CHECK(readWav(dir + "/none.wav", 10, 2, o, sr) == "notAudio", "없는 파일");
  const std::string whole = wav(1, 2, 48000, 24, std::string(60, '\3'), true);
  for (size_t i = 0; i < whole.size(); i++) readWav(save(whole.substr(0, i)), 10, 2, o, sr);  // 어디서 잘려도 멈추지 않음
  std::mt19937 rng(3);
  for (int k = 0; k < 3000; k++) { std::string s = whole; for (int j = 0; j < 4; j++) s[rng() % s.size()] = char(rng()); readWav(save(s), 10, 2, o, sr); }
}

static void testResample() {
  for (auto [from, to] : {std::pair{44100., 48000.}, {96000., 48000.}, {48000., 44100.}, {22050., 48000.}}) {
    const size_t n = size_t(from / 2);
    std::vector<float> x(n);
    for (size_t i = 0; i < n; i++) x[i] = float(std::sin(2 * M_PI * 1000 * double(i) / from));
    const auto y = resample(x, from, to);
    CHECK(std::labs(long(y.size()) - long(to / 2)) <= 1, "길이 %zu", y.size());
    double e = 0;
    for (size_t i = 2000; i + 2000 < y.size(); i++) e = std::max(e, std::fabs(y[i] - std::sin(2 * M_PI * 1000 * double(i) / to)));
    CHECK(e < 1e-3, "%.0f→%.0f 오차 %g", from, to, e);
  }
  std::vector<float> hi(48000);  // 바꾼 뒤에 담을 수 없는 높은 소리(30kHz)는 막음
  for (size_t i = 0; i < hi.size(); i++) hi[i] = float(std::sin(2 * M_PI * 30000 * double(i) / 96000));
  const auto y = resample(hi, 96000, 48000);
  float m = 0;
  for (size_t i = 1000; i + 1000 < y.size(); i++) m = std::max(m, std::fabs(y[i]));
  CHECK(m < 1e-3, "높은 소리가 샘 %g", m);
}

static void testTap() {
  InputTap tap;
  std::vector<float> in(1000), out(InputTap::kFrames + 10);
  float next = 0;
  auto push = [&] { for (auto& v : in) v = next++; tap.push(in.data(), int(in.size())); };
  push();
  CHECK(tap.available() == 0 && tap.read(out.data(), 10) == 0, "꺼져 있으면 안 쌓임");
  tap.set(true);
  push();
  CHECK(tap.read(out.data(), 300) == 300 && out[0] == 1000 && out[299] == 1299, "켠 뒤의 소리만 차례로 %f", out[0]);
  CHECK(tap.read(out.data(), out.size()) == 700 && out[699] == 1999, "나머지");
  for (int i = 0; i < 100; i++) push();  // 아무도 안 읽음 → 넘치면 새 것을 버리고, 읽으면 다시 이어짐
  CHECK(tap.read(out.data(), out.size()) == InputTap::kFrames && out[0] == 2000, "가득 참");
  push();
  CHECK(tap.read(out.data(), out.size()) == 1000 && out[999] == next - 1, "다시 이어짐");
  push();
  tap.set(false);
  CHECK(tap.available() == 0, "끔");
  tap.set(true);
  CHECK(tap.available() == 0, "다시 켜면 옛 소리는 없음");

  // 두 스레드에서 동시에: 빠지거나 섞이는 소리가 없어야 함
  InputTap t2;
  t2.set(true);
  std::atomic<bool> done{false};
  constexpr int kTotal = 300000;
  std::thread w([&] {
    std::vector<float> b(256);
    for (int i = 0; i < kTotal;) {
      while (t2.available() > InputTap::kFrames - 1000) std::this_thread::yield();
      for (auto& v : b) v = float(i++);
      t2.push(b.data(), 256);
    }
    done = true;
  });
  float want = 0;
  bool good = true;
  for (;;) {
    const bool last = done;
    const size_t m = t2.read(out.data(), 777);
    for (size_t i = 0; i < m; i++) good = good && out[i] == want++;
    if (last && !m) break;
  }
  w.join();
  CHECK(good && want >= kTotal, "두 스레드 %f", want);
}

int main() {
  dir = (std::filesystem::temp_directory_path() / ("rigio" + std::to_string(std::random_device{}()))).string();
  std::filesystem::create_directories(dir);
  testPicker();
  testRing();
  testLoad();
  testWav();
  testResample();
  testTap();
  std::filesystem::remove_all(dir);
  std::printf(failures ? "RigIo 실패 %d개\n" : "ok  RigIo: 채널 고르기·내 소리 듣기 통·계산이 벅찬지 재기·빠른 코어·wav 읽기·샘플레이트 바꾸기·튜너 통\n", failures);
  return failures ? 1 : 0;
}
