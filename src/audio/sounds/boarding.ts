/** 조종사가 올라타는 과정과 조종사 자신의 소리 */
import { add, between, decay, filter, line, modes, mono, noise, osc, reverb, shape, stereo, sweep } from '../dsp';
import { blip, clank, hiss, servo, thump, tremble, type SoundDef } from './def';

export const BOARDING_SOUNDS = {
  hatchOpen: {
    label: '해치 열림', group: '탑승', level: 0.7, priority: 2,
    render: (r) => {
      const out = stereo(2);
      add(out, clank(r, 2.2, 0.5), 0, 0.5, -0.2);
      add(out, clank(r, 2.5, 0.5), 0.09, 0.45, 0.2);
      add(out, hiss(r, 0.75, 1700), 0.14, 0.75);
      add(out, servo(1.05, 150, 390), 0.4, 0.45);
      add(out, clank(r, 1.4, 0.8), 1.44, 0.7);
      add(out, thump(110, 60, 0.06), 1.44, 0.5);
      reverb(out, 0.8, 0.18);
      return out;
    },
  },
  hatchClose: {
    label: '해치 닫힘', group: '탑승', level: 0.75, priority: 2,
    render: (r) => {
      const out = stereo(2);
      add(out, servo(0.95, 360, 160), 0, 0.45);
      add(out, clank(r, 0.95, 1.2), 0.94, 1);
      add(out, thump(85, 38, 0.13), 0.94, 0.9);
      add(out, hiss(r, 0.5, 2600), 1.08, 0.3);
      for (const [when, pan] of [[1.38, -0.3], [1.5, 0.3]]) {
        add(out, modes(0.12, [[1380, 0.022, 1], [2750, 0.012, 0.6]], r), when, 0.4, pan);
        add(out, clank(r, 2.8, 0.3), when, 0.3, pan);
      }
      reverb(out, 0.6, 0.16);
      return out;
    },
  },
  lift: {
    label: '승강 장치', group: '탑승', level: 0.5, priority: 2,
    render: (r) => {
      const out = mono(3.2);
      add(out, clank(r, 1.6, 0.8), 0, 0.7);
      const motor = osc(2.7, line([[0, 55], [0.35, 104], [2.3, 104], [2.7, 62]]), 'saw');
      const whine = osc(2.7, line([[0, 330], [0.35, 624], [2.3, 624], [2.7, 372]]));
      for (let i = 0; i < motor.length; i++) motor[i] += whine[i] * 0.16;
      filter(motor, 'lowpass', 1100, 1.2);
      add(out, shape(tremble(motor, 27, 0.35), line([[0, 0], [0.2, 1], [2.45, 0.9], [2.7, 0]])), 0.1, 0.5);
      for (let t = 0.25; t < 2.6; t += 0.105) {
        add(out, modes(0.07, [[between(r, 1600, 2000), 0.012, 1], [between(r, 3000, 3600), 0.007, 0.5]], r), t, 0.17);
      }
      add(out, clank(r, 1.25, 0.9), 2.78, 0.8);
      return out;
    },
  },
  cockpitPower: {
    label: '조종석 기동', group: '탑승', level: 0.65, priority: 2,
    render: (r) => {
      const out = stereo(3.2);
      add(out, clank(r, 3, 0.3), 0, 0.45);
      add(out, clank(r, 2.6, 0.3), 0.13, 0.5);
      add(out, thump(90, 50, 0.08), 0.13, 0.4);
      // 동력이 차오르는 소리
      const env = line([[0, 0], [1.8, 1], [2.3, 0.6], [2.9, 0]]);
      const hum = osc(2.9, sweep(38, 110, 2), 'saw');
      filter(hum, 'lowpass', sweep(180, 900, 2.2), 1.4);
      add(out, shape(hum, env), 0.2, 0.42);
      add(out, shape(osc(2.9, sweep(240, 1320, 2)), env), 0.2, 0.09);
      [740, 988, 1175, 988].forEach((f, i) => add(out, blip(f, 0.035), 0.85 + i * 0.13, 0.3, i % 2 ? 0.5 : -0.5));
      add(out, shape(filter(noise(0.7, r), 'bandpass', sweep(700, 6500, 0.7), 5), line([[0, 0], [0.35, 1], [0.7, 0]])), 1.35, 0.7);
      add(out, blip(659.3, 0.16, 0.2), 2.18, 0.45, -0.25);
      add(out, blip(987.8, 0.2, 0.2), 2.3, 0.4, 0.25);
      reverb(out, 0.7, 0.14);
      return out;
    },
  },
  footstepHuman: {
    label: '조종사 발걸음', group: '조종사', level: 0.3, priority: 1, variants: 4, voices: 3, jitter: 0.06,
    render: (r) => {
      const out = mono(0.2);
      add(out, decay(filter(noise(0.12, r), 'lowpass', between(r, 700, 1100)), 0.018, 0.002), 0, 1);
      add(out, thump(between(r, 120, 150), 70, 0.022, 1.1), 0, 0.55);
      add(out, decay(filter(noise(0.08, r), 'bandpass', between(r, 2200, 3200), 1.5), 0.012), between(r, 0.02, 0.035), 0.35);
      add(out, modes(0.1, [[between(r, 1100, 1600), 0.016, 1]], r), 0, 0.08);
      return out;
    },
  },
} satisfies Record<string, SoundDef>;

export const UI_SOUNDS = {
  uiSelect: {
    label: '선택', group: '화면', level: 0.22, priority: 2, voices: 2,
    render: () => {
      const out = mono(0.14);
      add(out, blip(1320, 0.018, 0.15), 0, 1);
      add(out, blip(1980, 0.012, 0), 0.012, 0.5);
      return out;
    },
  },
  uiConfirm: {
    label: '확정', group: '화면', level: 0.32, priority: 2, voices: 2,
    render: () => {
      const out = mono(0.42);
      add(out, blip(880, 0.04), 0, 0.8);
      add(out, blip(1318.5, 0.06), 0.075, 1);
      return out;
    },
  },
} satisfies Record<string, SoundDef>;
