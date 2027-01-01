/** 빔 검: 꺼내고 넣기, 3연격과 돌진, 칼날이 지나간 자리의 타격 판정, 막기와 튕겨 내기 */
import * as THREE from 'three';
import { play, type SoundHandle } from '../audio';
import type { Damageable, MechController, World } from '../core/types';
import { damp } from '../mech/util';
import { probe } from './ballistics';
import type { Effects } from './effects';
import { createSaberModel, EMITTER } from './saberModel';
import { blendPose, createSaberPose, makePose, slerpDir, type Pose, type SaberPose } from './saberPose';
import { SABER } from './specs';

const { clamp, smoothstep, lerp } = THREE.MathUtils;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
/** 천천히 출발해 한가운데에서 가장 빠르다 */
const whip = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

/** 팔은 칼보다 한발 먼저 나간다 */
const armAt = (t: number) => whip(clamp(t * 1.12 + 0.03, 0, 1));

interface Move {
  /** 준비, 베기, 여운, 되돌아오기에 걸리는 시간(초) */
  windup: number;
  cut: number;
  settle: number;
  recover: number;
  /** 칼이 출발하는 쪽(무대 좌표). 정면과 함께 베는 면을 이룬다 */
  side: THREE.Vector3;
  /** 베는 면의 가운데를 정면에서 이만큼 비킨다. 뒤에서 보는 화면에서 호가 선으로 겹쳐 보이지 않게 한다 */
  bulge: THREE.Vector3;
  /** 정면에서 side 쪽으로 잰 각도(라디안). 팔과 칼의 시작과 끝 */
  arm: [number, number];
  blade: [number, number];
  reach: [number, number];
  from: Pose;
  to: Pose;
  /** 칼날 길이와 궤적이 커지는 정도 */
  swell: number;
  trail: number;
}

const deg = THREE.MathUtils.degToRad;
/** 준비·끝 자세에서 팔과 칼은 베는 면에서 계산하므로 나머지만 적는다 */
function move(m: Omit<Move, 'side' | 'bulge' | 'arm' | 'blade' | 'from' | 'to'> & {
  side: number[]; bulge: number[]; arm: [number, number]; blade: [number, number];
  from: { body: number[]; chest: number[]; left: number[]; leftReach?: number; lead: number; crouch: number };
  to: { body: number[]; chest: number[]; left: number[]; leftReach?: number; lead: number; crouch: number };
}): Move {
  const rest = { arm: [0, 0, 1], blade: [0, 1, 0], edge: [0, 0, 1] };
  const side = new THREE.Vector3(m.side[0], m.side[1], m.side[2]).normalize();
  return {
    ...m, side, bulge: new THREE.Vector3(m.bulge[0], m.bulge[1], 1).normalize(),
    arm: [deg(m.arm[0]), deg(m.arm[1])], blade: [deg(m.blade[0]), deg(m.blade[1])],
    from: makePose({ ...rest, ...m.from }), to: makePose({ ...rest, ...m.to }),
  };
}

// body·chest는 [좌우(+가 왼쪽), 앞뒤(+가 숙임), 기울임]
const MOVES: readonly Move[] = [
  // 오른쪽 위에서 왼쪽 아래로
  move({
    windup: 0.17, cut: 0.15, settle: 0.13, recover: 0.34, side: [-0.84, 0.56, 0], bulge: [0.2, 0.34], arm: [98, -64], blade: [152, -118], reach: [0.8, 0.9], swell: 1, trail: 0.2,
    from: { body: [-0.5, -0.08, 0.06], chest: [-0.75, -0.16, 0.1], left: [0.35, -0.1, 0.95], leftReach: 0.72, lead: -0.55, crouch: 0.25 },
    to: { body: [0.45, 0.2, -0.05], chest: [0.7, 0.24, -0.08], left: [0.72, -0.35, -0.6], leftReach: 0.8, lead: 0.9, crouch: 0.55 },
  }),
  // 왼쪽에서 오른쪽 위로 되받아 베기
  move({
    windup: 0.14, cut: 0.15, settle: 0.14, recover: 0.36, side: [0.95, -0.3, 0], bulge: [-0.06, -0.36], arm: [66, -88], blade: [138, -132], reach: [0.78, 0.94], swell: 1, trail: 0.2,
    from: { body: [0.6, 0.12, -0.04], chest: [0.8, 0.18, -0.08], left: [0.75, -0.4, -0.5], leftReach: 0.8, lead: 0.75, crouch: 0.6 },
    to: { body: [-0.55, 0.02, 0.06], chest: [-0.8, -0.06, 0.1], left: [0.5, 0.05, 0.85], leftReach: 0.8, lead: -0.9, crouch: 0.4 },
  }),
  // 머리 위에서 내려찍기
  move({
    windup: 0.3, cut: 0.16, settle: 0.24, recover: 0.46, side: [-0.2, 1, 0], bulge: [-0.32, 0.02], arm: [122, -46], blade: [186, -84], reach: [0.86, 0.96], swell: 1.25, trail: 0.3,
    from: { body: [-0.3, -0.42, 0], chest: [-0.4, -0.42, 0], left: [0.3, 0.75, 0.55], leftReach: 0.75, lead: -0.45, crouch: 0 },
    to: { body: [0.22, 0.6, 0], chest: [0.3, 0.5, 0], left: [0.62, -0.45, -0.65], leftReach: 0.85, lead: 1, crouch: 0.95 },
  }),
];

