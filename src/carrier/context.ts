import * as THREE from 'three';
import { Builder, instances, type Placement } from '../base/kit';
import type { Disposer } from '../world/common';
import type { Collision } from './collision';
import type { Materials } from './materials';

/** 장면 한 벌(격납고, 사출 갑판)을 조립하는 동안 쓰는 모음. 움직이지 않는 것은 여기에 담아 한 번에 만든다 */
export function createContext(disposer: Disposer, root: THREE.Object3D, mat: Materials, collision: Collision | null = null) {
  const shell = new Builder();
  const body = new Builder();
  const struts: Placement[] = [];
  const braces: Placement[] = [];
  const posts: Placement[] = [];
  const lamps: Placement[] = [];
  const battle: Placement[] = [];
  const crates: Placement[] = [];
  const shells: Placement[] = [];
  const boxes: Placement[] = [];
  const unit = () => new THREE.BoxGeometry(1, 1, 1);

  return {
    disposer, root, mat, collision,
    /** 그림자를 드리우지 않는 벽·천장 */
    shell,
    body,
    /** 길이 1짜리 막대(strut로 배치). braces는 노란색 */
    struts, braces,
    /** 난간 기둥(높이 1.1m). p는 바닥 위치 */
    posts,
    /** 흰 작업등과 붉은 전투 조명. s가 크기 */
    lamps, battle,
    /** 탄약 상자 1.9 x 0.95 x 1.1 */
    crates,
    /** 세워 둔 포탄(높이 1.5m). p는 바닥 위치 */
    shells,
    /** 벽면의 잔 기계 상자. s가 크기 */
    boxes,
    /** 움직이는 부품 하나 */
    part(material: THREE.Material, geometry: THREE.BufferGeometry, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Mesh {
      const mesh = new THREE.Mesh(disposer.add(geometry), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    },
    build(): void {
      shell.build(disposer, root, false, true);
      body.build(disposer, root);
      const put = (g: THREE.BufferGeometry, m: THREE.Material, list: Placement[], cast: boolean) => {
        if (list.length) instances(disposer, root, g, m, list, cast, cast);
      };
      put(unit(), mat.frame, struts, true);
      put(unit(), mat.yellow, braces, true);
      put(new THREE.BoxGeometry(0.09, 1.1, 0.09).translate(0, 0.55, 0), mat.yellow, posts, false);
      put(unit(), mat.lamp, lamps, false);
      put(unit(), mat.battle, battle, false);
      put(new THREE.BoxGeometry(1.9, 0.95, 1.1), mat.olive, crates, true);
      put(new THREE.LatheGeometry([[0.15, 0], [0.2, 0.03], [0.2, 0.95], [0.16, 1.02], [0.14, 1.2], [0.06, 1.44], [0, 1.5]].map(([x, y]) => new THREE.Vector2(x, y)), 12), mat.brass, shells, true);
      put(unit(), mat.gear, boxes, false);
    },
  };
}

export type Context = ReturnType<typeof createContext>;
