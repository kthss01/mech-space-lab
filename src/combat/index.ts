/** 임시 전투. 작전 흐름을 먼저 만들기 위한 자리 표시이며, 전투 세션이 createCombat의 속을 바꾼다 */
import * as THREE from 'three';
import type { World } from '../core/types';
import type { Combat, CombatEvent, Enemy, EnemyKind } from './types';

export type { Combat, CombatEvent, CombatFrame, Enemy, EnemyKind, Guard, Health } from './types';

const NAMES: Record<EnemyKind, string> = { raider: '레이더', lancer: '랜서', warden: '워든' };
const HP: Record<EnemyKind, number> = { raider: 120, lancer: 160, warden: 700 };

interface Dummy extends Enemy {
  hp: number;
  alive: boolean;
  aiming: boolean;
  mesh: THREE.Mesh;
  cooldown: number;
}

export function createCombat(): Combat {
  const object = new THREE.Group();
  object.name = 'Combat';
  const geometry = new THREE.ConeGeometry(2.4, 8, 5).rotateX(Math.PI / 2);
  const material = new THREE.MeshStandardMaterial({ color: 0x5a2630, emissive: 0x551008 });
  const enemies: Dummy[] = [];
  const player = { armor: 100, maxArmor: 100, shield: 60, maxShield: 60 };
  const carrier = { armor: 1000, maxArmor: 1000, shield: 0, maxShield: 0 };
  const listeners: ((e: CombatEvent) => void)[] = [];
  const emit = (e: CombatEvent) => listeners.forEach((fn) => fn(e));
  const want = new THREE.Vector3();
  let world: World | null = null;
  let quiet = 0;

  function clear(): void {
    for (const e of enemies) e.mesh.removeFromParent();
    enemies.length = 0;
  }

  const combat: Combat = {
    object, enemies, player, carrier, guard: null,
    preload: () => Promise.resolve(),
    reset() {
      clear();
      player.armor = player.maxArmor;
      player.shield = player.maxShield;
      carrier.armor = carrier.maxArmor;
    },
    spawn(wave, around, from, distance) {
      wave.forEach((kind, i) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.scale.setScalar(kind === 'warden' ? 1.6 : 1);
        mesh.position.copy(around).addScaledVector(from, distance).add(new THREE.Vector3((i - wave.length / 2) * 30, (i % 2) * 20, 0));
        object.add(mesh);
        const enemy: Dummy = {
          kind, name: NAMES[kind], hp: HP[kind], maxHp: HP[kind], radius: kind === 'warden' ? 6 : 4, alive: true, aiming: false,
          position: mesh.position, velocity: new THREE.Vector3(), mesh, cooldown: 2 + Math.random() * 3,
          hit(damage) {
            if (!enemy.alive) return;
            enemy.hp -= damage;
            if (enemy.hp > 0) return;
            enemy.alive = enemy.aiming = false;
            mesh.visible = false;
            emit({ type: 'enemyDown', enemy });
          },
          stagger(direction, power) { enemy.velocity.addScaledVector(direction, power * 60); },
        };
        enemies.push(enemy);
      });
    },
    retreat: clear,
    onEvent(listener) { listeners.push(listener); },
    update(dt, { world: next, player: mech }) {
      if (next !== world) {
        world = next;
        next.scene.add(object);
        clear();
      }
      quiet += dt;
      if (quiet > 5) player.shield = Math.min(player.maxShield, player.shield + 15 * dt);
      for (const e of enemies) {
        if (!e.alive || !mech) continue;
        want.subVectors(mech.position, e.position);
        const gap = want.length();
        want.normalize().multiplyScalar(gap > 180 ? 130 : 0);
        e.velocity.lerp(want, Math.min(1, dt));
        e.position.addScaledVector(e.velocity, dt);
        e.mesh.lookAt(mech.position);
        e.cooldown -= dt;
        e.aiming = e.cooldown < 1 && gap < 400;
        if (e.cooldown > 0) continue;
        e.cooldown = 3 + Math.random() * 2;
        if (gap > 400 || player.armor <= 0) continue;
        const scale = combat.guard?.(e.position, false) ?? 1;
        const damage = 12 * scale;
        const soaked = Math.min(player.shield, damage);
        player.shield -= soaked;
        player.armor = Math.max(0, player.armor - (damage - soaked));
        quiet = 0;
        emit({ type: 'playerHit', damage, from: e.position, blocked: scale < 0.5 });
        if (player.armor <= 0) emit({ type: 'playerDown' });
        carrier.armor = Math.max(0, carrier.armor - 8);
        emit({ type: 'carrierHit', damage: 8 });
        if (carrier.armor <= 0) emit({ type: 'carrierDown' });
      }
    },
  };
  return combat;
}
