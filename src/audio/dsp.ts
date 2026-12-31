/**
 * 파형을 표본 단위로 만드는 작은 도구 모음. Web Audio 없이 동작한다.
 * 모든 소리는 여기서 미리 렌더해 두고 재생할 때는 버퍼만 틀기 때문에 실행 중 부담이 작다.
 */
export const SR = 44100;

export type Rand = () => number;
/** 시간(초)에 따라 변하는 값 */
export type Curve = number | ((t: number) => number);

export function rng(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const between = (r: Rand, lo: number, hi: number): number => lo + (hi - lo) * r();
export const samples = (sec: number): number => Math.max(1, Math.round(sec * SR));
export const silence = (sec: number): Float32Array => new Float32Array(samples(sec));
const at = (c: Curve, t: number): number => (typeof c === 'number' ? c : c(t));

/** (시각, 값) 목록을 직선으로 잇는다 */
export function line(points: [number, number][]): (t: number) => number {
  return (t) => {
    if (t <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
      const [b, y] = points[i];
      if (t <= b) {
        const [a, x] = points[i - 1];
        return x + ((y - x) * (t - a)) / Math.max(b - a, 1e-6);
      }
    }
    return points[points.length - 1][1];
  };
}

/** from에서 to까지 지수적으로 변한다(주파수용) */
export const sweep = (from: number, to: number, dur: number) => (t: number): number =>
  from * Math.pow(to / from, Math.min(Math.max(t / dur, 0), 1));

export function noise(sec: number, r: Rand): Float32Array {
  const out = silence(sec);
  for (let i = 0; i < out.length; i++) out[i] = r() * 2 - 1;
  return out;
}

/** 저음이 두꺼운 잡음 */
export function brown(sec: number, r: Rand): Float32Array {
  const out = silence(sec);
  let v = 0;
  for (let i = 0; i < out.length; i++) {
    v = v * 0.985 + (r() * 2 - 1) * 0.12;
    out[i] = v;
  }
  return out;
}

export type Shape = 'sine' | 'saw' | 'square' | 'tri';

/** 톱니·사각파의 계단을 다듬어 잡소리(aliasing)를 줄인다 */
function polyBlep(p: number, dp: number): number {
  if (p < dp) {
    const x = p / dp;
    return x + x - x * x - 1;
  }
  if (p > 1 - dp) {
    const x = (p - 1) / dp;
    return x * x + x + x + 1;
  }
  return 0;
}

export function osc(sec: number, freq: Curve, shape: Shape = 'sine', phase = 0): Float32Array {
  const out = silence(sec);
  let p = phase;
  for (let i = 0; i < out.length; i++) {
    const dp = Math.min(Math.abs(at(freq, i / SR)) / SR, 0.49);
    let v: number;
    if (shape === 'sine') v = Math.sin(p * Math.PI * 2);
    else if (shape === 'tri') v = 1 - 4 * Math.abs(p - 0.5);
    else if (shape === 'saw') v = 2 * p - 1 - polyBlep(p, dp);
    else v = (p < 0.5 ? 1 : -1) + polyBlep(p, dp) - polyBlep((p + 0.5) % 1, dp);
    out[i] = v;
    p = (p + dp) % 1;
  }
  return out;
}

/** 진폭 곡선을 곱한다(제자리) */
export function shape(x: Float32Array, curve: Curve): Float32Array {
  for (let i = 0; i < x.length; i++) x[i] *= at(curve, i / SR);
  return x;
}

/** 짧게 올라갔다가 지수적으로 사라지는 타격형 포락선 */
export function decay(x: Float32Array, tau: number, attack = 0.002): Float32Array {
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    x[i] *= t < attack ? t / attack : Math.exp(-(t - attack) / tau);
  }
  return x;
}

export type FilterType = 'lowpass' | 'highpass' | 'bandpass';

/** 2차 필터(제자리). 주파수는 시간에 따라 바꿀 수 있다 */
export function filter(x: Float32Array, type: FilterType, freq: Curve, q = 0.707): Float32Array {
  let b0 = 0, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    if ((i & 31) === 0 && (i === 0 || typeof freq !== 'number')) {
      const w = (2 * Math.PI * Math.min(Math.max(at(freq, i / SR), 10), SR * 0.45)) / SR;
      const cos = Math.cos(w);
      const alpha = Math.sin(w) / (2 * q);
      const a0 = 1 + alpha;
      if (type === 'lowpass') {
        b0 = b2 = (1 - cos) / 2 / a0;
        b1 = (1 - cos) / a0;
      } else if (type === 'highpass') {
        b0 = b2 = (1 + cos) / 2 / a0;
        b1 = -(1 + cos) / a0;
      } else {
        b0 = alpha / a0;
        b1 = 0;
        b2 = -alpha / a0;
      }
      a1 = (-2 * cos) / a0;
      a2 = (1 - alpha) / a0;
    }
    const v = x[i];
    const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = v;
    y2 = y1;
    y1 = y;
    x[i] = y;
  }
  return x;
}

