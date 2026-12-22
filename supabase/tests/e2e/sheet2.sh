#!/usr/bin/env bash
# 그림 파일 여러 개를 이름으로 골라 한 장으로: bash sheet2.sh <나갈파일> <그림…>
O="$1"; shift; IN=(); FL=""; i=0; for f in "$@"; do IN+=(-i "$f"); FL+="[$i]pad=iw+10:ih+10:5:5:red,scale=400:880:force_original_aspect_ratio=decrease,pad=400:880:0:0:gray[v$i];"; i=$((i+1)); done
for ((k=0;k<i;k++)); do FL+="[v$k]"; done; ffmpeg -y -loglevel error "${IN[@]}" -filter_complex "${FL}hstack=inputs=$i" -frames:v 1 "$O" && echo "$O"
