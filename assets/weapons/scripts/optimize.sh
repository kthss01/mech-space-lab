#!/usr/bin/env bash
# build.py가 내보낸 GLB를 압축해 public/models/weapons에 둔다.
# 팔레트 텍스처는 손실 압축하면 색이 번지므로 그대로 두고, 총구(빈 노드)가 지워지지 않게 구조 변경 단계를 끈다.
set -euo pipefail
root="$(cd "$(dirname "$0")/../../.." && pwd)"
mkdir -p "$root/public/models/weapons"
# 이름을 주면 그것만 처리한다: optimize.sh saber
[ $# -gt 0 ] || set -- rifle cannon pod saber
for name in "$@"; do
  npx --yes @gltf-transform/cli@4.5.1 optimize "$root/assets/weapons/glb/$name.glb" "$root/public/models/weapons/$name.glb" \
    --compress meshopt --texture-compress false \
    --join false --flatten false --instance false --simplify false --palette false --prune false --weld true
done
ls -la "$root/public/models/weapons"
