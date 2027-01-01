import * as THREE from 'three';
import { play, type SoundHandle } from '../audio';
import type { CameraRig, Destination, GameUi, InputState, MechController, SpawnPoint, SurfaceId, World, WorldId } from '../core/types';
import { createWorld } from '../world';
import { prebakeSurfaces } from '../world/build';
import { CLOUD_ALTITUDE } from '../world/clouds';
import { createCruise } from './cruise';
import { createEffects } from './effects';
import { createPreparer } from './prepare';

interface Deps {
  renderer: THREE.WebGLRenderer;
  rig: CameraRig;
  ui: GameUi;
  /** 지금 조종 중인 대상 */
  actor: () => MechController;
  /** 월드와 함께 그려지므로 셰이더를 미리 준비할 것 */
  extras: () => THREE.Object3D[];
  /** extras에 들어올 모델을 내려받는 중이면 그 작업 */
  pending?: () => Promise<unknown> | null;
  /** 화면에 그릴 월드가 바뀌었을 때 */
  onWorld: (world: World) => void;
}

/** 바로 걸을 수 있도록 착륙장 지면에 세운다 */
export function groundSpawn(w: World): SpawnPoint {
  const p = w.spawn.position.clone();
  p.y = w.groundHeight(p.x, p.z) ?? p.y;
  return { position: p, yaw: w.spawn.yaw };
}

/** 이륙 후 방금 떠난 천체의 바깥에서 천체를 등지고 나타난다 */
export function orbitSpawn(from: WorldId): (w: World) => SpawnPoint {
  return (w) => {
    const d = w.destinations.find((x) => x.surface === from);
    if (!d) return w.spawn;
    const out = d.exitYaw === undefined
      ? w.spawn.position.clone().sub(d.position).setY(0).normalize()
      : new THREE.Vector3(Math.sin(d.exitYaw), 0, Math.cos(d.exitYaw));
    return {
      position: d.position.clone().addScaledVector(out, d.radius + (d.landingRange ?? 200) * 1.6),
      yaw: Math.atan2(out.x, out.z),
    };
  };
}

/** 진입: 우주에서 다가가는 시간과 지표로 내려가는 시간(초) */
const APPROACH = 3.2;
const DESCENT = 5.4;
/** 이탈: 지표에서 솟는 시간과 궤도로 빠져나가는 시간(초) */
const CLIMB = 3.8;
const DEPART = 3;
/** 지표 진입을 시작하는 위치. 착륙장 뒤쪽 상공 */
const ENTRY_START = new THREE.Vector3(0, 1000, -520);
/** 이 거리 안에서 행성 쪽으로 날면 F 없이도 진입한다. 빠를수록 멀리서 시작해 부드럽게 감속한다 */
const AUTO_ENTRY = 100;
const AUTO_ENTRY_SECONDS = 0.6;
/** 이 거리 안에 들어오면 지표를 미리 만든다 */
const PREPARE_RANGE = 1600;
/** 캐릭터 몸통 높이 */
const BODY = 4;

const SKY: Record<SurfaceId, { rim: THREE.Color; cloud: THREE.Color; haze: THREE.Color }> = {
  rocky: { rim: new THREE.Color(0.22, 0.48, 0.95), cloud: new THREE.Color(0.16, 0.22, 0.34), haze: new THREE.Color(0.09, 0.17, 0.36) },
  desert: { rim: new THREE.Color(1.0, 0.5, 0.2), cloud: new THREE.Color(0.72, 0.46, 0.28), haze: new THREE.Color(0.62, 0.3, 0.13) },
};

interface Sequence {
  kind: 'entry' | 'exit';
  surface: SurfaceId;
  /** 'out'은 떠나는 장면, 'in'은 도착하는 장면 */
  phase: 'out' | 'in';
  t: number;
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** 이탈 때 쓰는 진행 방향 */
  heading: THREE.Vector3;
  spawn: ((w: World) => SpawnPoint) | null;
  planet: Destination | null;
  skip: boolean;
  /** 시점을 직접 돌렸으면 자동 시점 유도를 멈춘다 */
  looked: number;
  /** 지금까지 자동으로 더한 시점 값 */
  steered: number;
  /** 진입을 시작할 때의 속도를 곡선의 시작 기울기로 바꾼 값 */
  entrySpeed: number;
  /** 구름을 뚫는 소리를 냈는지 */
  clouded: boolean;
  done: () => void;
}

