import * as THREE from 'three';
import type { Sphere } from '../world/asteroids';
import type { Disposer } from '../world/common';

/**
 * 우주에 떠 있는 전함 해태의 외관. 로컬 +Z가 뱃머리이고 사출구도 그쪽을 향한다.
 * position은 선체 중심, yaw는 뱃머리 방향이다.
 */
export function createCarrierExterior(disposer: Disposer, position: THREE.Vector3, yaw: number) {
  const root = new THREE.Group();
  root.position.copy(position);
  root.rotation.y = yaw;
  // 모델이 완성될 때까지 쓰는 자리 표시
  const hull = new THREE.Mesh(
    disposer.add(new THREE.BoxGeometry(56, 44, 300)),
    disposer.add(new THREE.MeshStandardMaterial({ color: 0x5a6474, metalness: 0.5, roughness: 0.5 })),
  );
  root.add(hull);
  root.updateMatrixWorld(true);
  const colliders: Sphere[] = [-120, -60, 0, 60, 120].map((z) => ({ center: new THREE.Vector3(0, 0, z).applyMatrix4(root.matrixWorld), radius: 34 }));
  return {
    object: root,
    colliders,
    /** 사출구 앞. 도킹 거리와 사출 뒤 나타나는 자리의 기준이다 */
    entrance: new THREE.Vector3(0, 0, 165).applyMatrix4(root.matrixWorld),
    update(_time: number): void {},
  };
}
