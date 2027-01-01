/** 적 기체의 움직임과 공격. 한 대가 Unit 하나이고, 습격기는 편대(Squad)로 함께 쏜다 */
import * as THREE from 'three';
import { play } from '../audio';
import type { CarrierBattery } from '../carrier/exterior';
import type { World } from '../core/types';
import { steady, type CombatEffects } from './effects';
import type { Body, Hangar } from './models';
import type { Shots } from './shots';
import { CHASE, ENEMIES, MELEE, PRESSURE, SHOTS, SIEGE, WEIGHT, type EnemySpec, type ShotKind } from './specs';
import type { Enemy, EnemyKind } from './types';

/**
 * arrive: 멀리서 들어옴, move: 자리를 잡고 흐름, windup: 공격 준비(조준 경고), attack: 공격,
 * exit: 베고 빠져나감, leave: 퇴각, down: 쓰러지는 중
 */
type Phase = 'arrive' | 'move' | 'windup' | 'attack' | 'exit' | 'leave' | 'down';
type Attack = 'volley' | 'lunge' | 'barrage' | 'missiles' | 'sweep';

interface Squad {
  members: Unit[];
  cooldown: number;
  axis: THREE.Vector3;
  turn: number;
  range: number;
}

export interface Unit extends Enemy {
  hp: number;
  alive: boolean;
  aiming: boolean;
  readonly spec: EnemySpec;
  readonly quaternion: THREE.Quaternion;
  body: Body | null;
  phase: Phase;
  /** 지금 단계에서 지난 시간 */
  t: number;
  attack: Attack;
  /** 지금 플레이어를 상대한다. false면 전함을 노린다 */
  onPlayer: boolean;
  /** 처음부터 전함을 노리는 기체 */
  siege: boolean;
  /** 플레이어에게 맞아 플레이어를 쫓는 남은 시간 */
  grudge: number;
  squad: Squad;
  slot: number;
  cooldown: number;
  /** 남은 발사 수와 다음 발까지의 시간 */
  rounds: number;
  timer: number;
  muzzle: number;
  /** 겨누는 점과, 전함에서 노리는 곳 */
  aim: THREE.Vector3;
  spot: THREE.Vector3;
  /** 돌진 방향과 속력 */
  dash: THREE.Vector3;
  pace: number;
  struck: boolean;
  swung: boolean;
  raged: boolean;
  /** 대장기가 공격을 번갈아 쓰기 위한 횟수 */
  turns: number;
  stun: number;
  flash: number;
  flinch: number;
  thrust: number;
  blade: number;
  lean: number;
  bank: number;
  /** 쓰러지며 도는 축 */
  spin: THREE.Vector3;
  tips: THREE.Vector3[];
}

/** 적이 살피는 전장 */
export interface Field {
  world: World;
  /** 공격할 수 있는 플레이어의 몸 중심. 없으면 null */
  player: THREE.Vector3 | null;
  playerRadius: number;
  /** 적이 읽은 플레이어의 속도. 방향을 바꾸면 조금 늦게 따라온다 */
  seen: THREE.Vector3;
  dodging: boolean;
  hull: CarrierBattery | undefined;
}

export interface Reports {
  /** 근접 공격이 닿았다. 막아 냈으면 true */
  slash(damage: number, from: THREE.Vector3): boolean;
  hullHit(damage: number, at: THREE.Vector3): void;
  down(unit: Unit): void;
}

