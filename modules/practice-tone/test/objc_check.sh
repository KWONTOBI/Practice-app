#!/usr/bin/env bash
# 아이폰 엔진(.mm) 문법 검사 (컴퓨터에서): 가짜 애플 헤더(apple-stubs)로 '컴파일만' 해 봄.
# 진짜 아이폰 빌드를 대신하지는 못하지만, 오타·타입 실수 같은 것을 EAS 빌드 전에 잡음.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
ios="$here/../ios"
for f in "$ios"/*.mm; do
  clang++ -x objective-c++ -std=c++20 -fobjc-arc -fblocks -fobjc-runtime=gnustep-2.0 -fsyntax-only \
    -Wall -Wno-unused-function -Wno-objc-root-class -Wno-nullability-completeness \
    -I"$here/apple-stubs" -I"$ios" -I"$ios/third_party" -I"$ios/third_party/nlohmann" "$f"
  echo "ok  문법 검사 통과: $(basename "$f")"
done
