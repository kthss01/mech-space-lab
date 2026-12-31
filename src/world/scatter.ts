import * as THREE from 'three';
import { createRockGeometry } from './asteroids';
import { createCrystalMaterial, Disposer } from './common';
import type { HeightFn } from './heightfield';
import { hash2 } from './noise';
import type { SurfaceId } from '../core/types';

interface Layer {
  mesh: THREE.InstancedMesh;
  cell: number;
  range: number;
  cx: number;
  cz: number;
  fill(layer: Layer, i: number, j: number, n: number): number;
}

const dummy = new THREE.Object3D();
/** 착륙장 주변에는 아무것도 놓지 않는다 */
const CLEAR = 48;

/** 큰 바위 셀 */
const BOULDER = { cell: 34, chance: 0.34, seed: 101 };

interface Boulder {
  x: number;
  z: number;
  scale: number;
}
const boulder: Boulder = { x: 0, z: 0, scale: 0 };

/** 셀의 바위를 결정적으로 정한다. 렌더링과 충돌이 함께 쓴다 */
function boulderAt(i: number, j: number): Boulder | null {
  const { cell, chance, seed } = BOULDER;
  if (hash2(i, j, seed) > chance) return null;
  boulder.x = (i + hash2(i, j, seed + 1)) * cell;
  boulder.z = (j + hash2(i, j, seed + 2)) * cell;
  if (boulder.x * boulder.x + boulder.z * boulder.z < (CLEAR + 12) ** 2) return null;
  boulder.scale = 0.9 + hash2(i, j, seed + 3) ** 3 * 6.5;
  return boulder;
}

export function createScatter(disposer: Disposer, scene: THREE.Scene, id: SurfaceId, height: HeightFn, rockMaterial: THREE.Material) {
  const layers: Layer[] = [];
  const addLayer = (geometry: THREE.BufferGeometry, material: THREE.Material, cell: number, range: number, per: number, shadow: boolean, fill: Layer['fill']) => {
    const count = (Math.floor(range / cell) * 2 + 1) ** 2 * per;
    const mesh = disposer.add(new THREE.InstancedMesh(geometry, material, count));
    mesh.frustumCulled = false;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    scene.add(mesh);
    layers.push({ mesh, cell, range, cx: NaN, cz: NaN, fill });
  };

  const place = (mesh: THREE.InstancedMesh, n: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx: number, ry: number, rz: number) => {
    dummy.position.set(x, y, z);
    dummy.scale.set(sx, sy, sz);
    dummy.rotation.set(rx, ry, rz);
    dummy.updateMatrix();
    mesh.setMatrixAt(n, dummy.matrix);
  };

  // 잔돌
  addLayer(createRockGeometry(disposer, 0, 3.1), rockMaterial, 6, 96, 1, true, (layer, i, j, n) => {
    if (hash2(i, j, 5) > (id === 'rocky' ? 0.75 : 0.22)) return n;
    const x = (i + hash2(i, j, 6)) * layer.cell;
    const z = (j + hash2(i, j, 7)) * layer.cell;
    if (x * x + z * z < 31 * 31) return n;
    const s = 0.14 + hash2(i, j, 8) ** 3 * 0.8;
    place(layer.mesh, n, x, height(x, z) + s * 0.15, z, s, s * 0.7, s, hash2(i, j, 9), hash2(i, j, 10) * 6.3, hash2(i, j, 11));
    return n + 1;
  });

  // 큰 바위
  addLayer(createRockGeometry(disposer, 2, 5.7), rockMaterial, BOULDER.cell, 480, 1, true, (layer, i, j, n) => {
    const b = boulderAt(i, j);
    if (!b) return n;
    const s = b.scale;
    place(layer.mesh, n, b.x, height(b.x, b.z) + s * 0.25, b.z, s, s * 0.8, s, hash2(i, j, 12) * 0.5, hash2(i, j, 13) * 6.3, hash2(i, j, 14) * 0.5);
    return n + 1;
  });

  // 발광 광물 결정
  if (id === 'rocky') {
    const geometry = disposer.add(new THREE.CylinderGeometry(0, 0.34, 2.4, 6, 1).translate(0, 1.0, 0).toNonIndexed());
    geometry.computeVertexNormals();
    for (const [color, seed] of [[0x35d8ff, 201], [0xb45cff, 301]] as const) {
      const material = createCrystalMaterial(disposer, color);
      addLayer(geometry, material, 76, 456, 6, false, (layer, i, j, n) => {
        if (hash2(i, j, seed) > 0.2) return n;
        const x = (i + hash2(i, j, seed + 1)) * layer.cell;
        const z = (j + hash2(i, j, seed + 2)) * layer.cell;
        if (x * x + z * z < CLEAR * CLEAR) return n;
        for (let k = 0; k < 6; k++) {
          const a = k * 1.9 + hash2(i, j, seed + 3) * 6;
          const r = k === 0 ? 0 : 0.5 + hash2(i + k, j, seed + 4) * 1.4;
          const px = x + Math.cos(a) * r;
          const pz = z + Math.sin(a) * r;
          const s = (k === 0 ? 1.7 : 0.5) + hash2(i, j + k, seed + 5) * 0.9;
          const tilt = k === 0 ? 0.1 : 0.55;
          place(layer.mesh, n++, px, height(px, pz) - 0.3, pz, s, s, s, Math.sin(a) * tilt, a, -Math.cos(a) * tilt);
        }
        return n;
      });
    }
  }

  return {
    update(focus: THREE.Vector3, force = false): void {
      for (const layer of layers) {
        // 두 셀 단위로 갱신해 빈도를 줄인다
        const cx = Math.round(focus.x / (layer.cell * 2)) * 2;
        const cz = Math.round(focus.z / (layer.cell * 2)) * 2;
        if (cx === layer.cx && cz === layer.cz) continue;
        layer.cx = cx;
        layer.cz = cz;
        const half = Math.floor(layer.range / layer.cell);
        let n = 0;
        for (let j = cz - half; j <= cz + half; j++) {
          for (let i = cx - half; i <= cx + half; i++) n = layer.fill(layer, i, j, n);
        }
        layer.mesh.count = n;
        layer.mesh.instanceMatrix.needsUpdate = true;
        if (!force) return;
      }
    },
    /** 큰 바위 충돌 */
    collide(position: THREE.Vector3, radius: number, normal: THREE.Vector3): boolean {
      const ci = Math.floor(position.x / BOULDER.cell);
      const cj = Math.floor(position.z / BOULDER.cell);
      let hit = false;
      for (let j = cj - 1; j <= cj + 1; j++) {
        for (let i = ci - 1; i <= ci + 1; i++) {
          const b = boulderAt(i, j);
          if (!b || b.scale < 1.6) continue;
          const y = height(b.x, b.z) + b.scale * 0.25;
          const min = b.scale * 0.9 + radius;
          const dx = position.x - b.x;
          const dy = position.y - y;
          const dz = position.z - b.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= min * min || d2 === 0) continue;
          normal.set(dx, dy, dz).divideScalar(Math.sqrt(d2));
          position.set(b.x + normal.x * min, y + normal.y * min, b.z + normal.z * min);
          hit = true;
        }
      }
      return hit;
    },
  };
}
