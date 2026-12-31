/** 메카의 동작음. foley.ts가 상태를 보고 자동으로 부른다 */
import { add, between, decay, filter, line, modes, mono, noise, osc, reverb, shape, stereo, sweep, type Rand } from '../dsp';
import { clank, crackle, hiss, servo, thump, type SoundDef } from './def';

/** 8m 기체의 한 걸음. weight가 클수록 무겁게 내려찍는다 */
function footfall(r: Rand, weight: number) {
  const out = mono(0.85);
  add(out, thump(between(r, 72, 84) * (2 - weight), 31, 0.085 * weight, 2.2), 0, 1);
  add(out, decay(filter(noise(0.35, r), 'lowpass', 620), 0.04 * weight, 0.002), 0, 0.85);
  add(out, modes(0.6, [
    [between(r, 172, 205), 0.085, 0.5], [between(r, 400, 465), 0.06, 0.3],
    [between(r, 960, 1140), 0.03, 0.16], [between(r, 2200, 2600), 0.014, 0.1],
  ], r), 0.004, 0.6);
  // 흙과 자갈이 눌리는 소리, 이어서 유압이 숨을 뱉는다
  add(out, decay(crackle(r, 0.25, 380, 2300), 0.055), 0.015, 0.45 * weight);
  add(out, shape(filter(noise(0.22, r), 'bandpass', 1900, 1.4), line([[0, 0], [0.05, 1], [0.22, 0]])), 0.08, 0.2);
  return out;
}

export const MECH_SOUNDS = {
  step: {
    label: '걷기 발걸음', group: '메카', level: 0.5, priority: 1, variants: 4, voices: 3, jitter: 0.05,
    render: (r) => footfall(r, 1),
  },
  stepRun: {
    label: '달리기 발걸음', group: '메카', level: 0.66, priority: 1, variants: 4, voices: 3, jitter: 0.05,
    render: (r) => footfall(r, 1.35),
  },
  servo: {
    label: '관절 구동', group: '메카', level: 0.14, priority: 0, variants: 3, voices: 2, jitter: 0.08,
    render: (r) => {
      const out = mono(0.3);
      const from = between(r, 190, 250);
      add(out, servo(0.16, from, from * 1.55, 62), 0, 1);
      add(out, servo(0.14, from * 1.55, from * 1.15, 62), 0.14, 0.8);
      return out;
    },
  },
  jump: {
    label: '점프', group: '메카', level: 0.68, priority: 2, voices: 2,
    render: (r) => {
      const out = mono(1);
      add(out, thump(95, 45, 0.09, 2), 0, 0.9);
      add(out, clank(r, 1.5, 0.6), 0, 0.35);
      add(out, servo(0.34, 170, 620, 48), 0.02, 0.55);
      add(out, shape(filter(noise(0.8, r), 'lowpass', sweep(2600, 500, 0.7)), line([[0, 0], [0.04, 1], [0.8, 0]])), 0.04, 0.55);
      return out;
    },
  },
  land: {
    label: '착지', group: '메카', level: 0.85, priority: 2, voices: 2, jitter: 0.04,
    render: (r) => {
      const out = stereo(1.5);
      for (const [when, pan] of [[0, -0.35], [0.028, 0.35]]) {
        add(out, footfall(r, 1.5)[0], when, 0.85, pan);
      }
      add(out, thump(88, 25, 0.24, 2.6), 0, 1);
      add(out, clank(r, 0.75, 1.1), 0.01, 0.35);
      add(out, decay(crackle(r, 0.9, 260, 1700), 0.25), 0.05, 0.55);
      add(out, servo(0.45, 430, 190, 36), 0.07, 0.22);
      add(out, hiss(r, 0.55, 1900, 0.06), 0.14, 0.22);
      reverb(out, 0.7, 0.14);
      return out;
    },
  },
  flightStart: {
    label: '비행 전환', group: '메카', level: 0.65, priority: 2, voices: 1,
    render: (r) => {
      const out = stereo(1.4);
      add(out, servo(0.34, 210, 540, 66), 0, 0.4);
      add(out, clank(r, 2.1, 0.5), 0.3, 0.5, -0.3);
      add(out, clank(r, 2.3, 0.5), 0.35, 0.5, 0.3);
      add(out, thump(100, 42, 0.14, 2.2), 0.36, 0.8);
      for (const pan of [-0.6, 0.6]) {
        const jet = filter(noise(1, r), 'bandpass', line([[0, 260], [0.25, 2100], [1, 700]]), 0.9);
        add(out, shape(jet, line([[0, 0], [0.06, 1], [1, 0]])), 0.34, 1.1, pan);
      }
      return out;
    },
  },
  flightEnd: {
    label: '비행 해제', group: '메카', level: 0.5, priority: 2, voices: 1,
    render: (r) => {
      const out = mono(0.9);
      add(out, shape(filter(noise(0.6, r), 'lowpass', sweep(2200, 180, 0.5)), line([[0, 0.8], [0.6, 0]])), 0, 0.8);
      add(out, servo(0.36, 500, 190, 44), 0.05, 0.45);
      add(out, clank(r, 2, 0.5), 0.42, 0.45);
      return out;
    },
  },
  wingOpen: {
    label: '바인더 전개', group: '메카', level: 0.36, priority: 1, voices: 1,
    render: (r) => {
      const out = mono(0.6);
      add(out, servo(0.26, 250, 640, 75), 0, 0.7);
      add(out, clank(r, 2.4, 0.45), 0.25, 0.6);
      return out;
    },
  },
  wingClose: {
    label: '바인더 접기', group: '메카', level: 0.28, priority: 1, voices: 1,
    render: (r) => {
      const out = mono(0.55);
      add(out, servo(0.24, 560, 230, 70), 0, 0.7);
      add(out, clank(r, 2.1, 0.4), 0.22, 0.5);
      return out;
    },
  },
  boostKick: {
    label: '부스트 점화', group: '메카', level: 0.58, priority: 2, voices: 1,
    render: (r) => {
      const out = stereo(1.3);
      add(out, thump(112, 34, 0.2, 2.6), 0, 1);
      add(out, decay(noise(0.1, r), 0.012, 0.001), 0, 0.5);
      for (const pan of [-0.8, 0.8]) {
        const jet = filter(noise(1.2, r), 'lowpass', line([[0, 700], [0.12, 4800], [1.2, 450]]), 1.1);
        add(out, shape(jet, line([[0, 0], [0.03, 1], [0.3, 0.6], [1.2, 0]])), 0, 0.65, pan);
      }
      add(out, shape(osc(0.8, sweep(300, 1250, 0.6)), line([[0, 0], [0.1, 1], [0.8, 0]])), 0, 0.07);
      return out;
    },
  },
} satisfies Record<string, SoundDef>;
