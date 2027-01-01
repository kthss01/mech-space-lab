import * as THREE from 'three';
import { MECH_HEIGHT } from '../core/types';
import { DECK, HANGAR } from './layout';

interface Box {
  minX: number; maxX: number;
  minY: number; maxY: number;
  minZ: number; maxZ: number;
}

/** 이 높이 이하로 걸치면 밀어내지 않고 위로 올려 세운다 */
const STEP_UP = 1.2;
/** 상자 윗면에 서 있다고 보는 여유 */
const REST = 0.05;

/**
 * 격납고 충돌. 규칙은 src/base/collision.ts와 같다: 대상은 세로 원기둥이고,
 * 반지름 2 이상(기체)은 중심에서 위아래 4m, 그보다 작으면(조종사·카메라) 반지름만큼이다.
 */
export function createCollision() {
  const boxes: Box[] = [];
  const normal = new THREE.Vector3();

  return {
    /** 바닥 중심 (x, z), 크기 (w, h, d), 아랫면 높이 y */
    add(x: number, z: number, w: number, h: number, d: number, y = 0): void {
      boxes.push({ minX: x - w / 2, maxX: x + w / 2, minY: y, maxY: y + h, minZ: z - d / 2, maxZ: z + d / 2 });
    },
    resolve(p: THREE.Vector3, radius: number): THREE.Vector3 | null {
      // 사출 갑판에서는 연출이 위치를 정한다
      if (p.x > DECK.x / 2) return null;
      const big = radius >= 2;
      const half = big ? MECH_HEIGHT / 2 : radius;
      let hit = false;

      for (const b of boxes) {
        const bottom = p.y - half;
        if (bottom > b.maxY + REST || p.y + half <= b.minY) continue;
        const dx = p.x - THREE.MathUtils.clamp(p.x, b.minX, b.maxX);
        const dz = p.z - THREE.MathUtils.clamp(p.z, b.minZ, b.maxZ);
        const d2 = dx * dx + dz * dz;
        if (d2 >= radius * radius) continue;

        const up = b.maxY - bottom;
        const down = p.y + half - b.minY;
        const d = Math.sqrt(d2);
        let nx = 0;
        let nz = 0;
        let side: number;
        if (d > 1e-6) {
          nx = dx / d;
          nz = dz / d;
          side = radius - d;
        } else {
          const exits = [p.x - b.minX, b.maxX - p.x, p.z - b.minZ, b.maxZ - p.z];
          const k = exits.indexOf(Math.min(...exits));
          nx = k === 0 ? -1 : k === 1 ? 1 : 0;
          nz = k === 2 ? -1 : k === 3 ? 1 : 0;
          side = exits[k] + radius;
        }

        if (up <= STEP_UP) {
          p.y += Math.max(0, up);
          normal.set(0, 1, 0);
        } else if (down < Math.min(side, 1.5)) {
          p.y -= down;
          normal.set(0, -1, 0);
        } else {
          p.x += nx * side;
          p.z += nz * side;
          normal.set(nx, 0, nz);
        }
        hit = true;
      }

      // 벽, 천장, 깎인 모서리. 비행선은 실제 높이(중심 위 약 5m)로 천장을 본다
      const limX = HANGAR.width / 2 - radius;
      const limY = HANGAR.height - 0.6 - (big ? MECH_HEIGHT / 2 + 1 : radius);
      const sx = Math.sign(p.x) || 1;
      if (Math.abs(p.x) > limX) {
        normal.set(-sx, 0, 0);
        p.x = sx * limX;
        hit = true;
      }
      for (const [end, s] of [[HANGAR.fore, 1], [HANGAR.aft, -1]] as const) {
        const over = (p.z - end) * s + radius;
        if (over <= 0) continue;
        normal.set(0, 0, -s);
        p.z -= over * s;
        hit = true;
      }
      if (p.y > limY) {
        normal.set(0, -1, 0);
        p.y = limY;
        hit = true;
      }
      // 모서리 면: |x| + y = 반폭 + 높이 - 깎은 길이. 비행선은 날개가 낮아 몸통 폭만 본다
      const reach = big ? Math.min(radius, 3) + half : radius * Math.SQRT2;
      const over = Math.abs(p.x) + p.y + reach - (HANGAR.width / 2 + HANGAR.height - HANGAR.chamfer);
      if (over > 0) {
        p.x -= (sx * over) / 2;
        p.y -= over / 2;
        normal.set(-sx * Math.SQRT1_2, -Math.SQRT1_2, 0);
        hit = true;
      }
      return hit ? normal : null;
    },
  };
}

export type Collision = ReturnType<typeof createCollision>;