/** 감쇠하는 사인파의 합. 금속을 두드린 울림을 만든다. [주파수, 감쇠 시간, 세기] */
export function modes(sec: number, list: [number, number, number][], r: Rand): Float32Array {
  const out = silence(sec);
  for (const [f, tau, amp] of list) {
    const phase = r() * 0.6;
    const w = (2 * Math.PI * f) / SR;
    const k = Math.exp(-1 / (tau * SR));
    let e = amp;
    for (let i = 0; i < out.length && e > 1e-4; i++) {
      out[i] += Math.sin(w * i + phase) * e * Math.min(1, i / 40);
      e *= k;
    }
  }
  return out;
}

/** 부드러운 찌그러뜨림. 낮은 소리에 배음을 더해 작은 스피커에서도 들리게 한다 */
export function drive(x: Float32Array, amount: number): Float32Array {
  const norm = 1 / Math.tanh(amount);
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * amount) * norm;
  return x;
}

/** 채널 묶음. 길이가 1이면 모노, 2면 스테레오 */
export type Channels = Float32Array[];

export const mono = (sec: number): Channels => [silence(sec)];
export const stereo = (sec: number): Channels => [silence(sec), silence(sec)];

/** x를 시각 when부터 더한다. pan은 -1(왼쪽)..1(오른쪽) */
export function add(out: Channels, x: Float32Array, when = 0, gain = 1, pan = 0): void {
  const start = samples(when) - (when <= 0 ? 1 : 0);
  const gains = out.length === 1 ? [gain] : [gain * Math.min(1, 1 - pan), gain * Math.min(1, 1 + pan)];
  out.forEach((ch, c) => {
    const n = Math.min(x.length, ch.length - start);
    for (let i = 0; i < n; i++) ch[start + i] += x[i] * gains[c];
  });
}

/** 잔향(빗살 필터 4개 + 전역 통과 2개). 좌우 지연을 다르게 해 넓게 퍼진다 */
export function reverb(out: Channels, time: number, wet: number): void {
  const combs = [1557, 1617, 1491, 1422];
  const passes = [556, 441];
  out.forEach((ch, c) => {
    const acc = new Float32Array(ch.length);
    for (const base of combs) {
      const d = base + c * 23;
      const g = Math.pow(10, (-3 * d) / (SR * time));
      const line_ = new Float32Array(d);
      let p = 0, low = 0;
      for (let i = 0; i < ch.length; i++) {
        const y = line_[p];
        low += (y - low) * 0.55; // 고음이 먼저 사라진다
        line_[p] = ch[i] + low * g;
        acc[i] += y * 0.25;
        if (++p === d) p = 0;
      }
    }
    for (const base of passes) {
      const d = base + c * 17;
      const line_ = new Float32Array(d);
      let p = 0;
      for (let i = 0; i < acc.length; i++) {
        const y = line_[p];
        const v = acc[i] + y * 0.5;
        line_[p] = v;
        acc[i] = y - v * 0.5;
        if (++p === d) p = 0;
      }
    }
    for (let i = 0; i < ch.length; i++) ch[i] += acc[i] * wet;
  });
}

/** 반복 주기(period) 뒤에 남은 꼬리를 앞으로 접어 이음매 없는 반복음을 만든다 */
export function wrap(out: Channels, period: number): Channels {
  const n = samples(period);
  return out.map((ch) => {
    const loop = ch.slice(0, n);
    for (let i = n; i < ch.length; i++) loop[(i - n) % n] += ch[i];
    return loop;
  });
}

/** 잡음처럼 주기가 없는 소리의 끝과 처음을 겹쳐 이음매를 없앤다. 길이는 cross만큼 줄어든다 */
export function crossLoop(out: Channels, cross: number): Channels {
  const c = samples(cross);
  return out.map((ch) => {
    const n = ch.length - c;
    const loop = ch.slice(0, n);
    for (let i = 0; i < c; i++) {
      const k = (i / c) * (Math.PI / 2);
      loop[i] = ch[i] * Math.sin(k) + ch[n + i] * Math.cos(k);
    }
    return loop;
  });
}

/** 직류 성분을 빼고 최대 크기를 peak에 맞춘다. 반복음이 아니면 앞뒤를 살짝 줄여 '딱' 소리를 막는다 */
export function finish(out: Channels, peak: number, loop = false): Channels {
  let max = 0;
  for (const ch of out) {
    if (!loop) filter(ch, 'highpass', 22);
    for (let i = 0; i < ch.length; i++) max = Math.max(max, Math.abs(ch[i]));
  }
  const g = max > 1e-6 ? peak / max : 0;
  for (const ch of out) {
    for (let i = 0; i < ch.length; i++) ch[i] *= g;
    if (loop) continue;
    const fadeIn = Math.min(40, ch.length);
    const fadeOut = Math.min(samples(0.02), ch.length);
    for (let i = 0; i < fadeIn; i++) ch[i] *= i / fadeIn;
    for (let i = 0; i < fadeOut; i++) ch[ch.length - 1 - i] *= i / fadeOut;
  }
  return out;
}
