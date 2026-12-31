import * as THREE from 'three';
import type { Disposer } from '../world/common';
import type { Collision } from './collision';
import { Builder, instances, type Placement } from './kit';
import type { Materials } from './materials';

/**
 * 격납고를 조립하는 동안 쓰는 모음. 움직이지 않는 것은 여기에 담았다가 한 번에 만든다.
 * shell은 그림자를 드리우지 않는 벽·천장이다(위에서 비추는 조명을 막지 않게).
 */
export function createContext(disposer: Disposer, root: THREE.Object3D, mat: Materials, collision: Collision) {
  const shell = new Builder();
  const body = new Builder();
  const beams: Placement[] = [];
  const posts: Placement[] = [];
  const lamps: Placement[] = [];
  const cargo: Placement[] = [];
  const barrels: Placement[] = [];
  const unit = () => new THREE.BoxGeometry(1, 1, 1);

  return {
    disposer, root, mat, collision, shell, body,
    /** 길이 1짜리 상자 막대(strut로 배치) */
    beams,
    /** 난간 기둥(높이 1.1m). p는 바닥 위치 */
    posts,
    /** 흰 조명 상자. s가 크기 */
    lamps,
    /** 컨테이너 6 x 2.6 x 2.6 */
    cargo,
    /** 드럼통. p는 바닥 위치 */
    barrels,
    build(): void {
      shell.build(disposer, root, false, true);
      body.build(disposer, root);
      instances(disposer, root, unit(), mat.dark, beams);
      instances(disposer, root, new THREE.BoxGeometry(0.1, 1.1, 0.1).translate(0, 0.55, 0), mat.yellow, posts, false);
      instances(disposer, root, unit(), mat.lamp, lamps, false, false);
      instances(disposer, root, new THREE.BoxGeometry(6, 2.6, 2.6), mat.cargo, cargo);
      instances(disposer, root, new THREE.CylinderGeometry(0.5, 0.5, 1.3, 14).translate(0, 0.65, 0), mat.hull, barrels);
    },
  };
}

export type Context = ReturnType<typeof createContext>;
