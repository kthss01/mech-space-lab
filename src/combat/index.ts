/** 출격 작전의 전투: 적 편대, 탄, 전함의 포, 양쪽의 내구도와 피격 표현을 묶는다 */
import * as THREE from 'three';
import { play } from '../audio';
import type { CarrierBattery } from '../carrier/exterior';
import type { World } from '../core/types';
import { createBattery } from './battery';
import { createCombatEffects } from './effects';
import { createHangar } from './models';
import { createShots, type ShotField } from './shots';
import { CARRIER_ARMOR, SHIELD_DELAY, SHIELD_RATE, TOUGHNESS } from './specs';
import type { Combat, CombatEvent } from './types';
import { createUnits, type Field } from './units';

export type { Combat, CombatEvent, CombatFrame, Enemy, EnemyKind, Guard, Health } from './types';

const MAX_WOUNDS = 9;
/** 월드에 들어간 뒤 효과와 기체를 작게 그려 두는 프레임 수 */
const WARM_FRAMES = 4;

export function createCombat(): Combat {
  const object = new THREE.Group();
  object.name = 'Combat';
  const active = new THREE.Group();
  const fx = createCombatEffects();
  const hangar = createHangar(active);
  const shots = createShots(fx);
  object.add(active, hangar.idle, fx.group, shots.missiles);

  const [armor, shield] = TOUGHNESS.astra;
  const player = { armor, maxArmor: armor, shield, maxShield: shield };
  const carrier = { armor: CARRIER_ARMOR, maxArmor: CARRIER_ARMOR, shield: 0, maxShield: 0 };
  const listeners: ((e: CombatEvent) => void)[] = [];
  /** 듣는 쪽이 reset이나 spawn을 불러도 안전하도록 모았다가 update 끝에 알린다 */
  const events: CombatEvent[] = [];
  const emit = (e: CombatEvent) => void events.push(e);

  let world: World | null = null;
  let warm = 0;
  let riding = '';
  /** 마지막으로 피해를 입은 뒤 지난 시간 */
  let quiet = 99;
  let sinking = 0;
  const center = new THREE.Vector3();
  const before = new THREE.Vector3();
  const seen = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const at = new THREE.Vector3();
  const metal = [5, 2.6, 1] as const;
  let present = false;

  /* ---------- 내구도 ---------- */

  function hurtPlayer(damage: number, point: THREE.Vector3, from: THREE.Vector3, melee: boolean): boolean {
    if (player.armor <= 0) return false;
    const scale = combat.guard?.(from, melee) ?? 1;
    const blocked = scale < 0.5;
    const dealt = damage * scale;
    dir.subVectors(point, center).normalize();
    if (dealt > 0) {
      const soaked = Math.min(player.shield, dealt);
      player.shield -= soaked;
      player.armor = Math.max(0, player.armor - (dealt - soaked));
      quiet = 0;
      if (soaked > 0 && !blocked) {
        fx.shield.hit(dir);
        play('shieldHit', { position: point });
        if (player.shield <= 0) {
          fx.shield.shatter();
          play('shieldBreak');
        }
      } else if (!blocked) {
        at.copy(center).addScaledVector(dir, field.playerRadius * 0.7);
        fx.main.impact(at, dir, metal, melee ? 2.4 : 1.5, null);
        play('armorHit', { position: at });
      }
    }
    emit({ type: 'playerHit', damage: dealt, from: from.clone(), blocked });
    if (player.armor <= 0) {
      field.player = null;
      fx.blast(center, 1.8, seen);
      play('explosion', { position: center });
      emit({ type: 'playerDown' });
    }
    return blocked;
  }

  /** 전함이 맞은 자리(선체 로컬). 장갑이 줄수록 불타는 곳이 늘어난다 */
  const wounds = Array.from({ length: MAX_WOUNDS }, () => new THREE.Vector3());
  let wounded = 0;
  let smoulder = 0;
  const SMOKE = { life: 3.2, size: 2.2, endSize: 9, color: [0.03, 0.027, 0.027] as const, endColor: [0.07, 0.066, 0.066] as const, alpha: 0.55 };
  const FIRE = { life: 0.7, size: 3, endSize: 0.8, color: [3.6, 1.4, 0.35] as const, endColor: [0.7, 0.08, 0.02] as const };

  function hurtCarrier(damage: number, point: THREE.Vector3): void {
    if (!battery || carrier.armor <= 0) return;
    carrier.armor = Math.max(0, carrier.armor - damage);
    wounds[wounded++ % MAX_WOUNDS].copy(point).applyMatrix4(inverse.copy(battery.matrix).invert());
    emit({ type: 'carrierHit', damage });
    if (carrier.armor > 0) return;
    sinking = 7;
    emit({ type: 'carrierDown' });
  }
  const inverse = new THREE.Matrix4();

  function burn(dt: number): void {
    if (!battery) return;
    const lost = 1 - carrier.armor / carrier.maxArmor;
    const fires = Math.min(wounded, Math.floor(lost * (MAX_WOUNDS + 3)));
    smoulder -= dt;
    if (fires > 0 && smoulder <= 0) {
      smoulder = 0.07;
      at.copy(wounds[Math.floor(Math.random() * Math.min(fires, MAX_WOUNDS))]).applyMatrix4(battery.matrix);
      dir.subVectors(at, battery.center).normalize().multiplyScalar(7);
      fx.main.smoke.spawn(at, dir.x, dir.y, dir.z, SMOKE);
      fx.main.glow.spawn(at, dir.x, dir.y, dir.z, FIRE);
    }
    if (sinking <= 0) return;
    sinking -= dt;
    if (Math.random() > dt * 5) return;
    // 격침: 선체 곳곳이 이어서 터진다
    at.set((Math.random() - 0.5) * 50, (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 260).applyMatrix4(battery.matrix);
    fx.blast(at, 2.5 + Math.random() * 3.5);
    play('explosion', { position: at, refDistance: 300 });
  }

  /* ---------- 전장 ---------- */

  let battery: CarrierBattery | undefined;
  const units = createUnits(fx, shots, hangar, {
    slash: (damage, from) => hurtPlayer(damage, from, from, true),
    hullHit: hurtCarrier,
    down: (enemy) => emit({ type: 'enemyDown', enemy }),
  });
  const guns = createBattery(fx, shots, (unit, damage) => units.damage(unit, damage, false));
  const field: Field & ShotField = {
    world: null as unknown as World,
    player: null, playerBefore: before, playerRadius: 3.3, seen, dodging: false, hull: undefined,
    onPlayer: (damage, point, from) => hurtPlayer(damage, point, from, false),
    onHull: hurtCarrier,
    onFlak(from, direction, length, damage) {
      for (const u of units.list) {
        if (!u.alive) continue;
        at.subVectors(u.position, from);
        const along = THREE.MathUtils.clamp(at.dot(direction), 0, length);
        if (at.addScaledVector(direction, -along).lengthSq() > u.radius * u.radius) continue;
        units.damage(u, damage, false);
        return true;
      }
      return false;
    },
  };

  function clear(): void {
    units.clear();
    shots.reset();
    guns.reset();
    fx.reset();
    sinking = wounded = 0;
  }

  const combat: Combat = {
    object, enemies: units.list, player, carrier, guard: null,
    preload: () => hangar.load().then(() => { warm = WARM_FRAMES; }),
    reset() {
      clear();
      player.armor = player.maxArmor;
      player.shield = player.maxShield;
      carrier.armor = carrier.maxArmor;
      quiet = 99;
    },
    spawn(wave, around, from, distance) {
      // 미리 받아 두지 않았으면 받는 동안 불꽃만 보이다가 몸이 나타난다
      if (!hangar.ready) void combat.preload();
      units.spawn(wave, around, from, distance, world);
    },
    retreat() {
      units.retreat(world ? field : null);
      shots.disarm();
    },
    onEvent(listener) { listeners.push(listener); },
    update(dt, { world: next, player: mech, focus }) {
      if (next !== world) {
        world = field.world = next;
        next.scene.add(object);
        clear();
        present = false;
        warm = WARM_FRAMES;
      }
      battery = field.hull = next.scene.userData.battery as CarrierBattery | undefined;

      if (mech) {
        if (mech.spec.id !== riding) {
          // 갈아타면 튼튼함이 바뀐다. 남은 비율은 그대로 이어진다
          riding = mech.spec.id;
          const [a, s] = TOUGHNESS[riding] ?? TOUGHNESS.astra;
          player.armor *= a / player.maxArmor;
          player.shield *= s / player.maxShield;
          player.maxArmor = a;
          player.maxShield = s;
        }
        before.copy(center);
        center.copy(mech.position).y += mech.spec.height / 2;
        if (!present || before.distanceToSquared(center) > 1e4) {
          before.copy(center);
          seen.copy(mech.velocity);
        }
        seen.lerp(mech.velocity, 1 - Math.exp(-3 * dt));
        field.playerRadius = mech.spec.height * 0.42;
      }
      present = !!mech;
      const standing = mech && player.armor > 0;
      field.player = standing ? center : null;
      field.dodging = mech?.state.dodging === true;

      quiet += dt;
      if (quiet > SHIELD_DELAY && player.armor > 0 && player.shield < player.maxShield) {
        if (quiet - dt <= SHIELD_DELAY && mech) {
          fx.shield.restore();
          play('shieldUp');
        }
        player.shield = Math.min(player.maxShield, player.shield + player.maxShield * SHIELD_RATE * dt);
      }

      fx.main.streaks.begin();
      fx.flak.streaks.begin();
      fx.plumes.begin(dt);
      // 쓰지 않던 셰이더와 텍스처를 교전 전에 한 번 그려 둔다
      const spot = mech ? center : focus;
      if (warm > 0 && spot) hangar.expose(--warm > 0 ? spot : null);
      if (battery && carrier.armor <= 0) battery.guns.forEach((g) => g.aim(null));
      units.update(dt, field);
      guns.update(dt, battery && carrier.armor > 0 ? battery : undefined, units.list, units.list.length > 0);
      shots.update(dt, field);
      burn(dt);
      fx.plumes.end();
      fx.debris.update(dt);
      fx.shield.update(dt, mech ? center : null, mech ? mech.spec.height * 0.82 : 1);
      fx.main.update(dt, next.gravity);
      fx.flak.update(dt, next.gravity);
      fx.main.streaks.end();
      fx.flak.streaks.end();
      for (const e of events.splice(0)) for (const listener of listeners) listener(e);
    },
  };
  return combat;
}
