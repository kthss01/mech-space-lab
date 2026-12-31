/** 무기와 피격 소리 */
import { add, between, brown, decay, drive, filter, line, modes, mono, noise, osc, reverb, shape, stereo, sweep } from '../dsp';
import { blip, clank, crackle, hiss, servo, thump, tremble, type SoundDef } from './def';

export const COMBAT_SOUNDS = {
  beam: {
    label: '빔 라이플', group: '무기', level: 0.6, priority: 1, voices: 4, jitter: 0.03,
    render: (r) => {
      const out = stereo(0.75);
      const a = osc(0.5, sweep(2300, 190, 0.34), 'saw');
      const b = osc(0.5, sweep(1150, 95, 0.34), 'square');
      const ring = osc(0.5, 113);
      for (let i = 0; i < a.length; i++) a[i] = (a[i] * 0.6 + b[i] * 0.4) * (0.7 + 0.5 * ring[i]);
      drive(filter(a, 'lowpass', sweep(9000, 1400, 0.4), 1.6), 1.8);
      add(out, decay(a, 0.13, 0.003), 0, 0.8);
      add(out, decay(filter(noise(0.6, r), 'highpass', 3200), 0.12), 0.005, 0.45, 0.25);
      add(out, decay(filter(noise(0.4, r), 'bandpass', sweep(5200, 900, 0.3), 3), 0.09), 0, 0.8, -0.25);
      add(out, thump(130, 45, 0.06), 0, 0.7);
      reverb(out, 0.5, 0.14);
      return out;
    },
  },
  cannon: {
    label: '기관포', group: '무기', level: 0.7, priority: 1, voices: 5, variants: 3, jitter: 0.04,
    render: (r) => {
      const out = mono(0.55);
      add(out, decay(drive(noise(0.1, r), 2.5), 0.011, 0.0008), 0, 0.9);
      add(out, thump(between(r, 165, 190), 48, 0.055, 2.4), 0, 1);
      add(out, decay(filter(noise(0.4, r), 'lowpass', sweep(3200, 500, 0.2)), 0.055), 0.002, 0.8);
      add(out, clank(r, between(r, 2.4, 2.8), 0.35), 0.085, 0.14);
      add(out, modes(0.25, [[between(r, 3100, 3800), 0.05, 1]], r), between(r, 0.2, 0.26), 0.05);
      return out;
    },
  },
  missile: {
    label: '유도 미사일', group: '무기', level: 0.65, priority: 1, voices: 4, jitter: 0.04,
    render: (r) => {
      const out = stereo(1.9);
      add(out, clank(r, 1.8, 0.5), 0, 0.45);
      add(out, thump(105, 50, 0.08), 0.02, 0.7);
      const env = line([[0, 0], [0.05, 0.7], [0.22, 1], [0.8, 0.45], [1.8, 0]]);
      for (const pan of [-0.5, 0.5]) {
        const jet = filter(noise(1.8, r), 'bandpass', line([[0, 500], [0.3, 2600], [1.8, 700]]), 1.1);
        add(out, shape(jet, env), 0.05, 1.1, pan);
      }
      add(out, shape(filter(brown(1.6, r), 'lowpass', 500), env), 0.05, 0.8);
      add(out, shape(crackle(r, 1.4, 160, 3200), env), 0.08, 0.6);
      add(out, shape(osc(1.3, sweep(1700, 480, 1.3)), line([[0, 0], [0.15, 1], [1.3, 0]])), 0.1, 0.09);
      return out;
    },
  },
  weaponSwitch: {
    label: '무기 교체', group: '무기', level: 0.45, priority: 2, voices: 2,
    render: (r) => {
      const out = mono(0.65);
      add(out, clank(r, 2.6, 0.35), 0, 0.6);
      add(out, servo(0.26, 260, 520, 70), 0.04, 0.45);
      add(out, clank(r, 1.7, 0.45), 0.31, 0.9);
      add(out, blip(1560, 0.02), 0.44, 0.25);
      return out;
    },
  },
  overheat: {
    label: '과열', group: '무기', level: 0.5, priority: 2, voices: 1,
    render: (r) => {
      const out = stereo(1.8);
      [1480, 1110, 1480].forEach((f, i) => {
        const tone = drive(osc(0.11, f, 'square'), 1.4);
        add(out, shape(filter(tone, 'lowpass', 3600), line([[0, 0], [0.008, 1], [0.09, 1], [0.11, 0]])), i * 0.165, 0.5);
      });
      add(out, hiss(r, 1.35, 2600, 0.06), 0.36, 0.8, -0.2);
      add(out, hiss(r, 1.1, 4200, 0.1), 0.5, 0.45, 0.35);
      for (let i = 0; i < 9; i++) {
        add(out, modes(0.09, [[between(r, 2200, 4400), 0.018, 1]], r), between(r, 0.6, 1.6), between(r, 0.08, 0.18), between(r, -0.6, 0.6));
      }
      return out;
    },
  },
  impact: {
    label: '피격', group: '무기', level: 0.6, priority: 1, voices: 6, variants: 4, jitter: 0.08,
    render: (r) => {
      const out = mono(0.6);
      add(out, decay(drive(noise(0.2, r), 1.8), 0.028, 0.001), 0, 0.8);
      add(out, modes(0.5, [
        [between(r, 170, 270), 0.09, 0.8], [between(r, 520, 720), 0.07, 0.5],
        [between(r, 1250, 1850), 0.05, 0.35], [between(r, 2600, 3300), 0.03, 0.25],
      ], r), 0, 0.8);
      add(out, thump(140, 55, 0.05), 0, 0.7);
      add(out, decay(crackle(r, 0.35, 220, 2800), 0.09), 0.03, 0.8);
      return out;
    },
  },
  explosion: {
    label: '폭발', group: '무기', level: 0.9, priority: 2, voices: 4, variants: 2, jitter: 0.07,
    render: (r) => {
      const out = stereo(3);
      add(out, decay(drive(noise(0.2, r), 2.5), 0.025, 0.001), 0, 0.8);
      add(out, thump(88, 26, 0.38, 2.8), 0, 1);
      for (const pan of [-0.7, 0.7]) {
        const blast = filter(noise(2.2, r), 'lowpass', sweep(5200, 220, 1.2), 0.8);
        add(out, decay(drive(blast, 1.5), 0.42, 0.004), 0, 0.8, pan);
        const rumble = filter(brown(2.8, r), 'lowpass', sweep(420, 70, 2.5));
        add(out, shape(tremble(rumble, between(r, 7, 12), 0.5), line([[0, 0], [0.08, 1], [1.2, 0.55], [2.8, 0]])), 0.02, 1.2, pan);
      }
      add(out, shape(crackle(r, 1.9, 120, 2100), line([[0, 1], [1.9, 0]])), 0.08, 0.7);
      reverb(out, 1.5, 0.2);
      return out;
    },
  },
} satisfies Record<string, SoundDef>;
