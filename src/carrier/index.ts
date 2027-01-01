import * as THREE from 'three';
import type { ParkingSpot, World } from '../core/types';
import { Disposer } from '../world/common';
import { createHull } from './bow';
import { createCollision } from './collision';
import { createContext } from './context';
import { createDeck } from './deck';
import { loadCarrierModel } from './exterior';
import { createHangar } from './hangar';
import { createLauncher } from './launch';
import { ARRIVAL, DECK, FOOT, HANGAR, RACKS } from './layout';
import { createLights, type Stage } from './lights';
import { createMaterials } from './materials';
import { createOutside } from './outside';

/** 거치대에 세우는 메카. 비행선은 싣지 않는다 */
const PARKING: readonly ParkingSpot[] = ['astra', 'capella', 'dolmen', 'volans'].map((vehicle, i) => ({ vehicle, at: RACKS[i] }));

/** 우주전함 해태 내부 격납고와 그 위층의 사출 갑판 */
export function createCarrierWorld(renderer: THREE.WebGLRenderer): World {
  const disposer = new Disposer();
  const scene = new THREE.Scene();
  scene.environmentIntensity = 0.5;
  const collision = createCollision();
  const materials = createMaterials(disposer);

  const hangarRoot = new THREE.Group();
  const hangarContext = createContext(disposer, hangarRoot, materials, collision);
  const hangar = createHangar(hangarContext);
  hangarContext.build();

  const deckRoot = new THREE.Group();
  deckRoot.position.x = DECK.x;
  const deckContext = createContext(disposer, deckRoot, materials);
  const deck = createDeck(deckContext);
  deckContext.build();

  const hull = createHull(disposer, materials);
  const loading = loadCarrierModel().then(hull.swap)
    .catch((e: unknown) => console.warn('전함 모델을 불러오지 못해 임시 뱃머리를 쓴다:', e instanceof Error ? e.message : e));
  scene.add(hangarRoot, deckRoot, hull.group);
  const sky = createOutside(disposer, scene, renderer);
  const lights = createLights(disposer, scene);

  /** 지금 장면에 필요한 것만 그린다. 조명은 이 묶음 밖에 있어 개수가 변하지 않는다 */
  function show(stage: Stage): void {
    hangarRoot.visible = stage === 'hangar';
    deckRoot.visible = stage !== 'hangar';
    sky.visible = stage !== 'hangar';
    hull.group.visible = stage === 'outside';
  }
  const launcher = createLauncher({ disposer, scene, hangar, deck, lights, show, world: () => world });

  let time = 0;
  let settled = false;
  let alert = false;
  const world: World = {
    id: 'carrier', name: '전함 해태 격납고', kind: 'surface', scene,
    gravity: 9, exitAltitude: Infinity, destinations: [],
    spawn: ARRIVAL,
    parking: PARKING,
    launch: launcher.launch,
    loading,
    ceiling: HANGAR.height,
    footSpawn: FOOT,
    environmentAt: new THREE.Vector3(0, 7, -3),
    groundHeight: () => 0,
    resolveCollision: collision.resolve,
    setAlert(on) {
      alert = on;
      if (!on && !launcher.active) lights.set('hangar');
    },
    update(dt, focus) {
      time += dt;
      // 경보 중에는 흰 조명을 낮추고 붉은 조명을 맥동시킨다
      if (alert && !launcher.active) lights.set('hangar', 2.4 + 2 * Math.sin(time * 5), 0.4);
      lights.follow(focus);
      hangar.animate(time);
      // dt가 0인 준비 단계에서는 모든 장면을 보이게 두어 셰이더와 텍스처를 미리 올린다
      if (!settled && dt > 0) {
        settled = true;
        if (!launcher.active) launcher.rest();
      }
    },
    dispose() {
      launcher.dispose();
      disposer.dispose();
    },
  };
  return world;
}
