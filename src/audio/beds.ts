/**
 * 상태를 따라 계속 이어지는 소리: 추진기, 대기권 바람, 장소별 배경음.
 * 잡음 반복 버퍼와 발진기를 실시간 필터에 통과시켜 만든다.
 */
import type { WorldId } from '../core/types';
import { add, brown, crossLoop, decay, filter, modes, mono, noise, rng, reverb, silence, wrap, type Channels } from './dsp';
import { toBuffer } from './sounds';

export interface Motion {
  /** 추진 세기 0..1 */
  throttle: number;
  boosting: boolean;
  /** m/s */
  speed: number;
}

export interface Beds {
  setMotion(motion: Motion): void;
  setPlace(place: WorldId): void;
}

const buffers = new Map<string, AudioBuffer>();
function cached(key: string, make: () => Channels): AudioBuffer {
  let b = buffers.get(key);
  if (!b) buffers.set(key, (b = toBuffer(make())));
  return b;
}

/** 길이를 서로 다르게 해 반복되는 느낌을 줄인다 */
const white = () => cached('white', () => crossLoop([noise(3.3, rng(21))], 0.3));
const rumble = () => cached('rumble', () => crossLoop([brown(4.7, rng(22))], 0.5));
/** 사막의 모래알 */
const grains = () => cached('grains', () => {
  const r = rng(23);
  const x = silence(5);
  for (let k = 0; k < 1400; k++) {
    const start = Math.floor(r() * (x.length - 80));
    const amp = r() * r();
    for (let i = 0; i < 60; i++) x[start + i] += amp * (1 - i / 60) * (r() * 2 - 1);
  }
  return [filter(x, 'highpass', 2500)];
});
/** 기지 어딘가에서 일하는 기계: 압축기 박동과 먼 금속음 */
const machinery = () => cached('machinery', () => {
  const r = rng(24);
  const sec = 8;
  const out = mono(sec + 1.5);
  for (let i = 0; i < 8; i++) add(out, decay(filter(noise(0.5, r), 'lowpass', 320), 0.12, 0.03), i, 0.7);
  for (const [when, pitch] of [[1.6, 1], [4.3, 0.72], [6.9, 1.34]]) {
    add(out, modes(1, [[231 * pitch, 0.2, 1], [587 * pitch, 0.14, 0.5], [1310 * pitch, 0.08, 0.25]], r), when, 0.35);
  }
  reverb(out, 1.6, 0.9);
  return wrap(out, sec);
});

