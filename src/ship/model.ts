import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { HATCH_CLIP, THRUSTER_PREFIX, type VehicleSpec } from '../core/types';

/** 착륙 다리 클립. 0초 접힘, 끝 펼침 */
const GEAR_CLIP = 'Gear';

export interface ShipModel {
  root: THREE.Object3D;
  /** FX_Thruster_ 뒤의 이름으로 찾는다. 예: Main_L, RCS_NoseUp_R */
  thrusters: Map<string, THREE.Object3D>;
  setHatch(open: number): void;
  setGear(down: number): void;
}

export async function loadShipModel(spec: VehicleSpec): Promise<ShipModel> {
  const gltf = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync(`${import.meta.env.BASE_URL}models/${spec.file}`);
  const root = gltf.scene;
  const thrusters = new Map<string, THREE.Object3D>();
  root.traverse((o) => {
    if (o.name.startsWith(THRUSTER_PREFIX)) thrusters.set(o.name.slice(THRUSTER_PREFIX.length + 1), o);
    if (o instanceof THREE.Mesh) {
      const glass = (o.material as THREE.Material).transparent;
      o.castShadow = !glass;
      o.receiveShadow = !glass;
    }
  });

  // 재생하지 않고 시각만 옮겨서 쓴다
  const mixer = new THREE.AnimationMixer(root);
  const scrub = (name: string) => {
    const clip = THREE.AnimationClip.findByName(gltf.animations, name);
    if (!clip) return () => {};
    const action = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play().paused = true;
    return (k: number) => {
      action.time = THREE.MathUtils.clamp(k, 0, 1) * clip.duration;
      mixer.update(0);
    };
  };
  return { root, thrusters, setHatch: scrub(HATCH_CLIP), setGear: scrub(GEAR_CLIP) };
}
