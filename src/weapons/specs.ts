export type WeaponId = 'rifle' | 'cannon' | 'missile';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  /** 발사 간격(초) */
  interval: number;
  /** 탄속(m/s). 미사일은 최고 속도 */
  speed: number;
  /** 사거리(m) */
  range: number;
  damage: number;
  /** 과열식: 한 발당 열(1이면 과열), 초당 냉각 */
  heat?: { perShot: number; cooling: number };
  /** 탄창식: 장탄수와 재장전 시간(초) */
  mag?: { size: number; reload: number };
  /** 탄착 흩어짐(라디안) */
  spread: number;
  /** 발사 시 화면 흔들림(0..1) */
  shake: number;
}

export const WEAPONS: readonly WeaponSpec[] = [
  { id: 'rifle', name: '빔 라이플', interval: 0.42, speed: 1400, range: 1600, damage: 40, heat: { perShot: 0.17, cooling: 0.3 }, spread: 0, shake: 0.32 },
  { id: 'cannon', name: '기관포', interval: 0.085, speed: 700, range: 900, damage: 8, mag: { size: 150, reload: 2.6 }, spread: 0.008, shake: 0.14 },
  { id: 'missile', name: '유도 미사일', interval: 0.3, speed: 260, range: 1800, damage: 70, mag: { size: 12, reload: 4.5 }, spread: 0, shake: 0.22 },
];

/** 미사일 폭발의 주변 피해 */
export const SPLASH = { radius: 14, damage: 35 };
