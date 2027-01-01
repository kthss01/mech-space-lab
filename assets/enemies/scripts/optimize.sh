#!/usr/bin/env bash
# 내보낸 GLB를 웹용으로 압축해 public/models/enemies에 둔다. 사용법: optimize.sh <raider|lancer|warden>
set -euo pipefail
root="$(cd "$(dirname "$0")/../../.." && pwd)"; id="$1"; mkdir -p "$root/public/models/enemies"
npx --yes --prefer-offline @gltf-transform/cli@4.5.1 optimize "$root/assets/enemies/$id/glb/raw.glb" "$root/public/models/enemies/$id.glb" \
  --compress meshopt --texture-compress webp --texture-size "${TEXTURE_SIZE:-2048}" \
  --join false --flatten false --instance false --simplify false --palette false --prune false --weld true
ls -la "$root/public/models/enemies/$id.glb"
