import { fbm2, hash2, noise2, ridged2, smoothstep } from './noise';
import { shapeSites, type Site } from './sites';
import type { SurfaceId } from '../core/types';

export type HeightFn = (x: number, z: number) => number;

/** 셀마다 하나씩 놓는 크레이터 */
function craterLayer(x: number, z: number, cell: number, chance: number, seed: number): number {
  const cx = Math.floor(x / cell);
  const cz = Math.floor(z / cell);
  let h = 0;
  for (let j = cz - 1; j <= cz + 1; j++) {
    for (let i = cx - 1; i <= cx + 1; i++) {
      if (hash2(i, j, seed) > chance) continue;
      const r = cell * (0.12 + 0.3 * hash2(i, j, seed + 1) ** 2);
      const px = (i + 0.2 + 0.6 * hash2(i, j, seed + 2)) * cell;
      const pz = (j + 0.2 + 0.6 * hash2(i, j, seed + 3)) * cell;
      const t = Math.hypot(x - px, z - pz) / r;
      if (t >= 1.8) continue;
      const rim = r * 0.07;
      h += t < 1 ? -r * 0.2 * (1 - t * t) + rim * t * t * t * t : rim * ((1.8 - t) / 0.8) ** 2;
    }
  }
  return h;
}

function rockyHeight(x: number, z: number): number {
  const d = Math.hypot(x, z);
  let h = fbm2(x / 260, z / 260, 4) * 22;
  const range = smoothstep(260, 850, d) * smoothstep(-0.22, 0.3, noise2(x / 1150 + 3.7, z / 1150 + 1.2));
  if (range > 0) {
    const wx = x + noise2(x / 240, z / 240) * 70;
    const wz = z + noise2(x / 240 + 9, z / 240) * 70;
    h += ridged2(wx / 430, wz / 430, 5) ** 1.6 * 300 * range;
  }
  h += craterLayer(x, z, 340, 0.6, 3) + craterLayer(x, z, 105, 0.5, 13) * 0.9;
  h += noise2(x / 17, z / 17) * 0.8 + Math.abs(noise2(x / 6.3, z / 6.3)) * 0.35;
  return h;
}

/** 바람맞이는 완만하고 반대쪽은 가파른 사구 단면 */
function dune(u: number): number {
  const p = u - Math.floor(u);
  const k = p < 0.72 ? p / 0.72 : (1 - p) / 0.28;
  // 능선이 격자에서 톱니로 보이지 않게 마루를 둥글린다
  const sharp = k * k * (1.6 - 0.6 * k);
  const round = k * k * (3 - 2 * k);
  return sharp + (round - sharp) * 0.65;
}

function desertHeight(x: number, z: number): number {
  const warp = noise2(x / 190, z / 190) * 1.1 + noise2(x / 63, z / 63) * 0.18;
  let h = fbm2(x / 620, z / 620, 3) * 34;
  const big = 0.45 + 0.55 * smoothstep(-0.4, 0.4, noise2(x / 410 + 5, z / 410));
  h += dune((x * 0.34 + z * 0.94) / 125 + warp) * 21 * big;
  h += dune((x * 0.62 + z * 0.78) / 39 + warp * 1.7) * 2.6 * smoothstep(-0.3, 0.3, noise2(x / 90, z / 90 + 4));
  h += noise2(x / 11, z / 11) * 0.25;
  const far = smoothstep(1100, 2300, Math.hypot(x, z));
  if (far > 0) h += smoothstep(0.62, 0.76, ridged2(x / 800, z / 800, 3)) * 150 * far;
  return h;
}

/** 착륙장 주변을 높이 0으로 평탄화한 결정적 높이 함수 */
export function createHeightFn(id: SurfaceId): HeightFn {
  const raw = id === 'rocky' ? rockyHeight : desertHeight;
  const levels = new Map<Site, number>();
  return (x, z) => {
    const d2 = x * x + z * z;
    if (d2 < 36 * 36) return 0;
    const h = shapeSites(id, x, z, raw(x, z), raw, levels);
    return d2 > 120 * 120 ? h : h * smoothstep(36, 120, Math.sqrt(d2));
  };
}