export function createBeds(ctx: BaseAudioContext, out: AudioNode): Beds {
  const gain = (value: number, to: AudioNode): GainNode => {
    const g = ctx.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  };
  const biquad = (type: BiquadFilterType, freq: number, q: number, to: AudioNode): BiquadFilterNode => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(to);
    return f;
  };
  const loop = (buffer: AudioBuffer, to: AudioNode, rate = 1): AudioBufferSourceNode => {
    const s = ctx.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.playbackRate.value = rate;
    s.connect(to);
    s.start(0, Math.random() * buffer.duration);
    return s;
  };
  const tone = (type: OscillatorType, freq: number, to: AudioNode): OscillatorNode => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.connect(to);
    o.start();
    return o;
  };

  // 추진기: 저음 분사, 중음 분사, 터빈 회전음, 부스트 굉음
  const lowGain = gain(0, out);
  const lowPass = biquad('lowpass', 160, 0.9, lowGain);
  const jetGain = gain(0, out);
  const jetBand = biquad('bandpass', 700, 0.8, jetGain);
  const whineGain = gain(0, out);
  const whinePass = biquad('lowpass', 500, 2, whineGain);
  const boostGain = gain(0, out);
  const boostPass = biquad('lowpass', 2600, 0.7, boostGain);
  const flutter = gain(1, boostPass);
  const flutterDepth = ctx.createGain();
  flutterDepth.gain.value = 0.35;
  flutterDepth.connect(flutter.gain);
  tone('sine', 17, flutterDepth);
  loop(rumble(), lowPass);
  loop(white(), jetBand);
  loop(white(), flutter, 0.6);
  const whineA = tone('sawtooth', 70, whinePass);
  const whineB = tone('sawtooth', 70.6, whinePass);
  const subGain = gain(0, out);
  const sub = tone('sine', 42, subGain);

  // 대기권 바람
  const windGain = gain(0, out);
  const windBand = biquad('bandpass', 300, 0.7, windGain);
  const airGain = gain(0, out);
  const airPass = biquad('highpass', 2800, 0.7, airGain);
  loop(white(), windBand, 0.9);
  loop(white(), airPass, 1.1);

  let place: WorldId | null = null;
  let current: { level: GainNode; sources: AudioScheduledSourceNode[] } | null = null;

  /** 느리게 오르내리는 값을 param에 더한다. 주기가 다른 둘을 겹쳐 돌풍처럼 만든다 */
  const sway = (param: AudioParam, depth: number, rate: number, sources: AudioScheduledSourceNode[]): void => {
    for (const [r, d] of [[rate, depth * 0.65], [rate * 2.7, depth * 0.35]]) {
      const g = ctx.createGain();
      g.gain.value = d;
      g.connect(param);
      sources.push(tone('sine', r, g));
    }
  };

  function buildPlace(id: WorldId, level: GainNode): AudioScheduledSourceNode[] {
    const sources: AudioScheduledSourceNode[] = [];
    const noiseBed = (buffer: AudioBuffer, type: BiquadFilterType, freq: number, q: number, value: number, rate = 1) => {
      const g = gain(value, level);
      const f = biquad(type, freq, q, g);
      sources.push(loop(buffer, f, rate));
      return { g, f };
    };
    const drone = (freq: number, value: number) => {
      const g = gain(value, level);
      sources.push(tone('sine', freq, g));
      return g;
    };
    if (id === 'space') {
      // 낮은 울림: 조금 어긋난 저음 둘이 천천히 맥놀이한다
      drone(55, 0.09);
      drone(55.35, 0.07);
      sway(drone(82.6, 0.035).gain, 0.025, 0.043, sources);
      noiseBed(rumble(), 'lowpass', 120, 0.7, 0.22, 0.7);
      const air = noiseBed(white(), 'bandpass', 900, 6, 0.006, 0.5);
      sway(air.f.frequency, 300, 0.031, sources);
    } else if (id === 'rocky') {
      // 카르곤: 바위 틈을 지나며 우는 바람
      const body = noiseBed(white(), 'bandpass', 420, 1.1, 0.13);
      sway(body.f.frequency, 170, 0.071, sources);
      sway(body.g.gain, 0.07, 0.089, sources);
      const whistle = noiseBed(white(), 'bandpass', 940, 16, 0.075, 0.8);
      sway(whistle.f.frequency, 150, 0.113, sources);
      sway(whistle.g.gain, 0.07, 0.057, sources);
      noiseBed(rumble(), 'lowpass', 200, 0.7, 0.3);
    } else if (id === 'desert') {
      // 사하르: 모래가 쓸리는 소리
      const sand = noiseBed(white(), 'bandpass', 3100, 0.8, 0.14);
      sway(sand.f.frequency, 900, 0.097, sources);
      sway(sand.g.gain, 0.095, 0.081, sources);
      const grit = noiseBed(grains(), 'highpass', 2500, 0.7, 0.45);
      sway(grit.g.gain, 0.32, 0.081, sources);
      const wind = noiseBed(white(), 'bandpass', 260, 0.9, 0.3, 0.7);
      sway(wind.f.frequency, 90, 0.049, sources);
      sway(wind.g.gain, 0.13, 0.063, sources);
    } else {
      // 기지: 전원 윙윙거림, 환풍기, 작업 기계
      drone(60, 0.095);
      drone(120.2, 0.035);
      drone(180, 0.012);
      noiseBed(white(), 'lowpass', 520, 0.7, 0.1, 0.6);
      noiseBed(machinery(), 'lowpass', 2400, 0.7, 0.45);
    }
    return sources;
  }

  return {
    setPlace(id) {
      if (id === place) return;
      place = id;
      const now = ctx.currentTime;
      if (current) {
        const old = current;
        old.level.gain.setTargetAtTime(0, now, 0.35);
        for (const s of old.sources) s.stop(now + 2);
        setTimeout(() => old.level.disconnect(), 2500);
      }
      const level = gain(0, out);
      level.gain.setTargetAtTime(1, now, 0.4);
      current = { level, sources: buildPlace(id, level) };
    },
    setMotion({ throttle, boosting, speed }) {
      const now = ctx.currentTime;
      const set = (p: AudioParam, v: number, tau = 0.12) => p.setTargetAtTime(v, now, tau);
      const t = throttle < 0.01 ? 0 : Math.min(1, throttle);
      const b = boosting ? 1 : 0;
      // 추력이 셀수록 굵고 높아진다
      set(lowGain.gain, t * (0.34 + b * 0.22));
      set(lowPass.frequency, 110 + t * 260 + b * 240);
      set(jetGain.gain, t * t * (0.1 + b * 0.06));
      set(jetBand.frequency, 420 + t * 900 + b * 800);
      set(whineGain.gain, t * 0.042);
      set(whinePass.frequency, 260 + t * 700 + b * 900);
      set(whineA.frequency, 58 + t * 74 + b * 52, 0.25);
      set(whineB.frequency, 58.7 + t * 75 + b * 53, 0.25);
      set(boostGain.gain, b * 0.16, b ? 0.08 : 0.3);
      set(sub.frequency, 34 + t * 16 + b * 12);
      set(subGain.gain, t * (0.09 + b * 0.09));
      // 바람은 속도에 비례한다. 우주에는 없다
      const air = place === 'rocky' || place === 'desert' ? Math.min(1, speed / 140) : 0;
      set(windGain.gain, Math.pow(air, 1.2) * 0.55, 0.2);
      set(windBand.frequency, 240 + air * 1100, 0.2);
      set(airGain.gain, air * air * 0.14, 0.2);
    },
  };
}
