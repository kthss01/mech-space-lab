import * as THREE from 'three';
import { HATCH_CLIP, MECH_CLIPS, type InputState, type MechClip, type MechState, type Vehicle, type VehicleSpec, type World } from '../core/types';
import { createAnimator } from './animator';
import { loadModel } from './model';
import { createThrusters } from './thrusters';
import { damp } from './util';

/** 메카 규격에 ground가 빠졌을 때의 보행 성능 */
const DEFAULT_GROUND = { walk: 8, run: 20, walkClip: 6.2, runClip: 13.5, jumpHeight: 9 };
/** 서브스텝 하나가 이동하는 최대 거리(m) */
const MAX_STEP = 2;
/** 비행 중 시선 상하각의 불감대. 살짝 내려다보는 기본 시점에서 고도가 유지된다 */
const PITCH_DEAD = 0.2;
/** 회피 기동: 지속 시간, 다시 쓸 수 있을 때까지(초), 연료, 장소별 속도(m/s) */
const DODGE = { time: 0.4, rest: 0.85, fuel: 0.08, speed: { space: 170, air: 75, ground: 34 } };

const UP = new THREE.Vector3(0, 1, 0);
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);
/** 카메라 전방(-Z)을 메카 전방(+Z)으로 바꾸는 회전 */
const FLIP = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI);

