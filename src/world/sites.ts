/** 지표의 명소 배치. 지형 높이, 바위 배치, 구조물, 목적지 마커가 함께 쓴다 */
import { noise2, smoothstep } from './noise';
import type { SurfaceId } from '../core/types';

export type SiteType = 'cave' | 'crater' | 'mine' | 'geyser' | 'canyon' | 'wreck' | 'temple' | 'outpost' | 'storm';

export interface Site {
  type: SiteType;
  name: string;
  description: string;
  x: number;
  z: number;
  /** 바위·잔돌을 놓지 않는 반지름 */
  clear: number;
  /** 지형을 평평하게 다지는 반지름. 0이면 다지지 않는다 */
  flat: number;
  color: number;
}

export const SITES: Record<SurfaceId, Site[]> = {
  rocky: [
    { type: 'cave', name: '청광 동굴', description: '발광 광맥이 안쪽까지 이어지는 동굴 입구', x: -300, z: 70, clear: 55, flat: 48, color: 0x45e0ff },
    { type: 'crater', name: '유리 크레이터', description: '운석이 박혀 유리처럼 녹아내린 분지', x: 290, z: 340, clear: 40, flat: 0, color: 0xc48cff },
    { type: 'mine', name: 'K-7 채굴 기지', description: '버려진 시추탑과 저장고', x: 260, z: -230, clear: 70, flat: 68, color: 0xffb040 },
    { type: 'geyser', name: '증기 간헐천', description: '주기적으로 증기를 뿜는 분기공 지대', x: -230, z: -300, clear: 60, flat: 55, color: 0xa8e8ff },
  ],
  desert: [
    { type: 'canyon', name: '적색 협곡', description: '지층이 드러난 깊은 골짜기', x: -455, z: 230, clear: 0, flat: 0, color: 0xff7848 },
    { type: 'wreck', name: '난파선 헤일로', description: '모래에 처박힌 수송선의 잔해', x: 330, z: -160, clear: 65, flat: 60, color: 0x80d8ff },
    { type: 'temple', name: '태양 사원', description: '모래에 잠긴 고대 유적', x: -50, z: 500, clear: 75, flat: 70, color: 0xffd060 },
    { type: 'outpost', name: '타르 전초 기지', description: '사막 탐사대의 거주 돔', x: -190, z: -240, clear: 60, flat: 55, color: 0x70ffb0 },
    { type: 'storm', name: '모래 폭풍', description: '시야를 삼키는 소용돌이 지대', x: 470, z: 430, clear: 0, flat: 0, color: 0xffa860 },
  ],
};

/** 크레이터 반지름과 깊이 */
export const CRATER = { radius: 110, depth: 34, rim: 11 };

/** 협곡 중심선 */
export const CANYON_PATH: [number, number][] = [
  [-590, 590], [-460, 430], [-500, 250], [-410, 90], [-455, -80], [-400, -220],
];
const CANYON_DEPTH = 46;

function segmentDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

/** 협곡 바닥에서 벽을 거쳐 평지까지의 깊이 비율(1이 바닥) */
function canyonCut(x: number, z: number): number {
  if (x < -720 || x > -270 || z < -340 || z > 710) return 0;
  let d = Infinity;
  for (let i = 1; i < CANYON_PATH.length; i++) {
    const [ax, az] = CANYON_PATH[i - 1];
    const [bx, bz] = CANYON_PATH[i];
    d = Math.min(d, segmentDistance(x, z, ax, az, bx, bz));
  }
  d += noise2(x / 34, z / 34) * 11 + noise2(x / 9, z / 9) * 2.5;
  // 두 단으로 깎인 벽
  return 0.62 * smoothstep(46, 34, d) + 0.38 * smoothstep(27, 19, d);
}

/** 원래 지형에 명소의 지형 변화(분지, 협곡, 평탄화)를 더한다 */
export function shapeSites(id: SurfaceId, x: number, z: number, h: number, raw: (x: number, z: number) => number, levels: Map<Site, number>): number {
  for (const s of SITES[id]) {
    const reach = s.type === 'crater' ? CRATER.radius * 1.7 : s.flat * 2;
    if (reach === 0) continue;
    const dx = x - s.x;
    const dz = z - s.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > reach * reach) continue;
    let base = levels.get(s);
    if (base === undefined) levels.set(s, (base = raw(s.x, s.z)));
    const d = Math.sqrt(d2);
    if (s.type === 'crater') {
      const t = d / CRATER.radius;
      const inner = smoothstep(1.7, 0.9, t);
      const bowl = t < 1 ? -CRATER.depth * (1 - t * t) + CRATER.rim * t * t * t * t : CRATER.rim * ((1.7 - t) / 0.7) ** 2;
      h = h + (base - h) * inner * 0.85 + bowl;
    } else {
      h = h + (base - h) * smoothstep(s.flat * 2, s.flat, d);
    }
  }
  if (id === 'desert') {
    const cut = canyonCut(x, z);
    if (cut > 0) h -= cut * CANYON_DEPTH;
  }
  return h;
}

/** 바위나 식생을 놓으면 안 되는 자리 */
export function isSiteClear(id: SurfaceId, x: number, z: number, margin = 0): boolean {
  for (const s of SITES[id]) {
    const r = s.clear && s.clear + margin;
    if (r && (x - s.x) ** 2 + (z - s.z) ** 2 < r * r) return false;
  }
  return true;
}
