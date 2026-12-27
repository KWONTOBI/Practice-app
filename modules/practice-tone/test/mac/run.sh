#!/usr/bin/env bash
# 맥에서 돌리는 아이패드 앱의 소리·파일 고르기를 진짜 맥에서 재 봄 (GitHub 클라우드 맥 전용: 소리 장치·권한 설정을 바꾸므로 내 맥에서는 돌리지 말 것)
# 쓰는 법: run.sh build | run.sh sound | run.sh pick   (순서대로)
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
ios="$here/../../ios"
out="${PROBE_OUT:-/tmp/mac-probe}"
old=797e657d2a7b5f356c4f0926a45d40812d35e70a   # 고치기 전 엔진 (비교용)
mkdir -p "$out"
[ "${CI:-}" = true ] || { echo "GitHub 클라우드 맥에서만 돌려요"; exit 1; }

flags=(-std=c++20 -O3 -fobjc-arc -DNAM_SAMPLE_FLOAT=1 -DNAM_ENABLE_A2_FAST=1 -DEIGEN_NO_DEBUG=1
  -I"$ios" -I"$ios/third_party" -I"$ios/third_party/nlohmann" -Wno-deprecated-declarations)

# 한 번 만들기: $1 = 이름, $2 = cat(맥 카탈리스트) / ios(아이패드 앱 그대로), $3 = 엔진 파일
make_app() {
  local name=$1 kind=$2 engine=$3 dir="$out/$1.obj" app="$out/$1.app" sdk target extra=() bin plist
  mkdir -p "$dir"
  if [ "$kind" = cat ]; then
    sdk=$(xcrun --sdk macosx --show-sdk-path); target=arm64-apple-ios16.4-macabi
    extra=(-iframework "$sdk/System/iOSSupport/System/Library/Frameworks")
    mkdir -p "$app/Contents/MacOS"; bin="$app/Contents/MacOS/probe"; plist="$app/Contents/Info.plist"
  else
    sdk=$(xcrun --sdk iphoneos --show-sdk-path); target=arm64-apple-ios16.4
    mkdir -p "$app"; bin="$app/probe"; plist="$app/Info.plist"
  fi
  local files=() pids=() f o
  while IFS= read -r f; do files+=("$f"); done < <(find "$ios/third_party/NAM" -name '*.cpp'; ls "$ios"/cpp/*.cpp "$ios/PTAudioUnitHost.mm"; echo "$engine"; echo "$here/probe.mm")
  for f in "${files[@]}"; do
    o="$dir/$(echo "$f" | md5 | cut -c1-12).o"
    xcrun clang++ "${flags[@]}" ${extra[@]+"${extra[@]}"} -isysroot "$sdk" -target "$target" -c "$f" -o "$o" 2> "$o.err" &
    pids+=($!)
    while [ "$(jobs -rp | wc -l)" -ge 4 ]; do sleep 0.1; done
  done
  local bad=0
  for p in "${pids[@]}"; do wait "$p" || bad=1; done
  if [ $bad = 1 ]; then echo "❌ $name 컴파일 실패"; grep -h "error" "$dir"/*.err | head -10; return 1; fi
  xcrun clang++ ${extra[@]+"${extra[@]}"} -isysroot "$sdk" -target "$target" -fobjc-arc "$dir"/*.o -o "$bin" \
    -framework UIKit -framework Foundation -framework AVFoundation -framework AudioToolbox -framework UniformTypeIdentifiers -framework CoreAudioKit || return 1
  /usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string com.kwontobi.probe.$name" -c "Add :CFBundleExecutable string probe" -c "Add :CFBundleName string probe" \
    -c "Add :CFBundlePackageType string APPL" -c "Add :CFBundleShortVersionString string 1.0" -c "Add :CFBundleVersion string 1" \
    -c "Add :NSMicrophoneUsageDescription string test" -c "Add :UIDeviceFamily array" -c "Add :UIDeviceFamily:0 integer 2" \
    -c "Add :UILaunchScreen dict" -c "Add :UIApplicationSceneManifest dict" -c "Add :UIApplicationSceneManifest:UIApplicationSupportsMultipleScenes bool false" "$plist" > /dev/null
  if [ "$kind" = ios ]; then
    /usr/libexec/PlistBuddy -c "Add :MinimumOSVersion string 16.4" -c "Add :LSRequiresIPhoneOS bool true" -c "Add :CFBundleSupportedPlatforms array" \
      -c "Add :CFBundleSupportedPlatforms:0 string iPhoneOS" -c "Add :DTPlatformName string iphoneos" "$plist" > /dev/null
  else
    /usr/libexec/PlistBuddy -c "Add :LSMinimumSystemVersion string 13.3" "$plist" > /dev/null
  fi
  codesign -f -s - "$app" 2>&1 | tail -1
  echo "ok  $name 만들기"
}

run_app() {  # $1 = 이름, 나머지 = 인자. 최대 60초
  local app="$out/$1.app" bin; shift
  bin="$app/Contents/MacOS/probe"; [ -x "$bin" ] || bin="$app/probe"
  "$bin" "$@" 2>&1 & local p=$!
  ( sleep 60; kill -9 $p 2>/dev/null ) & local w=$!
  wait $p; local code=$?
  kill $w 2>/dev/null
  echo "   (끝난 값 $code)"
  [ $code = 0 ] && return 0
  sleep 2 # 꺼진 까닭: 맥이 남기는 기록에서 한두 줄만
  local ips; ips=$(ls -t "$HOME"/Library/Logs/DiagnosticReports/probe*.ips 2>/dev/null | head -1)
  [ -n "$ips" ] && grep -oE '"(type|signal|indicator|reason)" ?: ?"[^"]*"|"(libsystem_c.dylib|CoreFoundation|UIKitCore)" ?: ?\[[^]]*\]' "$ips" | head -8 | cut -c1-300
  return $code
}

allow() {  # 시험 앱에 마이크 권한 주기 (클라우드 맥에서는 눌러 줄 사람이 없음)
  local db id
  for db in "$HOME/Library/Application Support/com.apple.TCC/TCC.db" "/Library/Application Support/com.apple.TCC/TCC.db"; do
    [ -f "$db" ] || { echo "없음: ${db#"$HOME"}"; continue; }
    for id in new old; do
      sudo sqlite3 "$db" "INSERT OR REPLACE INTO access (service,client,client_type,auth_value,auth_reason,auth_version,indirect_object_identifier_type,indirect_object_identifier,flags) VALUES('kTCCServiceMicrophone','com.kwontobi.probe.$id',0,2,3,1,0,'UNUSED',0);" \
        || echo "권한 넣기 실패 $id"
    done
  done
  killall tccd 2>/dev/null; sleep 1
}

case "${1:-}" in
  build)
    sw_vers; csrutil status || true; sysctl -n machdep.cpu.brand_string
    git -C "$here" show "$old:modules/practice-tone/ios/PTToneEngine.mm" > "$out/OldEngine.mm" || echo "옛 엔진 없음"
    make_app new cat "$ios/PTToneEngine.mm" || exit 1
    [ -s "$out/OldEngine.mm" ] && { make_app old cat "$out/OldEngine.mm" || true; }
    xcrun clang++ -std=c++20 -O2 -fobjc-arc "$here/loop.mm" -o "$out/loop" -framework Foundation -framework CoreAudio -framework AudioToolbox || exit 1
    allow
    ;;
  sound)
    echo "== 처음 장치"; "$out/loop" list
    # 서명 안 한 진짜 아이패드 앱은 맥이 켜 주지 않음(2026-12-27에 해 봄) → 같은 코드를 맥 카탈리스트로 만든 것으로만 잼
    bad=0
    echo "== 카탈리스트"; run_app new facts || bad=1
    brew install --quiet blackhole-2ch blackhole-16ch > "$out/brew.log" 2>&1 || tail -5 "$out/brew.log"
    sudo launchctl kickstart -kp system/com.apple.audio.coreaudiod > /dev/null 2>&1 || sudo killall coreaudiod
    sleep 4
    echo "== 가짜 소리 장치를 넣은 뒤"; "$out/loop" list
    "$out/loop" default-in "BlackHole 2ch" && "$out/loop" default-out "BlackHole 16ch" || exit 0
    echo "== new: 가짜 장치로"; run_app new facts || bad=1
    for a in old new; do
      [ -d "$out/$a.app" ] || continue
      echo "== $a 엔진: 소리 켜기 (사인파를 넣고, 나온 소리에서 끊긴 자리를 셈)"
      "$out/loop" run "BlackHole 2ch" "BlackHole 16ch" 14 "$out/$a.f32" > "$out/$a.loop.txt" 2>&1 & l=$!
      sleep 1.5
      run_app $a rig 9 || { [ $a = old ] || bad=1; }
      wait $l; cat "$out/$a.loop.txt"
    done
    # 내보낸 소리가 그대로 입력으로 돌아오는 장치 (입력·출력이 같은 BlackHole) + 입력 크기 +6dB → 끝없이 커짐. 새 엔진은 스스로 꺼야 함
    "$out/loop" default-in "BlackHole 16ch"; "$out/loop" default-out "BlackHole 16ch"
    for a in old new; do
      [ -d "$out/$a.app" ] || continue
      echo "== $a 엔진: 되돌아오는 소리 (3초쯤에 짧게 소리를 넣음)"
      ( sleep 3; "$out/loop" run "BlackHole 16ch" "BlackHole 16ch" 0.5 > /dev/null 2>&1 ) & l=$!
      run_app $a rig 9 6 | tee "$out/$a.howl.txt"
      wait $l
    done
    tail -5 "$out/new.howl.txt" | grep -q "막음 1" || { echo "❌ 새 엔진이 되돌아온 소리를 안 막음"; bad=1; }
    exit $bad
    ;;
  pick)
    mkdir -p "$HOME/pick"; cp "$here/../fixtures/clicks.mp3" "$HOME/pick/시험 노래.mp3"; cp "$here/../fixtures/clicks.mp3" "$HOME/pick/song.mp3"
    bad=0
    for a in new; do
      for sheet in 0 1; do
        echo "== $a 고르는 창 (시트 위=$sheet)"
        run_app $a pick $sheet > "$out/pick-$a-$sheet.txt" 2>&1 & l=$!
        sleep 6; screencapture -x "$out/pick-$a-$sheet-1.png"
        kill -0 $l 2>/dev/null || { bad=1; cat "$out/pick-$a-$sheet.txt"; continue; }
        osascript -e 'tell application "System Events"' -e 'set frontmost of (first process whose name is "probe") to true' -e 'delay 1' \
          -e 'keystroke "g" using {command down, shift down}' -e 'delay 2' -e "keystroke \"$HOME/pick/song.mp3\"" -e 'delay 2' -e 'key code 36' -e 'delay 2' -e 'end tell' 2>&1 | head -3
        screencapture -x "$out/pick-$a-$sheet-2.png"
        osascript -e 'tell application "System Events" to key code 36' 2>&1 | head -3
        sleep 3; screencapture -x "$out/pick-$a-$sheet-3.png"
        wait $l || bad=1
        cat "$out/pick-$a-$sheet.txt"
      done
    done
    for f in "$out"/pick-*.png; do sips -Z 1000 "$f" > /dev/null 2>&1; done
    exit $bad
    ;;
  *) echo "build / sound / pick"; exit 1 ;;
esac