/** 규격에 맞는 크기와 속도로 움직이는 메카를 만든다 */
export async function createMech(spec: VehicleSpec, onProgress: (p: number) => void = () => {}): Promise<Vehicle> {
  const model = await loadModel(spec.file, spec.height, onProgress);
  const { walk, run, walkClip, runClip, jumpHeight } = spec.ground ?? DEFAULT_GROUND;
  const { air, space } = spec;
  const CENTER_Y = spec.height / 2;

  // object(위치와 방위) > pivot(몸 중심 기준 기울임) > model
  const object = new THREE.Group();
  object.name = spec.id;
  const pivot = new THREE.Group();
  pivot.position.y = CENTER_Y;
  /** 회피할 때 몸의 세로축으로 한 바퀴 도는 층 */
  const spin = new THREE.Group();
  const holder = new THREE.Group();
  holder.position.y = -CENTER_Y;
  holder.add(model.root);
  spin.add(holder);
  pivot.add(spin);
  object.add(pivot);

  const animator = createAnimator(model.root, model.clips, MECH_CLIPS, HATCH_CLIP);
  const thrusters = createThrusters(holder, model.thrusters, spec.height / 8);

  // 전원에 따라 밝기를 바꿀 발광 재질
  const glows = new Map<THREE.MeshStandardMaterial, number>();
  model.root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m instanceof THREE.MeshStandardMaterial && (m.emissiveMap || m.emissive.getHex())) glows.set(m, m.emissiveIntensity);
    }
  });
  let power = 1;
  let rising = false;

  const position = object.position;
  const velocity = new THREE.Vector3();
  const state: MechState = { mode: 'space', grounded: false, boosting: false, throttle: 0, speed: 0, altitude: null, boostFuel: 1, clip: 'Idle' };

  let world: World | null = null;
  let yaw = 0;
  let landTimer = 0;
  let dodgeTime = 0;
  let dodgeRest = 0;
  let dodgeRoll = 0;
  const dodgeDir = new THREE.Vector3();
  let exhausted = false; // 연료가 바닥나면 조금 찰 때까지 부스트 잠금

  const right = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const up = new THREE.Vector3();
  const wish = new THREE.Vector3();
  const center = new THREE.Vector3();
  const local = new THREE.Vector3();
  const targetQuat = new THREE.Quaternion();
  const invQuat = new THREE.Quaternion();
  const tmpQuat = new THREE.Quaternion();
  const prevRef = new THREE.Quaternion();
  const ref = new THREE.Quaternion();

  const groundAt = (x: number, z: number) => world?.groundHeight(x, z) ?? -Infinity;

  function takeOff(vy: number): void {
    state.mode = 'air';
    state.grounded = false;
    velocity.y = Math.max(velocity.y, vy);
    landTimer = 0;
  }

  function touchDown(): void {
    if (velocity.y < -4 || state.mode === 'air') landTimer = 0.5;
    state.mode = 'ground';
    state.grounded = true;
    velocity.y = 0;
  }

  /** 부스트 가능 여부를 판단하고 연료를 갱신한다 */
  function burnFuel(dt: number, wants: boolean, drain: number): boolean {
    if (state.boostFuel <= 0) exhausted = true;
    else if (state.boostFuel > 0.15) exhausted = false;
    const boosting = wants && !exhausted;
    const rate = boosting ? -drain : state.grounded ? 0.35 : 0.15;
    state.boostFuel = THREE.MathUtils.clamp(state.boostFuel + rate * dt, 0, 1);
    return boosting;
  }

  /** 카메라 기준 수평 축. 오른쪽 벡터에서 구하므로 위아래를 봐도 안정적이다 */
  function flatAxes(camera: THREE.Camera): void {
    right.set(1, 0, 0).applyQuaternion(camera.quaternion).setY(0).normalize();
    forward.crossVectors(UP, right);
  }

  function turnToward(x: number, z: number, rate: number, dt: number): void {
    const diff = Math.atan2(x, z) - yaw;
    yaw += Math.atan2(Math.sin(diff), Math.cos(diff)) * damp(rate, dt);
  }

  function updateGround(dt: number, input: InputState, camera: THREE.Camera, gravity: number): void {
    flatAxes(camera);
    wish.set(0, 0, 0).addScaledVector(forward, input.move.y).addScaledVector(right, input.move.x);
    if (wish.lengthSq() > 1) wish.normalize();
    const moving = wish.lengthSq() > 0;
    const top = input.boost ? run : walk;

    // 수평 속도는 가감속 한도 안에서 목표를 따라간다
    const dx = wish.x * top - velocity.x;
    const dz = wish.z * top - velocity.z;
    const gap = Math.hypot(dx, dz);
    const accel = (state.grounded ? (moving ? 2.75 : 3.5) : moving ? 1 : 0.2) * run * dt;
    const k = gap > accel ? accel / gap : 1;
    velocity.x += dx * k;
    velocity.z += dz * k;
    if (moving) turnToward(wish.x, wish.z, 10, dt);

    state.boosting = false;
    burnFuel(dt, false, 0);

    if (state.grounded) {
      if (input.pressed.toggleFlight) takeOff(14);
      else if (input.pressed.jump) {
        velocity.y = Math.sqrt(2 * gravity * jumpHeight);
        state.grounded = false;
        landTimer = 0;
      }
    } else if (input.pressed.jump || input.pressed.toggleFlight) {
      takeOff(8);
    } else {
      velocity.y -= gravity * dt;
    }
  }

  function updateAir(dt: number, input: InputState, camera: THREE.Camera): void {
    flatAxes(camera);
    local.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const look = Math.asin(THREE.MathUtils.clamp(local.y, -1, 1));
    const pitch = Math.sign(look) * Math.max(0, Math.abs(look) - PITCH_DEAD);
    wish.set(0, 0, 0)
      .addScaledVector(forward, input.move.y * Math.cos(pitch))
      .addScaledVector(right, input.move.x);
    wish.y = input.move.y * Math.sin(pitch);
    if (wish.lengthSq() > 1) wish.normalize();

    const thrusting = wish.lengthSq() > 0 || input.vertical !== 0;
    const boosting = burnFuel(dt, input.boost && thrusting, 1 / 9);
    state.boosting = boosting;
    wish.multiplyScalar(boosting ? air.boost : air.cruise);
    wish.y += input.vertical * (boosting ? 60 : 28);
    velocity.lerp(wish, damp(input.brake ? 5 : thrusting ? 2 : 2.8, dt));

    if (Math.hypot(wish.x, wish.z) > 1) turnToward(wish.x, wish.z, 6, dt);
    if (input.pressed.toggleFlight) state.mode = 'ground'; // 비행 해제 후 낙하
  }

  function updateSpace(dt: number, input: InputState, camera: THREE.Camera): void {
    right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    wish.set(0, 0, 0)
      .addScaledVector(forward, input.move.y)
      .addScaledVector(right, input.move.x)
      .addScaledVector(up, input.vertical);

    const boosting = burnFuel(dt, input.boost && !input.brake, 1 / 150);
    state.boosting = boosting;
    if (boosting && wish.lengthSq() === 0) wish.copy(forward);

    if (input.brake) {
      velocity.multiplyScalar(Math.exp(-3 * dt));
    } else if (wish.lengthSq() > 0) {
      wish.normalize().multiplyScalar(boosting ? space.boost : space.cruise);
      velocity.lerp(wish, damp(boosting ? 1.6 : 1.2, dt));
    } else {
      velocity.multiplyScalar(Math.exp(-0.25 * dt)); // 약한 감속 보조
    }
  }

  /** 옆으로 튀어 나가며 한 바퀴 돈다. 옆걸음 속도는 끝날 때 대부분 사라진다 */
  function dodge(dt: number, input: InputState, camera: THREE.Camera): void {
    dodgeRest = Math.max(0, dodgeRest - dt);
    if (dodgeTime > 0) {
      dodgeTime = Math.max(0, dodgeTime - dt);
      if (dodgeTime === 0) velocity.addScaledVector(dodgeDir, -0.75 * Math.max(0, velocity.dot(dodgeDir)));
    } else if (input.dodge && dodgeRest === 0 && state.boostFuel > DODGE.fuel && !exhausted && (state.mode !== 'ground' || state.grounded)) {
      if (state.mode === 'space') {
        right.set(1, 0, 0).applyQuaternion(camera.quaternion);
        forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
      } else flatAxes(camera);
      dodgeDir.set(0, 0, 0).addScaledVector(right, input.dodge.x).addScaledVector(forward, input.dodge.y).normalize();
      velocity.addScaledVector(dodgeDir, DODGE.speed[state.mode]);
      state.boostFuel -= DODGE.fuel;
      dodgeTime = DODGE.time;
      dodgeRest = DODGE.rest;
      dodgeRoll = state.mode === 'ground' ? 0 : -input.dodge.x;
    }
    state.dodging = dodgeTime > 0;
    const k = 1 - dodgeTime / DODGE.time;
    spin.rotation.z = state.dodging ? dodgeRoll * Math.PI * 2 * (1 - (1 - k) ** 2) : 0;
  }

  /** 서브스텝 이동: 지형 추종과 충돌 처리 */
  function move(dt: number, input: InputState): void {
    const steps = THREE.MathUtils.clamp(Math.ceil((velocity.length() * dt) / MAX_STEP), 1, 16);
    const h = dt / steps;
    const radius = world!.kind === 'space' ? CENTER_Y : spec.radius;

    for (let i = 0; i < steps; i++) {
      position.addScaledVector(velocity, h);
      const ground = groundAt(position.x, position.z);

      if (state.mode === 'ground') {
        if (state.grounded) {
          // 내리막에서는 이동 거리만큼 아래까지 지면에 붙인다
          const snap = 0.2 + Math.hypot(velocity.x, velocity.z) * h * 1.5;
          if (position.y - ground <= snap) position.y = ground;
          else state.grounded = false;
        } else if (position.y <= ground) {
          position.y = ground;
          if (velocity.y <= 0) touchDown();
        }
      } else if (state.mode === 'air' && position.y <= ground) {
        position.y = ground;
        if (input.vertical <= 0 && (velocity.y < -1 || input.vertical < 0)) touchDown();
        else velocity.y = Math.max(velocity.y, 0);
      }

      center.copy(position).y += CENTER_Y;
      const normal = world!.resolveCollision(center, radius);
      if (normal) {
        position.copy(center).y -= CENTER_Y;
        const into = velocity.dot(normal);
        // 바위 위에 올라선 경우
        if (world!.kind === 'surface' && normal.y > 0.7 && velocity.y <= 0 && (state.mode === 'ground' || input.vertical < 0)) touchDown();
        else if (into < 0) velocity.addScaledVector(normal, -into);
      }
    }
  }

  /** 진행 방향으로 몸을 기울이고 선회할 때 뱅크한다 */
  function orient(dt: number, camera: THREE.Camera): void {
    let pitch = 0;
    let bank = 0;
    if (state.mode === 'space') {
      object.rotation.set(0, 0, 0);
      ref.multiplyQuaternions(camera.quaternion, FLIP);
      // 직전 프레임 대비 기준 좌표계의 요 회전 속도
      tmpQuat.copy(prevRef).invert().multiply(ref);
      const yawRate = dt > 0 ? (2 * tmpQuat.y * Math.sign(tmpQuat.w || 1)) / dt : 0;
      prevRef.copy(ref);
      local.copy(velocity).applyQuaternion(invQuat.copy(ref).invert());
      const fwd = local.z / space.cruise;
      pitch = fwd > 0 ? Math.min(fwd, 1) * 0.7 + THREE.MathUtils.clamp((local.z - space.cruise) / ((space.boost - space.cruise) * 0.76), 0, 1) * 0.65 : Math.max(fwd, -1) * 0.3;
      bank = THREE.MathUtils.clamp(-yawRate * 0.3 - (local.x / space.cruise) * 0.4, -0.7, 0.7);
      targetQuat.copy(ref);
    } else {
      object.rotation.set(0, yaw, 0);
      targetQuat.identity();
      if (state.mode === 'air') {
        local.copy(velocity).applyAxisAngle(UP, -yaw);
        pitch = THREE.MathUtils.clamp(local.z / air.boost, -0.25, 1) * 1.2;
        if (local.z > 0) pitch += Math.min(local.z / air.cruise, 1) * 0.12;
        bank = THREE.MathUtils.clamp(-local.x / (air.cruise * 2), -0.45, 0.45);
      }
    }
    targetQuat.multiply(tmpQuat.setFromAxisAngle(AXIS_Z, bank)).multiply(tmpQuat.setFromAxisAngle(AXIS_X, pitch));
    pivot.quaternion.slerp(targetQuat, damp(7, dt));
  }

  function animate(dt: number): void {
    const flat = Math.hypot(velocity.x, velocity.z);
    let clip: MechClip = 'Idle';
    let timeScale = 1;
    landTimer = Math.max(0, landTimer - dt);

    if (state.mode === 'ground') {
      if (!state.grounded) clip = velocity.y > 1 ? 'Jump' : 'Fall';
      else if (landTimer > 0 && flat < walk * 0.75) clip = 'Land';
      else if (flat > 0.8) {
        const running = flat > walk + (run - walk) * (state.clip === 'Run' ? 0.21 : 0.375);
        clip = running ? 'Run' : 'Walk';
        timeScale = Math.max(0.4, flat / (running ? runClip : walkClip));
      }
    } else {
      // 경계에서 떨리지 않도록 히스테리시스
      const speed = velocity.length();
      const fast = state.mode === 'space' ? space.cruise * 0.5 : air.cruise * 0.71;
      clip = speed > (state.clip === 'Fly' ? fast * 0.75 : fast) ? 'Fly' : 'Hover';
    }
    if (rising) {
      // 한 번 몸을 낮췄다가 일으킨다
      state.clip = 'Land';
      animator.seek('Land', 0.04 + power * 0.96);
      animator.update(dt);
      return;
    }
    state.clip = clip;
    animator.play(clip, timeScale);
    animator.update(dt);
  }

  function throttleFor(input: InputState): number {
    if (state.mode === 'ground') return 0;
    if (state.boosting) return 1;
    const pushing = input.move.x !== 0 || input.move.y !== 0 || input.vertical > 0;
    if (state.mode === 'air') return pushing ? 0.6 : 0.35;
    return input.brake && state.speed > 5 ? 0.45 : pushing || input.vertical !== 0 ? 0.6 : 0.08;
  }

  return {
    spec, object, position, velocity, state,
    height: spec.height,
    setHatch(open) {
      animator.setOverlay(open);
    },
    setPower(level) {
      rising = level > 0 && level < 1 && (rising || level > power);
      power = level;
      // 눈과 표시등은 깜박이며 켜지고, 정상 밝기보다 잠깐 밝아졌다가 가라앉는다
      const lit = THREE.MathUtils.smoothstep(level, 0.25, 0.7);
      const flicker = rising && level > 0.25 && level < 0.5 && Math.sin(level * 160) < 0 ? 0.25 : 1;
      const surge = rising ? 1 + 1.2 * Math.sin(Math.PI * THREE.MathUtils.clamp((level - 0.55) / 0.45, 0, 1)) : 1;
      for (const [m, base] of glows) m.emissiveIntensity = base * (0.08 + 0.92 * lit * flicker * surge);
    },
    enterWorld(next, spawn) {
      world = next;
      next.scene.add(object, thrusters.sparks);
      position.copy(spawn.position);
      velocity.set(0, 0, 0);
      yaw = spawn.yaw;
      landTimer = 0;
      dodgeTime = dodgeRest = spin.rotation.z = 0;
      state.dodging = false;
      exhausted = false;
      state.boostFuel = 1;
      state.boosting = false;
      state.throttle = state.speed = 0;
      if (next.kind === 'space') {
        state.mode = 'space';
        state.grounded = false;
        state.altitude = null;
        object.rotation.set(0, 0, 0);
        pivot.quaternion.setFromAxisAngle(UP, yaw);
        prevRef.copy(pivot.quaternion);
      } else {
        const ground = groundAt(position.x, position.z);
        const airborne = position.y - ground > 1;
        state.mode = airborne ? 'air' : 'ground';
        state.grounded = !airborne;
        if (!airborne && ground > -Infinity) position.y = ground;
        state.altitude = ground > -Infinity ? position.y - ground : null;
        object.rotation.set(0, yaw, 0);
        pivot.quaternion.identity();
      }
      state.clip = state.mode === 'ground' ? 'Idle' : 'Hover';
      animator.play(state.clip, 1);
      animator.update(0);
      thrusters.reset();
    },
    update(dt, input, camera) {
      if (!world || dt <= 0) return;
      if (state.mode === 'space') updateSpace(dt, input, camera);
      else if (state.mode === 'air') updateAir(dt, input, camera);
      else updateGround(dt, input, camera, world.gravity);
      dodge(dt, input, camera);
      move(dt, input);

      state.speed = velocity.length();
      const ground = groundAt(position.x, position.z);
      state.altitude = ground > -Infinity ? position.y - ground : null;

      orient(dt, camera);
      animate(dt);
      state.throttle += (throttleFor(input) - state.throttle) * damp(8, dt);
      if (state.mode === 'ground') state.throttle = 0;
      thrusters.update(dt, state.dodging ? 1 : state.throttle, state.boosting || !!state.dodging, velocity);
    },
  };
}
