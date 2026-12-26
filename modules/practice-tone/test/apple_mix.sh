#!/usr/bin/env bash
# 아이폰 쪽 백킹트랙 섞기를 맥에서 돌려 봄 (맥에서만). 아이폰과 같은 애플 소리 부품을 씀
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
ios="$here/../ios"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
clang++ -std=c++20 -O2 -fobjc-arc -Wall -I"$ios" -o "$out/t" "$here/apple_mix_test.mm" "$ios/PTBackingMix.mm" "$ios/cpp/BackingMix.cpp" \
  -framework Foundation -framework AudioToolbox -framework AVFoundation -framework CoreMedia
"$out/t" "$out" "$here/fixtures/clicks.mp3"
