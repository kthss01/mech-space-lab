/** 전함의 포를 부린다: 표적을 고르고, 포탑을 돌리고, 대공 탄막과 주포를 쏜다 */
import * as THREE from 'three';
import { play } from '../audio';
import type { CarrierBattery, CarrierGun } from '../carrier/exterior';
import { raySphere } from '../weapons/ballistics';
import { steady, type CombatEffects } from './effects';
import type { Shots } from './shots';
import { MAIN_GUN_DAMAGE, SHOTS } from './specs';
import type { Unit } from './units';

const AA_RANGE = 430;
const MAIN_RANGE = 1300;
/** 빗나간 주포 빔이 뻗는 길이 */
const BEAM_LENGTH = 4000;
/** 함께 쏘는 대공포의 수 */
const AA_LIMIT = 12;
const BEAM_TIME = 0.5;
const MAX_BEAMS = 12;
const BEAM = [1.5, 3, 4.6] as const;
const HALO = [0.16, 0.6, 1.5] as const;

interface Crew {
  target: Unit | null;
  think: number;
  cooldown: number;
  burst: number;
  timer: number;
  barrel: number;
  /** 주포의 조준 오차 */
  error: THREE.Vector3;
}

export function createBattery(fx: CombatEffects, shots: Shots, strike: (unit: Unit, damage: number, at: THREE.Vector3) => void) {
  const crews = new WeakMap<CarrierGun, Crew>();
  const beams = Array.from({ length: MAX_BEAMS }, () => ({ age: 9, from: new THREE.Vector3(), to: new THREE.Vector3() }));
  const lead = new THREE.Vector3();
  const from = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const CHARGE = { life: 0.06, size: 1, color: [0.8, 1.9, 3.2] as const, alpha: 1 };
  const MUZZLE = { life: 0.16, size: 4, endSize: 8, color: [1.6, 2.8, 4] as const };
  const HIT = { life: 0.3, size: 3, endSize: 8, color: [1.8, 2.8, 4] as const };
  let beamCursor = 0;

  function crewOf(gun: CarrierGun): Crew {
    let c = crews.get(gun);
    if (!c) {
      c = { target: null, think: Math.random() * 0.5, cooldown: gun.main ? 1.5 + Math.random() * 6 : Math.random() * 2, burst: 0, timer: 0, barrel: 0, error: new THREE.Vector3() };
      crews.set(gun, c);
    }
    return c;
  }

  function choose(gun: CarrierGun, units: readonly Unit[]): Unit | null {
    let best: Unit | null = null;
    let score = gun.main ? MAIN_RANGE : AA_RANGE;
    for (const u of units) {
      if (!u.alive) continue;
      // 주포는 표적이 몰리지 않게 조금씩 다르게 고른다
      const d = u.position.distanceTo(gun.position) * (gun.main ? 0.6 + Math.random() * 0.8 : 1);
      if (d < score && gun.reaches(u.position)) {
        score = d;
        best = u;
      }
    }
    return best;
  }

  function fireMain(gun: CarrierGun, units: readonly Unit[]): void {
    for (let i = 0; i < gun.barrels; i++) {
      gun.muzzle(i, from, dir);
      let length = BEAM_LENGTH;
      let victim: Unit | null = null;
      for (const u of units) {
        if (!u.alive) continue;
        const d = raySphere(from, dir, u.position, u.radius + 1, length);
        if (d < length) {
          length = d;
          victim = u;
        }
      }
      const beam = beams[(beamCursor = (beamCursor + 1) % MAX_BEAMS)];
      beam.age = 0;
      beam.from.copy(from);
      beam.to.copy(from).addScaledVector(dir, length);
      fx.flak.glow.spawn(from, 0, 0, 0, MUZZLE);
      if (!victim) continue;
      fx.flak.glow.spawn(beam.to, 0, 0, 0, HIT);
      fx.flak.impact(beam.to, dir, BEAM, 2, null);
      strike(victim, MAIN_GUN_DAMAGE / gun.barrels, beam.to);
    }
    play('carrierGun', { position: gun.position, refDistance: 260 });
  }

  function runMain(gun: CarrierGun, c: Crew, dt: number, units: readonly Unit[]): void {
    if (!c.target) return gun.aim(null);
    gun.aim(lead.copy(c.target.position).add(c.error));
    if (c.cooldown > 0 || !gun.ready) {
      // 쏘기 직전 포구에 빛이 모인다
      if (c.cooldown < 0.8 && gun.ready) {
        CHARGE.alpha = steady(dt, CHARGE.life);
        CHARGE.size = 1.8 * (1 - c.cooldown / 0.8);
        for (let i = 0; i < gun.barrels; i++) {
          gun.muzzle(i, from, dir);
          fx.flak.glow.spawn(from, 0, 0, 0, CHARGE);
        }
      }
      return;
    }
    fireMain(gun, units);
    c.cooldown = 6 + Math.random() * 4;
    c.think = 0;
  }

  return {
    update(dt: number, battery: CarrierBattery | undefined, units: readonly Unit[], active: boolean): void {
      let firing = 0;
      if (battery) {
        for (const gun of battery.guns) {
          const c = crewOf(gun);
          c.cooldown -= dt;
          c.think -= dt;
          if (c.target && !c.target.alive) c.target = null;
          if (c.think <= 0) {
            c.think = gun.main ? 3 : 0.4 + Math.random() * 0.4;
            c.target = active ? choose(gun, units) : null;
            // 빠르게 움직이는 적은 잘 맞히지 못한다
            if (c.target) c.error.randomDirection().multiplyScalar(4 + Math.random() * (6 + c.target.velocity.length() * 0.09));
          }
          if (gun.main) {
            runMain(gun, c, dt, units);
            continue;
          }
          if (!c.target) {
            gun.aim(null);
            c.burst = 0;
            continue;
          }
          const range = c.target.position.distanceTo(gun.position);
          gun.aim(lead.copy(c.target.position).addScaledVector(c.target.velocity, range / SHOTS.flak.speed));
          if (c.burst > 0) firing++;
          else if (c.cooldown <= 0 && gun.ready && firing < AA_LIMIT) {
            c.burst = 7 + Math.floor(Math.random() * 5);
            c.timer = 0;
            firing++;
            play('flak', { position: gun.position, refDistance: 110, volume: 0.8 });
          } else continue;
          c.timer -= dt;
          if (c.timer > 0) continue;
          c.timer = 0.075;
          gun.muzzle(c.barrel++ % gun.barrels, from, dir);
          // 포신의 방향 대신 표적으로 곧장 보내 가까운 오차를 없앤다
          dir.subVectors(lead, from).normalize();
          axis.randomDirection().cross(dir).normalize();
          dir.applyAxisAngle(axis, Math.random() * 0.03);
          shots.fire('flak', from, dir, (range / SHOTS.flak.speed) * (0.85 + Math.random() * 0.4));
          if (--c.burst <= 0) c.cooldown = 0.6 + Math.random() * 1.4;
        }
      }
      for (const b of beams) {
        if (b.age >= BEAM_TIME) continue;
        const k = 1 - b.age / BEAM_TIME;
        fx.flak.streaks.add(b.from, b.to, 1.1 * k, BEAM, k);
        fx.flak.streaks.add(b.from, b.to, 3.2 * Math.sqrt(k), HALO, 0.6 * k);
        b.age += dt;
      }
    },
    reset(): void {
      for (const b of beams) b.age = 9;
    },
  };
}
