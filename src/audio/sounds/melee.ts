/** 빔 검 소리 */
import { add, between, brown, crossLoop, decay, drive, filter, line, modes, mono, noise, osc, reverb, shape, stereo, sweep, type Channels, type Rand } from '../dsp';
import { clank, crackle, hiss, servo, thump, tremble, type SoundDef } from './def';

/** 달아오른 칼날이 공기를 가르는 소리. peak초에 가장 세고 높다 */
function swish(r: Rand, sec: number, peak: number, pitch: number, weight: number): Channels {
  const out = stereo(sec + 0.35);
  const env = line([[0, 0], [peak * 0.45, 0.16], [peak, 1], [peak + 0.05, 0.75], [sec * 0.75, 0.16], [sec, 0]]);
  const bend = line([[0, 0.5], [peak, 1], [sec, 0.42]]);
  const air = filter(noise(sec, r), 'bandpass', (t) => 1500 * pitch * bend(t), 1.1);
  const low = filter(brown(sec, r), 'lowpass', (t) => 620 * pitch * bend(t), 1.4);
  const edge = drive(osc(sec, (t) => 118 * pitch * bend(t), 'saw'), 2.2);
  const edge2 = osc(sec, (t) => 177 * pitch * bend(t) * 1.007, 'square');
  for (let i = 0; i < edge.length; i++) edge[i] = edge[i] * 0.6 + edge2[i] * 0.3;
  filter(edge, 'lowpass', (t) => 2600 * pitch * bend(t), 2);
  // 오른쪽에서 왼쪽으로 지나간다
  const half = Math.floor(air.length * (peak / sec));
  const right = shape(air.slice(), (t) => env(t) * (t * (air.length / sec) < half ? 1 : 0.5));
  const left = shape(air, (t) => env(t) * (t * (air.length / sec) < half ? 0.5 : 1));
  add(out, right, 0, 0.9, 0.6);
  add(out, left, 0, 0.9, -0.6);
  add(out, shape(low, env), 0, 1.5 * weight);
  add(out, shape(edge, env), 0, 0.55);
  reverb(out, 0.5, 0.1);
  return out;
}

