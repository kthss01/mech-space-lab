import * as THREE from 'three';
import type { InputState, MechState, Vehicle, VehicleSpec, World } from '../core/types';
import { createShipEffects, type ThrustLevels } from './effects';
import { loadShipModel } from './model';

/** 기체가 도는 중심의 높이(m) */
const CENTER_Y = 5;
/** 착륙 다리가 닿는 자리(기체 좌표 x, z). assets/ship/scripts/ship_parts.py의 LEG_PIVOT, LEG_SHIFT와 같다 */
const FEET = [[2.95, 7.8], [-2.95, 7.8], [2.95, -5.2], [-2.95, -5.2]] as const;
/** 비행 중 지형에 걸리지 않는지 확인하는 기수와 꼬리 위치 */
const ENDS = [15, -13] as const;
/** 우주에서의 충돌 반지름(m). 날개와 기수까지 감싼다 */
const SPACE_RADIUS = 13;
const MAX_STEP = 2.5;
/** 착륙할 수 있는 가장 가파른 기울기(탄젠트, 약 18도) */
const MAX_TILT = 0.32;
/** 네 발의 높이가 한 평면에서 벗어나도 되는 정도(m) */
const MAX_TWIST = 0.35;
/** 가파른 곳이나 바위 위에서 앉을 자리를 찾아 옮겨 가는 속도(m/s)와 최대 시간(초) */
const SEEK_SPEED = 6;
const SEEK_TIME = 15;
/** 비행 중 시선 상하각의 불감대. 메카와 같다 */
const PITCH_DEAD = 0.2;
const GEAR_TIME = 2.5;
const SPOOL_TIME = 0.9;
const CLIMB = 24;
const CLIMB_BOOST = 60;

