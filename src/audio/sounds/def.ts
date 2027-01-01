import { between, decay, drive, filter, modes, noise, osc, samples, shape, sweep, line, SR, type Channels, type Rand } from '../dsp';

export interface SoundDef {
  label: string;
  group: '사출' | '탑승' | '무기' | '전투' | '이동' | '메카' | '조종사' | '화면';
  /** 정규화 후 최대 크기 0..1. 소리 사이의 크기 균형은 이 값으로 잡는다 */
  level: number;
  render: (r: Rand) => Channels;
  /** 이음매 없이 반복 재생할 수 있다 */
  loop?: boolean;
  /** 매번 조금씩 다른 소리를 내는 개수 */
  variants?: number;
  /** 같은 소리의 동시 재생 한도 */
  voices?: number;
  /** 클수록 자리가 모자랄 때 늦게 밀려난다 */
  priority?: number;
  /** 재생 속도를 흔드는 폭 */
  jitter?: number;
}

/* 여러 소리에서 함께 쓰는 재료 */

/** 금속이 맞부딪치는 소리. pitch가 작을수록 크고 무거운 물체다 */
export function clank(r: Rand, pitch = 1, ring = 1): Float32Array {
  const sec = 0.6 * ring + 0.1;
  const out = modes(sec, [
    [92 * pitch * between(r, 0.95, 1.05), 0.22 * ring, 1],
    [151 * pitch * between(r, 0.95, 1.05), 0.16 * ring, 0.7],
    [237 * pitch * between(r, 0.95, 1.05), 0.11 * ring, 0.55],
    [523 * pitch * between(r, 0.95, 1.05), 0.07 * ring, 0.3],
    [1187 * pitch * between(r, 0.95, 1.05), 0.045 * ring, 0.2],
  ], r);
  const hit = decay(filter(noise(0.12, r), 'lowpass', 2600 * pitch), 0.018, 0.001);
  for (let i = 0; i < hit.length; i++) out[i] += hit[i] * 0.9;
  return out;
}

/** 아주 낮게 떨어지는 충격음 */
export function thump(from: number, to: number, tau: number, grit = 1.6): Float32Array {
  const sec = tau * 5;
  return decay(drive(osc(sec, sweep(from, to, tau * 2.5)), grit), tau, 0.004);
}

/** 압축 공기가 새는 소리 */
export function hiss(r: Rand, sec: number, freq = 2400, attack = 0.02): Float32Array {
  const x = filter(noise(sec, r), 'highpass', freq);
  return shape(x, line([[0, 0], [attack, 1], [sec * 0.35, 0.45], [sec, 0]]));
}

/** 전동기 구동음. 주파수가 from에서 to로 변한다 */
export function servo(sec: number, from: number, to: number, ripple = 55): Float32Array {
  const f = sweep(from, to, sec);
  const x = osc(sec, f, 'saw');
  const y = osc(sec, (t) => f(t) * 2.51);
  for (let i = 0; i < x.length; i++) x[i] = x[i] * 0.7 + y[i] * 0.3;
  filter(x, 'lowpass', (t) => f(t) * 5, 1.2);
  const am = osc(sec, ripple);
  for (let i = 0; i < x.length; i++) x[i] *= 0.75 + 0.25 * am[i];
  return shape(x, line([[0, 0], [Math.min(0.05, sec * 0.2), 1], [sec * 0.8, 0.85], [sec, 0]]));
}

/** 짧은 신호음 */
export function blip(freq: number, tau: number, harmonic = 0.25): Float32Array {
  const sec = tau * 6;
  const x = osc(sec, freq);
  const y = osc(sec, freq * 2);
  for (let i = 0; i < x.length; i++) x[i] += y[i] * harmonic;
  return decay(x, tau, 0.004);
}

/** 불꽃이나 파편처럼 흩어지는 잔 알갱이 */
export function crackle(r: Rand, sec: number, perSecond: number, freq: number): Float32Array {
  const x = new Float32Array(samples(sec));
  const count = Math.round(sec * perSecond);
  for (let k = 0; k < count; k++) {
    const start = Math.floor(r() * (x.length - 200));
    const amp = between(r, 0.2, 1) * (r() < 0.5 ? -1 : 1);
    const len = Math.floor(between(r, 20, 160));
    for (let i = 0; i < len; i++) x[start + i] += amp * (1 - i / len) * (r() * 2 - 1);
  }
  return filter(x, 'bandpass', freq, 0.7);
}

/** 잘게 떨리는 진폭을 준다 */
export function tremble(x: Float32Array, rate: number, depth: number): Float32Array {
  const lfo = osc(x.length / SR, rate);
  for (let i = 0; i < x.length; i++) x[i] *= 1 - depth * (0.5 + 0.5 * (lfo[i] ?? 0));
  return x;
}
