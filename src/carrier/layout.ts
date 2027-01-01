import * as THREE from 'three';
import type { SpawnPoint } from '../core/types';

/**
 * 격납고 치수(m). 바닥은 y=0, 뱃머리는 +Z. 단면은 위쪽 모서리를 45도로 깎은 팔각형에 가깝다.
 * 기지 격납고(120 x 180 x 48)와 달리 좁고 길고 낮다.
 */
export const HANGAR = { width: 40, height: 15, chamfer: 5, aft: -70, fore: 70 } as const;

const at = (x: number, z: number, yaw: number): SpawnPoint => ({ position: new THREE.Vector3(x, 0, z), yaw });

/** 메카 거치대 4곳. 가운데 레일을 사이에 두고 마주 본다 */
export const RACKS: readonly SpawnPoint[] = [
  at(-12.5, 8, Math.PI / 2),
  at(12.5, 8, -Math.PI / 2),
  at(-12.5, -14, Math.PI / 2),
  at(12.5, -14, -Math.PI / 2),
];

/** 늑골 간격과 첫 위치. 거치대는 늑골 사이에 들어간다 */
export const RIB = { first: -63.5, step: 11 } as const;

/** 사출 갑판으로 올라가는 승강기. 도착한 기체도 여기에 선다(비행선이 설 수 있는 크기) */
export const ELEVATOR = { z: 44, width: 22, depth: 30 } as const;
export const ARRIVAL: SpawnPoint = at(0, ELEVATOR.z, Math.PI);
/** 첫 번째 거치대의 메카를 올려다보는 자리 */
export const FOOT: SpawnPoint = at(-2.2, 9.6, -Math.PI / 2 - 0.12);

/**
 * 사출 갑판. 실제로는 격납고 바로 위층이지만, 같은 바닥 높이를 쓰도록 옆으로 떨어뜨려 놓고 장면 전환으로 잇는다.
 * x는 격납고로부터의 거리이고 나머지는 갑판 기준 좌표다: z=0이 사출 자리, exit가 뱃머리 출구 면이다.
 */
export const DECK = {
  x: 400, rear: -36, chamberWidth: 30, chamberHeight: 20, mouth: 16,
  width: 20, height: 16, door: 84, exit: 92,
} as const;

/** 외관 모델에서 사출구 바닥의 높이와 출구 면의 위치(원점은 선체 중심, +Z가 뱃머리) */
export const HULL_OPENING = { floor: -6, z: 150 } as const;
