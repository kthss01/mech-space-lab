/**
 * 사출 연출의 소리. 경고 → 격벽문 → 유도등 → 점화 → 정적 → 급가속 → 이탈 순서로 쓴다.
 * 게임에서 가장 박력 있어야 하는 구간이라 층을 가장 많이 쌓는다.
 */
import { add, between, brown, decay, drive, filter, line, modes, noise, osc, reverb, shape, stereo, sweep, wrap } from '../dsp';
import { blip, clank, crackle, hiss, servo, thump, tremble, type SoundDef } from './def';

export const LAUNCH_SOUNDS = {
  launchLock: {
    label: '사출대 고정', group: '사출', level: 0.8, priority: 3,
    render: (r) => {
      const out = stereo(2.2);
      add(out, hiss(r, 0.3, 2000, 0.04), 0, 0.25);
      // 좌우 발 고정쇠가 차례로 물린다
      for (const [when, pitch, pan] of [[0.22, 1, -0.55], [0.55, 0.86, 0.55]]) {
        add(out, clank(r, pitch, 1.3), when, 0.85, pan);
        add(out, thump(80, 38, 0.11), when, 0.8, pan * 0.4);
      }
      for (let i = 0; i < 7; i++) {
        add(out, modes(0.05, [[2100 + i * 70, 0.01, 1], [3400 + i * 90, 0.006, 0.6]], r), 0.82 + i * 0.045, 0.22, i % 2 ? 0.3 : -0.3);
      }
      add(out, clank(r, 0.7, 1.5), 1.2, 1);
      add(out, thump(70, 30, 0.18), 1.2, 1);
      add(out, modes(0.9, [[641, 0.28, 1], [964, 0.22, 0.6]], r), 1.22, 0.14);
      add(out, hiss(r, 0.7, 3000), 1.34, 0.22);
      reverb(out, 1.3, 0.22);
      return out;
    },
  },

  launchAlarm: {
    label: '사출 경고음', group: '사출', level: 0.62, priority: 3, loop: true, voices: 1,
    render: (r) => {
      const period = 0.8;
      const out = stereo(period * 3 + 0.8);
      for (let n = 0; n < 3; n++) {
        const t0 = n * period;
        // 아래에서 위로 꺾여 올라가는 두 겹 경적
        const f = line([[0, 349], [0.11, 466], [0.5, 466]]);
        const a = osc(0.5, f, 'saw');
        const b = osc(0.5, (t) => f(t) * 0.669, 'square');
        const c = osc(0.5, (t) => f(t) * 1.006, 'saw');
        for (let i = 0; i < a.length; i++) a[i] = a[i] * 0.5 + b[i] * 0.3 + c[i] * 0.4;
        drive(a, 2.2);
        filter(a, 'highpass', 260);
        filter(a, 'lowpass', 3400, 1.1);
        const body = filter(a.slice(), 'bandpass', 1180, 2.4);
        for (let i = 0; i < a.length; i++) a[i] += body[i] * 0.9;
        shape(a, line([[0, 0], [0.018, 1], [0.42, 0.9], [0.5, 0]]));
        add(out, a, t0, 0.7, n % 2 ? 0.12 : -0.12);
        add(out, decay(drive(osc(0.4, 87, 'square'), 1.5), 0.16), t0, 0.14);
        add(out, decay(filter(noise(0.03, r), 'highpass', 3000), 0.004), t0, 0.3);
      }
      reverb(out, 1.1, 0.28);
      return wrap(out, period * 3);
    },
  },

  launchDoor: {
    label: '격벽문 개방', group: '사출', level: 0.76, priority: 3,
    render: (r) => {
      const out = stereo(4.2);
      for (let i = 0; i < 3; i++) {
        add(out, clank(r, 1.15 - i * 0.14, 0.9), i * 0.17, 0.65, -0.6 + i * 0.6);
        add(out, thump(75, 40, 0.07), i * 0.17, 0.5);
      }
      add(out, hiss(r, 0.8, 1800), 0.42, 0.3);
      // 거대한 문이 밀려 열리는 전동기와 마찰음
      const move = line([[0, 0], [0.25, 1], [2.0, 0.9], [2.35, 0]]);
      const motor = osc(2.4, line([[0, 41], [0.5, 63], [2.4, 57]]), 'saw');
      const motor2 = osc(2.4, line([[0, 41.7], [0.5, 64.1], [2.4, 57.9]]), 'saw');
      for (let i = 0; i < motor.length; i++) motor[i] = (motor[i] + motor2[i]) * 0.5;
      filter(drive(motor, 1.8), 'lowpass', 520, 1.1);
      add(out, shape(tremble(motor, 13, 0.45), move), 0.55, 0.62);
      for (const pan of [-0.7, 0.7]) {
        const grind = filter(noise(2.4, r), 'bandpass', line([[0, 260], [1.2, 540], [2.4, 340]]), 2.2);
        add(out, shape(tremble(grind, between(r, 19, 27), 0.6), move), 0.55, 1.1, pan);
      }
      const squeal = osc(1.5, line([[0, 1420], [0.6, 1190], [1.5, 1270]]));
      add(out, shape(tremble(squeal, 7, 0.5), line([[0, 0], [0.4, 1], [1.5, 0]])), 0.9, 0.04, 0.4);
      add(out, shape(filter(brown(2.4, r), 'lowpass', 110), move), 0.55, 0.9);
      // 끝까지 열려 걸리는 굉음
      add(out, modes(1.4, [[54, 0.5, 1], [87, 0.38, 0.8], [133, 0.26, 0.55], [279, 0.2, 0.3], [716, 0.12, 0.2]], r), 2.82, 1);
      add(out, decay(filter(noise(0.4, r), 'lowpass', 1100), 0.06, 0.001), 2.82, 0.9);
      add(out, thump(68, 27, 0.26, 2.2), 2.82, 1);
      add(out, clank(r, 0.62, 1.4), 2.9, 0.5, 0.3);
      add(out, hiss(r, 0.9, 3200), 3.0, 0.18);
      reverb(out, 1.9, 0.26);
      return out;
    },
  },

  launchLights: {
    label: '유도등 점등', group: '사출', level: 0.6, priority: 3,
    render: (r) => {
      const out = stereo(2.2);
      const steps = 10;
      let t = 0;
      for (let i = 0; i < steps; i++) {
        const pan = (i % 2 ? 1 : -1) * (0.75 - i * 0.06);
        const freq = 392 * Math.pow(2, (i * 2) / 12);
        add(out, decay(filter(noise(0.08, r), 'lowpass', 700), 0.012, 0.001), t, 0.9, pan);
        add(out, thump(140, 70, 0.03, 1.2), t, 0.5, pan);
        add(out, blip(freq, 0.055, 0.3), t + 0.006, 0.45, pan);
        t += 0.22 * Math.pow(0.86, i);
      }
      // 마지막 등이 켜지며 발진 준비 신호가 길게 남는다
      add(out, blip(1318.5, 0.2, 0.15), t + 0.04, 0.55, -0.2);
      add(out, blip(1975.5, 0.18, 0.1), t + 0.04, 0.3, 0.2);
      reverb(out, 1.1, 0.24);
      return out;
    },
  },

  launchIgnite: {
    label: '점화', group: '사출', level: 0.85, priority: 3,
    render: (r) => {
      const dur = 2.3;
      const out = stereo(dur + 0.25);
      for (const [when, pan] of [[0, -0.4], [0.09, 0.4], [0.15, 0]]) {
        add(out, decay(filter(noise(0.05, r), 'highpass', 3800), 0.007, 0.001), when, 0.7, pan);
      }
      add(out, thump(95, 38, 0.2, 2), 0.2, 0.75);
      add(out, decay(filter(noise(0.6, r), 'lowpass', 750), 0.14), 0.2, 0.7);
      // 끝으로 갈수록 가파르게 커지다가 뚝 끊긴다. 그 뒤의 정적이 급가속을 키운다
      const rise = (t: number) => (t < dur - 0.06 ? Math.pow(t / dur, 1.8) : Math.max(0, (dur - t) / 0.06));
      const a = osc(dur, sweep(52, 330, dur), 'saw');
      const b = osc(dur, sweep(52.6, 336, dur), 'saw');
      for (let i = 0; i < a.length; i++) a[i] = (a[i] + b[i]) * 0.5;
      filter(drive(a, 1.6), 'lowpass', sweep(260, 3800, dur), 1.3);
      add(out, shape(a, rise), 0, 0.55);
      add(out, shape(osc(dur, sweep(380, 2900, dur)), rise), 0, 0.13);
      add(out, shape(osc(dur, sweep(571, 4350, dur)), rise), 0, 0.05);
      for (const pan of [-0.8, 0.8]) {
        const roar = filter(noise(dur, r), 'lowpass', sweep(180, 3400, dur), 0.9);
        add(out, shape(tremble(roar, 23, 0.4), rise), 0, 0.85, pan);
      }
      add(out, shape(filter(brown(dur, r), 'lowpass', 130), rise), 0, 1.3);
      add(out, shape(crackle(r, dur, 140, 2600), rise), 0, 0.35);
      return out;
    },
  },

  launchBlast: {
    label: '급가속 사출', group: '사출', level: 0.97, priority: 3,
    render: (r) => {
      const out = stereo(4.2);
      // 첫 순간의 파열음과 몸을 때리는 저음
      add(out, decay(drive(noise(0.3, r), 2.5), 0.035, 0.001), 0, 0.9);
      add(out, thump(105, 27, 0.55, 2.8), 0, 1.1);
      add(out, modes(2, [[61, 0.6, 1], [117, 0.4, 0.7], [197, 0.26, 0.4], [311, 0.16, 0.25]], r), 0, 0.6);
      add(out, clank(r, 0.55, 1.8), 0, 0.45);
      const body = line([[0, 0], [0.015, 1], [0.9, 0.85], [2.4, 0.42], [4.2, 0]]);
      for (const pan of [-0.9, 0.9]) {
        const roar = filter(noise(4.2, r), 'lowpass', line([[0, 6500], [0.4, 3600], [2.4, 1000], [4.2, 260]]), 0.8);
        add(out, shape(drive(tremble(roar, between(r, 9, 15), 0.3), 1.4), body), 0, 0.55, pan);
      }
      // 레일을 따라 치솟는 금속성 비명
      const rail = line([[0, 0], [0.05, 1], [1.2, 0.8], [1.9, 0]]);
      for (const [detune, pan] of [[1, -0.5], [1.013, 0.5]]) {
        const s = osc(1.9, sweep(170 * detune, 1550 * detune, 1.7), 'saw');
        filter(s, 'bandpass', sweep(520, 4200, 1.7), 1.6);
        add(out, shape(s, rail), 0.02, 0.42, pan);
      }
      // 통로의 고리를 점점 빠르게 지나친다
      let t = 0.16;
      for (let k = 0; k < 18; k++) {
        const gap = 0.2 * Math.pow(0.87, k);
        const ring = filter(noise(0.14, r), 'bandpass', between(r, 520, 760) + k * 45, 2.5);
        add(out, decay(ring, 0.028, 0.012), t, 1.5 - k * 0.04, k % 2 ? 0.95 : -0.95);
        add(out, thump(120, 60, 0.022, 1.4), t, 0.3);
        t += Math.max(gap, 0.035);
      }
      add(out, shape(tremble(filter(brown(3.6, r), 'lowpass', 140), 11, 0.5), line([[0, 1], [2, 0.7], [3.6, 0]])), 0.05, 1.5);
      reverb(out, 0.9, 0.16);
      // 전체를 한 번 더 눌러 뭉치면 가장 큰 소리로 들린다
      const top = out.reduce((m, ch) => ch.reduce((n, v) => Math.max(n, Math.abs(v)), m), 1e-6);
      for (const ch of out) {
        for (let i = 0; i < ch.length; i++) ch[i] /= top;
        drive(ch, 2.4);
      }
      return out;
    },
  },

  launchExit: {
    label: '통로 이탈', group: '사출', level: 0.75, priority: 3,
    render: (r) => {
      const out = stereo(3.6);
      add(out, thump(70, 30, 0.3, 2), 0, 0.8);
      // 공기가 빠져나가며 소리가 급히 멀어진다
      for (const pan of [-1, 1]) {
        const air = filter(noise(1.8, r), 'lowpass', sweep(7000, 110, 1.3), 0.8);
        add(out, shape(air, line([[0, 0.6], [0.12, 1], [0.7, 0.35], [1.8, 0]])), 0, 0.7, pan);
      }
      add(out, shape(filter(noise(2, r), 'bandpass', sweep(5200, 2600, 2), 7), line([[0, 0], [0.4, 1], [2, 0]])), 0.2, 0.5, 0.4);
      // 탁 트인 우주의 여운
      for (const [f, pan, g] of [[110, 0, 0.16], [220.4, -0.5, 0.1], [329.6, 0.5, 0.075], [494, -0.2, 0.04]]) {
        add(out, shape(osc(2.8, f), line([[0, 0], [1.1, 1], [2.8, 0]])), 0.7, g, pan);
      }
      add(out, servo(0.4, 500, 900, 30), 0.55, 0.05, -0.3);
      reverb(out, 1.8, 0.3);
      return out;
    },
  },
} satisfies Record<string, SoundDef>;
