#!/usr/bin/env bash
# 내보낸 GLB를 웹용으로 압축해 public/models에 둔다. 사용법: optimize.sh [기체 id]. 소켓(빈 노드)을 지키려고 구조를 바꾸는 단계는 끈다.
set -euo pipefail
root="$(cd "$(dirname "$0")/../../.." && pwd)"
id="${1:-mech}"; dir="$root/assets/mechs/$id"; [ "$id" = mech ] && dir="$root/assets/mech"
npx --yes @gltf-transform/cli@4.5.1 optimize "$dir/glb/mech_raw.glb" "$root/public/models/$id.glb" \
  --compress meshopt --texture-compress webp --texture-size "${TEXTURE_SIZE:-2048}" \
  --join false --flatten false --instance false --simplify false --palette false --prune false --weld true
ls -la "$root/public/models/$id.glb"