export const MELEE_SOUNDS = {
  saberDraw: {
    label: '빔 검 꺼내기', group: '무기', level: 0.55, priority: 2, voices: 2,
    render: (r) => {
      const out = stereo(1.3);
      add(out, clank(r, 2.1, 0.5), 0, 0.7, 0.2);
      add(out, servo(0.2, 210, 430, 60), 0.03, 0.3);
      // 점화: 짧은 방전 뒤 칼날이 뻗는다
      add(out, decay(crackle(r, 0.18, 260, 3600), 0.06), 0.19, 0.8);
      const rise = drive(osc(0.75, sweep(58, 124, 0.24), 'saw'), 2.4);
      filter(rise, 'lowpass', sweep(600, 3000, 0.22), 2.4);
      add(out, shape(rise, line([[0, 0], [0.03, 0.9], [0.22, 1], [0.4, 0.35], [0.75, 0]])), 0.2, 0.75);
      add(out, shape(filter(noise(0.5, r), 'bandpass', sweep(700, 4200, 0.25), 1.6), line([[0, 0], [0.2, 1], [0.5, 0]])), 0.2, 0.75);
      add(out, thump(120, 52, 0.07), 0.21, 0.6);
      reverb(out, 0.6, 0.14);
      return out;
    },
  },
  saberSheath: {
    label: '빔 검 넣기', group: '무기', level: 0.45, priority: 2, voices: 2,
    render: (r) => {
      const out = mono(0.85);
      const fall = drive(osc(0.3, sweep(122, 44, 0.24), 'saw'), 2);
      filter(fall, 'lowpass', sweep(2600, 260, 0.24), 1.8);
      add(out, shape(fall, line([[0, 0], [0.01, 1], [0.3, 0]])), 0, 0.7);
      add(out, hiss(r, 0.35, 2400, 0.03), 0.04, 0.45);
      add(out, clank(r, 1.9, 0.45), 0.3, 0.85);
      return out;
    },
  },
  saberSwing: {
    label: '빔 검 휘두르기', group: '무기', level: 0.6, priority: 2, voices: 3, variants: 5, jitter: 0.07,
    render: (r) => swish(r, 0.42, between(r, 0.085, 0.11), between(r, 0.92, 1.14), 0.7),
  },
  saberHeavy: {
    label: '빔 검 내려찍기', group: '무기', level: 0.72, priority: 2, voices: 2, variants: 2, jitter: 0.04,
    render: (r) => {
      const out = swish(r, 0.6, 0.11, between(r, 0.66, 0.74), 1.5);
      add(out, thump(92, 34, 0.12), 0.07, 0.6);
      return out;
    },
  },
  saberHit: {
    label: '빔 검 명중', group: '무기', level: 0.85, priority: 2, voices: 4, variants: 4, jitter: 0.06,
    render: (r) => {
      const out = stereo(1.15);
      // 충돌
      add(out, decay(drive(noise(0.15, r), 2.6), 0.018, 0.0008), 0, 0.9);
      add(out, thump(between(r, 120, 140), 38, 0.11, 2.6), 0, 1);
      add(out, clank(r, between(r, 1.1, 1.4), 0.9), 0.004, 0.7);
      // 멈칫하는 사이 장갑을 지지며 가른다
      const sear = drive(osc(0.42, sweep(210, 88, 0.3), 'saw'), 3);
      filter(sear, 'bandpass', sweep(2400, 700, 0.3), 1.2);
      add(out, shape(tremble(sear, 46, 0.7), line([[0, 0], [0.01, 1], [0.12, 0.8], [0.42, 0]])), 0.005, 0.7);
      add(out, shape(filter(noise(0.6, r), 'highpass', 3200), line([[0, 0], [0.02, 0.8], [0.12, 0.5], [0.6, 0]])), 0.01, 0.4, 0.2);
      add(out, decay(crackle(r, 0.8, 200, 3200), 0.2), 0.06, 0.9, -0.2);
      reverb(out, 0.7, 0.15);
      return out;
    },
  },
  saberBlock: {
    label: '빔 검 막기', group: '무기', level: 0.65, priority: 2, voices: 4, variants: 3, jitter: 0.06,
    render: (r) => {
      const out = stereo(0.75);
      add(out, decay(drive(noise(0.1, r), 2), 0.012, 0.0008), 0, 0.7);
      add(out, thump(150, 60, 0.06, 2), 0, 0.8);
      const buzz = drive(osc(0.4, sweep(between(r, 300, 360), 130, 0.2), 'square'), 1.6);
      filter(buzz, 'bandpass', sweep(2600, 900, 0.25), 1.4);
      add(out, decay(tremble(buzz, 64, 0.6), 0.09), 0, 0.6);
      add(out, modes(0.5, [[between(r, 380, 440), 0.09, 0.6], [between(r, 980, 1120), 0.06, 0.35]], r), 0, 0.5);
      add(out, decay(crackle(r, 0.4, 180, 3800), 0.1), 0.02, 0.6);
      reverb(out, 0.5, 0.1);
      return out;
    },
  },
  saberParry: {
    label: '빔 검 튕겨 내기', group: '무기', level: 0.85, priority: 3, voices: 2, variants: 2, jitter: 0.03,
    render: (r) => {
      const out = stereo(1.9);
      add(out, decay(drive(noise(0.12, r), 2.4), 0.014, 0.0006), 0, 1);
      add(out, thump(190, 46, 0.09, 2.4), 0, 0.9);
      // 맑게 울리는 금속음
      add(out, modes(1.5, [
        [between(r, 1180, 1240), 0.34, 0.8], [between(r, 1790, 1850), 0.26, 0.55], [between(r, 2680, 2790), 0.2, 0.4],
        [between(r, 4050, 4250), 0.12, 0.25], [between(r, 590, 620), 0.2, 0.5],
      ], r), 0, 0.75);
      const ring = filter(noise(0.5, r), 'bandpass', sweep(7200, 2400, 0.35), 2.2);
      add(out, decay(ring, 0.1), 0, 0.9);
      add(out, decay(crackle(r, 0.7, 220, 4200), 0.18), 0.02, 0.6);
      reverb(out, 1.3, 0.25);
      return out;
    },
  },
  saberHum: {
    label: '빔 검 울림', group: '무기', level: 0.3, priority: 1, voices: 1, loop: true,
    render: (r) => {
      // 정수 배로 맞춘 낮은 음은 주기가 맞아 이어 붙여도 끊기지 않는다
      const sec = 3.2;
      const out = mono(sec);
      const a = osc(sec, 55, 'saw');
      const b = osc(sec, 110.4, 'saw');
      const c = osc(sec, 165.2);
      for (let i = 0; i < a.length; i++) a[i] = a[i] * 0.5 + b[i] * 0.35 + c[i] * 0.25;
      filter(a, 'lowpass', 430, 1.1);
      add(out, tremble(a, 7.5, 0.28), 0, 1);
      add(out, filter(noise(sec, r), 'bandpass', 1900, 1.2), 0, 0.06);
      add(out, filter(brown(sec, r), 'lowpass', 220), 0, 0.3);
      return crossLoop(out, 0.2);
    },
  },
} satisfies Record<string, SoundDef>;