const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);
/** 카메라 전방(-Z)을 기체 전방(+Z)으로 바꾸는 회전 */
const FLIP = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI);
const { clamp, lerp } = THREE.MathUtils;
const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export async function createShip(spec: VehicleSpec): Promise<Vehicle> {
  const model = await loadShipModel(spec);

  // object(위치와 방위) > pivot(중심 기준 기울임) > holder > model
  const object = new THREE.Group();
  object.name = 'Ship';
  const pivot = new THREE.Group();
  const holder = new THREE.Group();
  holder.position.y = -CENTER_Y;
  holder.add(model.root);
  pivot.add(holder);
  object.add(pivot);
  const effects = createShipEffects(holder, model, new THREE.Vector3(0, CENTER_Y, 0));

  const position = object.position;
  const velocity = new THREE.Vector3();
  const state: MechState = { mode: 'space', grounded: false, boosting: false, throttle: 0, speed: 0, altitude: null, boostFuel: 1, clip: 'Hover' };
  const levels: ThrustLevels = { main: 0, lift: 0, boosting: false, torque: new THREE.Vector3(), force: new THREE.Vector3() };

  let world: World | null = null;
  let yaw = 0;
  /** 우주에서는 세 축, 대기권에서는 y만 쓰는 기체 좌표계 각속도 */
  const spin = new THREE.Vector3();
  let exhausted = false;
  let gear = 1;
  let gearDown = true;
  let hatch = 0;
  let spool = 0;
  /** V로 시작한 자동 이륙·착륙 */
  let auto: 'none' | 'takeoff' | 'land' = 'none';
  /** 1이면 회전 중심이 바닥으로 내려가 발판이 지면에서 미끄러지지 않는다 */
  let settle = 0;
  /** 바위나 구조물 위에 내렸을 때의 높이 */
  let deck = -Infinity;
  /** 지금 자리에 내려앉지 못한 이유가 있으면 옮겨 갈 방향(월드, 수평) */
  const seek = new THREE.Vector3();
  let seekTime = 0;
  let rough = false;
  /** 착륙 직전 0..1. 지면 경사에 자세를 맞추는 정도 */
  let touching = 0;
  let time = 0;

  const nose = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const wish = new THREE.Vector3();
  const before = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const center = new THREE.Vector3();
  const slope = new THREE.Vector3(0, 1, 0);
  const error = new THREE.Quaternion();
  const target = new THREE.Quaternion();
  const q = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');

  const groundAt = (x: number, z: number) => world?.groundHeight(x, z) ?? -Infinity;
  const heightAt = (lx: number, lz: number) => {
    const s = Math.sin(yaw), c = Math.cos(yaw);
    return groundAt(position.x + lx * c + lz * s, position.z - lx * s + lz * c);
  };

  /** 네 발 아래 지형을 평면으로 맞춘다. 반환값은 기체 원점의 높이이고 slope에 법선을 넣는다 */
  function footing(): number {
    const [fl, fr, bl, br] = FEET.map(([x, z]) => heightAt(x, z));
    if (fl === -Infinity) { slope.set(0, 1, 0); return -Infinity; }
    const front = (fl + fr) / 2;
    const back = (bl + br) / 2;
    const span = FEET[0][1] - FEET[2][1];
    let pitch = (front - back) / span;
    let roll = (fl + bl - fr - br) / 2 / (FEET[0][0] * 2);
    const grade = Math.hypot(pitch, roll);
    rough = grade > MAX_TILT;
    if (rough) {
      pitch *= MAX_TILT / grade;
      roll *= MAX_TILT / grade;
    }
    slope.set(-roll, 1, -pitch).normalize();
    // 한쪽 발이 파묻히지 않도록 평면보다 솟은 만큼의 절반을 올린다
    const mid = back + (front - back) * (-FEET[2][1] / span);
    const over = Math.max(...FEET.map(([x, z], i) => [fl, fr, bl, br][i] - (mid + roll * x + pitch * z)));
    if (over > MAX_TWIST) rough = true;
    return mid + over * 0.5;
  }

  function burnFuel(dt: number, wants: boolean, drain: number): boolean {
    if (state.boostFuel <= 0) exhausted = true;
    else if (state.boostFuel > 0.15) exhausted = false;
    const boosting = wants && !exhausted;
    state.boostFuel = clamp(state.boostFuel + (boosting ? -drain : state.grounded ? 0.35 : 0.12) * dt, 0, 1);
    state.boosting = boosting;
    return boosting;
  }

  function touchDown(): void {
    state.mode = 'ground';
    state.grounded = true;
    velocity.set(0, 0, 0);
    spin.set(0, 0, 0);
    spool = 0;
    auto = 'none';
    seekTime = 0;
    seek.set(0, 0, 0);
  }

  /** 멈춰 서서 이륙 명령을 기다린다. 엔진이 다 돌면 떠오른다 */
  function updateGround(dt: number, input: InputState): void {
    velocity.set(0, 0, 0);
    burnFuel(dt, false, 0);
    if (input.pressed.toggleFlight) auto = auto === 'takeoff' ? 'none' : 'takeoff';
    const lifting = input.vertical > 0 || auto === 'takeoff';
    // 램프가 닫힌 다음에 뜬다
    spool = clamp(spool + (lifting && hatch < 0.05 ? dt : -dt * 2) / SPOOL_TIME, 0, 1);
    if (lifting && hatch > 0) setHatch(hatch - dt / 0.8);
    levels.main = 0;
    levels.lift = spool * 0.8;
    if (spool >= 1) {
      state.mode = 'air';
      state.grounded = false;
      deck = -Infinity;
      velocity.y = 2;
    }
  }

  function updateAir(dt: number, input: InputState, camera: THREE.Camera, height: number): void {
    if (input.pressed.toggleFlight) auto = auto === 'land' ? 'none' : 'land';
    if (input.vertical > 0 || (auto === 'takeoff' && height > 14)) auto = 'none';
    const landing = input.vertical < 0 || auto === 'land';

    touching = landing ? clamp((5 - height) / 4, 0, 1) : 0;

    // 기수가 시점의 방위를 천천히 따라간다
    tmp.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const look = Math.asin(clamp(tmp.y, -1, 1));
    const climb = Math.sign(look) * Math.max(0, Math.abs(look) - PITCH_DEAD);
    right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    const heading = Math.atan2(right.z, -right.x);
    const rate = clamp(wrap(heading - yaw) * 1.5, -0.75, 0.75) * (landing && height < 6 ? 0.3 : 1);
    const turn = (rate - spin.y) * damp(3.5, dt);
    spin.set(0, spin.y + turn, 0);
    yaw = wrap(yaw + spin.y * dt);
    levels.torque.set(0, dt > 0 ? (turn / dt) * 1.4 : 0, 0);

    const boosting = burnFuel(dt, input.boost && (input.move.y > 0 || input.vertical > 0), 1 / 14);
    const top = boosting ? spec.air.boost : spec.air.cruise;
    let drive = input.move.y >= 0 ? input.move.y * top : input.move.y * spec.air.cruise * 0.3;
    let slide = input.move.x * spec.air.cruise * 0.3;
    // 내려앉기 직전에는 수평 이동을 멈춘다
    const flare = landing ? clamp((height - 3) / 25, 0, 1) : 1;
    drive *= flare;
    slide *= flare;

    nose.set(Math.sin(yaw), 0, Math.cos(yaw));
    right.set(-nose.z, 0, nose.x);
    wish.copy(nose).multiplyScalar(drive * Math.cos(climb)).addScaledVector(right, slide);
    // 앉을 수 없는 자리면 낮은 쪽이나 바위에서 먼 쪽으로 천천히 옮긴다
    if (landing && height < 15 && seekTime < SEEK_TIME) {
      if (rough) seek.set(slope.x, 0, slope.z).applyAxisAngle(UP, yaw);
      if (rough || seek.lengthSq() > 0) {
        seekTime += dt;
        if (seek.lengthSq() > 1e-6) wish.addScaledVector(seek.normalize(), SEEK_SPEED);
      }
    } else if (!landing) {
      seekTime = 0;
    }
    seek.set(0, 0, 0);
    const pushing = drive !== 0 || slide !== 0;
    const k = damp(input.brake ? 2.6 : landing && height < 30 ? 1.8 : pushing ? (boosting ? 0.9 : 0.75) : 0.6, dt);
    velocity.x += (wish.x - velocity.x) * k;
    velocity.z += (wish.z - velocity.z) * k;

    let rise = Math.max(0, drive) * Math.sin(climb);
    if (input.vertical > 0) rise += boosting ? CLIMB_BOOST : CLIMB;
    else if (auto === 'takeoff') rise += 10;
    else if (landing) rise = -Math.min(CLIMB, Math.max(1.6, (height - 1) * 0.55));
    // 다리가 다 펴질 때까지 낮게 떠서 기다린다
    if (landing && gear < 0.97 && height < 5) rise = (5 - height) * 0.5;
    velocity.y += (rise - velocity.y) * damp(1.7, dt);

    const ahead = clamp(velocity.dot(nose) / spec.air.cruise, 0, 1);
    levels.main = boosting && input.move.y > 0 ? 1 : drive > 0 ? 0.55 : 0.12 * ahead;
    levels.lift = clamp((1 - ahead) * 0.6 + (rise > velocity.y + 1 ? 0.35 : 0), 0, 1);
    levels.force.set(clamp(-slide * 0.05, -0.8, 0.8), 0, 0);

    if (landing ? height < 60 : height < 9 && velocity.y < 3) gearDown = true;
    else if (height > 14) gearDown = false;
  }

  function updateSpace(dt: number, input: InputState, camera: THREE.Camera): void {
    // 시점이 향하는 자세를 각속도 한도 안에서 따라간다. 선회 방향으로 기체를 눕힌다
    const bank = clamp(-spin.y * 0.75 + input.move.x * 0.25, -0.6, 0.6);
    target.multiplyQuaternions(camera.quaternion, FLIP).multiply(q.setFromAxisAngle(FORWARD, bank));
    error.copy(pivot.quaternion).invert().multiply(target);
    if (error.w < 0) error.set(-error.x, -error.y, -error.z, -error.w);
    const angle = 2 * Math.acos(clamp(error.w, -1, 1));
    tmp.set(error.x, error.y, error.z);
    if (tmp.lengthSq() > 1e-12) tmp.setLength(angle * 1.7);
    tmp.set(clamp(tmp.x, -0.65, 0.65), clamp(tmp.y, -0.65, 0.65), clamp(tmp.z, -1.1, 1.1)).sub(spin);
    levels.torque.copy(tmp).multiplyScalar(2.2);
    spin.addScaledVector(tmp, damp(4.5, dt));
    const spinRate = spin.length();
    if (spinRate > 1e-5) pivot.quaternion.multiply(q.setFromAxisAngle(tmp.copy(spin).divideScalar(spinRate), spinRate * dt)).normalize();

    nose.set(0, 0, 1).applyQuaternion(pivot.quaternion);
    right.set(-1, 0, 0).applyQuaternion(pivot.quaternion);
    up.set(0, 1, 0).applyQuaternion(pivot.quaternion);
    const boosting = burnFuel(dt, input.boost && !input.brake, 1 / 180);
    const cruise = spec.space.cruise;
    const drive = boosting ? spec.space.boost : input.move.y > 0 ? input.move.y * cruise : input.move.y * cruise * 0.25;

    before.copy(velocity);
    if (input.brake) {
      velocity.multiplyScalar(Math.exp(-1.6 * dt));
    } else if (drive !== 0 || input.move.x !== 0 || input.vertical !== 0) {
      wish.copy(nose).multiplyScalar(drive).addScaledVector(right, input.move.x * cruise * 0.25).addScaledVector(up, input.vertical * cruise * 0.25);
      velocity.lerp(wish, damp(boosting ? 0.9 : 0.8, dt));
    } else {
      // 관성 비행: 속력은 거의 유지하면서 진행 방향이 기수를 따라온다
      const speed = velocity.length();
      if (velocity.dot(nose) > 0) velocity.lerp(wish.copy(nose).multiplyScalar(speed), damp(0.7, dt));
      velocity.multiplyScalar(Math.exp(-0.08 * dt));
    }
    // 옆·위아래 이동과 제동은 자세 제어 노즐이 맡는다
    levels.force.set(-input.move.x * 0.8, 0, 0);
    if (input.vertical < 0) levels.force.y = -0.8;
    levels.main = boosting ? 1 : input.brake ? 0 : input.move.y > 0 ? 0.6 : 0.08;
    levels.lift = input.vertical > 0 ? 0.5 : 0;
  }

  /** 서브스텝 이동과 충돌 */
  function move(dt: number, input: InputState): void {
    const steps = clamp(Math.ceil((velocity.length() * dt) / MAX_STEP), 1, 20);
    const h = dt / steps;
    const surface = world!.kind === 'surface';
    const landing = input.vertical < 0 || auto === 'land';
    for (let i = 0; i < steps; i++) {
      position.addScaledVector(velocity, h);

      if (surface) {
        // 메사 윗면처럼 지형이 아닌 바닥은 발밑의 작은 구로 찾는다
        tmp.copy(position);
        const n = world!.resolveCollision(tmp, 0.5);
        if (n && n.y > 0.9 && tmp.y >= position.y) {
          position.y = deck = tmp.y;
          velocity.y = Math.max(velocity.y, 0);
          if (landing && gear > 0.97 && Math.hypot(velocity.x, velocity.z) < 8) { slope.set(0, 1, 0); return touchDown(); }
        }
        const foot = footing();
        // 착륙할 때는 기체가 경사만큼 기울므로 기수와 꼬리도 기운 자세를 기준으로 본다
        const grade = landing ? -slope.z / slope.y : 0;
        const ends = Math.max(...ENDS.map((z) => heightAt(0, z) - grade * z - (landing ? 2.4 : 1.5)));
        const giveUp = seekTime >= SEEK_TIME;
        const floor = giveUp ? foot : Math.max(foot, ends);
        if (landing && position.y <= floor + 0.05 && gear > 0.97 && Math.hypot(velocity.x, velocity.z) < 8 && ((!rough && ends <= foot) || giveUp)) {
          position.y = foot;
          return touchDown();
        }
        if (landing && ends > foot && position.y < floor + 1) {
          // 기수나 꼬리가 걸리면 반대쪽으로 물러난다
          seek.copy(nose).multiplyScalar(heightAt(0, ENDS[0]) - grade * ENDS[0] > heightAt(0, ENDS[1]) - grade * ENDS[1] ? -1 : 1);
        }
        if (position.y < floor) {
          position.y = floor;
          velocity.y = Math.max(velocity.y, 0);
        }
      }

      center.copy(position).y += CENTER_Y;
      const normal = world!.resolveCollision(center, surface ? spec.radius : SPACE_RADIUS);
      if (normal) {
        position.copy(center).y -= CENTER_Y;
        const into = velocity.dot(normal);
        if (into < 0) velocity.addScaledVector(normal, -into * 1.1);
        if (landing) {
          seek.set(normal.x, 0, normal.z);
          if (seek.lengthSq() < 0.01) seek.copy(right);
        }
      }
    }
  }

  /** 대기권과 지상의 기울임 */
  function orient(dt: number): void {
    object.rotation.set(0, yaw, 0);
    if (state.mode === 'ground') {
      target.setFromUnitVectors(UP, slope);
      settle += (1 - settle) * damp(5, dt);
    } else {
      const ahead = velocity.dot(nose);
      const side = velocity.dot(right);
      const path = Math.atan2(velocity.y, Math.max(ahead, spec.air.cruise * 0.6)) * clamp(ahead / spec.air.cruise, 0, 1);
      const lean = clamp((wish.dot(nose) - ahead) / spec.air.boost, -0.6, 0.6) * 0.16;
      const bank = clamp(-spin.y * (0.12 + 0.6 * clamp(ahead / spec.air.cruise, 0, 1)) + side / 160, -0.6, 0.6);
      target.setFromEuler(euler.set(clamp(-path + lean, -0.8, 0.8), 0, bank));
      // 내려앉기 직전에 지면 경사에 맞춘다
      if (gearDown && touching > 0) target.slerp(q.setFromUnitVectors(UP, slope), touching);
      settle *= Math.exp(-3 * dt);
    }
    pivot.quaternion.slerp(target, damp(state.mode === 'ground' ? 5 : 2.6, dt));
    const bob = state.mode === 'air' ? Math.sin(time * 1.25) * 0.12 * (1 - settle) : 0;
    pivot.position.set(0, CENTER_Y, 0).lerp(tmp.set(0, CENTER_Y, 0).applyQuaternion(pivot.quaternion), settle);
    pivot.position.y += bob;
  }

  function setHatch(open: number): void {
    hatch = clamp(open, 0, 1);
    model.setHatch(hatch);
  }

  return {
    spec, object, position, velocity, state, setHatch,
    enterWorld(next, spawn) {
      world = next;
      next.scene.add(object, ...effects.sparks);
      position.copy(spawn.position);
      velocity.set(0, 0, 0);
      spin.set(0, 0, 0);
      nose.set(Math.sin(spawn.yaw), 0, Math.cos(spawn.yaw));
      right.set(-nose.z, 0, nose.x);
      wish.set(0, 0, 0);
      yaw = spawn.yaw;
      spool = 0;
      touching = seekTime = 0;
      seek.set(0, 0, 0);
      auto = 'none';
      deck = -Infinity;
      exhausted = false;
      state.boostFuel = 1;
      state.boosting = false;
      state.throttle = state.speed = 0;
      levels.main = levels.lift = 0;
      levels.torque.set(0, 0, 0);
      levels.force.set(0, 0, 0);
      if (next.kind === 'space') {
        state.mode = 'space';
        state.grounded = false;
        state.altitude = null;
        settle = 0;
        object.rotation.set(0, 0, 0);
        pivot.position.set(0, CENTER_Y, 0);
        pivot.quaternion.setFromAxisAngle(UP, yaw);
      } else {
        const foot = footing();
        const airborne = position.y - foot > 1.5;
        state.mode = airborne ? 'air' : 'ground';
        state.grounded = !airborne;
        if (!airborne && foot > -Infinity) position.y = foot;
        state.altitude = foot > -Infinity ? position.y - foot : null;
        settle = airborne ? 0 : 1;
        // 주차된 기체는 update 없이도 지면에 맞게 서 있어야 한다
        pivot.quaternion.identity();
        if (!airborne) pivot.quaternion.setFromUnitVectors(UP, slope);
        orient(0);
      }
      gearDown = state.mode === 'ground';
      gear = gearDown ? 1 : 0;
      model.setGear(gear);
      setHatch(0);
      state.clip = state.mode === 'ground' ? 'Idle' : 'Hover';
      effects.reset();
    },
    update(dt, input, camera) {
      if (!world || dt <= 0) return;
      time += dt;
      levels.torque.set(0, 0, 0);
      levels.force.set(0, 0, 0);
      if (state.mode === 'space') {
        gearDown = false;
        updateSpace(dt, input, camera);
        move(dt, input);
      } else if (state.mode === 'air') {
        updateAir(dt, input, camera, position.y - Math.max(footing(), deck));
        move(dt, input);
      } else {
        updateGround(dt, input);
      }
      if (state.mode !== 'space') orient(dt);

      state.speed = velocity.length();
      const ground = groundAt(position.x, position.z);
      state.altitude = ground > -Infinity ? Math.max(0, position.y - ground) : null;
      if (deck > -Infinity && state.mode === 'air' && position.y - deck > 30) deck = -Infinity;
      state.throttle = lerp(state.throttle, Math.max(levels.main, state.mode === 'space' ? 0 : levels.lift * 0.6), damp(6, dt));
      state.clip = state.mode === 'ground' ? 'Idle' : state.speed > spec.air.cruise * 0.5 ? 'Fly' : 'Hover';

      const want = gearDown ? 1 : 0;
      if (gear !== want) {
        gear = clamp(gear + (Math.sign(want - gear) * dt) / GEAR_TIME, 0, 1);
        model.setGear(gear);
      }
      if (state.mode !== 'ground' && hatch > 0) setHatch(hatch - dt / 0.8);
      levels.boosting = state.boosting;
      effects.update(dt, levels, velocity);
    },
  };
}
