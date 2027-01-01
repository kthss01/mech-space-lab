/** 적의 탄과 유도탄, 전함의 대공포탄. 플레이어의 무기는 src/weapons/ballistics.ts가 맡는다 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { play } from '../audio';
import type { CarrierBattery } from '../carrier/exterior';
import type { World } from '../core/types';
import { steady, type CombatEffects } from './effects';
import { SHOTS, type ShotKind, type ShotSpec } from './specs';

const MAX_SHOTS = 190;
const MAX_MISSILES = 32;
const FORWARD = new THREE.Vector3(0, 0, 1);

interface Shot {
  active: boolean;
  kind: ShotKind;
  spec: ShotSpec;
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  /** 쏜 곳 */
  from: THREE.Vector3;
  speed: number;
  age: number;
  life: number;
  smoke: number;
  homing: boolean;
  /** 튕겨 나갔거나 적이 물러나 더는 해치지 않는다 */
  spent: boolean;
}

/** 탄이 살펴보는 대상들 */
export interface ShotField {
  world: World;
  /** 맞힐 수 있는 플레이어의 몸 중심. 없으면 지나간다 */
  player: THREE.Vector3 | null;
  /** 지난 프레임의 몸 중심 */
  playerBefore: THREE.Vector3;
  playerRadius: number;
  dodging: boolean;
  /** 이 안에서 부딪히면 전함에 맞은 것으로 본다 */
  hull: CarrierBattery | undefined;
  /** 플레이어에게 맞았다. 막아서 튕겨 냈으면 true */
  onPlayer(damage: number, at: THREE.Vector3, from: THREE.Vector3): boolean;
  onHull(damage: number, at: THREE.Vector3): void;
  /** 대공포탄이 지나간 구간에 맞은 적이 있으면 true */
  onFlak(from: THREE.Vector3, dir: THREE.Vector3, length: number, damage: number): boolean;
}

function missileGeometry(): THREE.BufferGeometry {
  const parts = [
    new THREE.CylinderGeometry(0.22, 0.22, 1.5, 8).rotateX(Math.PI / 2),
    new THREE.ConeGeometry(0.22, 0.6, 8).rotateX(Math.PI / 2).translate(0, 0, 1.05),
    new THREE.BoxGeometry(1, 0.05, 0.4).translate(0, 0, -0.6),
    new THREE.BoxGeometry(0.05, 1, 0.4).translate(0, 0, -0.6),
  ].map((g) => g.toNonIndexed());
  return mergeGeometries(parts);
}

