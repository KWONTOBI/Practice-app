// 🎧 내 소리 듣기 통(LiveRing.hpp) 테스트 (컴퓨터에서 실행): modules/practice-tone/test/run.sh
// 아이폰처럼 같은 양씩 오갈 때는 지연이 늘지 않고, 맥처럼 입력이 한꺼번에 들어와도 지직거리지 않는지
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <random>
#include <thread>
#include <vector>

#include "../ios/cpp/LiveRing.hpp"

using ptone::LiveRing;

static int failures = 0;
#define CHECK(cond, ...) \
  do { if (!(cond)) { failures++; std::printf("실패 (%s:%d) ", __FILE__, __LINE__); std::printf(__VA_ARGS__); std::printf("\n"); } } while (0)

struct Case {
  const char *name;
  int in, out;          // 한 번에 들어오고 나가는 양
  double ppm;           // 입력 시계가 빠른 정도
  double jitter;        // 입력이 늦게 도착하는 시간 (초, 최대)
  size_t spare;         // 처음 여유
  int maxGaps;          // 60초 동안 끊겨도 되는 횟수
  int maxLateGaps;      // 처음 5초가 지난 뒤에 끊겨도 되는 횟수
  double maxWaitMs;     // 빼고 나서 남아 있는 소리(= 늘어난 지연)의 최대
};

static void simulate(const Case &c) {
  LiveRing ring;
  ring.reset(c.spare);
  std::mt19937 rng(7);
  std::uniform_real_distribution<double> d(0, 1);
  const double rate = 48000, secs = 60, f = 220;
  std::vector<float> in(size_t(c.in)), L(size_t(c.out)), R(size_t(c.out));
  long sent = 0;
  double tIn = 0, tOut = 0.0003, ready = 0, maxJump = 0, last = 0, maxWait = 0;
  int gaps = 0, late = 0;
  while (tOut < secs) {
    if (ready <= tOut) {
      for (int i = 0; i < c.in; i++) in[size_t(i)] = float(0.5 * std::sin(2 * M_PI * f * double(sent + i) / rate));
      sent += c.in;
      ring.push(in.data(), in.data(), c.in);
      tIn += c.in / (rate * (1 + c.ppm * 1e-6));
      ready = std::max(tIn + c.jitter * d(rng), ready);
      continue;
    }
    const int before = ring.gaps();
    ring.pop(L.data(), R.data(), c.out);
    if (ring.gaps() != before) { gaps++; if (tOut > 5) late++; }
    if (tOut > 5) maxWait = std::max(maxWait, double(ring.waiting()) / rate * 1000);
    for (int i = 0; i < c.out; i++) {
      maxJump = std::max(maxJump, std::fabs(double(L[size_t(i)]) - last));
      last = L[size_t(i)];
    }
    tOut += c.out / rate;
  }
  std::printf("    %-30s 끊김 %d번 (5초 뒤 %d번), 남아 있는 소리 최대 %.1fms, 가장 큰 튐 %.3f\n", c.name, gaps, late, maxWait, maxJump);
  CHECK(gaps <= c.maxGaps, "%s 끊김 %d", c.name, gaps);
  CHECK(late <= c.maxLateGaps, "%s 5초 뒤 끊김 %d", c.name, late);
  CHECK(maxWait <= c.maxWaitMs, "%s 지연 %.1fms", c.name, maxWait);
  // 220Hz 0.5 크기 사인의 가장 큰 한 칸 변화 = 0.0144. '틱' 소리면 0.3 넘게 튐
  CHECK(maxJump < 0.06, "%s 튐 %f", c.name, maxJump);
}

int main() {
  // 아이폰: 한 박자로 같은 양씩 → 끊김도, 늘어난 지연도 0
  simulate({"아이폰 256/256", 256, 256, 0, 0, 0, 0, 0, 0.01});
  simulate({"아이폰 240/240", 240, 240, 0, 0, 0, 0, 0, 0.01});
  simulate({"아이폰 1024/1024 (화면 잠금)", 1024, 1024, 0, 0, 0, 0, 0, 0.01});
  // 맥: 입력이 한꺼번에, 출력은 조금씩 (예전 통은 1024/128에서 1초에 187번 튀었음)
  const int ins[] = {128, 256, 512, 1024, 2048, 4096}, outs[] = {128, 256, 512, 1024, 2048};
  for (int a : ins)
    for (int b : outs) {
      char name[64];
      std::snprintf(name, sizeof name, "맥 %d/%d 시계 +60ppm", a, b);
      simulate({name, a, b, 60, 0.001, 256, 4, 1, (a + 1024) / 48.0});
      std::snprintf(name, sizeof name, "맥 %d/%d 시계 -60ppm", a, b);
      simulate({name, a, b, -60, 0.001, 256, 4, 1, (a + 1024) / 48.0});
    }
  simulate({"맥 4800/512 (0.1초씩)", 4800, 512, 30, 0.004, 256, 4, 1, 125});
  simulate({"많이 늦게 도착 10ms", 512, 256, 20, 0.010, 256, 5, 1, 60});

  // 듣기를 껐다 켜면 옛 소리가 나오지 않음 (되돌아갈 때도)
  {
    LiveRing r;
    r.reset(256);
    std::vector<float> one(512, 1.f), two(512, 0.25f), L(128), R(128);
    for (int i = 0; i < 6; i++) r.push(one.data(), one.data(), 512);
    r.drain();
    for (int i = 0; i < 2000; i++) {
      if (i % 4 == 0) r.push(two.data(), two.data(), 512);
      r.pop(L.data(), R.data(), 128);
      for (float v : L) CHECK(v <= 0.2501f, "옛 소리 %f", double(v));
      if (failures) break;
    }
  }
  // 입력이 멈춰도 조용하고, 다시 오면 다시 들림
  {
    LiveRing r;
    r.reset(0);
    std::vector<float> a(256, 0.5f), L(256), R(256);
    r.push(a.data(), a.data(), 256);
    r.pop(L.data(), R.data(), 256);
    for (int i = 0; i < 10; i++) r.pop(L.data(), R.data(), 256);
    CHECK(L[0] == 0 && L[255] == 0, "멈췄는데 소리가 남");
    CHECK(r.gaps() == 1, "멈춘 동안은 한 번만 셈 %d", r.gaps());
    for (int i = 0; i < 4; i++) { r.push(a.data(), a.data(), 256); r.pop(L.data(), R.data(), 256); }
    CHECK(L[255] == 0.5f, "다시 들려야 함 %f", double(L[255]));
  }
  // 스레드 두 개: 좌우가 어긋나거나 순서가 깨지지 않는지
  {
    LiveRing r;
    r.reset(64);
    std::atomic<bool> done{false};
    std::thread th([&] {
      std::vector<float> a(64);
      float k = 1;
      for (int j = 0; j < 20000; j++) {
        for (auto &v : a) v = k++;
        r.push(a.data(), a.data(), 64);
        if (j % 8 == 0) std::this_thread::yield();
      }
      done = true;
    });
    std::vector<float> L(64), R(64);
    bool same = true;
    while (!done) {
      r.pop(L.data(), R.data(), 64);
      if (L != R) same = false;
    }
    th.join();
    CHECK(same, "좌우가 달라짐");
  }
  std::printf(failures ? "LiveRing 실패 %d개\n" : "ok  LiveRing: 아이폰 지연 0, 맥 입력·출력 크기 30가지, 시계 차이, 껐다 켜기, 스레드 두 개\n", failures);
  return failures ? 1 : 0;
}
