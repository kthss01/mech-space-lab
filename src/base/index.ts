import * as THREE from 'three';
import type { ParkingSpot, World } from '../core/types';
import { createSunLight, Disposer } from '../world/common';
import { createCollision } from './collision';
import { createContext } from './context';
import { createLaunchDeck } from './launch';
import { ENTRY, MECH_BAYS, SHIP_PAD } from './layout';
import { createMaterials } from './materials';
import { createOutside } from './outside';
import { buildProps } from './props';
import { buildShell } from './shell';

export { LAUNCH_PAD, MECH_BAYS, SHIP_PAD } from './layout';

/**
 * 주차 목록. 지금 등록된 기체는 astra뿐이다.
 * 새 메카는 MECH_BAYS[1..3], 비행선은 SHIP_PAD에 항목을 더한다.
 */
const PARKING: readonly ParkingSpot[] = [
  { vehicle: 'astra', at: MECH_BAYS[0] },
  { vehicle: 'capella', at: MECH_BAYS[1] },
  { vehicle: 'dolmen', at: MECH_BAYS[2] },
  { vehicle: 'volans', at: MECH_BAYS[3] },
  { vehicle: 'durumi', at: SHIP_PAD },
];
/** 아스트라 정비대 앞에서 메카를 바라보고 시작한다 */
const FOOT_SPAWN = { position: new THREE.Vector3(-22, 0, 16), yaw: -Math.PI / 2 };

/** 우주 기지 내부 격납고 */
export function createBaseWorld(renderer: THREE.WebGLRenderer): World {
  const disposer = new Disposer();
  const scene = new THREE.Scene();
  scene.environmentIntensity = 0.55;

  const collision = createCollision();
  const root = new THREE.Group();
  scene.add(root);
  const materials = createMaterials(disposer);
  const ctx = createContext(disposer, root, materials, collision);
  buildShell(ctx);
  const animate = buildProps(ctx);
  ctx.build();
  const outside = createOutside(disposer, scene, renderer);
  const launcher = createLaunchDeck(disposer, scene, materials);

  // 천장 조명 역할의 그림자 광원(벽과 천장은 그림자를 드리우지 않는다)
  const key = createSunLight(0xdfe8ff, 1.3, new THREE.Vector3(0.22, 1, 0.34).normalize());
  scene.add(key.light, key.light.target, new THREE.HemisphereLight(0xaebfe6, 0x2c2620, 0.75));
  const point = (color: number, intensity: number, x: number, y: number, z: number, distance = 75) => {
    const light = new THREE.PointLight(color, intensity, distance, 1.7);
    light.position.set(x, y, z);
    scene.add(light);
  };
  point(0xffc890, 260, -40, 18, -8);
  point(0xffc890, 260, 40, 18, -8);
  point(0x9fc8ff, 260, 0, 24, -52);
  point(0x70c8ff, 200, 0, 16, 76);
  point(0xffd8a8, 45, -32, 5, -80, 22);
  point(0xffd8a8, 45, 32, 5, -80, 22);

  // 환경맵은 바닥이 아니라 격납고 한가운데 높이에서 굽는다
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = disposer.add(pmrem.fromScene(scene, 0.02, 1, 60000, { position: new THREE.Vector3(0, 14, 10) }));
  pmrem.dispose();
  scene.environment = env.texture;

  let time = 0;
  return {
    id: 'base', name: '아르고 기지 격납고', kind: 'surface', scene,
    gravity: 9, exitAltitude: Infinity, destinations: [],
    spawn: ENTRY,
    parking: PARKING,
    launch: launcher.deck,
    footSpawn: FOOT_SPAWN,
    groundHeight: () => 0,
    resolveCollision: collision.resolve,
    update(dt, focus) {
      time += dt;
      key.follow(focus);
      animate(time);
      outside(time);
    },
    dispose() {
      launcher.dispose();
      key.light.dispose();
      disposer.dispose();
    },
  };
}
