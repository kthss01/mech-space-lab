import * as THREE from 'three';
import { createRockGeometry } from './asteroids';
import { createCrystalMaterial, Disposer } from './common';
import type { HeightFn } from './heightfield';
import { hash2 } from './noise';
import { isSiteClear } from './sites';
import type { SurfaceId } from '../core/types';

interface Layer {
  mesh: THREE.InstancedMesh;
  cell: number;
  range: number;
  cx: number;
  cz: number;
  /** 가까이서만 보이는 층. 높이 날 때는 갱신하지 않는다 */
  near: boolean;
  fill(layer: Layer, i: number, j: number, n: number): number;
}

/** 이 고도(m)보다 높으면 가까운 세부 층은 보이지 않는다 */
const DETAIL_ALTITUDE = 60;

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
function boulderAt(surface: SurfaceId, i: number, j: number): Boulder | null {
  const { cell, chance, seed } = BOULDER;
  if (hash2(i, j, seed) > chance) return null;
  boulder.x = (i + hash2(i, j, seed + 1)) * cell;
  boulder.z = (j + hash2(i, j, seed + 2)) * cell;
  if (boulder.x * boulder.x + boulder.z * boulder.z < (CLEAR + 12) ** 2) return null;
  if (!isSiteClear(surface, boulder.x, boulder.z, 6)) return null;
  boulder.scale = 0.9 + hash2(i, j, seed + 3) ** 3 * 6.5;
  return boulder;
}

export function createScatter(disposer: Disposer, scene: THREE.Scene, id: SurfaceId, height: HeightFn, rockMaterial: THREE.Material) {
  const layers: Layer[] = [];
  const addLayer = (
    geometry: THREE.BufferGeometry, material: THREE.Material, cell: number, range: number, per: number, shadow: boolean,
    fill: Layer['fill'], near = false,
  ) => {
    const count = (Math.floor(range / cell) * 2 + 1) ** 2 * per;
    const mesh = disposer.add(new THREE.InstancedMesh(geometry, material, count));
    mesh.frustumCulled = false;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    scene.add(mesh);
    layers.push({ mesh, cell, range, cx: NaN, cz: NaN, near, fill });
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
    const b = boulderAt(id, i, j);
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
        if (x * x + z * z < CLEAR * CLEAR || !isSiteClear(id, x, z)) return n;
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

  /* ───── 가까이서 보이는 지면 세부 ───── */

  // 자갈
  addLayer(createRockGeometry(disposer, 0, 9.4), rockMaterial, 1.7, 34, 1, false, (layer, i, j, n) => {
    if (hash2(i, j, 401) > (id === 'rocky' ? 0.6 : 0.28)) return n;
    const x = (i + hash2(i, j, 402)) * layer.cell;
    const z = (j + hash2(i, j, 403)) * layer.cell;
    if (x * x + z * z < 31 * 31) return n;
    const s = 0.05 + hash2(i, j, 404) ** 3 * 0.24;
    place(layer.mesh, n, x, height(x, z) + s * 0.2, z, s, s * 0.6, s, hash2(i, j, 405) * 3, hash2(i, j, 406) * 6.3, 0);
    return n + 1;
  }, true);

  if (id === 'rocky') {
    // 바닥에 돋은 작은 결정
    const shard = disposer.add(new THREE.CylinderGeometry(0, 0.13, 0.9, 5, 1).translate(0, 0.4, 0).toNonIndexed());
    shard.computeVertexNormals();
    addLayer(shard, createCrystalMaterial(disposer, 0x38c8f0), 8, 72, 4, false, (layer, i, j, n) => {
      if (hash2(i, j, 411) > 0.16) return n;
      const x = (i + hash2(i, j, 412)) * layer.cell;
      const z = (j + hash2(i, j, 413)) * layer.cell;
      if (x * x + z * z < CLEAR * CLEAR || !isSiteClear(id, x, z)) return n;
      for (let k = 0; k < 4; k++) {
        const a = k * 2.2 + hash2(i, j, 414) * 6;
        const px = x + Math.cos(a) * 0.35 * k;
        const pz = z + Math.sin(a) * 0.35 * k;
        const s = k === 0 ? 1.1 : 0.4 + hash2(i + k, j, 415) * 0.5;
        place(layer.mesh, n++, px, height(px, pz) - 0.08, pz, s, s, s, Math.sin(a) * 0.4, a, -Math.cos(a) * 0.4);
      }
      return n;
    }, true);
  } else {
    // 마른 덤불: 바람에 눌린 잎 여러 장
    const blades: number[] = [];
    for (let k = 0; k < 16; k++) {
      const a = k * 2.4;
      const lean = 0.35 + (k % 5) * 0.14;
      const len = 0.65 + ((k * 7) % 5) * 0.14;
      const sx = Math.cos(a + Math.PI / 2) * 0.035;
      const sz = Math.sin(a + Math.PI / 2) * 0.035;
      blades.push(sx, 0, sz, -sx, 0, -sz, Math.cos(a) * Math.sin(lean) * len, Math.cos(lean) * len, Math.sin(a) * Math.sin(lean) * len);
    }
    const bush = disposer.add(new THREE.BufferGeometry());
    bush.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3));
    bush.setAttribute('normal', new THREE.Float32BufferAttribute(blades.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const dry = disposer.add(new THREE.MeshStandardMaterial({ color: 0x6e5428, roughness: 1, side: THREE.DoubleSide }));
    addLayer(bush, dry, 7, 77, 1, false, (layer, i, j, n) => {
      if (hash2(i, j, 421) > 0.14) return n;
      const x = (i + hash2(i, j, 422)) * layer.cell;
      const z = (j + hash2(i, j, 423)) * layer.cell;
      if (x * x + z * z < 33 * 33 || !isSiteClear(id, x, z)) return n;
      const s = 0.6 + hash2(i, j, 424) * 1.1;
      place(layer.mesh, n, x, height(x, z) - 0.05, z, s, s, s, 0, hash2(i, j, 425) * 6.3, 0);
      return n + 1;
    }, true);
  }

  /** 다음에 살필 층. 앞의 층이 계속 바뀌어도 뒤의 층이 밀리지 않게 돌아가며 시작한다 */
  let cursor = 0;

  return {
    update(focus: THREE.Vector3, force = false): void {
      const high = !force && focus.y - height(focus.x, focus.z) > DETAIL_ALTITUDE;
      const first = cursor;
      for (let k = 0; k < layers.length; k++) {
        const index = (first + k) % layers.length;
        const layer = layers[index];
        if (high && layer.near) continue;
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
        // 프레임당 한 층만 갱신한다
        if (!force) {
          cursor = (index + 1) % layers.length;
          return;
        }
      }
    },
    /** 큰 바위 충돌 */
    collide(position: THREE.Vector3, radius: number, normal: THREE.Vector3): boolean {
      const ci = Math.floor(position.x / BOULDER.cell);
      const cj = Math.floor(position.z / BOULDER.cell);
      let hit = false;
      for (let j = cj - 1; j <= cj + 1; j++) {
        for (let i = ci - 1; i <= ci + 1; i++) {
          const b = boulderAt(id, i, j);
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
