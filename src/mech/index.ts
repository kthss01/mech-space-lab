import * as THREE from 'three';
import type { CameraRig, MechController, MechState, World } from '../core/types';

// 임시 구현: 조종 시스템 담당이 교체한다
export async function createMech(onProgress: (p: number) => void): Promise<MechController> {
  onProgress(1);
  const object = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(3, 8, 2), new THREE.MeshStandardMaterial({ color: 0x8899aa, metalness: 0.6, roughness: 0.4 }));
  body.position.y = 4;
  body.castShadow = true;
  object.add(body);
  const velocity = new THREE.Vector3();
  const state: MechState = { mode: 'space', grounded: false, boosting: false, throttle: 0, speed: 0, altitude: null, boostFuel: 1, clip: 'Idle' };
  let world: World | null = null;
  const dir = new THREE.Vector3();
  return {
    object, position: object.position, velocity, state,
    enterWorld(w, spawn) {
      world = w;
      w.scene.add(object);
      object.position.copy(spawn.position);
      object.rotation.set(0, spawn.yaw, 0);
      state.mode = w.kind === 'space' ? 'space' : 'ground';
    },
    update(dt, input, camera) {
      dir.set(input.move.x, 0, -input.move.y).applyQuaternion(camera.quaternion);
      dir.y += input.vertical;
      velocity.copy(dir).multiplyScalar(input.boost ? 400 : 60);
      object.position.addScaledVector(velocity, dt);
      const ground = world?.groundHeight(object.position.x, object.position.z) ?? null;
      if (ground !== null) object.position.y = Math.max(object.position.y, ground);
      world?.resolveCollision(object.position, 4);
      state.speed = velocity.length();
      state.altitude = ground === null ? null : object.position.y - ground;
      if (world?.kind === 'surface') state.mode = (state.altitude ?? 0) > 1 ? 'air' : 'ground';
    },
  };
}

export function createCameraRig(): CameraRig {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.5, 60000);
  let yaw = 0;
  let pitch = 0.2;
  let distance = 22;
  return {
    camera,
    snap(_mech, y) { yaw = y; },
    update(_dt, input, mech) {
      yaw -= input.look.x;
      pitch = THREE.MathUtils.clamp(pitch + input.look.y, -1.4, 1.4);
      distance = THREE.MathUtils.clamp(distance + input.zoom * 2, 8, 80);
      camera.position.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(distance).add(mech.position);
      camera.position.y += 6;
      camera.lookAt(mech.position.x, mech.position.y + 5, mech.position.z);
    },
  };
}
