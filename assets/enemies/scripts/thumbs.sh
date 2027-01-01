#!/usr/bin/env bash
# 구운 텍스처로 갤러리 썸네일을 렌더링한다. 사용법: thumbs.sh <id>. 먼저 make.py로 굽는다
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../../.." && pwd)"; id="$1"
blender="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"; tmp="$(mktemp -d)"; win() { cygpath -m "$1" 2>/dev/null || echo "$1"; }
names=(quarter back action fly); shots="Hover:0:q,Hover:0:back,$([ "$id" = raider ] && echo Aim:0:hero || echo Slash:.5:q),Fly:0:fly"
"$blender" -b --factory-startup -P "$(win "$here/make.py")" -- --id "$id" --skip-bake --preview "$(win "$tmp")" --shots "$shots" --res 760x940 --samples 16 | grep -E "Error|RENDERED" || true
mkdir -p "$root/public/models/renders"; i=0
for f in "$tmp"/0*.png; do ffmpeg -v error -y -i "$f" -quality 84 "$root/public/models/renders/enemy_${id}_${names[$i]}.webp"; i=$((i + 1)); done
ls -la "$root/public/models/renders/"enemy_"$id"_*
