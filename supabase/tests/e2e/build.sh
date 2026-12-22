#!/usr/bin/env bash
# 나눔이 켜진 웹 빌드. 결과: $E2E/web  (저장소에는 아무것도 안 씀. .env 도 안 만듦)
# 사용법: bash build.sh        (약 1~2분, 뒤에서 돌리기 권장)
#         CLEAR=1 bash build.sh  (Metro 캐시 버리고 처음부터)
set -euo pipefail
E2E="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="${REPO:-$(cd "$E2E/../../.." && pwd)}"
PORT="${E2E_HTTP_PORT:-47800}"
OUT="${E2E_WEB_DIR:-$E2E/web}"
TMP_OUT="$OUT.new"
rm -rf "$TMP_OUT"; mkdir -p "$E2E/tmp"
cd "$REPO"
[ -f .env ] && echo "주의: 저장소에 .env 가 있어요 (값이 섞일 수 있음)"
run() {
  env TMPDIR="$E2E/tmp" CI=1 EXPO_NO_TELEMETRY=1 EXPO_OFFLINE=1 \
    EXPO_PUBLIC_SHARING=on \
    EXPO_PUBLIC_SUPABASE_URL="http://127.0.0.1:$PORT" \
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY="sb_publishable_e2e_fake" \
    npx expo export -p web --output-dir "$TMP_OUT" ${CLEAR:+--clear} --max-workers "${E2E_WORKERS:-2}"
}
t0=$(date +%s)
# 다른 사람이 파일을 고치는 중이면 한 번 실패할 수 있어서 한 번만 다시
run > "$E2E/build.log" 2>&1 || { echo "첫 빌드 실패 → 한 번 다시"; tail -20 "$E2E/build.log"; sleep 3; run > "$E2E/build.log" 2>&1 || { tail -40 "$E2E/build.log"; exit 1; }; }
grep -rlq "127.0.0.1:$PORT" "$TMP_OUT/_expo" || { echo "빌드에 서버 주소가 안 들어감 (CLEAR=1 로 다시)"; exit 1; }
rm -rf "$OUT.old"; [ -d "$OUT" ] && mv "$OUT" "$OUT.old"; mv "$TMP_OUT" "$OUT"; rm -rf "$OUT.old"
git -C "$REPO" rev-parse --short HEAD > "$OUT/BUILD_INFO.txt"; git -C "$REPO" status --short >> "$OUT/BUILD_INFO.txt"
echo "빌드 끝: $OUT ($(( $(date +%s) - t0 ))초)"