const UP = new THREE.Vector3(0, 1, 0);
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const RED = [5.5, 0.8, 0.4] as const;
const EMBER = [2.4, 0.3, 0.1] as const;
const BLADE = [5.5, 0.9, 0.9] as const;
const SIGHT = [2.4, 0.2, 0.16] as const;
const WINDUP: Record<Attack, number> = { volley: 1, lunge: 1, barrage: 1.35, missiles: 1, sweep: 0.85 };
/** 자리를 잡는 거리(m) */
const RANGE: Record<EnemyKind, readonly [number, number]> = { raider: [150, 215], lancer: [300, 380], warden: [90, 140] };
const TRAIL_TIPS = 6;

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export function createUnits(fx: CombatEffects, shots: Shots, hangar: Hangar, report: Reports) {
  const list: Unit[] = [];
  const wish = new THREE.Vector3();
  const to = new THREE.Vector3();
  const side = new THREE.Vector3();
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const goal = new THREE.Vector3();
  const carry = new THREE.Vector3();
  const face = new THREE.Vector3();
  const none = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const quat2 = new THREE.Quaternion();
  const CHARGE = { life: 0.07, size: 1, color: RED, alpha: 1 };
  const FLARE = { life: 0.35, size: 2, endSize: 9, color: [4, 1.1, 0.5] as const };
  const SPARK = { life: 0.5, size: 0.35, endSize: 0.05, color: [5, 2.2, 0.7] as const, drag: 1 };
  const SOOT = { life: 1.3, size: 0.9, endSize: 3.4, color: [0.09, 0.085, 0.085] as const, alpha: 0.55, drag: 1 };
  const FIRE = { life: 0.4, size: 1.6, endSize: 0.5, color: [4, 1.5, 0.35] as const, endColor: [0.8, 0.08, 0.02] as const, drag: 1 };
  /** 마지막 공격이 시작된 뒤 지난 시간. 플레이어와 전함을 따로 센다 */
  let lull = 9;
  let siegeLull = 9;

  /* ---------- 내구도 ---------- */

  function setPhase(u: Unit, phase: Phase, delay = 0): void {
    u.phase = phase;
    u.t = -delay;
    u.aiming = false;
  }

  function damage(u: Unit, amount: number, byPlayer: boolean): void {
    if (!u.alive) return;
    u.hp -= amount;
    // 대공포탄처럼 약한 탄에는 번쩍이지 않는다
    if (amount > 2) u.flash = 0.07;
    if (byPlayer) u.grudge = 12;
    if (u.hp <= 0) return fall(u);
    u.flinch += amount;
    // 연달아 맞으면 움찔한다. 공격 중에는 동작을 끊지 않는다
    if (u.flinch > u.maxHp * 0.22 && u.phase === 'move') {
      u.flinch = 0;
      u.body?.once('Hit');
      // 옆으로 튀어 다음 공격을 피하려 한다
      side.randomDirection().cross(u.velocity).normalize();
      u.velocity.addScaledVector(side, 75 * u.spec.give);
    }
    if (u.kind === 'warden' && !u.raged && u.hp < u.maxHp / 2) rage(u);
  }

  function rage(u: Unit): void {
    u.raged = true;
    u.cooldown = Math.min(u.cooldown, 0.4);
    for (let i = 0; i < 3; i++) fx.main.glow.spawn(u.position, u.velocity.x, u.velocity.y, u.velocity.z, FLARE);
    fx.blast(u.position, 1.1, u.velocity);
    play('enemyDash', { position: u.position, refDistance: 200, rate: 0.65 });
  }

  function fall(u: Unit): void {
    u.hp = 0;
    u.alive = false;
    setPhase(u, 'down');
    u.spin.randomDirection().multiplyScalar(u.kind === 'warden' ? 0.35 : rand(0.8, 2));
    u.timer = 0;
    u.body?.once('Down');
    u.squad.members.splice(u.squad.members.indexOf(u), 1);
    fx.blast(u.position, 0.8, u.velocity);
    play('explosion', { position: u.position, refDistance: 90, volume: 0.6, rate: 1.2 });
    report.down(u);
  }

  function collapse(u: Unit, dt: number): void {
    u.velocity.multiplyScalar(Math.exp(-0.5 * dt));
    u.position.addScaledVector(u.velocity, dt);
    const speed = u.spin.length();
    if (speed > 0.01) u.quaternion.premultiply(quat.setFromAxisAngle(p.copy(u.spin).divideScalar(speed), speed * dt));
    u.timer -= dt;
    if (u.timer <= 0) {
      // 몸 곳곳이 타들어 가며 작게 터진다
      u.timer = rand(0.05, 0.14);
      p.randomDirection().multiplyScalar(u.spec.height * 0.35).add(u.position);
      const { x, y, z } = u.velocity;
      fx.main.smoke.spawn(p, x * 0.7, y * 0.7, z * 0.7, SOOT);
      fx.main.glow.spawn(p, x * 0.9, y * 0.9, z * 0.9, FIRE);
      for (let i = 0; i < 3; i++) fx.main.glow.spawn(p, x + rand(-16, 16), y + rand(-16, 16), z + rand(-16, 16), SPARK);
      if (Math.random() < 0.16) {
        fx.blast(p, 0.6, u.velocity);
        play('impact', { position: p, refDistance: 70 });
      }
    }
    if (u.t < u.spec.collapse) return;
    fx.blast(u.position, u.spec.blast, u.velocity);
    fx.debris.burst(u.position, u.velocity, u.kind === 'warden' ? 26 : 12, u.kind === 'warden' ? 1.3 : 0.8);
    play('explosion', { position: u.position, refDistance: u.kind === 'warden' ? 260 : 140, rate: u.kind === 'warden' ? 0.7 : 1 });
    remove(u);
  }

  function remove(u: Unit): void {
    const i = list.indexOf(u);
    if (i >= 0) list.splice(i, 1);
    const k = u.squad.members.indexOf(u);
    if (k >= 0) u.squad.members.splice(k, 1);
    if (u.body) hangar.give(u.body);
    u.body = null;
  }

  /* ---------- 공격 ---------- */

  function pressure(onPlayer: boolean): number {
    let sum = 0;
    for (const u of list) if (u.onPlayer === onPlayer && (u.phase === 'windup' || u.phase === 'attack')) sum += WEIGHT[u.kind];
    return sum;
  }
  function allowed(u: Unit, weight: number): boolean {
    const { limit, gap } = u.onPlayer ? PRESSURE : SIEGE;
    return (u.onPlayer ? lull : siegeLull) > gap && pressure(u.onPlayer) + weight <= limit;
  }

  function begin(u: Unit, attack: Attack, delay = 0): void {
    u.attack = attack;
    setPhase(u, 'windup', delay);
    u.swung = u.struck = false;
    if (u.onPlayer) lull = 0;
    else siegeLull = 0;
    if (!delay) play('enemyCharge', { position: u.position, refDistance: 120, rate: u.kind === 'warden' ? 0.75 : 1, volume: u.onPlayer ? 1 : 0.5 });
  }

  function muzzleOf(u: Unit, i: number, out: THREE.Vector3): void {
    const nodes = u.body?.muzzles;
    if (nodes?.length) out.setFromMatrixPosition(nodes[i % nodes.length].matrixWorld);
    else out.copy(u.position).addScaledVector(face.set(0, 0, 1).applyQuaternion(u.quaternion), u.spec.height * 0.5);
  }

  /** 탄이 닿을 때쯤 표적이 있을 자리. share가 1이면 지금 속도를 그대로 내다본다 */
  function predict(u: Unit, f: Field, speed: number, share: number, out: THREE.Vector3): void {
    if (!u.onPlayer || !f.player) {
      out.copy(u.spot);
      return;
    }
    out.copy(f.player).addScaledVector(f.seen, (u.position.distanceTo(f.player) / speed) * share);
  }

  function shoot(u: Unit, f: Field, kind: ShotKind, share: number, spread: number): void {
    muzzleOf(u, u.muzzle++, p);
    predict(u, f, SHOTS[kind].speed, share, q);
    dir.subVectors(q, p).normalize();
    side.randomDirection().cross(dir).normalize();
    dir.applyAxisAngle(side, Math.random() * spread);
    shots.fire(kind, p, dir);
    CHARGE.size = kind === 'bolt' ? 1.4 : 2.4;
    CHARGE.alpha = 1;
    fx.main.glow.spawn(p, u.velocity.x, u.velocity.y, u.velocity.z, CHARGE);
  }

  function endAttack(u: Unit): void {
    const calm = u.raged ? 0.55 : 1;
    if (u.attack === 'volley') u.squad.cooldown = rand(3.4, 5.2);
    u.cooldown = calm * (u.kind === 'lancer' ? rand(3.5, 6) : rand(2.6, 4));
    setPhase(u, 'move');
  }

  function windup(u: Unit, f: Field, dt: number): void {
    const melee = u.attack === 'lunge' || u.attack === 'sweep';
    u.aiming = u.onPlayer && u.t >= 0;
    if (u.onPlayer && !f.player) return endAttack(u);
    predict(u, f, melee ? 400 : SHOTS.bolt.speed, 0.8, q);
    u.aim.lerp(q, damp(6, dt));
    const full = WINDUP[u.attack];
    const k = THREE.MathUtils.clamp(u.t / full, 0, 1);
    if (melee) {
      u.blade = Math.min(1, u.blade + dt * 3);
      orbit(u, f, u.attack === 'sweep' ? 40 : 240, 90);
    } else {
      orbit(u, f, u.squad.range, 22);
      if (u.t >= 0) {
        const heavy = u.kind === 'warden';
        muzzleOf(u, 0, p);
        CHARGE.size = (heavy ? 2.2 : 1) * (0.2 + 0.8 * k * k);
        CHARGE.alpha = steady(dt, CHARGE.life);
        fx.main.glow.spawn(p, u.velocity.x, u.velocity.y, u.velocity.z, CHARGE);
        // 가늘게 이어지는 조준선. 쏘는 순간에 가까울수록 또렷하다
        if (u.onPlayer && u.attack !== 'missiles') fx.main.streaks.add(p, u.aim, heavy ? 0.1 + 0.14 * k : 0.07, SIGHT, 0.1 + 0.4 * k * k);
      }
    }
    steer(u, dt, 1);
    if (u.t < full) return;
    setPhase(u, 'attack');
    u.aiming = u.onPlayer;
    u.timer = 0;
    u.rounds = u.attack === 'volley' ? 3 : u.attack === 'barrage' ? (u.raged ? 10 : 6) : u.attack === 'missiles' ? (u.raged ? 9 : 6) : 0;
    if (u.attack === 'lunge' || u.attack === 'sweep') {
      u.dash.subVectors(u.aim, u.position).normalize();
      u.pace = Math.max(u.velocity.dot(u.dash), 60);
      play('enemyDash', { position: u.position, refDistance: 130 });
    }
  }

  function strafe(u: Unit, f: Field, dt: number): void {
    if (u.onPlayer && !f.player) return endAttack(u);
    predict(u, f, SHOTS.bolt.speed, 0.8, q);
    u.aim.lerp(q, damp(6, dt));
    orbit(u, f, u.squad.range, 22);
    steer(u, dt, 1);
    u.timer -= dt;
    if (u.timer > 0) return;
    if (u.rounds-- <= 0) return endAttack(u);
    if (u.attack === 'volley') {
      shoot(u, f, 'bolt', rand(0.6, 1.08), 0.009);
      u.timer = 0.14;
      play('enemyBeam', { position: u.position, refDistance: 90 });
    } else if (u.attack === 'barrage') {
      shoot(u, f, 'heavy', rand(0.5, 1.05), u.raged ? 0.03 : 0.014);
      u.timer = 0.17;
      play('enemyHeavy', { position: u.position, refDistance: 130 });
    } else {
      // 유도탄은 부채꼴로 솟았다가 모여든다
      muzzleOf(u, u.muzzle++, p);
      dir.subVectors(u.aim, p).normalize();
      side.crossVectors(UP, dir).normalize();
      dir.addScaledVector(side, rand(-0.9, 0.9)).addScaledVector(UP, rand(0.1, 0.8)).normalize();
      shots.fire('missile', p, dir);
      u.timer = 0.12;
      play('missile', { position: p, refDistance: 110 });
    }
  }

  /** 돌진해 벤다. 마지막 구간에서는 방향을 거의 바꾸지 못해 옆으로 빠지면 피할 수 있다 */
  function lunge(u: Unit, f: Field, dt: number): void {
    const sweep = u.attack === 'sweep';
    const { damage: power, siege, reach } = MELEE[sweep ? 'warden' : 'lancer'];
    if (u.onPlayer && !f.player) return leap(u);
    const center = u.onPlayer ? f.player! : u.spot;
    const pull = u.onPlayer ? f.seen : none;
    const top = (sweep ? 190 : 270) + pull.length() * 0.45;
    u.pace += (top - u.pace) * damp(3.5, dt);
    const gap = to.subVectors(center, u.position).length();
    const ahead = to.dot(u.dash);
    to.addScaledVector(pull, Math.min(gap / u.pace, 0.9) * 0.45).normalize();
    const angle = u.dash.angleTo(to);
    const rate = (gap > 120 ? 1.7 : 0.22) * dt;
    if (angle > 1e-3) u.dash.lerp(to, Math.min(1, rate / angle)).normalize();
    u.velocity.copy(u.dash).multiplyScalar(u.pace);
    u.thrust = 1.8;
    if (u.onPlayer) u.aiming = ahead > 0;
    if (!u.swung && gap < reach + u.pace * 0.28) {
      u.swung = true;
      u.body?.once('Slash');
      play('enemySlash', { position: u.position, refDistance: 60, rate: sweep ? 0.75 : 1 });
    }
    if (!u.struck && u.onPlayer && gap < reach + f.playerRadius) {
      u.struck = true;
      if (!f.dodging && report.slash(power, u.position)) {
        // 막히면 튕겨 나가 빈틈을 보인다
        to.subVectors(u.position, center).normalize();
        u.velocity.copy(to).multiplyScalar(90 * u.spec.give + 20);
        u.stun = sweep ? 0.9 : 1.5;
        u.body?.once('Hit');
        return leap(u);
      }
    } else if (!u.struck && !u.onPlayer && gap < 26) {
      u.struck = true;
      q.copy(center);
      fx.blast(q, 1.1);
      play('impact', { position: q, refDistance: 80 });
      report.hullHit(siege, q);
      return leap(u);
    }
    if ((ahead < 0 && gap > reach) || u.t > (sweep ? 1.5 : 3.6)) leap(u);
  }

  /** 벤 뒤 그대로 지나쳐 멀어진다 */
  function leap(u: Unit): void {
    endAttack(u);
    setPhase(u, 'exit');
    u.pace = Math.max(u.velocity.length(), u.spec.speed);
  }

  /* ---------- 움직임 ---------- */

  function steer(u: Unit, dt: number, gain: number): void {
    to.subVectors(wish, u.velocity);
    const gap = to.length();
    const limit = u.spec.accel * gain * dt;
    u.thrust += (THREE.MathUtils.clamp(0.25 + gap / 90 + u.velocity.length() / 320, 0.25, 1.5) - u.thrust) * damp(6, dt);
    if (gap > limit) to.multiplyScalar(limit / gap);
    u.velocity.add(to);
  }

  /** 상대하는 대상의 중심과 속도를 goal과 carry에 넣는다 */
  function focus(u: Unit, f: Field): void {
    if (u.onPlayer && f.player) {
      goal.copy(f.player);
      carry.copy(f.seen);
    } else {
      if (f.hull) goal.copy(f.hull.center);
      else goal.copy(u.spot);
      carry.set(0, 0, 0);
    }
  }

  /** 대상 둘레를 range 거리로 돌며 옆으로 흐르는 속도를 wish에 넣는다 */
  function orbit(u: Unit, f: Field, range: number, speed: number): void {
    focus(u, f);
    // 전함은 길어서 더 멀리서 돈다
    if (!u.onPlayer && f.hull) range += 90;
    const gap = to.subVectors(goal, u.position).length();
    to.divideScalar(Math.max(gap, 1));
    side.crossVectors(u.squad.axis, to);
    if (side.lengthSq() < 0.01) side.crossVectors(AXIS_X, to);
    side.normalize();
    const top = u.spec.speed * (u.raged ? 1.45 : 1);
    const close = THREE.MathUtils.clamp((gap - range) * 0.8, -top * 0.8, top * 1.2);
    wish.copy(side).multiplyScalar(speed * (gap > range * 2 ? 0.3 : 1)).addScaledVector(to, close).addScaledVector(carry, 0.85);
    wish.clampLength(0, top * 1.5);
  }

  function roam(u: Unit, f: Field, dt: number): void {
    const { squad } = u;
    const leader = squad.members[0];
    if (u === leader) {
      squad.turn -= dt;
      squad.cooldown -= dt;
      if (squad.turn <= 0) {
        // 도는 방향을 가끔 바꾼다
        squad.turn = rand(3, 7);
        squad.axis.set(rand(-0.7, 0.7), Math.random() < 0.5 ? -1 : 1, rand(-0.7, 0.7)).normalize();
        squad.range = rand(...RANGE[u.kind]);
      }
    }
    focus(u, f);
    const gap = u.position.distanceTo(goal);
    const reachable = u.onPlayer ? !!f.player : !!f.hull;

    if (u.kind === 'raider' && u !== leader && leader.phase !== 'down' && leader.onPlayer === u.onPlayer) {
      // 뒤따르는 기체는 편대장 옆의 자리를 지킨다
      to.subVectors(goal, leader.position).normalize();
      side.crossVectors(UP, to).normalize();
      wish.copy(leader.position).addScaledVector(side, (u.slot % 2 ? 1 : -1) * 30).addScaledVector(to, -16).addScaledVector(UP, (u.slot % 2 ? 1 : -1) * 9);
      wish.sub(u.position).multiplyScalar(1.3).add(leader.velocity).clampLength(0, u.spec.speed * 1.5);
    } else {
      orbit(u, f, squad.range, u.kind === 'raider' ? 58 : u.kind === 'lancer' ? 120 : 24);
    }
    steer(u, dt, 1);
    if (!reachable || u.cooldown > 0) return;

    if (u.kind === 'raider') {
      if (u !== leader || squad.cooldown > 0 || gap > 460) return;
      let ready = 0;
      for (const m of squad.members) if (m.phase === 'move' && m.stun <= 0) ready++;
      if (!allowed(u, ready)) return;
      squad.cooldown = 4;
      let k = 0;
      for (const m of squad.members) {
        if (m.phase !== 'move' || m.stun > 0) continue;
        pickSpot(m, f);
        begin(m, 'volley', k++ * 0.2);
      }
    } else if (allowed(u, WEIGHT[u.kind])) {
      pickSpot(u, f);
      if (u.kind === 'lancer') {
        if (gap < 560) begin(u, 'lunge');
      } else if (gap < 560) {
        const close = u.onPlayer && gap < 75;
        begin(u, close ? 'sweep' : u.turns++ % 2 ? 'missiles' : 'barrage');
      }
    }
  }

  /** 전함에서 노릴 곳을 새로 고른다 */
  function pickSpot(u: Unit, f: Field): void {
    if (f.hull) u.spot.set(rand(-16, 16), rand(-10, 14), rand(-110, 110)).applyMatrix4(f.hull.matrix);
    u.aim.copy(u.onPlayer && f.player ? f.player : u.spot);
  }

  function arrive(u: Unit, f: Field, dt: number): void {
    focus(u, f);
    const range = u.squad.range + (u.onPlayer ? 0 : 90);
    const gap = to.subVectors(goal, u.position).length();
    wish.copy(to).divideScalar(Math.max(gap, 1)).multiplyScalar(THREE.MathUtils.clamp((gap - range) * 0.9, u.spec.speed * 0.6, 430));
    steer(u, dt, 3.2);
    u.thrust = 1.9;
    if (gap > range + 110 && u.t < 9) return;
    setPhase(u, 'move');
    u.cooldown = rand(0.6, 2.4);
    u.squad.cooldown = rand(0.8, 2);
  }

  function leave(u: Unit, f: Field, dt: number): void {
    wish.copy(u.dash).multiplyScalar(540);
    steer(u, dt, 2);
    u.thrust = 1.9;
    if (u.t < 5.5 && !(u.t > 2 && f.player && u.position.distanceTo(f.player) > 1600)) return;
    fx.main.glow.spawn(u.position, 0, 0, 0, FLARE);
    remove(u);
  }

  /** 서로, 그리고 전함·행성·소행성과 부딪히지 않게 비켜 간다 */
  function avoid(u: Unit, f: Field, dt: number): void {
    for (const o of list) {
      if (o === u) continue;
      const min = u.radius + o.radius + 12;
      to.subVectors(u.position, o.position);
      const d2 = to.lengthSq();
      if (d2 > min * min || d2 < 1e-4) continue;
      const d = Math.sqrt(d2);
      u.velocity.addScaledVector(to, ((1 - d / min) * 160 * dt) / d);
    }
    const diving = u.phase === 'attack' && !u.onPlayer;
    if (!diving) {
      // 잠시 뒤에 있을 자리를 미리 살펴 표면 밖으로 꺾는다
      p.copy(u.position).addScaledVector(u.velocity, 0.8);
      q.copy(p);
      if (f.world.resolveCollision(q, 16)) {
        to.subVectors(q, p).normalize();
        u.velocity.addScaledVector(to, 260 * dt);
      }
      // 플레이어의 몸을 뚫고 지나가지 않는다
      if (f.player && u.phase !== 'attack') {
        to.subVectors(u.position, f.player);
        const d = to.length();
        if (d < 30 && d > 0.1) u.velocity.addScaledVector(to, (130 * dt) / d);
      }
    }
    u.position.addScaledVector(u.velocity, dt);
    const normal = f.world.resolveCollision(u.position, u.radius * 0.8);
    if (normal) {
      const into = u.velocity.dot(normal);
      if (into < 0) u.velocity.addScaledVector(normal, -into * 1.3);
      if (u.phase === 'attack' && (u.attack === 'lunge' || u.attack === 'sweep')) {
        if (diving && !u.struck) {
          u.struck = true;
          q.copy(u.position).addScaledVector(normal, -u.radius);
          fx.blast(q, 1.1);
          play('impact', { position: q, refDistance: 80 });
          report.hullHit(MELEE[u.attack === 'sweep' ? 'warden' : 'lancer'].siege, q);
        }
        leap(u);
        u.velocity.addScaledVector(normal, 90);
      }
    }
  }

  /** 몸의 방향과 기울기, 동작, 불꽃을 맞춘다 */
  function present(u: Unit, f: Field, dt: number): void {
    const { body } = u;
    const speed = u.velocity.length();
    if (u.phase !== 'down') {
      const guns = (u.phase === 'windup' || u.phase === 'attack') && u.attack !== 'lunge' && u.attack !== 'sweep';
      const racing = u.phase === 'arrive' || u.phase === 'leave' || u.phase === 'exit' || (u.phase === 'attack' && !guns);
      focus(u, f);
      if (guns || (u.phase === 'windup' && !racing)) face.subVectors(u.aim, u.position);
      else if (racing || u.position.distanceTo(goal) > u.squad.range * 1.7) face.copy(u.velocity);
      else face.subVectors(goal, u.position);
      if (u.stun <= 0 && face.lengthSq() > 1) {
        matrix.lookAt(face, none, UP);
        u.quaternion.slerp(quat.setFromRotationMatrix(matrix), damp(u.spec.turn * (racing ? 1.4 : 1), dt));
      }
      to.copy(u.velocity).applyQuaternion(quat.copy(u.quaternion).invert());
      const fly = !guns && u.stun <= 0 && to.z > 75;
      u.lean += (THREE.MathUtils.clamp(to.z / 200, -0.3, 1) * (fly ? 0.75 : 0.3) - u.lean) * damp(5, dt);
      u.bank += (THREE.MathUtils.clamp(-to.x / 170, -0.6, 0.6) - u.bank) * damp(4, dt);
      body?.play(guns ? 'Aim' : fly ? 'Fly' : 'Hover');
    }
    // 빠르게 움직이면 빛 꼬리를 끈다
    if (speed > 150 && u.phase !== 'down') {
      const k = Math.min(1, (speed - 150) / 220);
      const long = u.phase === 'arrive' || u.phase === 'leave' ? 0.6 : 0.22;
      p.copy(u.position).addScaledVector(u.velocity, -long);
      fx.main.streaks.add(p, u.position, u.spec.height * 0.11, EMBER, 0.5 * k);
    }
    u.flash -= dt;
    if (!body) return;
    body.root.position.copy(u.position);
    body.root.quaternion.copy(u.quaternion)
      .multiply(quat2.setFromAxisAngle(AXIS_Z, u.bank))
      .multiply(quat2.setFromAxisAngle(AXIS_X, u.lean));
    body.setLook(u.flash > 0 ? 'hot' : u.phase === 'down' ? 'dark' : u.phase === 'windup' || u.phase === 'attack' || u.raged ? 'bright' : 'normal');
    body.update(dt);
    if (u.phase !== 'down') fx.plumes.add(body, u.thrust * (u.raged ? 1.25 : 1), u.spec.height / 8);
    drawBlade(u, dt);
  }

  function drawBlade(u: Unit, dt: number): void {
    const holding = (u.phase === 'windup' || u.phase === 'attack') && (u.attack === 'lunge' || u.attack === 'sweep');
    if (!holding) u.blade = Math.max(0, u.blade - dt * 2);
    const { bladeRoot, bladeTip } = u.body!;
    if (u.blade <= 0 || !bladeRoot || !bladeTip || u.phase === 'down') {
      u.tips.length = 0;
      return;
    }
    p.setFromMatrixPosition(bladeRoot.matrixWorld);
    q.setFromMatrixPosition(bladeTip.matrixWorld).lerp(p, 1 - u.blade);
    fx.main.streaks.add(p, q, 0.34, BLADE);
    fx.main.streaks.add(p, q, 1, EMBER, 0.7);
    // 칼끝이 지나간 자리
    const tip = u.tips.length < TRAIL_TIPS ? new THREE.Vector3() : u.tips.pop()!;
    u.tips.unshift(tip.copy(q));
    if (!u.swung) return;
    for (let i = 1; i < u.tips.length; i++) fx.main.streaks.add(u.tips[i], u.tips[i - 1], 0.8, RED, 0.6 * (1 - i / TRAIL_TIPS));
  }

  /* ---------- 바깥에서 부르는 것 ---------- */

  function create(kind: EnemyKind, squad: Squad, siege: boolean, at: THREE.Vector3, toward: THREE.Vector3): Unit {
    const spec = ENEMIES[kind];
    const u: Unit = {
      kind, spec, name: spec.name, hp: spec.hp, maxHp: spec.hp, radius: spec.radius, alive: true, aiming: false,
      position: at.clone(), velocity: toward.clone().multiplyScalar(420), quaternion: new THREE.Quaternion(),
      body: hangar.take(kind), phase: 'arrive', t: 0, attack: 'volley', onPlayer: false, siege, grudge: 0,
      squad, slot: squad.members.length, cooldown: 0, rounds: 0, timer: 0, muzzle: 0,
      aim: new THREE.Vector3(), spot: new THREE.Vector3(), dash: new THREE.Vector3(), pace: 0, struck: false, swung: false, raged: false, turns: 0,
      stun: 0, flash: 0, flinch: 0, thrust: 1.8, blade: 0, lean: 0, bank: 0, spin: new THREE.Vector3(), tips: [],
      hit: (amount) => damage(u, amount, true),
      stagger(direction, power) {
        if (!u.alive) return;
        u.velocity.multiplyScalar(0.3).addScaledVector(direction, (40 + power * 90) * u.spec.give);
        u.stun = Math.max(u.stun, (0.5 + power) * (0.4 + 0.6 * u.spec.give));
        u.grudge = 12;
        // 준비하던 공격은 끊긴다
        if (u.phase === 'windup' || u.phase === 'attack') endAttack(u);
        u.body?.once('Hit');
      },
    };
    matrix.lookAt(toward, none, UP);
    u.quaternion.setFromRotationMatrix(matrix);
    squad.members.push(u);
    list.push(u);
    return u;
  }

  function spawn(wave: readonly EnemyKind[], around: THREE.Vector3, from: THREE.Vector3, distance: number, world: World | null): void {
    const back = from.clone().normalize();
    const toward = back.clone().negate();
    const right = new THREE.Vector3().crossVectors(UP, back);
    if (right.lengthSq() < 0.01) right.set(1, 0, 0);
    right.normalize();
    const up = new THREE.Vector3().crossVectors(back, right);
    const at = new THREE.Vector3();
    // 습격기는 셋 이하로 묶고, 세 대에 한 대꼴로 전함을 노리게 한다
    const raiders = wave.filter((k) => k === 'raider').length;
    const besiegers = Math.floor(raiders / 3);
    let raider = 0;
    let lancer = 0;
    let squad: Squad | null = null;
    const newSquad = (kind: EnemyKind): Squad => ({
      members: [], cooldown: 0, turn: rand(3, 6), range: rand(...RANGE[kind]),
      axis: new THREE.Vector3(rand(-0.6, 0.6), Math.random() < 0.5 ? -1 : 1, rand(-0.6, 0.6)).normalize(),
    });
    wave.forEach((kind, i) => {
      let siege = false;
      let group: Squad;
      if (kind === 'raider') {
        siege = raider >= raiders - besiegers;
        if (!squad || squad.members.length >= 3 || squad.members[0].siege !== siege) squad = newSquad(kind);
        group = squad;
        raider++;
      } else {
        group = newSquad(kind);
        // 둘째 돌격기마다 전함을 노린다
        if (kind === 'lancer') siege = lancer++ % 2 === 1;
      }
      const rank = Math.ceil(i / 2);
      at.copy(around).addScaledVector(back, distance + rank * 22)
        .addScaledVector(right, (i % 2 ? 1 : -1) * rank * 34).addScaledVector(up, rand(-14, 14));
      world?.resolveCollision(at, 20);
      const u = create(kind, group, siege, at, toward);
      u.spot.copy(around);
      fx.main.glow.spawn(at, 0, 0, 0, FLARE);
    });
  }

  return {
    list, spawn, damage,
    /** 모두 방향을 돌려 멀어진다 */
    retreat(f: Field | null): void {
      for (const u of list) {
        if (!u.alive) continue;
        const center = f?.player ?? f?.hull?.center;
        u.dash.randomDirection().multiplyScalar(0.35);
        if (center) u.dash.add(to.subVectors(u.position, center).normalize());
        if (f?.hull) u.dash.addScaledVector(to.subVectors(u.position, f.hull.center).normalize(), 0.7);
        u.dash.normalize();
        u.stun = 0;
        setPhase(u, 'leave', Math.random() * 0.5);
      }
    },
    clear(): void {
      for (let i = list.length - 1; i >= 0; i--) remove(list[i]);
    },
    update(dt: number, f: Field): void {
      lull += dt;
      siegeLull += dt;
      for (let i = list.length - 1; i >= 0; i--) {
        const u = list[i];
        u.body ??= hangar.take(u.kind);
        u.t += dt;
        u.cooldown -= dt;
        u.grudge -= dt;
        u.flinch = Math.max(0, u.flinch - u.maxHp * 0.1 * dt);
        if (u.phase === 'down') {
          collapse(u, dt);
          if (u.body) present(u, f, dt);
          continue;
        }
        if (u.phase !== 'windup' && u.phase !== 'attack' && u.phase !== 'leave') {
          u.onPlayer = !!f.player && (!f.hull || ((!u.siege || u.grudge > 0) && u.position.distanceTo(f.player) < CHASE + (u.onPlayer ? 150 : 0)));
        }
        if (u.stun > 0) {
          u.stun -= dt;
          u.thrust *= 1 - damp(6, dt);
          u.velocity.multiplyScalar(Math.exp(-1.2 * dt));
        } else if (u.phase === 'arrive') arrive(u, f, dt);
        else if (u.phase === 'move') roam(u, f, dt);
        else if (u.phase === 'windup') windup(u, f, dt);
        else if (u.phase === 'attack') (u.attack === 'lunge' || u.attack === 'sweep' ? lunge : strafe)(u, f, dt);
        else if (u.phase === 'leave') leave(u, f, dt);
        else {
          wish.copy(u.velocity).normalize().addScaledVector(UP, 0.25).normalize().multiplyScalar(u.pace);
          steer(u, dt, 1.2);
          u.thrust = 1.5;
          if (u.t > 1.3) setPhase(u, 'move');
        }
        if (!list.includes(u)) continue;
        avoid(u, f, dt);
        present(u, f, dt);
      }
    },
  };
}
export type Units = ReturnType<typeof createUnits>;
