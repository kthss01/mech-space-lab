/** 대기권 돌파, 순항, 도킹 */
import { add, between, brown, crossLoop, filter, line, noise, osc, reverb, shape, stereo, sweep, wrap } from '../dsp';
import { blip, clank, crackle, hiss, servo, thump, tremble, type SoundDef } from './def';

export const TRAVEL_SOUNDS = {
  entryBurn: {
    label: '대기권 마찰열', group: '이동', level: 0.7, priority: 3, loop: true, voices: 1,
    render: (r) => {
      const sec = 4.6;
      const out = stereo(sec);
      for (const pan of [-0.85, 0.85]) {
        const roar = filter(noise(sec, r), 'bandpass', (t) => 520 + 180 * Math.sin(t * 5.3 + pan) + 90 * Math.sin(t * 13.1), 0.7);
        add(out, tremble(roar, between(r, 8, 11), 0.35), 0, 1.1, pan);
        const flame = filter(noise(sec, r), 'lowpass', 2400);
        add(out, tremble(flame, between(r, 15, 21), 0.55), 0, 0.3, pan);
        add(out, crackle(r, sec, 90, 1900), 0, 0.5, pan);
      }
      add(out, filter(brown(sec, r), 'lowpass', 150), 0, 1.5);
      add(out, tremble(filter(noise(sec, r), 'bandpass', (t) => 1650 + 240 * Math.sin(t * 2.9), 18), 6, 0.6), 0, 1.2);
      return crossLoop(out, 0.6);
    },
  },
  cloudBreak: {
    label: '구름층 돌파', group: '이동', level: 0.7, priority: 3,
    render: (r) => {
      const out = stereo(2.8);
      const env = line([[0, 0], [0.55, 0.55], [0.85, 1], [1.3, 0.5], [2.7, 0]]);
      for (const pan of [-0.9, 0.9]) {
        // 먹먹하다가 구름을 뚫는 순간 확 트인다
        const air = filter(noise(2.7, r), 'lowpass', line([[0, 260], [0.7, 700], [0.9, 7600], [1.6, 3600], [2.7, 1800]]), 0.9);
        add(out, shape(tremble(air, between(r, 5, 8), 0.25), env), 0, 0.9, pan);
      }
      add(out, shape(filter(brown(2.4, r), 'lowpass', 260), env), 0, 1.2);
      add(out, thump(85, 34, 0.2, 2), 0.82, 0.8);
      reverb(out, 1.2, 0.2);
      return out;
    },
  },
  cruise: {
    label: '순항', group: '이동', level: 0.35, priority: 2, loop: true, voices: 1,
    render: (r) => {
      const sec = 4;
      const out = stereo(sec);
      // 주기가 4초의 약수라 그대로 이어진다
      for (const [f, g, pan] of [[55, 0.5, 0], [82.5, 0.3, -0.4], [110.25, 0.22, 0.4], [165, 0.1, 0]]) {
        add(out, osc(sec, f), 0, g, pan);
      }
      for (const [f, pan] of [[880, -0.7], [1318.75, 0.7]]) {
        add(out, tremble(osc(sec, f), 0.5, 0.8), 0, 0.035, pan);
      }
      const bed = stereo(sec + 0.5);
      for (const pan of [-1, 1]) add(bed, filter(noise(sec + 0.5, r), 'lowpass', 420), 0, 0.35, pan);
      const looped = crossLoop(bed, 0.5);
      looped.forEach((ch, c) => add([out[c]], ch));
      return wrap(out, sec);
    },
  },
  dock: {
    label: '도킹', group: '이동', level: 0.65, priority: 2,
    render: (r) => {
      const out = stereo(3);
      add(out, blip(990, 0.05), 0, 0.3, -0.3);
      add(out, blip(990, 0.05), 0.18, 0.3, 0.3);
      add(out, servo(0.4, 240, 150, 30), 0.1, 0.25);
      add(out, thump(78, 36, 0.14), 0.52, 0.9);
      add(out, clank(r, 0.8, 1.3), 0.52, 0.8);
      add(out, clank(r, 1.2, 1), 0.86, 0.8, -0.55);
      add(out, clank(r, 1.1, 1), 1.04, 0.8, 0.55);
      add(out, hiss(r, 1.2, 2100, 0.15), 1.24, 0.45);
      add(out, shape(filter(noise(1, r), 'lowpass', sweep(300, 900, 1)), line([[0, 0], [0.5, 1], [1, 0]])), 1.3, 0.25);
      add(out, blip(784, 0.12), 2.34, 0.35, -0.2);
      add(out, blip(1174.7, 0.14), 2.46, 0.35, 0.2);
      reverb(out, 1.1, 0.2);
      return out;
    },
  },
} satisfies Record<string, SoundDef>;
