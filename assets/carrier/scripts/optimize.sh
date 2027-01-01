#!/usr/bin/env bash
# 내보낸 GLB를 웹용으로 압축해 public/models에 둔다. 300m 선체라서 위치와 UV를 기본값보다 정밀하게 남긴다.
# 중간 파일은 Git에서 제외되는 assets/carrier/glb/에 남는다.
set -euo pipefail
root="$(cd "$(dirname "$0")/../../.." && pwd)"; dir="$root/assets/carrier/glb"; t() { npx --yes @gltf-transform/cli@4.5.1 "$@" > /dev/null; }
t webp "$dir/carrier_raw.glb" "$dir/webp.glb" --quality "${QUALITY:-72}"
t meshopt "$dir/webp.glb" "$root/public/models/carrier.glb" --quantize-position 15 --quantize-texcoord 15 --quantize-normal 8
ls -la "$root/public/models/carrier.glb"
