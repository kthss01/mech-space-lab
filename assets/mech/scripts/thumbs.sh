#!/usr/bin/env bash
# 저장된 .blend를 렌더링해 갤러리 썸네일을 만든다. 사용법: thumbs.sh [기체 id]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../../.." && pwd)"
id="${1:-mech}"; dir="$root/assets/mechs/$id"; pre="$id-"; [ "$id" = mech ] && { dir="$root/assets/mech"; pre=""; }
blender="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"; tmp="$(mktemp -d)"; win() { cygpath -m "$1" 2>/dev/null || echo "$1"; }
names=(quarter front side back bust run cockpit); shots="Idle:0:q,Idle:0:front,Idle:0:side,Idle:0:back,Idle:0:bust,Run:.55:q,Hatch:1:chest"
"$blender" -b "$(win "$dir/blend/mech.blend")" -P "$(win "$here/render.py")" -- $([ "$id" = mech ] || echo --mech "$id") --out "$(win "$tmp")" --shots "$shots" --res 1000x1240 --samples 20 | grep -E "Error|RENDERED" || true
mkdir -p "$dir/renders" "$root/public/models/renders"; i=0
for f in "$tmp"/*.png; do
  ffmpeg -v error -y -i "$f" -quality 86 "$dir/renders/${names[$i]}.webp"
  case "${names[$i]}" in quarter|back|bust|run|cockpit) cp "$dir/renders/${names[$i]}.webp" "$root/public/models/renders/$pre${names[$i]}.webp";; esac
  i=$((i + 1))
done
rm -r "$tmp"; ls "$dir/renders"
