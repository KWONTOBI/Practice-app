#!/usr/bin/env bash
# 톤 C++ 계산 테스트 (컴퓨터에서): bash modules/practice-tone/test/run.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$(mktemp -d)"
c++ -std=c++17 -O2 -Wall -Wextra -o "$out/tone_dsp_test" "$here/tone_dsp_test.cpp" "$here/../ios/cpp/ToneDsp.cpp"
"$out/tone_dsp_test" | tee "$out/cpp.txt"
node "$here/prepare_ref.ts" > "$out/ts.txt"
# 숫자를 6자리까지 비교 (C++ float과 JS 숫자 차이로 마지막 자리는 조금 다를 수 있음)
python3 - "$out/cpp.txt" "$out/ts.txt" <<'EOF'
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
EOF
rm -rf "$out"
