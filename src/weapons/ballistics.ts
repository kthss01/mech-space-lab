import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { play } from '../audio';
import type { Damageable, World } from '../core/types';
import type { Effects } from './effects';
import { SPLASH, type WeaponSpec } from './specs';

const MAX_SHOTS = 96;
const MAX_MISSILES = 24;
/** 지형·충돌체 검사 간격(m) */
const PROBE_STEP = 3;
const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);
const tmp = new THREE.Vector3();

/** point가 지형이나 충돌체 안이면 표면 법선을 out에 넣는다 */
export function probe(world: World, point: THREE.Vector3, out: THREE.Vector3): boolean {
  const ground = world.groundHeight(point.x, point.z);
  if (ground !== null && point.y <= ground) {
    out.copy(UP);
    return true;
  }
  const normal = world.resolveCollision(tmp.copy(point), 0.2);
  if (normal) out.copy(normal);
  return !!normal;
}

const toCenter = new THREE.Vector3();
/** 선분(또는 반직선) from + dir*t가 구에 처음 닿는 거리. 없으면 Infinity */
export function raySphere(from: THREE.Vector3, dir: THREE.Vector3, center: THREE.Vector3, radius: number, length: number): number {
  toCenter.subVectors(center, from);
  const along = toCenter.dot(dir);
  const off = toCenter.lengthSq() - along * along;
  if (off > radius * radius) return Infinity;
  const half = Math.sqrt(radius * radius - off);
  if (along + half < 0) return Infinity;
  const t = Math.max(0, along - half);
  return t <= length ? t : Infinity;
}

interface Shot {
  active: boolean;
  spec: WeaponSpec;
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  speed: number;
  maxSpeed: number;
  traveled: number;
  age: number;
  smoke: number;
  /** 유도 대상 */
  lock: Damageable | null;
  /** 잠금이 없을 때 향하는 지점. 지나치면 직진한다 */
  goal: THREE.Vector3;
  homing: boolean;
}

export interface ShotInit {
  spec: WeaponSpec;
  from: THREE.Vector3;
  /** 발사 방향(단위) */
  dir: THREE.Vector3;
  /** 발사 방향 속도 */
  speed: number;
  goal: THREE.Vector3;
  lock: Damageable | null;
}

function missileGeometry(): THREE.BufferGeometry {
  const parts = [
    new THREE.CylinderGeometry(0.13, 0.13, 0.9, 8).rotateX(Math.PI / 2),
    new THREE.ConeGeometry(0.13, 0.35, 8).rotateX(Math.PI / 2).translate(0, 0, 0.62),
    new THREE.BoxGeometry(0.55, 0.03, 0.22).translate(0, 0, -0.36),
    new THREE.BoxGeometry(0.03, 0.55, 0.22).translate(0, 0, -0.36),
  ];
  const merged = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  for (const g of parts) g.dispose();
  return merged;
}

