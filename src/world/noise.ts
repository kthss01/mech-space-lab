/** 결정적 노이즈와 보간 함수. 지형 높이와 배치가 모두 여기에 의존한다. */

const PERM = new Uint8Array(512);
{
  let s = 1337;
  for (let i = 0; i < 256; i++) PERM[i] = i;
  for (let i = 255; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    const t = PERM[i];
    PERM[i] = PERM[j];
    PERM[j] = t;
  }
  for (let i = 0; i < 256; i++) PERM[i + 256] = PERM[i];
}

function grad(h: number, x: number, y: number): number {
  switch (h & 7) {
    case 0: return x + y;
    case 1: return x - y;
    case 2: return -x + y;
    case 3: return -x - y;
    case 4: return x;
    case 5: return -x;
    case 6: return y;
    default: return -y;
  }
}

/** 2D 그래디언트 노이즈(-1..1) */
export function noise2(x: number, y: number): number {
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  const X = fx & 255;
  const Y = fy & 255;
  const dx = x - fx;
  const dy = y - fy;
  const u = dx * dx * dx * (dx * (dx * 6 - 15) + 10);
  const v = dy * dy * dy * (dy * (dy * 6 - 15) + 10);
  const a = PERM[X] + Y;
  const b = PERM[X + 1] + Y;
  const n00 = grad(PERM[a], dx, dy);
  const n10 = grad(PERM[b], dx - 1, dy);
  const n01 = grad(PERM[a + 1], dx, dy - 1);
  const n11 = grad(PERM[b + 1], dx - 1, dy - 1);
  const x0 = n00 + (n10 - n00) * u;
  return x0 + (n01 + (n11 - n01) * u - x0) * v;
}

export function fbm2(x: number, y: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(x, y) * amp;
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 9.7;
    amp *= 0.5;
  }
  return sum;
}

/** 날카로운 능선용 노이즈(0..1) */
export function ridged2(x: number, y: number, octaves: number): number {
  let sum = 0;
  let amp = 0.55;
  let prev = 1;
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(noise2(x, y));
    n *= n;
    sum += n * amp * prev;
    prev = n;
    x = x * 2.07 + 31.3;
    y = y * 2.07 + 11.9;
    amp *= 0.5;
  }
  return sum;
}

/** 정수 격자 좌표에서 0..1 난수 */
export function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 시드 고정 난수열 */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * GLSL_NOISE 앞에 넣으면 노이즈 반복문을 펼치지 않게 한다(uZero는 항상 0).
 * Windows(D3D)는 횟수가 상수인 반복문을 모두 펼쳐서 큰 셰이더의 첫 컴파일이 수십 초 걸린다.
 */
export const GLSL_KEEP_LOOPS = /* glsl */ `
uniform int uZero;
#define LOOP_EXTRA uZero
`;

/** 셰이더 공용 3D 노이즈 */
export const GLSL_NOISE = /* glsl */ `
#ifndef LOOP_EXTRA
#define LOOP_EXTRA 0
#endif
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p, int oct) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < oct + LOOP_EXTRA; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec3(11.7, 5.3, 8.1);
    a *= 0.5;
  }
  return s;
}
`;
