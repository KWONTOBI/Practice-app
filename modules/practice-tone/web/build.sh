#!/usr/bin/env bash
# 웹·윈도우용 NAM 엔진(WebAssembly) 다시 만들기. C++(ios/cpp, ios/third_party, web/nam_web.cpp)을 바꿨을 때만 필요.
# 준비: Emscripten 7.0.5 (https://emscripten.org) → source emsdk_env.sh
# 결과: src/tone/namWasm.ts (글자로 바꾼 wasm). 깃에 같이 올려서, 평소 빌드에는 Emscripten이 필요 없음
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
ios="$here/../ios"
root="$here/../../.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
# SSE 표시(-msse4.1): Eigen에는 wasm 전용 코드가 없어서 SSE 코드를 wasm SIMD로 바꿔 씀 (안 쓰면 몇 배 느림)
flags=(-std=c++20 -O3 -DNAM_SAMPLE_FLOAT -DNAM_ENABLE_A2_FAST -DEIGEN_NO_DEBUG -msimd128 -msse4.1 ${PT_EXTRA_FLAGS:-}
  -fwasm-exceptions -fvisibility=hidden -isystem "$ios/third_party" -isystem "$ios/third_party/nlohmann")
{ find "$ios/third_party/NAM" -name '*.cpp'; echo "$ios/cpp/RigDsp.cpp"; echo "$ios/cpp/ToneDsp.cpp"; echo "$ios/cpp/FxDsp.cpp"; echo "$here/nam_web.cpp"; } | sort |
  xargs -P "$(nproc)" -I{} bash -c 'f="$1"; shift; o="$1"; shift; em++ "$@" -c "$f" -o "$o/$(echo "$f" | tr "/ " "__").o"' _ {} "$out" "${flags[@]}"
em++ "${flags[@]}" "$out"/*.o -o "$out/nam.wasm" --no-entry -sSTANDALONE_WASM -sALLOW_MEMORY_GROWTH -sSTACK_SIZE=1MB \
  -sEXPORTED_FUNCTIONS=_malloc,_free,_pt_init,_pt_in,_pt_out,_pt_out2,_pt_max_frames,_pt_error,_pt_load,_pt_clear,_pt_set,_pt_process,_pt_fx,_pt_fx_count,_pt_fx_apply,_pt_post_init,_pt_post_process
node "$here/embed.mjs" "$out/nam.wasm" "${1:-$root/src/tone/namWasm.ts}"