export function createBallistics(effects: Effects, onHit: (target: Damageable, point: THREE.Vector3) => void, onBlast: (at: THREE.Vector3) => void) {
  const shots: Shot[] = Array.from({ length: MAX_SHOTS }, () => ({
    active: false, spec: null as unknown as WeaponSpec, pos: new THREE.Vector3(), dir: new THREE.Vector3(),
    speed: 0, maxSpeed: 0, traveled: 0, age: 0, smoke: 0, lock: null, goal: new THREE.Vector3(), homing: false,
  }));
  const missiles = new THREE.InstancedMesh(missileGeometry(), new THREE.MeshStandardMaterial({ color: 0xc8ccd0, metalness: 0.3, roughness: 0.45, emissive: 0x331a08 }), MAX_MISSILES);
  missiles.frustumCulled = false;
  missiles.count = 0;
  missiles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const dummy = new THREE.Object3D();
  const step = new THREE.Vector3();
  const point = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const hitNormal = new THREE.Vector3();
  const want = new THREE.Vector3();
  const tail = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  let cursor = 0;

  function home(s: Shot, dt: number): void {
    if (s.lock && !s.lock.alive) {
      s.lock = null;
      s.homing = false;
    }
    if (s.age < 0.12 || !s.homing) return;
    want.subVectors(s.lock ? s.lock.position : s.goal, s.pos);
    // 잠금 없이 목표점을 지나치면 되돌아오지 않는다
    if (!s.lock && want.dot(s.dir) < 0) {
      s.homing = false;
      return;
    }
    want.normalize();
    const angle = s.dir.angleTo(want);
    if (angle < 1e-4) return;
    // 시간이 지날수록 급하게 꺾어 표적 주위를 맴돌지 않게 한다
    const limit = (2.5 + Math.min(s.age, 2) * 3) * dt;
    turn.setFromUnitVectors(s.dir, want);
    step.copy(s.dir).applyQuaternion(turn);
    s.dir.lerp(step, Math.min(1, limit / angle)).normalize();
  }

  /** 이번 프레임의 이동 구간에서 처음 닿는 것을 찾아 처리한다. 닿았으면 true */
  function collide(s: Shot, dist: number, world: World, targets: readonly Damageable[]): boolean {
    let nearest = Infinity;
    let victim: Damageable | null = null;
    for (const t of targets) {
      if (!t.alive) continue;
      const pad = s.spec.id === 'missile' ? 0.8 : 0;
      const d = raySphere(s.pos, s.dir, t.position, t.radius + pad, dist);
      if (d < nearest) {
        nearest = d;
        victim = t;
      }
    }
    const limit = Math.min(dist, nearest);
    const steps = Math.max(1, Math.ceil(limit / PROBE_STEP));
    let solid = false;
    for (let i = 1; i <= steps; i++) {
      point.copy(s.pos).addScaledVector(s.dir, (limit * i) / steps);
      if (!probe(world, point, normal)) continue;
      // 이분 탐색으로 표면에 붙인다
      let lo = (limit * (i - 1)) / steps;
      let hi = (limit * i) / steps;
      for (let k = 0; k < 5; k++) {
        const mid = (lo + hi) / 2;
        if (probe(world, step.copy(s.pos).addScaledVector(s.dir, mid), hitNormal)) hi = mid;
        else lo = mid;
      }
      point.copy(s.pos).addScaledVector(s.dir, lo);
      solid = true;
      victim = null;
      break;
    }
    if (!solid) {
      if (!victim) return false;
      point.copy(s.pos).addScaledVector(s.dir, nearest);
      normal.subVectors(point, victim.position).normalize();
    }
    detonate(s, point, victim, solid, world, targets);
    return true;
  }

  function detonate(s: Shot, at: THREE.Vector3, victim: Damageable | null, solid: boolean, world: World, targets: readonly Damageable[]): void {
    const ground = solid && world.kind === 'surface' ? (world.id === 'desert' ? SAND : ROCK) : null;
    if (s.spec.id === 'missile') {
      effects.explosion(at, 0.85);
      play('explosion', { position: at, refDistance: 80 });
      if (ground) effects.impact(at, normal, FIRE, 2.2, ground);
      onBlast(at);
      for (const t of targets) {
        if (t === victim || !t.alive || t.position.distanceTo(at) > SPLASH.radius + t.radius) continue;
        t.hit(SPLASH.damage, at);
        onHit(t, at);
      }
    } else if (s.spec.id === 'rifle') {
      effects.impact(at, normal, BEAM, 1.5, ground);
      play('impact', { position: at });
    } else {
      effects.impact(at, normal, FIRE, 0.8, ground);
      play('impact', { position: at });
    }
    if (victim) {
      victim.hit(s.spec.damage, at);
      onHit(victim, at);
    }
  }

  return {
    missiles,
    fire(init: ShotInit): void {
      let s: Shot | undefined;
      for (let i = 0; i < MAX_SHOTS && !s; i++) {
        cursor = (cursor + 1) % MAX_SHOTS;
        if (!shots[cursor].active) s = shots[cursor];
      }
      if (!s) return;
      s.active = true;
      s.spec = init.spec;
      s.pos.copy(init.from);
      s.dir.copy(init.dir);
      s.speed = init.speed;
      s.maxSpeed = init.spec.id === 'missile' ? Math.max(init.spec.speed, init.speed + 200) : init.speed;
      s.traveled = s.age = s.smoke = 0;
      s.goal.copy(init.goal);
      s.lock = init.lock;
      s.homing = init.spec.id === 'missile';
    },
    update(dt: number, world: World, targets: readonly Damageable[]): void {
      let flying = 0;
      for (const s of shots) {
        if (!s.active) continue;
        const missile = s.spec.id === 'missile';
        s.age += dt;
        if (missile) {
          s.speed = Math.min(s.maxSpeed, s.speed + 230 * dt);
          home(s, dt);
        }
        const dist = s.speed * dt;
        if (collide(s, dist, world, targets)) {
          s.active = false;
          continue;
        }
        s.pos.addScaledVector(s.dir, dist);
        s.traveled += dist;
        if (s.traveled > s.spec.range || s.age > 9) {
          s.active = false;
          if (missile) effects.explosion(s.pos, 0.6);
          continue;
        }

        if (s.spec.id === 'rifle') {
          tail.copy(s.pos).addScaledVector(s.dir, -Math.min(22, s.traveled));
          effects.streaks.add(tail, s.pos, 0.34, BEAM_CORE);
          tail.copy(s.pos).addScaledVector(s.dir, -Math.min(110, s.traveled));
          effects.streaks.add(tail, s.pos, 0.6, BEAM_TRAIL, 0.35);
        } else if (s.spec.id === 'cannon') {
          tail.copy(s.pos).addScaledVector(s.dir, -Math.min(9, s.traveled));
          effects.streaks.add(tail, s.pos, 0.13, TRACER);
        } else if (flying < MAX_MISSILES) {
          dummy.position.copy(s.pos);
          dummy.quaternion.setFromUnitVectors(FORWARD, s.dir);
          dummy.updateMatrix();
          missiles.setMatrixAt(flying++, dummy.matrix);
          tail.copy(s.pos).addScaledVector(s.dir, -0.6);
          effects.glow.spawn(tail, 0, 0, 0, { life: 0.06, size: 0.6, color: [5, 2.4, 0.6] });
          // 속도와 상관없이 일정한 간격으로 연기를 남긴다
          for (s.smoke += dist; s.smoke >= 2.2; s.smoke -= 2.2) {
            point.copy(tail).addScaledVector(s.dir, -s.smoke);
            effects.smoke.spawn(point, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5,
              { life: 1.1 + Math.random() * 0.5, size: 0.45, endSize: 1.7, color: [0.42, 0.42, 0.45], alpha: 0.42, drag: 1 });
          }
        }
      }
      missiles.count = flying;
      missiles.instanceMatrix.needsUpdate = true;
    },
    reset(): void {
      for (const s of shots) s.active = false;
      missiles.count = 0;
    },
  };
}

const BEAM = [1.4, 3.6, 5.5] as const;
const BEAM_CORE = [0.7, 3.2, 5] as const;
const BEAM_TRAIL = [0.15, 0.9, 2.2] as const;
const TRACER = [5, 2.2, 0.5] as const;
const FIRE = [5, 2.6, 0.8] as const;
const ROCK = [0.14, 0.15, 0.17] as const;
const SAND = [0.42, 0.22, 0.1] as const;
