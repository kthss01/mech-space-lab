/** 전투의 수치. 난이도는 여기서 조절한다 */
import type { EnemyKind } from './types';

export interface EnemySpec {
  name: string;
  file: string;
  hp: number;
  height: number;
  /** 맞는 판정의 반지름(m). 맞히기 쉽도록 몸보다 조금 크다 */
  radius: number;
  /** 평소 최고 속도(m/s)와 가속(m/s²) */
  speed: number;
  accel: number;
  /** 몸을 돌리는 빠르기(1/s) */
  turn: number;
  /** 몸이 밀리고 굳는 정도. 무거울수록 작다 */
  give: number;
  /** 쓰러진 뒤 터지기까지(초)와 폭발 크기 */
  collapse: number;
  blast: number;
}

export const ENEMIES: Record<EnemyKind, EnemySpec> = {
  raider: { name: '곰치 RT-2', file: 'raider.glb', hp: 120, height: 8, radius: 5.2, speed: 165, accel: 120, turn: 4.5, give: 1, collapse: 1.3, blast: 1.5 },
  lancer: { name: '새치 RT-4', file: 'lancer.glb', hp: 160, height: 8.5, radius: 5.4, speed: 190, accel: 170, turn: 5, give: 0.9, collapse: 1.4, blast: 1.6 },
  warden: { name: '투구게 RT-9', file: 'warden.glb', hp: 900, height: 12, radius: 7.5, speed: 105, accel: 60, turn: 2.6, give: 0.4, collapse: 3.2, blast: 3.2 },
};

/** 기체별 [장갑, 실드] */
export const TOUGHNESS: Record<string, readonly [number, number]> = {
  astra: [100, 60],
  capella: [75, 55],
  dolmen: [170, 80],
  volans: [70, 50],
};
export const CARRIER_ARMOR = 1000;

/** 실드가 다시 차기 시작하는 시간(초)과 초당 회복 비율 */
export const SHIELD_DELAY = 5;
export const SHIELD_RATE = 0.28;

export type ShotKind = 'bolt' | 'heavy' | 'missile' | 'flak';
type Rgb = readonly [number, number, number];
export interface ShotSpec {
  speed: number;
  /** 날아가는 시간(초) */
  life: number;
  damage: number;
  /** 전함이 맞을 때의 피해 */
  siege: number;
  /** 탄의 굵기(m) */
  size: number;
  length: number;
  width: number;
  color: Rgb;
  trail: Rgb;
  /** 유도탄이 꺾는 빠르기(rad/s) */
  turn: number;
}
export const SHOTS: Record<ShotKind, ShotSpec> = {
  bolt: { speed: 350, life: 2.6, damage: 7, siege: 4, size: 0.5, length: 15, width: 0.42, color: [6, 0.9, 0.5], trail: [2.2, 0.12, 0.1], turn: 0 },
  heavy: { speed: 270, life: 3.4, damage: 13, siege: 9, size: 1, length: 20, width: 0.95, color: [6.5, 1.3, 0.6], trail: [2.6, 0.16, 0.12], turn: 0 },
  missile: { speed: 215, life: 7, damage: 11, siege: 9, size: 2.2, length: 0, width: 0, color: [5, 1.6, 0.6], trail: [0.3, 0.16, 0.14], turn: 0.8 },
  flak: { speed: 680, life: 0.8, damage: 0.22, siege: 0, size: 0, length: 20, width: 0.3, color: [3.8, 3.1, 1.5], trail: [0, 0, 0], turn: 0 },
};

/** 플레이어를 한꺼번에 공격하는 적의 무게 합과, 공격이 시작되는 최소 간격(초) */
export const PRESSURE = { limit: 4, gap: 0.8 };
/** 전함을 한꺼번에 공격하는 쪽의 한도. 플레이어가 자리를 비워도 금세 무너지지 않게 한다 */
export const SIEGE = { limit: 3, gap: 1.6 };
export const WEIGHT: Record<EnemyKind, number> = { raider: 1, lancer: 2, warden: 2 };
/** 이보다 멀어진 플레이어는 쫓지 않고 전함으로 향한다(m) */
export const CHASE = 1100;

export const MELEE = {
  lancer: { damage: 24, siege: 14, reach: 9 },
  warden: { damage: 32, siege: 22, reach: 17 },
};
/** 전함 주포 한 번의 피해 */
export const MAIN_GUN_DAMAGE = 24;
