#!/usr/bin/env bash
# 화면 그림들을 한 장으로 붙임: bash sheet.sh <걷기 이름> [처음] [끝]  → run/sheet-<이름>-<처음>.png
E2E="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; W="$1"; A="${2:-1}"; Z="${3:-99}"
F=(); for f in "$E2E/shots/$W"/*.png; do n=$(basename "$f" | cut -c1-2); n=$((10#$n)); [ "$n" -ge "$A" ] && [ "$n" -le "$Z" ] && F+=("$f"); done
IN=(); FL=""; i=0; for f in "${F[@]}"; do IN+=(-i "$f"); FL+="[$i]pad=iw+10:ih+10:5:5:red,scale=400:880:force_original_aspect_ratio=decrease,pad=400:880:0:0:gray[v$i];"; i=$((i+1)); done
for ((k=0;k<i;k++)); do FL+="[v$k]"; done; [ "$i" = 1 ] && FL+="null" || FL+="hstack=inputs=$i"
ffmpeg -y -loglevel error "${IN[@]}" -filter_complex "$FL" -frames:v 1 "$E2E/run/sheet-$W-$A.png" && echo "$E2E/run/sheet-$W-$A.png" && printf '%s\n' "${F[@]##*/}"
