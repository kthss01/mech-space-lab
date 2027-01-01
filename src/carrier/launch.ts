import * as THREE from 'three';
import { hush, play, type SoundHandle, type SoundName } from '../audio';
import { MECH_HEIGHT, MECH_RADIUS, THRUSTER_PREFIX, type InputState, type LaunchDeck, type Vehicle, type World } from '../core/types';
import type { Disposer } from '../world/common';
import { rng } from '../world/noise';
import { PIT, SHUTTLE_TOP, type DeckRig } from './deck';
import { createFlames, createFlash, createParticles } from './effects';
import { GRIP_PARK, type HangarRig } from './hangar';
import type { createLights, Stage } from './lights';
import { DECK, ELEVATOR } from './layout';

/*
 * 사출 시간표(초)
 * 0 거치 팔이 승강기로 옮김 → 2.4 사출 갑판으로 상승 → 4.1 발 고정 → 5.1 신호등 점등, 뱃머리 문 개방
 * → 6.9 몸을 낮추고 점화 → 8.35 정적 → 8.65 급가속 → 9.95 선체 밖 → 11.7 섬광
 */
const T = { set: 1.25, release: 1.6, rise: 2.4, lock: 4.1, signal: 5.1, door: 5.6, crouch: 6.9, hush: 8.35, launch: 8.65, pass: 9.5, out: 9.95, end: 11.7 };
/** 화면에 맞춘 소리(시각, 이름, 재생 속도, 음량) */
const CUES: readonly (readonly [number, SoundName, number, number])[] = [
  [0, 'servo', 0.7, 1],
  [0.1, 'lift', 1.1, 0.9],
  [T.set, 'land', 0.9, 0.8],
  [T.release, 'launchAlarm', 1, 0.8],
  [T.rise - 0.1, 'lift', 0.8, 1],
  [T.lock - 0.1, 'launchLock', 1.25, 1],
  [T.signal, 'launchLights', 1.15, 1],
  [T.door - 0.35, 'launchDoor', 1.6, 1],
  [T.crouch - 0.05, 'servo', 0.55, 1.2],
  [T.crouch + 0.05, 'launchIgnite', 1.6, 1],
  [T.launch, 'launchBlast', 1, 1],
  [T.out, 'launchExit', 1, 1],
];
/** 통로(출구까지)를 정확히 T.out에 벗어나는 가속도 */
const ACCEL = (2 * DECK.exit) / (T.out - T.launch) ** 2;
/** 선체 밖 장면은 느리게 보여 준다(m/s) */
const DRIFT = 62;

