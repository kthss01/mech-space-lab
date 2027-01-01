/** 전투의 공통 계약. 적과 내구도는 src/combat/, 작전의 흐름과 화면 표시는 src/mission/이 맡는다 */
import type * as THREE from 'three';
import type { Damageable, Vehicle, World } from '../core/types';

/** raider: 거리를 두고 쏘는 기체, lancer: 파고들어 베는 기체, warden: 대장기 */
export type EnemyKind = 'raider' | 'lancer' | 'warden';

export interface Enemy extends Damageable {
  readonly kind: EnemyKind;
  readonly name: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly velocity: THREE.Vector3;
  /** 지금 플레이어를 겨누고 있다. 화면에 조준 경고를 띄운다 */
  readonly aiming: boolean;
  /** 근접 공격에 맞아 밀려나고 잠깐 무력해진다. power 0..1 */
  stagger(direction: THREE.Vector3, power: number): void;
}

/** 실드가 먼저 깎이고, 한동안 맞지 않으면 다시 찬다. armor가 0이면 격파된다 */
export interface Health {
  readonly armor: number;
  readonly maxArmor: number;
  readonly shield: number;
  readonly maxShield: number;
}

export type CombatEvent =
  | { type: 'enemyDown'; enemy: Enemy }
  /** from은 공격이 날아온 위치. blocked면 막아 냈다 */
  | { type: 'playerHit'; damage: number; from: THREE.Vector3; blocked: boolean }
  | { type: 'playerDown' }
  | { type: 'carrierHit'; damage: number }
  | { type: 'carrierDown' };

/** 플레이어가 받을 피해에 곱할 값. 칼로 막으면 0에 가깝고, 막지 않으면 1이다 */
export type Guard = (from: THREE.Vector3, melee: boolean) => number;

export interface CombatFrame {
  world: World;
  /** 플레이어가 조종 중인 메카. 연출·이동 중이거나 걷는 중이면 null */
  player: Vehicle | null;
  /** 화면 가운데에 있는 곳. 이동 연출 중에 적의 셰이더와 텍스처를 여기에 작게 그려 미리 준비한다 */
  focus?: THREE.Vector3;
}

export interface Combat {
  /** 적과 탄, 효과가 들어 있는 묶음. 월드가 바뀌면 그 장면으로 옮겨 붙는다 */
  readonly object: THREE.Object3D;
  /** 살아 있거나 막 쓰러진 적. 배열 자체는 바뀌지 않고 내용만 바뀐다 */
  readonly enemies: readonly Enemy[];
  readonly player: Health;
  readonly carrier: Health;
  guard: Guard | null;
  /** 적 모델을 내려받는다. 작전이 시작되면 부르고, 우주로 나가기 전에 끝나 있어야 한다 */
  preload(): Promise<void>;
  /** 내구도를 모두 채우고 남은 적과 탄을 치운다 */
  reset(): void;
  /** 편대를 around에서 from 방향으로 distance만큼 떨어진 곳에 나타나게 한다 */
  spawn(wave: readonly EnemyKind[], around: THREE.Vector3, from: THREE.Vector3, distance: number): void;
  /** 남은 적을 물러나게 하고 공격을 멈춘다 */
  retreat(): void;
  onEvent(listener: (event: CombatEvent) => void): void;
  /** 월드와 메카를 갱신한 뒤, 무기보다 먼저 매 프레임 부른다 */
  update(dt: number, frame: CombatFrame): void;
}