export function createShots(fx: CombatEffects) {
  const shots: Shot[] = Array.from({ length: MAX_SHOTS }, () => ({
    active: false, kind: 'bolt', spec: SHOTS.bolt, pos: new THREE.Vector3(), dir: new THREE.Vector3(), from: new THREE.Vector3(),
    speed: 0, age: 0, life: 0, smoke: 0, homing: false, spent: false,
  }));
  const missiles = new THREE.InstancedMesh(missileGeometry(), new THREE.MeshStandardMaterial({ color: 0x5a3a38, metalness: 0.4, roughness: 0.5, emissive: 0x3a0804 }), MAX_MISSILES);
  missiles.frustumCulled = false;
  missiles.count = 0;
  missiles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const tail = new THREE.Vector3();
  const want = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const unit = new THREE.Vector3(1, 1, 1);
  const matrix = new THREE.Matrix4();
  const FLAME = { life: 0.06, size: 0.9, color: [5, 1.7, 0.5] as const, alpha: 1 };
  const SMOKE = { life: 0.9, size: 0.7, endSize: 2, color: [0.2, 0.13, 0.13] as const, alpha: 0.4, drag: 1 };
  const POP = { life: 0.12, size: 1.4, endSize: 3.4, color: [3.4, 2.5, 1.2] as const };
  const PUFF = { life: 1.1, size: 1.2, endSize: 4.2, color: [0.11, 0.11, 0.12] as const, alpha: 0.45 };
  let cursor = 0;

  /** 플레이어와의 상대 이동 구간이 몸에 닿는지 본다. 서로 빨라도 건너뛰지 않는다 */
  function touches(s: Shot, dist: number, f: ShotField): boolean {
    if (!f.player) return false;
    a.subVectors(s.pos, f.playerBefore);
    b.copy(s.pos).addScaledVector(s.dir, dist).sub(f.player).sub(a);
    const t = THREE.MathUtils.clamp(-a.dot(b) / Math.max(b.lengthSq(), 1e-6), 0, 1);
    return a.addScaledVector(b, t).length() < f.playerRadius + s.spec.size;
  }

  function home(s: Shot, dt: number, f: ShotField): void {
    const goal = f.player ?? f.hull?.center;
    if (!goal || s.age < 0.35) return;
    want.subVectors(goal, s.pos);
    const gap = want.length();
    want.divideScalar(gap);
    // 지나쳤거나 상대가 회피 기동을 하면 놓친다
    if ((gap < 70 && want.dot(s.dir) < 0) || (f.player && f.dodging && gap < 160)) {
      s.homing = false;
      return;
    }
    const angle = s.dir.angleTo(want);
    if (angle < 1e-3) return;
    turn.setFromUnitVectors(s.dir, want);
    want.copy(s.dir).applyQuaternion(turn);
    s.dir.lerp(want, Math.min(1, (s.spec.turn * dt) / angle)).normalize();
  }

  function burst(s: Shot, normal: THREE.Vector3): void {
    if (s.kind === 'missile') {
      fx.blast(s.pos, 0.9);
      play('explosion', { position: s.pos, refDistance: 90, volume: 0.7 });
    } else if (s.kind !== 'flak') {
      fx.main.impact(s.pos, normal, s.spec.color, s.kind === 'heavy' ? 2 : 1.2, null);
    }
  }

  return {
    missiles,
    fire(kind: ShotKind, from: THREE.Vector3, dir: THREE.Vector3, life = SHOTS[kind].life): void {
      let s: Shot | undefined;
      for (let i = 0; i < MAX_SHOTS && !s; i++) {
        cursor = (cursor + 1) % MAX_SHOTS;
        if (!shots[cursor].active) s = shots[cursor];
      }
      if (!s) return;
      const spec = SHOTS[kind];
      s.active = true;
      s.kind = kind;
      s.spec = spec;
      s.pos.copy(from);
      s.from.copy(from);
      s.dir.copy(dir);
      s.speed = kind === 'missile' ? spec.speed * 0.4 : spec.speed;
      s.age = s.smoke = 0;
      s.life = life;
      s.homing = kind === 'missile';
      s.spent = false;
    },
    update(dt: number, f: ShotField): void {
      let flying = 0;
      FLAME.alpha = steady(dt, FLAME.life);
      for (const s of shots) {
        if (!s.active) continue;
        const { spec } = s;
        s.age += dt;
        const flak = s.kind === 'flak';
        if (s.age > s.life) {
          s.active = false;
          if (s.kind === 'missile') burst(s, s.dir);
          else if (flak) {
            // 대공 탄막: 표적 둘레에서 터진다
            fx.flak.glow.spawn(s.pos, 0, 0, 0, POP);
            fx.flak.smoke.spawn(s.pos, 0, 0, 0, PUFF);
          }
          continue;
        }
        if (s.kind === 'missile') {
          s.speed = Math.min(spec.speed, s.speed + 150 * dt);
          if (s.homing) home(s, dt, f);
        }
        const dist = s.speed * dt;
        if (flak) {
          if (f.onFlak(s.pos, s.dir, dist, spec.damage)) {
            s.active = false;
            fx.flak.glow.spawn(s.pos, 0, 0, 0, POP);
            continue;
          }
        } else {
          if (!s.spent && !f.dodging && touches(s, dist, f)) {
            s.pos.addScaledVector(s.dir, dist * 0.5);
            want.subVectors(s.pos, f.player!).normalize();
            if (f.onPlayer(spec.damage, s.pos, s.from) && s.kind !== 'missile') {
              // 칼에 막힌 빔은 다른 쪽으로 튕겨 나간다
              s.dir.randomDirection().addScaledVector(want, 1.4).normalize();
              s.spent = true;
              s.life = s.age + 0.5;
              continue;
            }
            s.active = false;
            burst(s, want);
            continue;
          }
          a.copy(s.pos).addScaledVector(s.dir, dist);
          const normal = s.age > 0.1 ? f.world.resolveCollision(a, 0.2) : null;
          if (normal) {
            s.pos.copy(a);
            s.active = false;
            burst(s, normal);
            if (!s.spent && f.hull && f.hull.center.distanceTo(a) < 200) f.onHull(spec.siege, a);
            continue;
          }
        }
        s.pos.addScaledVector(s.dir, dist);
        if (s.kind === 'missile') {
          if (flying < MAX_MISSILES) missiles.setMatrixAt(flying++, matrix.compose(s.pos, turn.setFromUnitVectors(FORWARD, s.dir), unit));
          tail.copy(s.pos).addScaledVector(s.dir, -1);
          fx.main.glow.spawn(tail, 0, 0, 0, FLAME);
          for (s.smoke += dist; s.smoke >= 3; s.smoke -= 3) {
            a.copy(tail).addScaledVector(s.dir, -s.smoke);
            fx.main.smoke.spawn(a, Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5, SMOKE);
          }
          continue;
        }
        const layer = flak ? fx.flak.streaks : fx.main.streaks;
        tail.copy(s.pos).addScaledVector(s.dir, -Math.min(spec.length, s.age * s.speed));
        layer.add(tail, s.pos, spec.width, spec.color);
        if (flak) continue;
        tail.copy(s.pos).addScaledVector(s.dir, -Math.min(spec.length * 3, s.age * s.speed));
        layer.add(tail, s.pos, spec.width * 2.4, spec.trail, 0.5);
      }
      missiles.count = flying;
      if (flying) missiles.instanceMatrix.needsUpdate = true;
    },
    /** 적이 물러난다. 날아가던 빔은 해치지 않고 유도탄은 터진다 */
    disarm(): void {
      for (const s of shots) {
        if (s.kind === 'flak') continue;
        s.spent = true;
        s.homing = false;
        if (s.kind === 'missile') s.life = Math.min(s.life, s.age + Math.random() * 0.5);
      }
    },
    reset(): void {
      for (const s of shots) s.active = false;
      missiles.count = 0;
    },
  };
}
export type Shots = ReturnType<typeof createShots>;
