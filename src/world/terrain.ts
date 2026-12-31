import * as THREE from 'three';
import { Disposer } from './common';
import type { HeightFn } from './heightfield';

/** 한 레벨의 한 변 칸 수, 가장 촘촘한 격자 간격, 레벨 수 */
const N = 160;
const SPACING = 2;
const LEVELS = 6;
/** 격자 중심을 옮기는 단위(칸). 짝수여야 상위 레벨 격자선과 맞는다 */
const SNAP = 8;

const CACHE = 256;
const V = N + 1;

/** 격자 좌표의 높이를 순환 버퍼에 캐시해 새로 드러난 줄만 계산한다 */
class HeightCache {
  private readonly keyX = new Int32Array(CACHE * CACHE).fill(0x7fffffff);
  private readonly keyZ = new Int32Array(CACHE * CACHE);
  private readonly data = new Float32Array(CACHE * CACHE);
  constructor(private readonly spacing: number, private readonly height: HeightFn) {}
  get(i: number, j: number): number {
    const k = (i & (CACHE - 1)) + (j & (CACHE - 1)) * CACHE;
    if (this.keyX[k] !== i || this.keyZ[k] !== j) {
      this.keyX[k] = i;
      this.keyZ[k] = j;
      this.data[k] = this.height(i * this.spacing, j * this.spacing);
    }
    return this.data[k];
  }
}

interface Level {
  spacing: number;
  mesh: THREE.Mesh;
  position: THREE.BufferAttribute;
  normal: THREE.BufferAttribute;
  index: THREE.BufferAttribute;
  cache: HeightCache;
  cx: number;
  cz: number;
  holeX: number;
  holeZ: number;
}