const IDLE: InputState = {
  move: { x: 0, y: 0 }, look: { x: 0, y: 0 }, zoom: 0, vertical: 0, roll: 0, boost: false, brake: false, fire: false, aim: false,
  pressed: { jump: false, interact: false, toggleFlight: false, help: false, board: false, switchWeapon: false },
};
const X_AXIS = new THREE.Vector3(1, 0, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const ramp = (t: number, a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b);
const { lerp } = THREE.MathUtils;

/** 메카의 뼈를 직접 굽혀 몸을 낮춘다. 뼈가 없는 기체(비행선)는 아무 일도 하지 않는다 */
function createPoser() {
  const NAMES = ['thigh_L', 'thigh_R', 'shin_L', 'shin_R', 'foot_L', 'foot_R', 'spine', 'neck', 'upper_L', 'upper_R', 'fore_L', 'fore_R'] as const;
  type Name = (typeof NAMES)[number];
  const bones = new Map<Name, THREE.Object3D>();
  const saved = new Map<Name, THREE.Quaternion>();
  const parent = new THREE.Quaternion();
  const turn = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const a = new THREE.Vector3();
  let stored = false;

  /** 월드 X축을 기준으로 뼈를 돌린다. 양수면 아래로 뻗은 다리가 뒤로 간다 */
  function bend(name: Name, angle: number): void {
    const bone = bones.get(name);
    if (!bone?.parent) return;
    bone.parent.getWorldQuaternion(parent).invert();
    bone.quaternion.premultiply(turn.setFromAxisAngle(axis.copy(X_AXIS).applyQuaternion(parent), angle));
  }
  const footY = () => Math.min(...(['foot_L', 'foot_R'] as const).map((n) => bones.get(n)!.getWorldPosition(a).y));

  return {
    bind(object: THREE.Object3D): void {
      bones.clear();
      stored = false;
      object.traverse((o) => {
        const name = NAMES.find((n) => n === o.name);
        if (name && !bones.has(name)) bones.set(name, o);
      });
      for (const n of NAMES) if (!saved.has(n)) saved.set(n, new THREE.Quaternion());
    },
    get ready(): boolean { return bones.has('foot_L') && bones.has('foot_R'); },
    foot(side: 'L' | 'R', out: THREE.Vector3): THREE.Vector3 { return bones.get(`foot_${side}`)!.getWorldPosition(out); },
    /** 애니메이션이 정한 원래 자세로 되돌린다 */
    restore(): void {
      if (stored) for (const [n, b] of bones) b.quaternion.copy(saved.get(n)!);
      stored = false;
    },
    /** crouch: 웅크림 0..1, fly: 다리를 뒤로 뻗은 비행 자세 0..1. 발이 들린 만큼(m)을 돌려준다 */
    apply(object: THREE.Object3D, crouch: number, fly: number): number {
      if (!bones.size) return 0;
      for (const [n, b] of bones) saved.get(n)!.copy(b.quaternion);
      stored = true;
      if (crouch + fly < 0.001 || !this.ready) return 0;
      object.updateMatrixWorld(true);
      const before = footY();
      const k = crouch * (1 - fly);
      // 왼발을 조금 앞에 둔 낮은 자세
      for (const [s, more] of [['L', 1.12], ['R', 0.88]] as const) {
        const leg = 0.72 * k * more;
        bend(`thigh_${s}`, -leg + 0.25 * fly);
        bend(`shin_${s}`, leg * 1.85 + 0.3 * fly);
        bend(`foot_${s}`, -leg * 0.85 + 0.5 * fly);
        bend(`upper_${s}`, 0.55 * k + 0.5 * fly);
        bend(`fore_${s}`, -0.7 * k);
      }
      bend('spine', 0.34 * k);
      bend('neck', -0.3 * k - 0.5 * fly);
      object.updateMatrixWorld(true);
      return footY() - before;
    },
  };
}

interface Parts {
  disposer: Disposer;
  scene: THREE.Scene;
  hangar: HangarRig;
  deck: DeckRig;
  lights: ReturnType<typeof createLights>;
  /** 보이는 장면을 바꾼다 */
  show(stage: Stage): void;
  world: () => World;
}

export function createLauncher({ disposer, scene, hangar, deck, lights, show, world }: Parts) {
  const random = rng(77);
  const spread = (v: number) => (random() - 0.5) * 2 * v;
  /** 초당 60프레임 기준의 개수를 실제 프레임 시간에 맞춘다 */
  const amount = (n: number, dt: number) => Math.floor(n * dt * 60 + random());
  const fx = new THREE.Group();
  scene.add(fx);
  const flames = createFlames(disposer, fx, 8);
  const steam = createParticles(disposer, 320, new THREE.Color(0.5, 0.55, 0.6), false);
  const sparks = createParticles(disposer, 520, new THREE.Color(4, 2.1, 0.6), true);
  fx.add(steam.points, sparks.points);
  const flash = createFlash(disposer, fx);

  // 속도선
  const linePos = new Float32Array(150 * 6);
  for (let i = 0; i < 150; i++) {
    const x = DECK.x + (random() < 0.5 ? -1 : 1) * (3.5 + random() * 6.5);
    const y = 0.5 + random() * (DECK.height - 2);
    const z = random() * (DECK.exit - 6);
    linePos.set([x, y, z, x, y, z + 6], i * 6);
  }
  const lineGeo = disposer.add(new THREE.BufferGeometry());
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  const lineMat = disposer.add(new THREE.LineBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  fx.add(new THREE.LineSegments(lineGeo, lineMat));

  let vehicle: Vehicle | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  let t = 0;
  let done = false;
  let cue = 0;
  let hushed = false;
  let stage: Stage = 'hangar';
  const voices: SoundHandle[] = [];
  let height: number = MECH_HEIGHT;
  let radius: number = MECH_RADIUS;
  let isShip = false;
  let sockets: THREE.Object3D[] = [];
  const poser = createPoser();
  const feet = [new THREE.Vector2(), new THREE.Vector2()];
  let footHalf = 1.1;
  const eye = new THREE.Vector3();
  const look = new THREE.Vector3();
  const v = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const q = new THREE.Quaternion();

  const onKey = (e: KeyboardEvent) => {
    if (e.code !== 'Space' || e.repeat) return;
    e.preventDefault();
    if (t > T.out) return;
    // 건너뛰면 남은 소리를 거두고 빠져나가는 소리만 낸다
    for (const voice of voices) voice.stop(0.15);
    cue = CUES.length;
    play('launchExit');
    t = T.end - 0.4;
  };

  function sound(): void {
    for (; cue < CUES.length && t >= CUES[cue][0]; cue++) {
      const [, name, rate, volume] = CUES[cue];
      const voice = play(name, { rate, volume });
      if (voice) voices.push(voice);
    }
    if (!hushed && t >= T.hush) {
      hushed = true;
      hush(T.launch - T.hush);
    }
  }

  /** 사출 자리에서 나아간 거리(갑판 기준 z) */
  function travelled(time: number): number {
    if (time > T.out) return DECK.exit - 6 + DRIFT * (time - T.out);
    return 0.5 * ACCEL * Math.max(0, time - T.launch) ** 2;
  }

  /** 장면별 카메라. 좌표는 격납고 장면만 월드, 나머지는 갑판 기준이다. 화각을 돌려준다 */
  function placeCamera(z: number, lift: number): number {
    const cam = camera!;
    const h = height;
    const s = isShip ? 2.1 : 1;
    const wide = Math.max(1, 1.2 / cam.aspect);
    let fov = 52;
    let shake = 0;
    let dx: number = DECK.x;
    if (t < T.rise) {
      // 격납고: 승강기 앞 낮은 곳에서 거치 팔이 기체를 내려놓는 모습을 본다
      const k = t / T.rise;
      dx = 0;
      eye.set(isShip ? 9.2 : 6.2 - 1.2 * k, 1.4 + 0.6 * k, ELEVATOR.z + (isShip ? 24 : 9.6) * Math.min(wide, 1.6) - 0.8 * k);
      look.set(0, h * 0.5 + lift * 0.6, ELEVATOR.z - 5 * (1 - ramp(t, 0, T.set)));
      fov = 60;
      shake = 0.14 * Math.max(0, 1 - Math.abs(t - T.set - 0.06) / 0.2);
    } else if (t < T.lock) {
      // 사출 갑판: 바닥 구멍에서 기체가 올라온다
      const k = ramp(t, T.rise, T.lock);
      eye.set(-6.8 + 1.6 * k, 1.5, (isShip ? 24 : 13.6) * Math.min(wide, 1.5));
      look.set(0, lerp(1.2, h * 0.55, k), 0);
      fov = 56;
      shake = 0.02;
    } else if (t < T.signal) {
      // 발치: 고정쇠가 문다
      const k = (t - T.lock) / (T.signal - T.lock);
      if (isShip) eye.set(7.5 - k, 1.5, 15);
      else eye.set(5.4 - 0.7 * k, 1.25, 5.6 - 0.5 * k);
      look.set(0, isShip ? 2.4 : 0.9, isShip ? 4 : 0);
      fov = isShip ? 52 : 46;
      shake = 0.1 * Math.max(0, 1 - Math.abs(t - T.lock - 0.45) / 0.15);
    } else if (t < T.crouch) {
      // 어깨 너머: 신호등이 앞으로 켜지고 뱃머리 문이 열린다
      const k = ramp(t, T.signal, T.crouch);
      eye.set(-4.6 * s, h * (isShip ? 1.35 : 0.98), -12.5 * s + 2 * k);
      look.set(0.6, 6.4, 46);
      fov = 46 - 4 * k;
    } else if (t < T.launch) {
      // 옆 앞 낮은 곳: 몸을 낮추고 점화
      const k = ramp(t, T.crouch, T.launch);
      eye.set((isShip ? 6.5 : 8.6) - 1.5 * k, 1.7, isShip ? 22 : 9 - 2 * k);
      look.set(0, h * (0.5 - 0.1 * k), isShip ? 0 : -1);
      fov = 54 - 8 * k;
      shake = 0.05 * ramp(t, T.crouch + 0.3, T.hush) * (1 - ramp(t, T.hush, T.hush + 0.15));
    } else if (t < T.pass) {
      // 뒤를 쫓는다: 기체가 먼저 튀어 나가고 곧 따라붙는다
      eye.set(1.8, h * 0.95, z - 9 * s - Math.min(z * 0.25, 4));
      look.set(0, h * 0.5, z + 12);
      fov = 54 + 30 * ramp(t, T.launch, T.launch + 0.55);
      shake = 0.28;
    } else if (t < T.out) {
      // 통로 벽: 스쳐 지나간다
      eye.set(8.4, 2, travelled((T.pass + T.out) / 2) + 2);
      look.set(0, h * 0.5, z);
      fov = 84;
      shake = 0.3;
    } else {
      // 선체 밖: 뱃머리를 뛰쳐나와 행성 쪽으로 날아간다
      const k = t - T.out;
      eye.set(23 * (isShip ? 1.5 : 1), 3.5 - 2 * k, DECK.exit + 46 + 14 * k);
      look.set(0, h * 0.5, z + 2);
      fov = 50;
      shake = 0.1 * Math.max(0, 1 - Math.abs(k - 0.75) / 0.5);
    }
    eye.x += dx + Math.sin(t * 71) * shake;
    look.x += dx;
    eye.y += Math.sin(t * 89 + 1) * shake;
    cam.position.copy(eye);
    cam.up.set(0, 1, 0);
    cam.lookAt(look);
    cam.rotateZ(Math.sin(t * 47) * shake * 0.03);
    return fov;
  }

  function step(dt: number): void {
    const ship = vehicle!;
    const next: Stage = t < T.rise ? 'hangar' : t < T.out ? 'deck' : 'outside';
    if (next !== stage) show((stage = next));
    const inHangar = stage === 'hangar';
    const z = travelled(t);

    // 점화 전까지는 대기 동작을 계속 재생한다. 바닥에 선 상태를 지키려고 잠깐 내려놓고 갱신한다
    poser.restore();
    ship.object.quaternion.identity();
    ship.position.set(inHangar ? 0 : DECK.x, 0, inHangar ? ELEVATOR.z : 0);
    if (t < T.hush && dt > 0) {
      ship.update(dt, IDLE, camera!);
      ship.object.quaternion.identity();
    }

    // ── 승강기와 거치 팔 ──
    const carry = ramp(t, 0, T.set - 0.1);
    const lower = ramp(t, T.set - 0.35, T.set);
    const rise = 5 * ramp(t, T.release + 0.25, T.rise + 1.2);
    const lift = inHangar ? (isShip ? 0 : 0.9 * (1 - lower)) + rise : -(PIT - 2.5) * (1 - ramp(t, T.rise - 0.4, T.lock - 0.15));
    hangar.platform.position.y = rise;
    hangar.setHatch(ramp(t, 0.3, T.release + 0.5));
    const gripped = 1 - ramp(t, T.release, T.release + 0.45);
    const carried = isShip ? ELEVATOR.z : lerp(ELEVATOR.z - 9, ELEVATOR.z, carry);
    if (isShip) hangar.setGrip(GRIP_PARK, 7.4, null);
    else hangar.setGrip(carried, height * 0.72 + 0.9 * (1 - lower), lerp(8.5, radius * 0.92, gripped));
    deck.platform.position.y = Math.min(0, lift);

    // ── 기체 자세 ──
    const crouch = ramp(t, T.crouch, T.crouch + 0.75);
    const fly = ramp(t, T.launch + 0.25, T.out + 0.1);
    const tilt = isShip ? -0.05 * fly : 0.08 * crouch + 0.95 * fly;
    const x = inHangar ? 0 : DECK.x;
    const base = inHangar ? lift : lift + SHUTTLE_TOP;
    ship.position.set(x, base, inHangar ? carried : z);
    ship.object.quaternion.setFromAxisAngle(X_AXIS, tilt);
    // 발이 묶여 있을 때는 발을, 날아갈 때는 몸 중심을 축으로 기울인다
    const pivot = height * 0.5 * fly;
    v.set(0, pivot, 0).applyQuaternion(ship.object.quaternion);
    ship.position.y += pivot - v.y;
    ship.position.z -= v.z;
    if (t > T.launch) ship.position.y += 1.6 * ramp(t, T.launch + 0.4, T.out) + (t > T.out ? (t - T.out) * 3 : 0);
    const raised = poser.apply(ship.object, crouch, fly);
    ship.position.y -= raised * (1 - fly);
    ship.object.updateMatrixWorld(true);

    // ── 셔틀과 고정쇠, 문, 등 ──
    deck.shuttle.position.set(0, Math.min(0, lift), Math.min(z, DECK.exit - 6));
    deck.shuttle.scale.set(isShip ? 1.3 : 1, 1, isShip ? 2.2 : 1);
    if (poser.ready && t >= T.rise && t < T.lock) {
      for (const [i, s] of (['L', 'R'] as const).entries()) {
        poser.foot(s, v);
        feet[i].set(v.x - DECK.x, v.z + 0.15);
      }
    }
    deck.setClamps(feet, footHalf, ramp(t, T.lock + 0.15, T.lock + 0.45));
    deck.setDoor(ramp(t, T.door, T.door + 1.15));
    deck.setDeflector(ramp(t, T.signal + 0.2, T.signal + 1.1));
    const reach = t < T.signal ? -20 : lerp(8, DECK.exit, ramp(t, T.signal + 0.2, T.door + 0.9));
    deck.setLights(Math.floor((t - T.signal) / 0.32) + 1, reach, t >= T.launch, z, t);

    // ── 추진 불꽃: 점화 → 조여듦 → 폭발적 분사 ──
    const ignite = ramp(t, T.crouch + 0.35, T.hush);
    const choke = ramp(t, T.hush, T.hush + 0.12) * (1 - ramp(t, T.launch - 0.04, T.launch));
    const blast = ramp(t, T.launch, T.launch + 0.12);
    const power = ignite * (1 - 0.75 * choke) + blast * 0.9;
    flames.uniforms.uPower.value = power;
    flames.uniforms.uTime.value = t;
    const length = (1.2 + 1.8 * ignite + 5.5 * blast) * (1 - 0.7 * choke);
    flames.list.forEach((flame, i) => {
      const socket = sockets[i];
      if (power < 0.01 || (!socket && (sockets.length || i > 1))) return void flame.scale.setScalar(1e-4);
      if (socket) {
        socket.getWorldPosition(flame.position);
        dir.copy(DOWN).applyQuaternion(socket.getWorldQuaternion(q));
      } else {
        flame.position.set((i ? 1 : -1) * radius * 0.4, height * 0.55, -radius * 0.5).add(ship.position);
        dir.set(0, -0.3, -1);
      }
      // 분사 방향을 사출 반대쪽으로 모은다
      dir.z -= 0.8 + blast;
      flame.quaternion.setFromUnitVectors(DOWN, dir.normalize());
      const main = isShip ? (socket?.name.includes('Main') ? 2.6 : 1) : 1;
      flame.scale.set(main, length * (isShip ? main * 0.9 : 1) * (0.94 + 0.06 * Math.sin(t * 57 + i)), main);
    });
    lights.jet.position.set(x, ship.position.y + height * 0.4, ship.position.z - radius - 3);
    lights.jet.intensity = power * (stage === 'outside' ? 160 : 90);

    // ── 조명: 경고 때 붉은 등이 맥동한다 ──
    const alarm = ramp(t, T.release, T.release + 0.3) * (1 - ramp(t, T.signal, T.signal + 0.5));
    const dim = 1 - 0.3 * ramp(t, T.signal, T.signal + 0.5);
    lights.set(stage, 1 + alarm * 0.9 * Math.sin(t * 9), stage === 'deck' ? dim : 1);

    // ── 증기와 불꽃 ──
    if (inHangar && t > T.set - 0.05 && t < T.set + 0.3) {
      for (let i = amount(4, dt); i > 0; i--) steam.emit(spread(3), 0.3, ELEVATOR.z + spread(3), spread(7), 0.6 + random(), spread(7), 0.7 + random() * 0.7, 1.2 + random());
    }
    if (stage === 'deck') {
      const s = isShip ? 2 : 1;
      if (t > T.lock - 0.25 && t < T.lock + 0.9) {
        for (let i = amount(2, dt); i > 0; i--) {
          const side = random() < 0.5 ? -1 : 1;
          steam.emit(x + side * (3.4 + random()), 0.4, spread(5 * s), side * (3 + random() * 6), 0.5 + random() * 1.4, spread(2), 0.7 + random() * 0.8, 1 + random());
        }
      }
      if (t > T.lock + 0.38 && t < T.lock + 0.55 && !isShip) {
        for (let i = amount(8, dt); i > 0; i--) {
          const f = feet[i % 2];
          sparks.emit(x + f.x + spread(0.8), 0.7, f.y + (i % 4 < 2 ? 1 : -1) * footHalf, spread(5), 2 + random() * 5, spread(5), 0.25 + random() * 0.4, 0.06 + random() * 0.07);
        }
      }
      if ((t > T.crouch + 0.3 && t < T.hush) || (t > T.launch && t < T.launch + 0.5)) {
        for (let i = amount(3, dt); i > 0; i--) steam.emit(x + spread(3 * s), 0.5, -6 * s + spread(3), spread(6), 0.6 + random() * 2.5, -6 - random() * 16, 0.8 + random(), 1.8 + random() * 2);
      }
      if (t > T.launch) {
        for (let i = amount(14, dt); i > 0; i--) {
          const side = random() < 0.5 ? -1 : 1;
          sparks.emit(x + side * 2.6, 0.3, z - random() * 7, side * (1 + random() * 7), 2 + random() * 7, -5 - random() * 30, 0.25 + random() * 0.5, 0.14 + random() * 0.2);
        }
      }
    }
    steam.update(dt, -0.4, 2.2, 0.085);
    sparks.update(dt, 20, 0, 1);
    lineMat.opacity = stage === 'deck' ? blast * 0.5 : 0;

    // ── 카메라와 섬광 ──
    const cam = camera!;
    const fov = placeCamera(z, lift);
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
    const pop = t > T.launch ? Math.max(0, 1 - (t - T.launch) / 0.22) * 0.08 : 0;
    const burst = t > T.out ? Math.max(0, 1 - (t - T.out) / 0.18) * 0.06 : 0;
    flash(Math.max(pop, burst, ramp(t, T.end - 0.4, T.end)));
  }

  /** 격납고의 부품과 효과를 대기 상태로 되돌린다 */
  function reset(): void {
    hangar.platform.position.y = 0;
    hangar.setHatch(0);
    hangar.setGrip(GRIP_PARK, 7.4, null);
    feet[0].set(1.3, 0);
    feet[1].set(-1.3, 0);
    lights.jet.intensity = lineMat.opacity = 0;
    for (const f of flames.list) f.scale.setScalar(1e-4);
    steam.clear();
    sparks.clear();
  }
  reset();
  lights.set('hangar');

  const launch: LaunchDeck = {
    exitSpeed: 140,
    ready(candidate) {
      if (vehicle && !done) return false;
      return candidate.state.grounded || (candidate.state.altitude ?? Infinity) < 1.5;
    },
    start(next, view) {
      reset();
      fx.visible = true;
      vehicle = next;
      camera = view;
      t = 0;
      done = hushed = false;
      cue = 0;
      voices.length = 0;
      height = next.spec?.height ?? MECH_HEIGHT;
      radius = next.spec?.radius ?? MECH_RADIUS;
      isShip = next.spec?.kind === 'ship';
      footHalf = radius * 0.5;
      // 어디에 있든 장면 전환과 함께 승강기 위에서 똑바로 선 상태로 시작한다
      next.enterWorld(world(), { position: v.set(0, 0, ELEVATOR.z), yaw: 0 });
      poser.bind(next.object);
      sockets = [];
      next.object.traverse((o) => {
        if (!o.name.startsWith(THRUSTER_PREFIX) || o.parent?.name.startsWith(THRUSTER_PREFIX)) return;
        // 비행선은 주 엔진만, 메카는 발바닥을 뺀 추진기에 불을 붙인다
        if (isShip ? /Main|Aux/.test(o.name) : !o.name.includes('Foot')) sockets.push(o);
      });
      stage = 'hangar';
      show(stage);
      addEventListener('keydown', onKey);
      step(0);
    },
    update(dt) {
      if (!vehicle || done) return done;
      t = Math.min(t + dt, T.end);
      sound();
      step(dt);
      if (t >= T.end) {
        done = true;
        removeEventListener('keydown', onKey);
        poser.restore();
      }
      return done;
    },
  };

  return {
    launch,
    /** 연출 중이면 true. 대기 중의 조명과 장면 전환은 월드가 맡는다 */
    get active(): boolean { return !!vehicle; },
    /** 준비가 끝난 뒤의 대기 상태. 그 전에는 셰이더를 미리 만들도록 연출용 효과도 보이게 둔다 */
    rest(): void {
      show('hangar');
      fx.visible = false;
      flash(0);
    },
    dispose(): void { removeEventListener('keydown', onKey); },
  };
}
