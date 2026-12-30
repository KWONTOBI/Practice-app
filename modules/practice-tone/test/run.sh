#!/usr/bin/env bash
# 톤·Rig C++ 계산 테스트 (컴퓨터에서): bash modules/practice-tone/test/run.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
ios="$here/../ios"
out="$(mktemp -d)"
# NAM 원본 코드는 한 번 컴파일해서 test/.build에 둠 (원본이 바뀌면 다시)
build="$here/.build"
mkdir -p "$build"
flags=(-std=c++20 -O2 -DNAM_SAMPLE_FLOAT -DNAM_ENABLE_A2_FAST -I"$ios/third_party" -I"$ios/third_party/nlohmann" -isystem "$ios/third_party")
objs=()
for src in $(find "$ios/third_party/NAM" -name '*.cpp' | sort); do
  obj="$build/$(echo "${src#$ios/third_party/}" | tr '/' '_').o"
  objs+=("$obj")
  if [ ! -f "$obj" ] || [ "$src" -nt "$obj" ]; then echo "$src $obj"; fi
done | xargs -r -n 2 -P "$(nproc)" bash -c 'a=("$@"); n=${#a[@]}; c++ "${a[@]:0:n-2}" -c "${a[n-2]}" -o "${a[n-1]}"' _ "${flags[@]}" 2>/dev/null || true
for src in $(find "$ios/third_party/NAM" -name '*.cpp' | sort); do
  obj="$build/$(echo "${src#$ios/third_party/}" | tr '/' '_').o"
  [ -f "$obj" ] || c++ "${flags[@]}" -c "$src" -o "$obj"
done
objs=("$build"/NAM_*.o)
# 아이폰처럼 정적 라이브러리(.a)로 묶어서 연결: 아무도 부르지 않는 조각은 빠짐
# (예전엔 .o를 통째로 넣어서, 아이폰에서만 생기던 "No config parser registered for architecture" 문제를 못 잡았음)
rm -f "$build/libnam.a"
ar rcs "$build/libnam.a" "${objs[@]}"
objs=("$build/libnam.a")

# 열 가지를 동시에 컴파일 (하나라도 실패하면 멈춤)
dsp=("$ios/cpp/ToneDsp.cpp" "$ios/cpp/RigDsp.cpp" "$ios/cpp/FxDsp.cpp")
pids=()
c++ "${flags[@]}" -Wall -Wextra -o "$out/tone_dsp_test" "$here/tone_dsp_test.cpp" "${dsp[@]}" "${objs[@]}" & pids+=($!)
c++ "${flags[@]}" -Wall -Wextra -o "$out/rig_dsp_test" "$here/rig_dsp_test.cpp" "${dsp[@]}" "${objs[@]}" & pids+=($!)
c++ -std=c++20 -O1 -fsanitize=address,undefined -pthread -Wall -Wextra -I"$ios/cpp" -o "$out/rig_io_test" "$here/rig_io_test.cpp" & pids+=($!)  # 안드로이드 부품
c++ "${flags[@]}" -Wall -Wextra -o "$out/web_native" "$here/web_native.cpp" "${dsp[@]}" "${objs[@]}" & pids+=($!)
c++ -std=c++20 -O2 -Wall -Wextra -o "$out/fx_dsp_test" "$here/fx_dsp_test.cpp" "$ios/cpp/FxDsp.cpp" & pids+=($!)  # 기본 이펙터
c++ -std=c++20 -O2 -Wall -Wextra -o "$out/backing_test" "$here/backing_test.cpp" "$ios/cpp/BackingMix.cpp" & pids+=($!)  # 백킹트랙 섞기
c++ -std=c++20 -O1 -fsanitize=address,undefined -pthread -Wall -Wextra -o "$out/live_ring_test" "$here/live_ring_test.cpp" & pids+=($!)  # 아이폰·맥 내 소리 듣기 통
c++ -std=c++20 -O1 -fsanitize=address,undefined -pthread -Wall -Wextra -o "$out/player_mix_test" "$here/player_mix_test.cpp" "$ios/cpp/BackingMix.cpp" & pids+=($!)  # 안드로이드 USB 직접 연결에 노래 섞기
c++ -std=c++20 -O1 -fsanitize=address,undefined -Wall -Wextra -I"$ios/cpp" -o "$out/channel_rule_test" "$here/channel_rule_test.cpp" & pids+=($!)  # 입력 채널 고르기
if [ "$(uname)" = Linux ]; then  # 안드로이드 USB 직접 연결 (리눅스에만 있는 기능이라 맥에서는 건너뜀)
  c++ -std=c++20 -O1 -fsanitize=address,undefined -pthread -Wall -Wextra -o "$out/usb_audio_test" "$here/usb_audio_test.cpp" & pids+=($!)
fi
for p in "${pids[@]}"; do wait "$p"; done
"$out/channel_rule_test"
"$out/live_ring_test" > "$out/ring.txt" || { cat "$out/ring.txt"; exit 1; }
tail -1 "$out/ring.txt"
"$out/rig_io_test"
if [ -f "$out/usb_audio_test" ]; then "$out/usb_audio_test"; fi
"$out/player_mix_test"
"$out/fx_dsp_test"
TMPDIR="$out" "$out/backing_test"
"$out/tone_dsp_test" | tee "$out/cpp.txt"
"$out/rig_dsp_test" "$here/models"
node --no-warnings "$here/web_test.mjs" "$out/web_native" "$out"  # 웹·윈도우용 wasm
node --no-warnings "$here/prepare_ref.ts" > "$out/ts.txt"
# 숫자를 6자리까지 비교 (C++ float과 JS 숫자 차이로 마지막 자리는 조금 다를 수 있음)
python3 - "$out/cpp.txt" "$out/ts.txt" <<'PY'
import sys
cpp = [l.split()[1:] for l in open(sys.argv[1]) if l.startswith('PREP')]
ts = [l.split()[1:] for l in open(sys.argv[2]) if l.startswith('PREP')]
assert len(cpp) == len(ts) == 3, (cpp, ts)
for a, b in zip(cpp, ts):
    assert a[:3] == b[:3], f'길이·ms 다름 {a} {b}'
    for x, y in zip(a[3:], b[3:]):
        x, y = float(x), float(y)
        assert abs(x - y) <= 1e-4 * max(1, abs(y)), f'숫자 다름 {a} {b}'
print('ok  prepareIr: C++ = TypeScript (IR 3가지)')
PY
rm -rf "$out"

# 아이폰 엔진(.mm) 문법 검사: 애플 헤더 대신 test/apple-stubs의 가짜 헤더로 (진짜 빌드는 EAS에서)
bash "$here/objc_check.sh"
