export type GunId = 'rifle' | 'cannon' | 'missile';
export type WeaponId = GunId | 'saber';

export interface WeaponSpec {
  id: GunId;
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

export const GUNS: readonly WeaponSpec[] = [
  { id: 'rifle', name: '빔 라이플', interval: 0.42, speed: 1400, range: 1600, damage: 40, heat: { perShot: 0.17, cooling: 0.3 }, spread: 0, shake: 0.32 },
  { id: 'cannon', name: '기관포', interval: 0.085, speed: 700, range: 900, damage: 8, mag: { size: 150, reload: 2.6 }, spread: 0.008, shake: 0.14 },
  { id: 'missile', name: '유도 미사일', interval: 0.3, speed: 260, range: 1800, damage: 70, mag: { size: 12, reload: 4.5 }, spread: 0, shake: 0.22 },
];

/** R로 도는 순서. 총 다음에 빔 검이 온다 */
export const WEAPONS: readonly { id: WeaponId; name: string }[] = [...GUNS, { id: 'saber', name: '빔 검' }];
export const SABER_SLOT = GUNS.length;

/** 미사일 폭발의 주변 피해 */
export const SPLASH = { radius: 14, damage: 35 };

/** 빔 검. 길이는 키 8m인 기체 기준이며 기체 키에 비례한다 */
export const SABER = {
  length: 6,
  /** 화면 중앙의 적에게 이 거리(m) 안이면 달려든다. 지상에서는 step까지만 내디딘다 */
  dash: 100,
  step: 22,
  /** 3연격의 피해, 밀어내는 세기, 멈칫하는 시간(초), 화면 흔들림 */
  hits: [
    { damage: 60, stagger: 0.45, stop: 0.055, shake: 0.42 },
    { damage: 60, stagger: 0.5, stop: 0.055, shake: 0.42 },
    { damage: 110, stagger: 1, stop: 0.08, shake: 0.75 },
  ],
  guard: {
    /** 막기 시작하고 이 시간 안에 받으면 튕겨 낸다 */
    parry: 0.25,
    /** 연타로 계속 튕겨 내지 못하게, 막기를 푼 뒤 이만큼 쉬어야 다시 튕겨 낼 수 있다 */
    parryRest: 0.4,
    /** 막았을 때 남는 피해 비율 */
    shot: 0.1, melee: 0.15,
    /** 막기 힘(0..1): 들고 있는 동안 초당, 한 번 막을 때마다 줄고, 풀면 초당 찬다 */
    hold: 0.1, costShot: 0.13, costMelee: 0.28, refill: 0.28,
    /** 바닥나면 이만큼 차야 다시 막는다 */
    recover: 0.5,
  },
} as const;
