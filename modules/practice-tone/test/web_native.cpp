// 웹용 입구(web/nam_web.cpp)를 컴퓨터용으로 컴파일해서 결과를 파일로 저장 → web_test.mjs가 wasm 결과와 비교
// 쓰는 법: web_native <입력.f32> <모델 A> <모델 B 또는 -> <lite 0|1> <mix> <출력.f32> [이펙터 값들 1,0.4,...]
// 이펙터 값을 주면 앞 이펙터 → NAM → 뒤 이펙터를 지난 왼쪽 소리를 저장
#include "../web/nam_web.cpp"

#include <cstdio>
#include <fstream>
#include <iterator>
#include <vector>

static std::string slurp(const char* p) {
  std::ifstream f(p, std::ios::binary);
  return {std::istreambuf_iterator<char>(f), {}};
}
int main(int argc, char** v) {
  const std::string raw = slurp(v[1]);
  const float* x = reinterpret_cast<const float*>(raw.data());
  const size_t n = raw.size() / 4;
  const int lite = std::atoi(v[4]);
  pt_init(48000);
  pt_set(1, std::atof(v[5]));
  const std::string a = slurp(v[2]);
  int r = pt_load(0, a.data(), int(a.size()), lite);
  std::printf("%d", r);
  if (std::string(v[3]) != "-") {
    const std::string b = slurp(v[3]);
    r = pt_load(1, b.data(), int(b.size()), lite);
    std::printf(" %d", r);
  }
  const bool fx = argc > 7;
  if (fx) {
    const char* s = v[7];
    for (int i = 0; i < pt_fx_count(); i++) {
      char* end;
      pt_fx()[i] = std::strtod(s, &end);
      s = *end ? end + 1 : end;
    }
    pt_post_init(48000);
    pt_fx_apply();
  }
  std::ofstream o(v[6], std::ios::binary);
  for (size_t p = 0; p + 128 <= n; p += 128) {
    std::copy(x + p, x + p + 128, pt_in());
    pt_process(128);
    if (fx) {
      std::copy(pt_out(), pt_out() + 128, pt_out2());
      pt_post_process(128);
    }
    o.write(reinterpret_cast<char*>(pt_out()), 128 * 4);
  }
}
