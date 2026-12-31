import * as THREE from 'three';
import type { SpawnPoint } from '../core/types';

/** 격납고 치수(m). 바닥은 y=0, 우주로 열린 큰 출입구는 +Z 벽, 관제실은 -Z 벽에 있다 */
export const HANGAR = {
  width: 120,
  depth: 180,
  height: 48,
  doorWidth: 92,
  doorHeight: 34,
} as const;

const at = (x: number, z: number, yaw: number): SpawnPoint => ({ position: new THREE.Vector3(x, 0, z), yaw });

/** 메카 정비대 4곳. 순서는 B1..B4이며 모두 중앙 통로를 바라본다 */
export const MECH_BAYS: readonly SpawnPoint[] = [
  at(-43, 12, Math.PI / 2),
  at(43, 12, -Math.PI / 2),
  at(-43, -26, Math.PI / 2),
  at(43, -26, -Math.PI / 2),
];

/** 비행선 착륙 패드(길이 30m 안팎). 출입구(+Z)를 바라본다 */
export const SHIP_PAD: SpawnPoint = at(0, -48, 0);

/** 사출 발판 위치. 출입구(+Z)를 바라본다 */
export const LAUNCH_PAD: SpawnPoint = at(0, 66, 0);

/** 사출 통로(출입구 바깥 +Z로 뻗는다) */
export const CORRIDOR = { width: 36, height: 26, start: 90, end: 260 } as const;

/** 도착 지점: 출입구 안쪽에서 격납고를 바라본다 */
export const ENTRY: SpawnPoint = at(0, 48, Math.PI);