/** 들고 서 있을 때, 날고 있을 때, 막을 때 */
const STANCE = makePose({ arm: [-0.34, -0.8, 0.5], reach: 0.84, blade: [-0.2, 0.62, 0.76], edge: [0, -0.77, 0.63], left: [0.25, -0.95, 0.15], lead: 0 });
const CRUISE = makePose({ arm: [-0.5, -0.82, 0.05], reach: 0.9, blade: [-0.3, -0.72, -0.62], edge: [-0.4, -0.5, 0.75], left: [0.35, -0.93, 0.05], lead: 0 });
const GUARD = makePose({
  arm: [0.16, -0.16, 0.97], reach: 0.72, blade: [0.66, 0.74, 0.12], edge: [-0.1, 0, 1], left: [0.5, -0.3, 0.85], leftReach: 0.62,
  body: [-0.28, 0.12, 0], chest: [-0.12, 0.12, 0], lead: -0.6, crouch: 0.5,
});

type Phase = 'ready' | 'windup' | 'cut' | 'settle' | 'recover';

export interface SaberFrame {
  /** 검을 골랐고 지금 쓸 수 있다 */
  wanted: boolean;
  fire: boolean;
  aim: boolean;
  world: World;
  camera: THREE.PerspectiveCamera;
  targets: readonly Damageable[];
}

interface Hooks {
  effects: Effects;
  shake(amount: number): void;
  hit(target: Damageable): void;
}

type Staggering = Damageable & { stagger?: (direction: THREE.Vector3, power: number) => void; velocity?: THREE.Vector3 };

const GOLD = [5, 2.9, 0.9] as const;
const SPARK = [2.6, 1.7, 0.7] as const;
const WHITE = [5, 4.6, 3.6] as const;
const UP = new THREE.Vector3(0, 1, 0);

