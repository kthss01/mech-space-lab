import * as THREE from 'three';
import { MECH_HEIGHT } from '../core/types';
import { HANGAR } from './layout';

interface Box {
  minX: number; maxX: number;
  minY: number; maxY: number;
  minZ: number; maxZ: number;
}

/** 이 높이 이하로 걸치면 밀어내지 않고 위로 올려 세운다 */
const STEP_UP = 1.2;
/** 상자 윗면에 서 있다고 보는 여유(접지 상태가 깜빡이지 않게 한다) */
const REST = 0.05;

/**
 * 격납고 충돌. 지상의 대상은 구가 아니라 세로 원기둥으로 다룬다.
 * 메카(반지름 2 이상)는 중심에서 위아래 4m, 조종사·카메라는 반지름만큼이다.
 */
export function createCollision() {
  const boxes: Box[] = [];
  const normal = new THREE.Vector3();

  return {
    /** 바닥 중심 (x, z), 아랫면 높이 y, 크기 (w, h, d) */
    add(x: number, z: number, w: number, h: number, d: number, y = 0): void {
      boxes.push({ minX: x - w / 2, maxX: x + w / 2, minY: y, maxY: y + h, minZ: z - d / 2, maxZ: z + d / 2 });
    },
    resolve(p: THREE.Vector3, radius: number): THREE.Vector3 | null {
      const half = radius >= 2 ? MECH_HEIGHT / 2 : radius;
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
        // 수평으로 빠져나가는 방향과 거리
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

      // 벽과 천장. 출입구도 역장으로 막혀 있다
      const limX = HANGAR.width / 2 - radius;
      const limZ = HANGAR.depth / 2 - radius;
      const limY = HANGAR.height - 1 - (radius >= 2 ? Math.max(radius, MECH_HEIGHT / 2 + 1) : radius);
      if (Math.abs(p.x) > limX) {
        normal.set(-Math.sign(p.x), 0, 0);
        p.x = Math.sign(p.x) * limX;
        hit = true;
      }
      if (Math.abs(p.z) > limZ) {
        normal.set(0, 0, -Math.sign(p.z));
        p.z = Math.sign(p.z) * limZ;
        hit = true;
      }
      if (p.y > limY) {
        normal.set(0, -1, 0);
        p.y = limY;
        hit = true;
      }
      return hit ? normal : null;
    },
  };
}

export type Collision = ReturnType<typeof createCollision>;