/** 메카를 따라다니는 중첩 격자(클립맵) 지형 */
export function createTerrain(disposer: Disposer, scene: THREE.Scene, height: HeightFn, material: THREE.Material) {
  const levels: Level[] = [];
  for (let l = 0; l < LEVELS; l++) {
    const spacing = SPACING << l;
    const geometry = disposer.add(new THREE.BufferGeometry());
    const position = new THREE.BufferAttribute(new Float32Array(V * V * 3), 3);
    const normal = new THREE.BufferAttribute(new Float32Array(V * V * 3), 3);
    const index = new THREE.BufferAttribute(new Uint16Array(N * N * 6), 1);
    geometry.setAttribute('position', position);
    geometry.setAttribute('normal', normal);
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.receiveShadow = l < 2;
    mesh.castShadow = l === 0;
    scene.add(mesh);
    levels.push({ spacing, mesh, position, normal, index, cache: new HeightCache(spacing, height), cx: NaN, cz: NaN, holeX: NaN, holeZ: NaN });
  }

  function buildVertices(level: Level, outer: boolean): void {
    const { spacing, cache, cx, cz } = level;
    const pos = level.position.array as Float32Array;
    const nor = level.normal.array as Float32Array;
    const x0 = cx - N / 2;
    const z0 = cz - N / 2;
    let o = 0;
    for (let j = 0; j < V; j++) {
      const gz = z0 + j;
      for (let i = 0; i < V; i++) {
        const gx = x0 + i;
        let h = cache.get(gx, gz);
        let l = cache.get(gx - 1, gz);
        let r = cache.get(gx + 1, gz);
        let u = cache.get(gx, gz - 1);
        let d = cache.get(gx, gz + 1);
        // 바깥 경계의 홀수 정점은 상위 레벨 변 위에 올려 틈을 없앤다
        if (!outer) {
          if ((j === 0 || j === N) && (i & 1)) h = (l + r) / 2;
          else if ((i === 0 || i === N) && (j & 1)) h = (u + d) / 2;
        }
        pos[o] = gx * spacing;
        pos[o + 1] = h;
        pos[o + 2] = gz * spacing;
        const nx = l - r;
        const ny = 2 * spacing;
        const nz = u - d;
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
        nor[o] = nx / len;
        nor[o + 1] = ny / len;
        nor[o + 2] = nz / len;
        o += 3;
      }
    }
    level.position.needsUpdate = true;
    level.normal.needsUpdate = true;
  }

  /** 하위 레벨이 덮는 칸은 비우고 인덱스를 만든다 */
  function buildIndex(level: Level, hx: number, hz: number): void {
    const index = level.index.array as Uint16Array;
    const half = N / 4;
    let o = 0;
    for (let j = 0; j < N; j++) {
      const inZ = !Number.isNaN(hz) && j >= N / 2 + hz - half && j < N / 2 + hz + half;
      for (let i = 0; i < N; i++) {
        if (inZ && i >= N / 2 + hx - half && i < N / 2 + hx + half) continue;
        const a = i + j * V;
        const b = a + 1;
        const c = a + V;
        const d = c + 1;
        // (00,11,10), (00,01,11) — groundHeight의 보간과 같은 대각선
        index[o++] = a; index[o++] = d; index[o++] = b;
        index[o++] = a; index[o++] = c; index[o++] = d;
      }
    }
    level.index.needsUpdate = true;
    level.mesh.geometry.setDrawRange(0, o);
  }

  const fine = levels[0].cache;
  return {
    /** update(focus, true)에 필요한 높이를 줄 단위로 미리 계산한다 */
    *prefill(focus: THREE.Vector3): Generator<void> {
      for (const level of levels) {
        const unit = level.spacing * SNAP;
        const x0 = Math.round(focus.x / unit) * SNAP - N / 2;
        const z0 = Math.round(focus.z / unit) * SNAP - N / 2;
        for (let j = -1; j <= V; j++) {
          for (let i = -1; i <= V; i++) level.cache.get(x0 + i, z0 + j);
          yield;
        }
      }
    },
    /** 가장 촘촘한 격자의 삼각형과 동일한 보간 */
    groundHeight(x: number, z: number): number {
      const fx = x / SPACING;
      const fz = z / SPACING;
      const i = Math.floor(fx);
      const j = Math.floor(fz);
      const u = fx - i;
      const v = fz - j;
      const h00 = fine.get(i, j);
      const h11 = fine.get(i + 1, j + 1);
      if (u > v) {
        const h10 = fine.get(i + 1, j);
        return h00 + (h10 - h00) * u + (h11 - h10) * v;
      }
      const h01 = fine.get(i, j + 1);
      return h00 + (h11 - h01) * u + (h01 - h00) * v;
    },
    /** force가 아니면 프레임당 한 레벨만 다시 만든다 */
    update(focus: THREE.Vector3, force = false): void {
      for (let l = 0; l < LEVELS; l++) {
        const level = levels[l];
        const unit = level.spacing * SNAP;
        const cx = Math.round(focus.x / unit) * SNAP;
        const cz = Math.round(focus.z / unit) * SNAP;
        const moved = cx !== level.cx || cz !== level.cz;
        if (moved) {
          level.cx = cx;
          level.cz = cz;
          buildVertices(level, l === LEVELS - 1);
        }
        // 구멍 위치는 하위 레벨 중심의 상대 좌표로 정한다
        const child = l > 0 ? levels[l - 1] : null;
        const hx = child ? child.cx / 2 - level.cx : NaN;
        const hz = child ? child.cz / 2 - level.cz : NaN;
        if (!Object.is(hx, level.holeX) || !Object.is(hz, level.holeZ) || level.mesh.geometry.drawRange.count === Infinity) {
          level.holeX = hx;
          level.holeZ = hz;
          buildIndex(level, hx, hz);
        }
        if (moved && !force) {
          // 상위 레벨의 구멍은 즉시 맞춰 겹침과 빈틈을 막는다
          const parent = levels[l + 1];
          if (parent && !Number.isNaN(parent.cx)) {
            parent.holeX = level.cx / 2 - parent.cx;
            parent.holeZ = level.cz / 2 - parent.cz;
            buildIndex(parent, parent.holeX, parent.holeZ);
          }
          return;
        }
      }
    },
  };
}