export function createSaber({ effects, shake, hit }: Hooks) {
  const model = createSaberModel();
  const poses = new Map<MechController, SaberPose>();
  let mech!: MechController;
  let rig!: SaberPose;
  /** 키 8m에 대한 비율 */
  let size = 1;

  let draw = 0; // 0 꽂아 둠 .. 1 다 뽑음
  let phase: Phase = 'ready';
  let step = 0;
  let clock = 0;
  let dashing = false;
  let dashTime = 0;
  let buffered = 0; // 미리 누른 베기를 기억하는 남은 시간
  let held = false;
  let freeze = 0;
  let target: Damageable | null = null;
  let engage = 0;
  let legs = 0;
  let linger = 0;
  let guardUp = 0; // 막는 자세가 올라온 정도
  let guarding = false;
  let guardAge = 0;
  let guardRest = 9;
  let parryReady = false;
  let energy = 1;
  let broken = false;
  let recoil = 0;
  let flare = 0;
  let flareBig = false;
  let heat = 0;
  let swept = 0; // 이번 베기에서 판정을 마친 지점 0..1
  let cruise = 0;
  let hum: SoundHandle | null = null;
  let humWait = 0;
  const struck = new Set<Damageable>();

  const pose = makePose({ arm: [0, -1, 0], blade: [0, 1, 0], edge: [0, 0, 1], left: [0, -1, 0] });
  const start = makePose({ arm: [0, -1, 0], blade: [0, 1, 0], edge: [0, 0, 1], left: [0, -1, 0] });
  const idle = makePose({ arm: [0, -1, 0], blade: [0, 1, 0], edge: [0, 0, 1], left: [0, -1, 0] });
  const from = makePose({ arm: [0, -1, 0], blade: [0, 1, 0], edge: [0, 0, 1], left: [0, -1, 0] });
  const aim = new THREE.Vector3(0, 0, 1);
  const up = new THREE.Vector3(0, 1, 0);
  const center = new THREE.Vector3();
  const look = new THREE.Vector3();
  const want = new THREE.Vector3();
  const to = new THREE.Vector3();
  const tip = new THREE.Vector3();
  const root = new THREE.Vector3();
  const lastTip = new THREE.Vector3();
  const lastRoot = new THREE.Vector3();
  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  const near = new THREE.Vector3();
  const shoulder = new THREE.Vector3();
  const lastShoulder = new THREE.Vector3();
  const offRootA = new THREE.Vector3();
  const offRootB = new THREE.Vector3();
  const offTipA = new THREE.Vector3();
  const offTipB = new THREE.Vector3();
  const line = new THREE.Line3();
  const normal = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const zero = new THREE.Vector3();
  const flatSide = new THREE.Vector3();

  const velocityOf = (t: Damageable | null) => (t as Staggering | null)?.velocity ?? zero;
  const gapTo = (t: Damageable) => t.position.distanceTo(center) - t.radius;
  const length = () => SABER.length * size;
  /** 이 간격까지 붙는다. 칼날 가운데가 적의 겉에 닿는 거리다 */
  const standoff = () => 4.6 * size;

  /** 베는 면에서 각도 k(0 시작 .. 1 끝)의 팔과 칼을 pose에 넣는다 */
  function arc(out: Pose, m: Move, k: number, lag: number, grounded: boolean): void {
    // 지상에서는 칼끝이 땅을 파고들지 않게 옆으로 눕혀 벤다
    const side = grounded && m !== MOVES[2] ? flatSide.set(m.side.x, m.side.y * 0.45, 0).normalize() : m.side;
    const plane = (dir: THREE.Vector3, angle: number) => dir.copy(m.bulge).multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle)).normalize();
    // 지상에서 내려찍을 때는 칼끝이 땅에서 멈춘다
    const bladeEnd = grounded && m === MOVES[2] ? deg(-34) : m.blade[1];
    const armAngle = lerp(m.arm[0], m.arm[1], k);
    // 칼은 손보다 늦게 출발해 뒤따라 채찍처럼 앞지른다
    const bladeAngle = lerp(m.blade[0], bladeEnd, lag);
    plane(out.arm, armAngle);
    plane(out.blade, bladeAngle);
    out.edge.copy(m.bulge).multiplyScalar(Math.sin(bladeAngle)).addScaledVector(side, -Math.cos(bladeAngle));
    out.reach = lerp(m.reach[0], m.reach[1], Math.min(1, k * 1.6));
  }

  /** 화면 중앙에 가까운 적. 바로 옆의 적은 조금 벗어나도 잡는다 */
  function pick(frame: SaberFrame, range: number): Damageable | null {
    let best: Damageable | null = null;
    let score = Infinity;
    for (const t of frame.targets) {
      if (!t.alive) continue;
      const gap = gapTo(t);
      if (gap > range) continue;
      projected.copy(t.position).project(frame.camera);
      if (projected.z > 1) continue;
      const off = Math.hypot(projected.x * frame.camera.aspect, projected.y);
      if (off > (gap < 30 ? 0.9 : 0.38)) continue;
      const s = off + gap / 250;
      if (s < score) {
        score = s;
        best = t;
      }
    }
    return best;
  }

  /** 적까지 가는 길이 지형이나 구조물에 막혔는지 */
  function blocked(world: World, t: Damageable): boolean {
    to.subVectors(t.position, center);
    const length = to.length();
    to.normalize();
    // 몸집 전체가 지나갈 수 있는지 본다
    const body = mech.state.mode === 'ground' ? size : size * 3.2;
    for (let d = 5; d < length - t.radius - body; d += 3) {
      pA.copy(center).addScaledVector(to, d);
      if (probe(world, pA, normal) || world.resolveCollision(pA, body)) return true;
    }
    return false;
  }

  function begin(index: number, frame: SaberFrame): void {
    step = index;
    phase = 'windup';
    clock = 0;
    buffered = 0;
    struck.clear();
    blendPose(start, pose, pose, 0);
    const grounded = mech.state.mode === 'ground';
    if (!target?.alive || gapTo(target) > (grounded ? SABER.step : SABER.dash)) target = null;
    target = pick(frame, grounded ? SABER.step : SABER.dash) ?? target;
    if (target && gapTo(target) > standoff() && blocked(frame.world, target)) target = null;
    dashing = !!target;
    dashTime = 0;
    if (target && gapTo(target) > 25) play('boostKick', { volume: 0.8, rate: 1.15 });
  }

  /** 적에게 다가간다. 칼이 닿을 거리까지 남은 시간이 베기에 걸리는 시간보다 짧아지면 true */
  function approach(dt: number, grounded: boolean): boolean {
    const t = target!;
    to.subVectors(t.position, center);
    if (grounded) to.y = 0;
    const remaining = to.length() - t.radius - standoff();
    to.normalize();
    dashTime += dt;
    const top = grounded ? 34 : 330;
    const ramp = Math.min(1, dashTime / 0.1);
    // 다가갈수록 느려지고, 한 프레임에 지나치지 않는다
    let speed = clamp(remaining * 9, -12, top) * ramp;
    if (speed > 0) speed = Math.min(speed, remaining / Math.max(dt, 1 / 120));
    want.copy(velocityOf(t)).addScaledVector(to, speed);
    if (grounded) mech.velocity.set(want.x, mech.velocity.y, want.z);
    else mech.velocity.copy(want);
    return remaining < Math.max(3, speed * MOVES[step].cut * 0.5) || dashTime > 0.85;
  }

  function land(t: Damageable, at: THREE.Vector3): void {
    const spec = SABER.hits[step];
    struck.add(t);
    normal.subVectors(at, t.position);
    if (normal.lengthSq() < 1e-4) normal.copy(aim).negate();
    normal.normalize();
    // 밀어내는 방향은 겨눈 쪽에 칼이 지나가는 방향을 조금 섞는다
    want.subVectors(tip, lastTip).normalize().multiplyScalar(0.45).add(aim).normalize();
    t.hit(spec.damage, at);
    (t as Staggering).stagger?.(want, spec.stagger);
    hit(t);
    freeze = Math.max(freeze, spec.stop);
    shake(spec.shake);
    const big = step === 2;
    effects.impact(at, normal, SPARK, big ? 1.7 : 1.15, null);
    // 칼이 지나가는 쪽으로 쏟아지는 불똥
    for (let i = 0; i < (big ? 46 : 26); i++) {
      to.randomDirection().multiplyScalar(0.55).add(want).addScaledVector(normal, 0.5).normalize().multiplyScalar(12 + Math.random() * (big ? 70 : 48)).add(velocityOf(t));
      effects.glow.spawn(at, to.x, to.y, to.z, { life: 0.25 + Math.random() * 0.4, size: 0.22, endSize: 0.03, color: GOLD, endColor: [1.8, 0.3, 0.04], drag: 2.2, gravity: 1 });
    }
    if (big) effects.glow.spawn(at, 0, 0, 0, { life: 0.2, size: 2, endSize: 6, color: [1.5, 0.7, 0.18], alpha: 0.55 });
    effects.flash(at, 0xffc070, big ? 420 : 260);
    play('saberHit', { position: at, rate: big ? 0.82 : 1, volume: big ? 1.15 : 1 });
  }

  /** 베는 식에서 바로 구한 칼날 뿌리와 칼끝(기체 기준). 어깨 위치는 shoulder에서 받는다 */
  function trace(t: number, shoulder: THREE.Vector3, outRoot: THREE.Vector3, outTip: THREE.Vector3): void {
    arc(from, MOVES[step], armAt(t), whip(t), mech.state.mode === 'ground');
    outRoot.copy(from.arm).applyQuaternion(rig.stage).multiplyScalar(from.reach * rig.armLength).add(shoulder);
    outTip.copy(from.blade).applyQuaternion(rig.stage).multiplyScalar(length() * bladeSwell).add(outRoot);
  }

  /** 이번 프레임에 칼날이 지나간 면을 훑는다. 프레임이 늦어도 호를 따라 잘게 나눠 빠뜨리지 않는다 */
  function sweep(frame: SaberFrame, life: number): void {
    const t = phase === 'cut' ? clamp(clock / MOVES[step].cut, 0, 1) : 1;
    // 손목 때문에 식과 실제 자리가 조금 다르므로 양 끝의 차이를 고르게 나눠 맞춘다
    trace(swept, lastShoulder, pA, pB);
    offRootA.subVectors(lastRoot, pA);
    offTipA.subVectors(lastTip, pB);
    trace(t, shoulder, pA, pB);
    offRootB.subVectors(root, pA);
    offTipB.subVectors(tip, pB);
    const steps = clamp(Math.ceil((t - swept) * 26), 1, 24);
    for (let i = 1; i <= steps; i++) {
      const k = i / steps;
      trace(lerp(swept, t, k), near.lerpVectors(lastShoulder, shoulder, k), pA, pB);
      pA.add(near.lerpVectors(offRootA, offRootB, k));
      pB.add(near.lerpVectors(offTipA, offTipB, k));
      // 손잡이 쪽은 비워 칼날이 그리는 호만 남긴다
      model.mark(near.lerpVectors(pA, pB, 0.12), pB, life);
      pA.add(mech.position);
      pB.add(mech.position);
      for (const t of frame.targets) {
        if (!t.alive || struck.has(t)) continue;
        // 칼을 쥔 팔이 지나간 자리까지 맞는다
        line.start.lerpVectors(center, pA, 0.5);
        line.end.copy(pB);
        line.closestPointToPoint(t.position, true, to);
        const d = to.distanceTo(t.position);
        // 노리고 달려든 적은 조금 빗나가도 맞은 것으로 친다
        if (d > t.radius + (t === target ? 2.4 : 0.9) * size) continue;
        land(t, near.copy(t.position).lerp(to, d > 0 ? Math.min(1, (t.radius * 0.75) / d) : 0).clone());
      }
    }
    swept = t;
  }

  function startGuard(): void {
    guarding = true;
    guardAge = 0;
    parryReady = guardRest >= SABER.guard.parryRest;
  }

  function stopGuard(): void {
    if (!guarding) return;
    guarding = false;
    guardRest = 0;
  }

  /** 막은 자리에서 튀는 불꽃 */
  function clash(source: THREE.Vector3, parry: boolean): void {
    rig.center(center);
    to.subVectors(source, center).normalize();
    near.lerpVectors(root, tip, 0.45).add(mech.position).addScaledVector(to, 0.5);
    flare = 0.2;
    flareBig = parry;
    recoil = parry ? 0.5 : 1;
    shake(parry ? 0.5 : 0.32);
    effects.glow.spawn(near, 0, 0, 0, { life: parry ? 0.22 : 0.12, size: parry ? 1.4 : 0.9, endSize: parry ? 5 : 1.8, color: parry ? [1.7, 1.5, 1.1] : [2.4, 1.4, 0.45] });
    for (let i = 0; i < (parry ? 44 : 16); i++) {
      want.randomDirection().addScaledVector(to, 0.7).normalize().multiplyScalar(10 + Math.random() * (parry ? 60 : 30)).add(mech.velocity);
      effects.glow.spawn(near, want.x, want.y, want.z, { life: 0.2 + Math.random() * 0.35, size: 0.2, endSize: 0.03, color: parry ? WHITE : GOLD, endColor: [1.8, 0.4, 0.05], drag: 2.5, gravity: 1 });
    }
    effects.flash(near, parry ? 0xfff0d0 : 0xffb060, parry ? 460 : 200);
    play(parry ? 'saberParry' : 'saberBlock', { position: near });
  }

  function guardAgainst(source: THREE.Vector3, melee: boolean): number {
    if (!guarding || !mech) return 1;
    rig.center(center);
    if (to.subVectors(source, center).normalize().dot(look) < 0.25) return 1;
    const g = SABER.guard;
    if (parryReady && guardAge <= g.parry) {
      energy = Math.min(1, energy + 0.15);
      clash(source, true);
      // 베어 온 적은 튕겨 나간다
      if (melee) {
        let foe: Staggering | null = null;
        let best = 14;
        for (const t of around) {
          const d = t.alive ? t.position.distanceTo(source) : Infinity;
          if (d < best) { best = d; foe = t; }
        }
        foe?.stagger?.(want.copy(look), 0.7);
      }
      return 0;
    }
    energy -= melee ? g.costMelee : g.costShot;
    clash(source, false);
    if (energy <= 0) {
      energy = 0;
      broken = true;
      recoil = 1.6;
      stopGuard();
      play('overheat', { volume: 0.7 });
    }
    return melee ? g.melee : g.shot;
  }
  let around: readonly Staggering[] = [];

  function updateGuard(dt: number, asked: boolean): void {
    const g = SABER.guard;
    const free = draw > 0.85 && (phase === 'ready' || phase === 'recover' || phase === 'settle');
    if (broken && energy >= g.recover) broken = false;
    if (asked && free && !broken) {
      if (!guarding) {
        startGuard();
        phase = 'ready';
        blendPose(start, pose, pose, 0);
      }
    } else stopGuard();
    if (guarding) {
      guardAge += dt;
      energy = Math.max(0, energy - g.hold * dt);
      if (energy <= 0) {
        broken = true;
        stopGuard();
        play('overheat', { volume: 0.5 });
      }
    } else {
      guardRest += dt;
      if (guardRest > 0.5) energy = Math.min(1, energy + g.refill * dt);
    }
    guardUp += ((guarding ? 1 : 0) - guardUp) * damp(guarding ? 26 : 12, dt);
  }

  function updateAttack(dt: number, real: number, frame: SaberFrame): void {
    const grounded = mech.state.mode === 'ground';
    const m = MOVES[step];
    clock += dt;
    if (phase === 'windup') {
      const near_ = dashing && target?.alive ? approach(real, grounded) : true;
      if (clock >= m.windup && near_) {
        phase = 'cut';
        swept = 0;
        clock = Math.min(clock - m.windup, 0.02);
        play(step === 2 ? 'saberHeavy' : 'saberSwing', { position: center });
        model.mark(lastRoot, lastTip, 0);
      }
    } else if (phase === 'cut') {
      if (target?.alive && dashing) approach(real, grounded);
      if (clock >= m.cut) { phase = 'settle'; clock -= m.cut; }
    } else if (phase === 'settle') {
      if (clock >= m.settle) { phase = 'recover'; clock -= m.settle; blendPose(start, pose, pose, 0); }
    } else if (phase === 'recover' && clock >= m.recover) phase = 'ready';

    // 다음 베기는 여운이 시작된 뒤부터 이어진다. 마지막 베기 뒤에는 잠깐 쉰다
    if (buffered > 0 && !guarding && draw > 0.8) {
      if (phase === 'ready') begin(0, frame);
      else if (step < 2 && ((phase === 'settle' && clock > 0.05) || phase === 'recover')) begin(step + 1, frame);
      else if (step === 2 && phase === 'recover' && clock > 0.14) begin(0, frame);
    }

    if (phase === 'ready' || !grounded) return;
    // 지상에서는 발을 딛고 벤다. 적이 없으면 겨눈 쪽으로 짧게 내디딘다
    if (phase === 'cut' && !target) {
      const lunge = (step === 2 ? 22 : 15) * size;
      mech.velocity.x = aim.x * lunge;
      mech.velocity.z = aim.z * lunge;
    } else if (!(dashing && (phase === 'windup' || phase === 'cut') && target?.alive)) {
      const keep = Math.exp(-14 * real);
      mech.velocity.x *= keep;
      mech.velocity.z *= keep;
    }
  }

  /** 지금 단계의 자세를 pose에 만든다 */
  function shapePose(dt: number): void {
    const grounded = mech.state.mode === 'ground';
    const m = MOVES[step];
    const fast = mech.state.mode !== 'ground' && mech.state.clip === 'Fly' ? 1 : 0;
    cruise += (fast - cruise) * damp(5, dt);
    blendPose(idle, STANCE, CRUISE, cruise);

    if (phase === 'windup') {
      blendPose(from, m.from, m.from, 0);
      arc(from, m, 0, 0, grounded);
      const k = easeOut(clamp(clock / m.windup, 0, 1));
      blendPose(pose, start, from, k);
      // 멀리 달려드는 동안에는 몸을 앞으로 기울인다
      if (dashing && !grounded && clock > m.windup * 0.5) pose.body.pitch += smoothstep(clock, m.windup * 0.5, m.windup + 0.15) * 0.45;
    } else if (phase === 'cut' || phase === 'settle') {
      const t = phase === 'cut' ? clamp(clock / m.cut, 0, 1) : 1;
      // 몸통이 먼저 돌고 팔, 칼 순서로 따라온다
      blendPose(pose, m.from, m.to, whip(clamp(t * 1.25 + 0.12, 0, 1)));
      arc(pose, m, armAt(t), whip(t), grounded);
      if (phase === 'settle') {
        // 힘이 남아 조금 더 돌아간다
        const over = easeOut(clamp(clock / m.settle, 0, 1));
        pose.body.yaw *= 1 + over * 0.12;
        pose.chest.yaw *= 1 + over * 0.12;
        pose.crouch = Math.min(1, pose.crouch + over * 0.05);
      }
    } else if (phase === 'recover') {
      blendPose(pose, start, idle, smoothstep(clock / m.recover, 0, 1));
    } else {
      blendPose(pose, pose, idle, damp(12, dt));
    }

    if (guardUp > 0.001) {
      blendPose(pose, pose, GUARD, guarding ? Math.max(guardUp, damp(24, dt)) : guardUp * 0.6);
      // 받아 낸 충격에 팔과 몸이 밀린다
      pose.reach -= recoil * 0.14;
      pose.leftReach -= recoil * 0.1;
      pose.body.pitch -= recoil * 0.16;
      pose.chest.pitch -= recoil * 0.22;
      pose.chest.yaw -= recoil * 0.16;
    }
  }

  function findAim(dt: number, frame: SaberFrame): void {
    frame.camera.getWorldDirection(look);
    const grounded = mech.state.mode === 'ground';
    if (mech.state.mode === 'space') up.set(0, 1, 0).applyQuaternion(frame.camera.quaternion);
    else up.copy(UP);
    if (target?.alive && phase !== 'ready' && phase !== 'recover') want.subVectors(target.position, center).normalize();
    else want.copy(look);
    if (grounded) {
      // 위아래로는 허리가 굽는 만큼만 따라간다
      const flat = Math.hypot(want.x, want.z) || 1;
      want.y = clamp(want.y / flat, -0.45, 0.9);
      if (!target) want.y *= 0.3;
      want.x /= flat;
      want.z /= flat;
      want.normalize();
    } else if (mech.state.mode === 'air' && !target) {
      want.y *= 0.5;
      want.normalize();
    }
    slerpDir(aim, aim, want, engage < 0.05 ? 1 : damp(22, dt));
    if (Math.abs(aim.dot(up)) > 0.97) up.set(0, 1, 0).applyQuaternion(frame.camera.quaternion);
  }

  function drawFlare(dt: number): void {
    flare = Math.max(0, flare - dt);
    if (flare <= 0) return;
    // 칼날 위에서 십자로 번쩍인다
    const k = flare / 0.2;
    const reach = (flareBig ? 9 : 4) * (1.3 - k * 0.5) * size;
    near.lerpVectors(root, tip, 0.45).add(mech.position);
    pA.subVectors(tip, root).normalize();
    pB.crossVectors(pA, look).normalize();
    for (const [d, l] of [[pA, 1], [pB, 0.75]] as const) {
      effects.streaks.add(near, want.copy(near).addScaledVector(d, reach * l), 0.24 * k, WHITE, k * 0.8);
      effects.streaks.add(near, want.copy(near).addScaledVector(d, -reach * l), 0.24 * k, WHITE, k * 0.8);
    }
  }

  function soundHum(dt: number, open: number): void {
    humWait -= dt;
    if (open > 0.4 && !hum && humWait <= 0) {
      hum = play('saberHum', { loop: true, volume: 0 });
      humWait = 1;
    }
    if (!hum) return;
    if (open < 0.3) {
      hum.stop(0.15);
      hum = null;
      return;
    }
    hum.setVolume(0.5 + heat * 0.5 + guardUp * 0.25);
  }

  /** 총 조준을 덧씌운 뒤에 온몸의 자세와 검의 자리를 정한다 */
  function place(dt: number, frame: SaberFrame): void {
    const grounded = mech.state.mode === 'ground';
    const busy = phase !== 'ready' || guarding;
    linger = busy ? 0.45 : Math.max(0, linger - dt);
    const active = busy && draw > 0.5;
    engage += ((active || linger > 0 ? 1 : 0) - engage) * damp(active ? 24 : 7, dt);
    if (engage < 0.001) engage = 0;
    const planted = grounded && mech.state.grounded && (phase !== 'ready' || (guarding && mech.state.speed < 2));
    legs += ((planted ? 1 : 0) - legs) * damp(planted ? 20 : 9, dt);

    const reachBack = smoothstep(draw, 0, 0.3) * (1 - smoothstep(draw, 0.36, 0.62));
    rig.apply(dt, pose, {
      arm: smoothstep(draw, 0, 0.25),
      left: Math.max(engage * (active || linger > 0 ? 1 : 0.6), 0) * smoothstep(draw, 0.4, 0.8),
      engage, legs, toStow: reachBack,
    }, aim, up, grounded);

    // 손이 등 뒤의 검에 닿으면 옮겨 쥔다
    const inHand = smoothstep(draw, 0.28, 0.42);
    const { hilt } = model;
    hilt.position.lerpVectors(rig.stow.position, rig.grip.position, inHand);
    hilt.quaternion.copy(rig.stow.quaternion).slerp(rig.grip.quaternion, inHand);

    const open = smoothstep(draw, 0.45, 1);
    const swell = phase === 'cut' || phase === 'settle' ? MOVES[step].swell : 1;
    heat += ((phase === 'cut' ? 1 : freeze > 0 ? 1 : 0) - heat) * damp(phase === 'cut' ? 40 : 9, dt);
    bladeSwell += (swell - bladeSwell) * damp(18, dt);
    const scale = rig.handScale;
    want.set(0, 0, 1).applyQuaternion(hilt.quaternion);
    lastRoot.copy(root);
    lastTip.copy(tip);
    lastShoulder.copy(shoulder);
    rig.shoulder(shoulder).sub(mech.position);
    root.copy(hilt.position).sub(mech.position).addScaledVector(want, EMITTER * scale);
    tip.copy(root).addScaledVector(want, length() * bladeSwell * open);
    if (first) {
      lastRoot.copy(root);
      lastTip.copy(tip);
      lastShoulder.copy(shoulder);
      first = false;
    }
    rig.center(center);
    if (open > 0.9 && freeze <= 0 && (phase === 'cut' || (phase === 'settle' && clock < 0.06))) sweep(frame, MOVES[step].trail);
    model.update(freeze > 0 ? dt * 0.15 : dt, mech.position, length() * bladeSwell, open, heat, scale);
    if (open > 0.3) {
      near.lerpVectors(root, tip, 0.35).add(mech.position);
      effects.flash(near, 0xffa040, (26 + heat * 40) * open);
    }
    drawFlare(dt);
    soundHum(dt, open);
  }
  let bladeSwell = 1;
  let first = true;

  function calm(): void {
    phase = 'ready';
    buffered = freeze = 0;
    target = null;
    dashing = false;
    stopGuard();
  }

  return {
    object: model.group,
    /** 막는 방향에서 온 공격의 피해에 곱할 값 */
    guard: guardAgainst,
    setVehicle(next: MechController, height: number): void {
      if (mech === next) return;
      if (mech) rig.restore();
      mech = next;
      size = height / 8;
      let found = poses.get(next);
      if (!found) poses.set(next, (found = createSaberPose(next.object)));
      rig = found;
      calm();
      draw = engage = legs = guardUp = 0;
      first = true;
      model.reset();
    },
    reset(): void {
      calm();
      energy = 1;
      broken = false;
      first = true;
      model.reset();
    },
    /** 총의 조준 자세를 계산하기 전에 부른다 */
    restore: () => rig.restore(),
    /** 상태를 진행한다. 몸에 씌우는 것은 place가 한다 */
    update(dt: number, frame: SaberFrame): void {
      around = frame.targets;
      const before = draw;
      draw = clamp(draw + (frame.wanted ? dt / 0.42 : -dt / 0.34), 0, 1);
      if (frame.wanted && before === 0 && draw > 0) play('saberDraw', { position: mech.position });
      if (!frame.wanted && before === 1) play('saberSheath', { position: mech.position });
      if (!frame.wanted) calm();
      rig.center(center);

      const pressed = frame.wanted && frame.fire && !held;
      held = frame.fire;
      buffered = pressed ? 0.45 : Math.max(0, buffered - dt);
      recoil *= Math.exp(-9 * dt);

      freeze = Math.max(0, freeze - dt);
      const local = freeze > 0 ? dt * 0.06 : dt;
      updateGuard(dt, frame.wanted && frame.aim);
      findAim(dt, frame);
      updateAttack(local, dt, frame);
      if (freeze > 0) mech.velocity.lerp(velocityOf(target?.alive ? target : null), 0.5);
      shapePose(local);
    },
    place,
    /** 총을 왼손으로 옮긴 정도 0..1 */
    get stowGun(): number { return smoothstep(draw, 0.05, 0.4); },
    get drawn(): boolean { return draw > 0; },
    get energy(): number { return energy; },
    get broken(): boolean { return broken; },
    get guarding(): boolean { return guarding; },
    get phase(): string { return guarding ? 'guard' : phase; },
    get step(): number { return step; },
    /** 지금 누르면 달려들 적. 조준점에 표시한다 */
    lock(frame: SaberFrame): Damageable | null {
      if (phase !== 'ready' && target?.alive) return target;
      return pick(frame, mech.state.mode === 'ground' ? SABER.step : SABER.dash);
    },
  };
}
