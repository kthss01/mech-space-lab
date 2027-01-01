/** 적과 전함 포의 소리. 플레이어의 무기보다 낮고 거칠게 만들어 구별한다 */
import { add, between, brown, decay, drive, filter, line, modes, mono, noise, osc, reverb, shape, stereo, sweep } from '../dsp';
import { blip, clank, crackle, thump, tremble, type SoundDef } from './def';

export const ENEMY_SOUNDS = {
  enemyBeam: {
    label: '적 빔', group: '전투', level: 0.5, priority: 1, voices: 4, jitter: 0.06,
    render: (r) => {
      const out = mono(0.6);
      const a = osc(0.45, sweep(880, 90, 0.3), 'saw');
      const ring = osc(0.45, 71, 'square');
      for (let i = 0; i < a.length; i++) a[i] *= 0.65 + 0.45 * ring[i];
      add(out, decay(drive(filter(a, 'lowpass', sweep(5200, 700, 0.35), 1.8), 2.4), 0.11, 0.003), 0, 0.9);
      add(out, decay(filter(noise(0.35, r), 'bandpass', sweep(2600, 500, 0.3), 2), 0.08), 0, 0.7);
      add(out, thump(105, 42, 0.06), 0, 0.7);
      return out;
    },
  },
  enemyHeavy: {
    label: '적 집중 포격', group: '전투', level: 0.65, priority: 2, voices: 4, jitter: 0.05,
    render: (r) => {
      const out = mono(1);
      const a = osc(0.7, sweep(520, 55, 0.45), 'saw');
      add(out, decay(drive(filter(a, 'lowpass', sweep(3600, 420, 0.5), 1.5), 3), 0.18, 0.004), 0, 0.9);
      add(out, decay(filter(noise(0.6, r), 'lowpass', sweep(3800, 500, 0.4)), 0.13), 0, 0.7);
      add(out, thump(82, 30, 0.14, 2.2), 0, 1);
      return out;
    },
  },
  enemyCharge: {
    label: '적 조준', group: '전투', level: 0.34, priority: 2, voices: 3, jitter: 0.03,
    render: (r) => {
      const out = mono(1.05);
      const env = line([[0, 0], [0.2, 0.35], [0.9, 1], [1, 0]]);
      add(out, shape(tremble(filter(osc(1, sweep(210, 760, 1), 'saw'), 'lowpass', sweep(700, 3600, 1), 2.5), 27, 0.6), env), 0, 0.6);
      add(out, shape(filter(noise(1, r), 'bandpass', sweep(900, 4200, 1), 4), env), 0, 0.5);
      return out;
    },
  },
  enemyDash: {
    label: '적 돌진', group: '전투', level: 0.6, priority: 2, voices: 2, jitter: 0.05,
    render: (r) => {
      const out = stereo(1.5);
      const env = line([[0, 0], [0.12, 1], [0.5, 0.7], [1.4, 0]]);
      for (const pan of [-0.5, 0.5]) add(out, shape(filter(noise(1.4, r), 'bandpass', line([[0, 500], [0.35, 2400], [1.4, 350]]), 1.2), env), 0, 1, pan);
      add(out, shape(filter(brown(1.4, r), 'lowpass', 300), env), 0, 1);
      return out;
    },
  },
  enemySlash: {
    label: '적 베기', group: '전투', level: 0.65, priority: 2, voices: 2, jitter: 0.05,
    render: (r) => {
      const out = mono(0.7);
      const hum = drive(filter(osc(0.5, line([[0, 120], [0.14, 260], [0.5, 90]]), 'saw'), 'lowpass', line([[0, 700], [0.14, 4200], [0.5, 500]]), 1.6), 2);
      add(out, shape(hum, line([[0, 0], [0.13, 1], [0.5, 0]])), 0, 0.8);
      add(out, shape(filter(noise(0.4, r), 'bandpass', line([[0, 900], [0.14, 4800], [0.4, 900]]), 2), line([[0, 0], [0.13, 1], [0.4, 0]])), 0, 0.9);
      return out;
    },
  },
  shieldHit: {
    label: '실드 피격', group: '전투', level: 0.6, priority: 2, voices: 3, variants: 2, jitter: 0.06,
    render: (r) => {
      const out = stereo(0.9);
      add(out, modes(0.8, [[between(r, 410, 450), 0.16, 1], [between(r, 980, 1060), 0.12, 0.6], [between(r, 2050, 2300), 0.08, 0.4]], r), 0, 0.6);
      add(out, decay(filter(noise(0.4, r), 'bandpass', sweep(5200, 1100, 0.3), 2), 0.08, 0.002), 0, 0.8, 0.2);
      add(out, thump(150, 60, 0.06), 0, 0.8);
      reverb(out, 0.4, 0.12);
      return out;
    },
  },
  shieldBreak: {
    label: '실드 소진', group: '전투', level: 0.7, priority: 3, voices: 1,
    render: (r) => {
      const out = stereo(1.5);
      add(out, decay(drive(osc(0.9, sweep(1900, 70, 0.7), 'saw'), 1.6), 0.24, 0.002), 0, 0.5);
      add(out, decay(crackle(r, 1.1, 260, 3600), 0.3), 0, 1, -0.3);
      add(out, thump(120, 32, 0.2, 2), 0, 1);
      for (const t of [0.5, 0.68]) add(out, blip(620, 0.05), t, 0.35);
      return out;
    },
  },
  shieldUp: {
    label: '실드 회복', group: '전투', level: 0.35, priority: 1, voices: 1,
    render: (r) => {
      const out = stereo(1.1);
      const env = line([[0, 0], [0.5, 1], [1, 0]]);
      add(out, shape(osc(1, sweep(240, 560, 0.8)), env), 0, 0.7);
      add(out, shape(filter(noise(1, r), 'bandpass', sweep(900, 3000, 0.9), 6), env), 0, 0.6, 0.2);
      return out;
    },
  },
  armorHit: {
    label: '장갑 피격', group: '전투', level: 0.8, priority: 3, voices: 3, variants: 2, jitter: 0.06,
    render: (r) => {
      const out = mono(1);
      add(out, clank(r, between(r, 0.8, 0.95), 1.1), 0, 1);
      add(out, decay(drive(noise(0.3, r), 2.6), 0.045, 0.001), 0, 0.8);
      add(out, thump(98, 30, 0.16, 2.4), 0, 1);
      add(out, decay(crackle(r, 0.7, 180, 2600), 0.18), 0.04, 0.6);
      return out;
    },
  },
  flak: {
    label: '대공포', group: '전투', level: 0.45, priority: 0, voices: 4, variants: 3, jitter: 0.06,
    render: (r) => {
      const out = mono(0.85);
      for (let i = 0; i < 6; i++) {
        const t = i * 0.075;
        add(out, decay(drive(noise(0.07, r), 2.2), 0.01, 0.0008), t, 0.7);
        add(out, thump(between(r, 190, 230), 70, 0.03, 2), t, 0.8);
      }
      add(out, shape(filter(noise(0.8, r), 'lowpass', 900), line([[0, 0], [0.06, 1], [0.45, 0.7], [0.8, 0]])), 0, 0.3);
      return out;
    },
  },
  carrierGun: {
    label: '전함 주포', group: '전투', level: 0.85, priority: 2, voices: 2, variants: 2, jitter: 0.04,
    render: (r) => {
      const out = stereo(2.6);
      const a = osc(1.1, sweep(1300, 48, 0.7), 'saw');
      add(out, decay(drive(filter(a, 'lowpass', sweep(7000, 300, 0.8), 1.3), 2.6), 0.3, 0.004), 0, 0.8);
      add(out, thump(74, 22, 0.42, 2.6), 0, 1);
      for (const pan of [-0.6, 0.6]) add(out, shape(filter(brown(2.4, r), 'lowpass', sweep(600, 80, 2)), line([[0, 0], [0.05, 1], [0.8, 0.5], [2.4, 0]])), 0, 1.2, pan);
      reverb(out, 1.4, 0.2);
      return out;
    },
  },
} satisfies Record<string, SoundDef>;
