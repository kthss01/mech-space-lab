import * as THREE from 'three';
import { play } from '../audio';
import type { InputState, MechClip, MechController, MechState, World } from '../core/types';
import { createAnimator } from '../mech/animator';
import { loadModel } from '../mech/model';
import { damp } from '../mech/util';

export const PILOT_HEIGHT = 1.8;
/** Sit 클립에서 원점(발바닥)부터 엉덩이까지의 높이. assets/pilot/scripts/rig.py의 SIT_HIP과 같다 */
export const SIT_HIP = 0.52;

const PILOT_CLIPS = ['Idle', 'Walk', 'Run', 'Jump', 'Fall', 'Land', 'Sit', 'Hang'] as const;
/** Sit은 조종석에 앉은 자세, Hang은 승강 줄에 매달린 자세다 */
export type PilotClip = (typeof PILOT_CLIPS)[number];

const RADIUS = 0.4;
const CENTER_Y = PILOT_HEIGHT / 2;
const WALK = 2.1;
const RUN = 6;
/** 발이 미끄러지지 않는 클립 원래의 이동 속도(m/s). assets/pilot/scripts/rig.py의 보폭과 주기에서 나온다 */
const WALK_CLIP = 1.55;
const RUN_CLIP = 5.05;
const JUMP_HEIGHT = 1.5;

const UP = new THREE.Vector3(0, 1, 0);

export interface Pilot extends MechController {
  /** 탑승 연출처럼 조작과 물리를 끄고 자세를 직접 정한다 */
  pose(dt: number, position: THREE.Vector3, yaw: number, clip: PilotClip, timeScale?: number): void;
  readonly yaw: number;
}

export async function createPilot(onProgress: (p: number) => void = () => {}): Promise<Pilot> {
  const model = await loadModel('pilot.glb', PILOT_HEIGHT, onProgress);
  const object = new THREE.Group();
  object.name = 'Pilot';
  object.add(model.root);
  const animator = createAnimator(model.root, model.clips, PILOT_CLIPS);

  const position = object.position;
  const velocity = new THREE.Vector3();
  const state: MechState = { mode: 'ground', grounded: true, boosting: false, throttle: 0, speed: 0, altitude: 0, boostFuel: 1, clip: 'Idle' };
  let world: World | null = null;
  let yaw = 0;
  let landTimer = 0;

  const right = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const wish = new THREE.Vector3();
  const center = new THREE.Vector3();
  const groundAt = (x: number, z: number) => world?.groundHeight(x, z) ?? -Infinity;

  function steer(dt: number, input: InputState, camera: THREE.Camera): void {
    right.set(1, 0, 0).applyQuaternion(camera.quaternion).setY(0).normalize();
    forward.crossVectors(UP, right);
    wish.set(0, 0, 0).addScaledVector(forward, input.move.y).addScaledVector(right, input.move.x);
    if (wish.lengthSq() > 1) wish.normalize();
    const moving = wish.lengthSq() > 0;
    const top = input.boost ? RUN : WALK;
    const k = damp(state.grounded ? 12 : 2, dt);
    velocity.x += (wish.x * top - velocity.x) * k;
    velocity.z += (wish.z * top - velocity.z) * k;
    if (moving) {
      const diff = Math.atan2(wish.x, wish.z) - yaw;
      yaw += Math.atan2(Math.sin(diff), Math.cos(diff)) * damp(12, dt);
    }
    if (!state.grounded) velocity.y -= world!.gravity * dt;
    else if (input.pressed.jump) {
      velocity.y = Math.sqrt(2 * world!.gravity * JUMP_HEIGHT);
      state.grounded = false;
      landTimer = 0;
    }
  }

  function touchDown(): void {
    if (velocity.y < -3) landTimer = 0.35;
    state.grounded = true;
    velocity.y = 0;
  }

  function move(dt: number): void {
    const steps = THREE.MathUtils.clamp(Math.ceil((velocity.length() * dt) / 0.3), 1, 12);
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      position.addScaledVector(velocity, h);
      const ground = groundAt(position.x, position.z);
      if (state.grounded) {
        // 내리막에서는 이동 거리만큼 아래까지 지면에 붙인다
        const snap = 0.12 + Math.hypot(velocity.x, velocity.z) * h * 1.5;
        if (position.y - ground <= snap) position.y = ground;
        else state.grounded = false;
      } else if (position.y <= ground) {
        position.y = ground;
        if (velocity.y <= 0) touchDown();
      }

      center.copy(position).y += CENTER_Y;
      const normal = world!.resolveCollision(center, RADIUS);
      if (normal) {
        position.copy(center).y -= CENTER_Y;
        const into = velocity.dot(normal);
        if (normal.y > 0.7 && velocity.y <= 0) touchDown();
        else if (into < 0) velocity.addScaledVector(normal, -into);
      }
    }
  }

  let stride = 0;
  function animate(dt: number): void {
    const flat = Math.hypot(velocity.x, velocity.z);
    let clip: MechClip = 'Idle';
    let timeScale = 1;
    landTimer = Math.max(0, landTimer - dt);
    if (!state.grounded) clip = velocity.y > 0.5 ? 'Jump' : 'Fall';
    else if (landTimer > 0 && flat < 1.5) clip = 'Land';
    else if (flat > 0.25) {
      const running = flat > (state.clip === 'Run' ? 3.2 : 3.8);
      clip = running ? 'Run' : 'Walk';
      timeScale = Math.max(0.5, flat / (running ? RUN_CLIP : WALK_CLIP));
    }
    if (clip === 'Walk' || clip === 'Run') {
      // 한 주기에 두 번 발이 닿는다
      const before = Math.floor(stride);
      stride += (dt * timeScale * 2) / (model.clips.find((c) => c.name === clip)?.duration ?? 1);
      if (Math.floor(stride) !== before) play('footstepHuman', { volume: clip === 'Run' ? 1 : 0.7 });
    } else stride = 0;
    state.clip = clip;
    animator.play(clip, timeScale);
    animator.update(dt);
  }

  return {
    object, position, velocity, state,
    height: PILOT_HEIGHT,
    viewDistance: 5,
    get yaw() { return yaw; },
    enterWorld(next, spawn) {
      world = next;
      next.scene.add(object);
      object.visible = true;
      position.copy(spawn.position);
      const ground = groundAt(position.x, position.z);
      if (ground > -Infinity && position.y < ground + 1) position.y = ground;
      velocity.set(0, 0, 0);
      yaw = spawn.yaw;
      object.rotation.set(0, yaw, 0);
      landTimer = 0;
      state.grounded = position.y <= ground;
      state.speed = 0;
      state.altitude = ground > -Infinity ? position.y - ground : null;
      state.clip = 'Idle';
      animator.play('Idle', 1);
      animator.update(0);
    },
    update(dt, input, camera) {
      if (!world || dt <= 0) return;
      steer(dt, input, camera);
      move(dt);
      state.speed = velocity.length();
      const ground = groundAt(position.x, position.z);
      state.altitude = ground > -Infinity ? position.y - ground : null;
      object.rotation.set(0, yaw, 0);
      animate(dt);
    },
    pose(dt, at, facing, clip, timeScale = 1) {
      position.copy(at);
      yaw = facing;
      object.rotation.set(0, yaw, 0);
      velocity.set(0, 0, 0);
      state.speed = 0;
      state.grounded = true;
      state.altitude = 0;
      animator.play(clip, timeScale);
      animator.update(dt);
    },
  };
}