const smooth = THREE.MathUtils.smoothstep;
const clamp01 = (v: number) => THREE.MathUtils.clamp(v, 0, 1);

/** 월드 생성과 월드 사이의 전환을 맡는다 */
export function createTravel({ renderer, rig, ui, actor, extras, pending, onWorld }: Deps) {
  const effects = createEffects();
  const preparer = createPreparer(renderer, extras, pending);
  const cruise = createCruise();
  // 로딩 화면에서 지표가 쓰는 큐브맵과 텍스처를 미리 만든다
  prebakeSurfaces(renderer);

  let world: World | null = null;
  let busy = false;
  let sequence: Sequence | null = null;
  let prompt: string | null = null;
  let heat = 0;
  let warp = 0;
  let shake = 0;
  let fovExtra = 0;
  let flash = 0;
  let clock = 0;
  let surfaceTime = 0;
  let compiled = false;

  /** 연출용 가짜 카메라. 메카가 바라볼 방향을 정한다 */
  const guide = new THREE.PerspectiveCamera();
  const matrix = new THREE.Matrix4();
  const UP = new THREE.Vector3(0, 1, 0);
  const next = new THREE.Vector3();
  const velocity = new THREE.Vector3();
  const center = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const inverse = new THREE.Quaternion();

  function swapTo(w: World, at: SpawnPoint): void {
    const old = world;
    if (old) {
      old.scene.remove(actor().object, effects.root);
      // 추진기 파티클처럼 조종 대상이 장면에 더한 것은 다음 장면으로 옮겨진다
    }
    w.update(0, at.position, rig.camera);
    preparer.environment(w);
    w.scene.add(effects.root);
    actor().enterWorld(w, at);
    rig.snap(actor(), at.yaw);
    world = w;
    onWorld(w);
    old?.dispose();
    surfaceTime = 0;
    cruise.reset();
  }

  const focusOf = (id: WorldId) => (id === 'rocky' || id === 'desert' ? new THREE.Vector3(0, 60, 0) : new THREE.Vector3());

  /** 월드를 만들고 셰이더를 병렬로 컴파일한 뒤 돌아온다. 이어서 open을 부르면 멈추지 않고 들어간다 */
  async function ready(id: WorldId): Promise<void> {
    const task = preparer.prepare(id, focusOf(id));
    preparer.hurry();
    while (!task.ready && !task.cancelled) {
      preparer.pump(30);
      await new Promise((r) => setTimeout(r));
    }
  }

  /** 검은 화면 뒤에서 바로 만드는 경로(시작 위치 선택 등) */
  function open(id: WorldId, spawn?: ((w: World) => SpawnPoint) | null): World {
    const w = preparer.take(id) ?? createWorld(id, renderer);
    preparer.discard();
    swapTo(w, spawn?.(w) ?? w.spawn);
    if (!compiled) {
      compiled = true;
      effects.showAll();
      void preparer.precompile(effects.root, w.scene);
    }
    return w;
  }

  function begin(kind: 'entry' | 'exit', surface: SurfaceId, spawn: Sequence['spawn']): Promise<void> {
    const a = actor();
    const planet = kind === 'entry' ? world!.destinations.find((d) => d.surface === surface) ?? null : null;
    const from = a.position.clone();
    const to = new THREE.Vector3();
    const heading = new THREE.Vector3();
    if (planet) {
      to.subVectors(from, planet.position).normalize().multiplyScalar(planet.radius + 30).add(planet.position);
      preparer.prepare(surface, ENTRY_START);
    } else {
      const yaw = a.object.rotation.y;
      heading.set(Math.sin(yaw), 0, Math.cos(yaw));
      to.copy(from).addScaledVector(heading, 420).setY(Math.max(from.y + 700, 1150));
      preparer.prepare('space', new THREE.Vector3());
    }
    busy = true;
    cruise.reset();
    const path = new THREE.Vector3().subVectors(to, from);
    const entrySpeed = THREE.MathUtils.clamp((a.velocity.dot(path) * APPROACH) / path.lengthSq(), 0.35, 2.7);
    return new Promise((done) => {
      sequence = { kind, surface, phase: 'out', t: 0, from, to, heading, spawn, planet, skip: false, looked: 0, steered: 0, entrySpeed, clouded: false, done };
    });
  }

  /** 정해진 위치로 조종 대상을 움직인다. 자세와 추진기는 조종 코드가 그대로 만든다 */
  function drive(dt: number, position: THREE.Vector3, speed: THREE.Vector3, look: THREE.Vector3, thrust: number, boost: boolean): void {
    const a = actor();
    guide.quaternion.setFromRotationMatrix(matrix.lookAt(position, look, UP));
    const input: InputState = {
      move: { x: 0, y: thrust }, look: { x: 0, y: 0 }, zoom: 0, vertical: 0, roll: 0, boost, brake: false, fire: false, aim: false,
      pressed: { jump: false, interact: false, toggleFlight: false, help: false, board: false, switchWeapon: false, saber: false },
    };
    a.velocity.copy(speed);
    a.update(dt, input, guide);
    a.position.copy(position);
    a.velocity.copy(speed);
  }

  let burn: SoundHandle | null = null;
  let humming: SoundHandle | null = null;
  /** 마찰열과 순항에 이어지는 소리를 상태에 맞춘다 */
  function sound(): void {
    if (heat > 0.05) (burn ??= play('entryBurn', { loop: true, volume: 0.1 }))?.setVolume(heat);
    else if (burn) {
      burn.stop(1);
      burn = null;
    }
    if (cruise.target) humming ??= play('cruise', { loop: true });
    else if (humming) {
      humming.stop(1);
      humming = null;
    }
  }

  /** 구름층에 닿기 직전에 한 번 울린다 */
  function cloudSound(s: Sequence): void {
    const eta = (CLOUD_ALTITUDE - actor().position.y) / (actor().velocity.y || 1);
    if (s.clouded || eta < 0 || eta > 0.85) return;
    s.clouded = true;
    play('cloudBreak');
  }

  function finish(s: Sequence): void {
    const a = actor();
    if (s.kind === 'entry') a.velocity.set(0, 0, 0);
    else a.velocity.copy(s.heading).multiplyScalar(60);
    effects.overlay.uFire.value = effects.overlay.uCover.value = effects.overlay.uRim.value = 0;
    heat = shake = 0;
    sequence = null;
    busy = false;
    s.done();
  }

  /** 떠나는 장면이 화면을 덮은 순간에 월드를 바꾼다. 아직 준비가 덜 됐으면 false */
  function cross(s: Sequence): boolean {
    const id: WorldId = s.kind === 'entry' ? s.surface : 'space';
    const w = preparer.take(id);
    if (!w) return false;
    if (s.kind === 'entry') {
      swapTo(w, { position: ENTRY_START.clone(), yaw: 0 });
      s.from.copy(ENTRY_START);
      s.to.copy(w.spawn.position);
    } else {
      const end = (s.spawn ?? orbitSpawn(s.surface))(w);
      const planet = w.destinations.find((d) => d.surface === s.surface)!;
      s.planet = planet;
      s.heading.subVectors(end.position, planet.position).normalize();
      s.from.copy(planet.position).addScaledVector(s.heading, planet.radius + 45);
      s.to.copy(end.position);
      swapTo(w, { position: s.from.clone(), yaw: end.yaw });
      // 처음에는 떠나온 행성을 돌아본다
      rig.snap(actor(), end.yaw + Math.PI);
    }
    s.phase = 'in';
    s.t = 0;
    s.steered = 0;
    return true;
  }

  /** 시점을 직접 돌리지 않았다면 목표 값까지 자동으로 돌린다 */
  function steer(s: Sequence, input: InputState, axis: 'x' | 'y', target: number): void {
    if (s.looked < 0.03) input.look[axis] += target - s.steered;
    s.steered = target;
  }

  function entryOut(s: Sequence, dt: number, input: InputState): void {
    const planet = s.planet!;
    const sky = SKY[s.surface];
    const u = clamp01(s.t / APPROACH);
    // 다가오던 속도를 이어받는 3차 곡선. m0은 시작, END는 끝의 기울기(전체 거리 대비)다
    const END = 1.2;
    const m0 = s.entrySpeed;
    const a = m0 + END - 2;
    const b = 3 - 2 * m0 - END;
    next.lerpVectors(s.from, s.to, ((a * u + b) * u + m0) * u);
    velocity.subVectors(s.to, s.from).multiplyScalar(((3 * a * u + 2 * b) * u + m0) / APPROACH);
    drive(dt, next, velocity, planet.position, 1, false);

    // 행성 쪽을 보도록 시점을 부드럽게 끌어온다
    if (s.looked < 0.03) {
      aim.subVectors(planet.position, rig.camera.position).normalize().applyQuaternion(inverse.copy(rig.camera.quaternion).invert());
      const k = 1 - Math.exp(-2.2 * dt);
      input.look.x += Math.atan2(aim.x, -aim.z) * k;
      input.look.y += -(Math.asin(THREE.MathUtils.clamp(aim.y, -1, 1)) + 0.12) * k;
    }

    const o = effects.overlay;
    aim.subVectors(planet.position, rig.camera.position);
    const distance = aim.length();
    o.uRimDir.value.copy(aim).divideScalar(distance);
    o.uRimAngle.value = Math.asin(Math.min(1, planet.radius / distance));
    o.uRimColor.value.copy(sky.rim);
    o.uRim.value = smooth(u, 0, 0.75);
    heat = smooth(u, 0.28, 0.75);
    shake = heat;
    // 가장자리에서 서서히 타들어 오다가 마지막에 화면을 덮는다
    o.uFire.value = 0.55 * smooth(u, 0.45, 0.88) + 0.45 * smooth(u, 0.86, 1);
    if (u >= 1 && cross(s)) {
      effects.overlay.uRim.value = 0;
      effects.overlay.uFire.value = 1;
    }
  }

  function entryIn(s: Sequence, dt: number, input: InputState): void {
    const u = clamp01(s.t / DESCENT);
    const rest = 1 - u;
    next.set(0, s.to.y + (s.from.y - s.to.y) * Math.pow(rest, 2.1), s.from.z * rest * rest);
    velocity.set(0, -(s.from.y - s.to.y) * 2.1 * Math.pow(rest, 1.1), -s.from.z * 2 * rest).divideScalar(DESCENT);
    aim.set(next.x, next.y, next.z + 100);
    drive(dt, next, velocity, aim, 1, rest > 0.6);
    cloudSound(s);
    // 지표를 내려다봤다가 도착할 때 수평 시점으로 돌아온다
    steer(s, input, 'y', 0.5 * smooth(u, 0, 0.18) * (1 - smooth(u, 0.68, 1)));

    const o = effects.overlay;
    const through = Math.exp(-(((rig.camera.position.y - CLOUD_ALTITUDE) / 55) ** 2));
    o.uFire.value = 1 - smooth(u, 0.02, 0.3);
    o.uCoverColor.value.copy(SKY[s.surface].cloud);
    o.uCover.value = through * 0.96;
    heat = 1 - smooth(u, 0.08, 0.45);
    shake = Math.max(heat, through * 0.6, 0.18 * (1 - u));
    if (u >= 1) finish(s);
  }

  function exitOut(s: Sequence, dt: number, input: InputState): void {
    const u = clamp01(s.t / CLIMB);
    const rise = Math.pow(u, 2.1);
    next.lerpVectors(s.from, s.to, u * u);
    next.y = s.from.y + (s.to.y - s.from.y) * rise;
    velocity.copy(s.heading).multiplyScalar((2 * u * 420) / CLIMB);
    velocity.y = ((s.to.y - s.from.y) * 2.1 * Math.pow(u, 1.1)) / CLIMB;
    aim.copy(next).addScaledVector(s.heading, 100);
    drive(dt, next, velocity, aim, 1, true);
    cloudSound(s);
    // 하늘을 올려다본다
    steer(s, input, 'y', -0.55 * smooth(u, 0.05, 0.6));

    const o = effects.overlay;
    const sky = SKY[s.surface];
    const through = Math.exp(-(((rig.camera.position.y - CLOUD_ALTITUDE) / 55) ** 2));
    const leave = smooth(u, 0.78, 1);
    o.uCoverColor.value.copy(sky.cloud).lerp(sky.haze, leave);
    o.uCover.value = Math.max(through * 0.96, leave);
    heat = 0.45 * smooth(u, 0.3, 0.75) * (1 - leave);
    shake = 0.25 + 0.6 * smooth(u, 0, 0.5);
    if (u >= 1) cross(s);
  }

  function exitIn(s: Sequence, dt: number, input: InputState): void {
    const planet = s.planet!;
    const u = clamp01(s.t / DEPART);
    const rest = 1 - u;
    next.lerpVectors(s.from, s.to, 1 - rest * rest * rest);
    velocity.subVectors(s.to, s.from).multiplyScalar((3 * rest * rest) / DEPART);
    velocity.addScaledVector(s.heading, 60 * u);
    aim.copy(next).addScaledVector(s.heading, 100);
    drive(dt, next, velocity, aim, rest > 0.3 ? 1 : 0, rest > 0.5);
    // 행성을 돌아보던 시점을 앞으로 돌린다
    steer(s, input, 'x', Math.PI * smooth(u, 0.45, 1));

    const o = effects.overlay;
    aim.subVectors(planet.position, rig.camera.position);
    const distance = aim.length();
    o.uRimDir.value.copy(aim).divideScalar(distance);
    o.uRimAngle.value = Math.asin(Math.min(1, planet.radius / distance));
    o.uRimColor.value.copy(SKY[s.surface].rim);
    o.uRim.value = 0.85 * (1 - smooth(u, 0, 0.7));
    o.uCoverColor.value.copy(SKY[s.surface].haze);
    o.uCover.value = 1 - smooth(u, 0.02, 0.3);
    heat = 0;
    shake = 0.3 * rest;
    if (u >= 1) finish(s);
  }

  /** 건너뛰기: 준비되는 대로 도착 상태로 옮긴다 */
  function skip(s: Sequence, dt: number): void {
    if (s.phase === 'out' && !cross(s)) return;
    const a = actor();
    const yaw = s.kind === 'entry' ? world!.spawn.yaw : Math.atan2(s.heading.x, s.heading.z);
    aim.set(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(100).add(s.to);
    drive(dt, s.to, velocity.set(0, 0, 0), aim, 0, false);
    rig.snap(a, yaw);
    // 도착 지점의 지형을 화면이 가려진 동안 채운다
    for (let i = 0; i < 6; i++) world!.update(0, a.position, rig.camera);
    flash = 1;
    effects.overlay.uCoverColor.value.copy(SKY[s.surface].cloud);
    finish(s);
  }

  /** 행성에 가까워지거나 지표에 머무는 동안 다음 월드를 미리 만든다 */
  function anticipate(dt: number): void {
    const w = world!;
    const a = actor();
    if (w.kind === 'surface') {
      surfaceTime += dt;
      if (surfaceTime > 3) preparer.prepare('space', new THREE.Vector3());
      return;
    }
    for (const d of w.destinations) {
      if (d.surface !== 'rocky' && d.surface !== 'desert') continue;
      const distance = a.position.distanceTo(d.position) - d.radius;
      if (distance < PREPARE_RANGE) preparer.prepare(d.surface, ENTRY_START);
      const closing = aim.subVectors(d.position, a.position).normalize().dot(a.velocity);
      if (closing > 25 && distance < Math.max(AUTO_ENTRY, closing * AUTO_ENTRY_SECONDS)) {
        void begin('entry', d.surface, null);
      }
    }
  }

  return {
    get world(): World { return world!; },
    /** 전환 중이면 true. 이동안 조종을 멈춘다 */
    get busy(): boolean { return busy; },
    /** 연출과 순항 중에 보여 줄 안내 */
    get prompt(): string | null { return prompt; },
    /** 미리 만드는 작업의 상태(시험용) */
    preparer,
    open,
    ready,
    /** 곧 갈 것 같은 월드를 화면이 도는 동안 조금씩 만들어 둔다 */
    expect(id: WorldId): void { preparer.prepare(id, focusOf(id)); },
    /** 함께 그릴 것이 달라졌으면 만들어 둔 월드를 버리고 다시 준비한다 */
    renew(id: WorldId): void {
      if (busy) return;
      preparer.discard();
      preparer.prepare(id, focusOf(id));
    },
    /** 조종 코드보다 먼저, 프레임마다 한 번 부른다 */
    update(dt: number, input: InputState): void {
      clock += dt;
      prompt = null;
      warp = 0;
      preparer.pump(sequence ? 6 : 4);
      const s = sequence;
      if (!s) {
        if (busy || !world) return;
        heat = shake = 0;
        anticipate(dt);
        if (!sequence && world.kind === 'space') {
          warp = cruise.update(dt, input, actor(), world.destinations);
          if (cruise.target) prompt = `순항 항법 — ${cruise.target.name}`;
          shake = warp * 0.25;
        }
        return;
      }
      s.looked += Math.abs(input.look.x) + Math.abs(input.look.y);
      s.t += dt;
      prompt = 'F — 건너뛰기';
      if (input.pressed.interact) {
        s.skip = true;
        // 같은 프레임에 착륙·이탈 입력으로 다시 쓰이지 않게 비운다
        input.pressed.interact = false;
      }
      if (s.skip) skip(s, dt);
      else if (s.kind === 'entry') (s.phase === 'out' ? entryOut : entryIn)(s, dt, input);
      else (s.phase === 'out' ? exitOut : exitIn)(s, dt, input);
    },
    /** 카메라가 자리를 잡은 뒤에 부른다: 흔들림, 화각, 화면 효과 */
    after(dt: number): void {
      sound();
      const camera = rig.camera;
      if (shake > 0.01) {
        const k = shake * 0.45;
        camera.position.x += Math.sin(clock * 71) * Math.sin(clock * 23) * k;
        camera.position.y += Math.sin(clock * 89 + 1.3) * k * 0.8;
        camera.position.z += Math.sin(clock * 57 + 2.1) * k * 0.6;
        camera.updateMatrixWorld();
      }
      // 조종 카메라의 화각은 그대로 두고 투영에만 더한다
      const extra = warp * 20 + heat * 6;
      if (extra > 0.01 || fovExtra > 0.01) {
        const base = camera.fov;
        camera.fov = base + extra;
        camera.updateProjectionMatrix();
        camera.fov = base;
        fovExtra = extra;
      }
      if (flash > 0) {
        flash = Math.max(0, flash - dt * 2.4);
        effects.overlay.uCover.value = flash;
      }
      center.copy(actor().position).y += BODY;
      effects.update(dt, camera, center, actor().velocity, heat, warp);
    },
    async travel(id: WorldId, spawn: ((w: World) => SpawnPoint) | null, label: string): Promise<void> {
      if (busy) return;
      // 우주에서의 착륙과 지표에서의 이탈은 대기권 연출로 잇는다
      if (world?.kind === 'space' && !spawn && (id === 'rocky' || id === 'desert')) return begin('entry', id, null);
      if ((world?.id === 'rocky' || world?.id === 'desert') && id === 'space') return begin('exit', world.id, spawn);
      busy = true;
      if (id === 'base' || id === 'carrier') play('dock');
      await ui.fade('out', label);
      await ready(id);
      open(id, spawn);
      await ui.fade('in');
      busy = false;
    },
  };
}
