/** AudioContext, 마스터 압축, 동시 재생 제한, 카메라 기준 위치 소리, 음량 저장을 맡는다 */
import { SOUNDS, soundBuffer, type SoundName } from './sounds';

export interface Point {
  x: number;
  y: number;
  z: number;
}

export interface PlayOptions {
  /** 월드 좌표. 주면 카메라 기준 방향과 거리에 따라 들린다 */
  position?: Point;
  /** 0..1.5 */
  volume?: number;
  /** 재생 속도(높이도 함께 변한다) */
  rate?: number;
  /** 멈출 때까지 반복. 반환한 핸들의 stop()으로 끈다 */
  loop?: boolean;
  /** 몇 초 뒤에 시작할지 */
  delay?: number;
  /** 이 거리까지는 줄어들지 않는다(m). 먼 거리의 큰 폭발은 늘려 쓴다 */
  refDistance?: number;
  /** -1..1. position이 없을 때만 쓴다 */
  pan?: number;
}

export interface SoundHandle {
  stop(fade?: number): void;
  setVolume(volume: number): void;
  setPosition(position: Point): void;
}

export interface Mix {
  /** 한 번 울리는 소리 */
  sfx: GainNode;
  /** 추진기, 바람, 배경음처럼 이어지는 소리 */
  bed: GainNode;
  /** 사용자 음량 */
  user: GainNode;
}

/** 이어지는 소리는 한 번 울리는 소리, 특히 사출음을 덮지 않게 낮춘다 */
const BED_LEVEL = 0.4;

/** 소리가 겹쳐도 찢어지지 않게 압축한 뒤 부드럽게 상한을 건다 */
export function buildMix(ctx: BaseAudioContext, volume = 1): Mix {
  const sfx = ctx.createGain();
  const bed = ctx.createGain();
  const trim = ctx.createGain();
  trim.gain.value = 0.7; // 압축기가 자동으로 올리는 음량을 상쇄한다
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -12;
  compressor.knee.value = 8;
  compressor.ratio.value = 5;
  compressor.attack.value = 0.004;
  compressor.release.value = 0.22;
  const half = ctx.createGain();
  half.gain.value = 0.5;
  const limiter = ctx.createWaveShaper();
  const curve = new Float32Array(2049);
  for (let i = 0; i < curve.length; i++) {
    const v = ((i / (curve.length - 1)) * 2 - 1) * 2;
    const a = Math.abs(v);
    curve[i] = Math.sign(v) * (a <= 0.7 ? a : 0.7 + 0.27 * Math.tanh((a - 0.7) / 0.27));
  }
  limiter.curve = curve;
  const user = ctx.createGain();
  user.gain.value = volume;
  sfx.connect(trim);
  const bedLevel = ctx.createGain();
  bedLevel.gain.value = BED_LEVEL;
  bed.connect(bedLevel).connect(trim);
  trim.connect(compressor).connect(half).connect(limiter).connect(user).connect(ctx.destination);
  return { sfx, bed, user };
}

const MAX_VOICES = 24;
const REF_DISTANCE = 35;
const VOLUME_KEY = 'mech-space-lab.audio';

interface Voice {
  name: SoundName;
  priority: number;
  source: AudioBufferSourceNode;
  gain: GainNode;
  volume: number;
  refDistance: number;
  position: Point | null;
  filter: BiquadFilterNode | null;
  panner: StereoPannerNode | null;
  done: boolean;
}

function loadSettings(): { volume: number; muted: boolean } {
  try {
    const saved = JSON.parse(localStorage.getItem(VOLUME_KEY) ?? '{}') as { volume?: number; muted?: boolean };
    const volume = typeof saved.volume === 'number' ? Math.min(1, Math.max(0, saved.volume)) : 0.7;
    return { volume, muted: saved.muted === true };
  } catch {
    return { volume: 0.7, muted: false };
  }
}

export const settings = loadSettings();
const listeners = new Set<() => void>();
export const onSettings = (fn: () => void): void => void listeners.add(fn);

let ctx: AudioContext | null = null;
let mix: Mix | null = null;
let resumedAt = -Infinity;
let onReady: ((ctx: AudioContext, mix: Mix) => void) | null = null;
const voices: Voice[] = [];
const lastPlayed = new Map<SoundName, number>();
const ear = { x: 0, y: 0, z: 0, rx: 1, ry: 0, rz: 0 };

/** 최근에 요청한 소리 이름. 시험할 때 읽는다 */
export const history: SoundName[] = [];

export const audioState = () => ({ context: ctx?.state ?? 'none', voices: voices.length });

const target = (): number => (settings.muted ? 0 : settings.volume * settings.volume);

export function setVolume(volume: number, muted = settings.muted): void {
  settings.volume = Math.min(1, Math.max(0, volume));
  settings.muted = muted;
  if (ctx && mix) mix.user.gain.setTargetAtTime(target(), ctx.currentTime, 0.03);
  try {
    localStorage.setItem(VOLUME_KEY, JSON.stringify(settings));
  } catch { /* 저장이 막혀도 동작한다 */ }
  for (const fn of listeners) fn();
}

/**
 * 브라우저의 자동 재생 제한 때문에 첫 입력 뒤에 소리를 켠다.
 * 소리 장치를 처음 여는 데 0.3초 넘게 걸리고 그동안 화면이 멈추므로, 장치는 로딩 중에 미리 열어 둔다.
 * 창이 가려지면 멈추고 다시 보이면 이어 간다.
 */
export function installAudio(ready: (ctx: AudioContext, mix: Mix) => void): void {
  onReady = ready;
  if (ctx && mix) ready(ctx, mix);
  const openDevice = (): AudioContext | null => {
    try {
      return new AudioContext({ latencyHint: 'interactive' });
    } catch {
      return null;
    }
  };
  let device = openDevice();
  const unlock = (): void => {
    // 입력으로 인정되기 전에 소리를 내면 브라우저가 경고를 낸다
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    if (!ctx) {
      ctx = device ??= openDevice();
      if (!ctx) return;
      mix = buildMix(ctx, target());
      onReady?.(ctx, mix);
    }
    if (ctx.state !== 'running' && !document.hidden) {
      resumedAt = performance.now();
      void ctx.resume().catch(() => {});
    }
  };
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click']) addEventListener(type, unlock, { capture: true });
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    void (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => {});
  });
}

function release(voice: Voice, fade: number): void {
  if (voice.done || !ctx) return;
  voice.done = true;
  const now = ctx.currentTime;
  voice.gain.gain.cancelScheduledValues(now);
  voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
  voice.gain.gain.linearRampToValueAtTime(0, now + fade);
  voice.source.stop(now + fade + 0.01);
  const i = voices.indexOf(voice);
  if (i >= 0) voices.splice(i, 1);
}

/** 카메라에서 본 방향과 거리로 좌우, 음량, 먹먹함을 정한다 */
function spatialize(voice: Voice, instant: boolean): void {
  if (!ctx || !voice.position || !voice.panner || !voice.filter) return;
  const dx = voice.position.x - ear.x;
  const dy = voice.position.y - ear.y;
  const dz = voice.position.z - ear.z;
  const d = Math.hypot(dx, dy, dz);
  const over = Math.max(0, d - voice.refDistance);
  const gain = voice.volume * (voice.refDistance / (voice.refDistance + 0.7 * over));
  const pan = d > 0.001 ? Math.max(-1, Math.min(1, (dx * ear.rx + dy * ear.ry + dz * ear.rz) / d)) * 0.85 : 0;
  const cutoff = Math.max(900, 20000 * (voice.refDistance / (voice.refDistance + over * 0.5)));
  if (instant) {
    voice.gain.gain.value = gain;
    voice.panner.pan.value = pan;
    voice.filter.frequency.value = cutoff;
  } else {
    const now = ctx.currentTime;
    voice.gain.gain.setTargetAtTime(gain, now, 0.05);
    voice.panner.pan.setTargetAtTime(pan, now, 0.05);
    voice.filter.frequency.setTargetAtTime(cutoff, now, 0.05);
  }
}

/** 매 프레임 카메라 위치를 알려 준다. matrixWorld의 첫 열이 오른쪽 방향이다 */
export function listen(matrixWorld: ArrayLike<number>): void {
  ear.rx = matrixWorld[0];
  ear.ry = matrixWorld[1];
  ear.rz = matrixWorld[2];
  ear.x = matrixWorld[12];
  ear.y = matrixWorld[13];
  ear.z = matrixWorld[14];
  for (const v of voices) if (v.position) spatialize(v, false);
}

/** 이어지는 소리를 잠시 죽인다. 사출 직전의 정적에 쓴다 */
export function hush(seconds: number): void {
  if (!ctx || !mix) return;
  const now = ctx.currentTime;
  mix.bed.gain.cancelScheduledValues(now);
  mix.bed.gain.setTargetAtTime(0, now, 0.04);
  mix.bed.gain.setTargetAtTime(1, now + seconds, 0.25);
}

/**
 * 소리를 한 번 낸다(loop면 계속). 아직 첫 입력이 없거나 창이 가려져 낼 수 없으면 null.
 */
export function play(name: SoundName, options: PlayOptions = {}): SoundHandle | null {
  const def = SOUNDS[name];
  if (!def) {
    console.warn(`없는 효과음: ${name}`);
    return null;
  }
  history.push(name);
  if (history.length > 200) history.shift();
  if (!ctx || !mix) return null;
  const loop = options.loop === true;
  // 멈춘 상태에서 쌓인 소리는 나중에 한꺼번에 터지므로 버린다
  if (!loop && (document.hidden || (ctx.state !== 'running' && performance.now() - resumedAt > 1000))) return null;

  const now = performance.now();
  if (!loop && !options.delay && now - (lastPlayed.get(name) ?? -Infinity) < 25) return null;
  lastPlayed.set(name, now);

  const priority = def.priority ?? 1;
  const same = voices.filter((v) => v.name === name);
  if (same.length >= (def.voices ?? 3)) release(same[0], 0.04);
  if (voices.length >= MAX_VOICES) {
    let victim = voices[0];
    for (const v of voices) if (v.priority < victim.priority) victim = v;
    if (victim.priority > priority) return null;
    release(victim, 0.04);
  }

  const source = ctx.createBufferSource();
  source.buffer = soundBuffer(name, Math.floor(Math.random() * (def.variants ?? 1)));
  source.loop = loop;
  const jitter = def.jitter ?? 0;
  source.playbackRate.value = (options.rate ?? 1) * (1 + (Math.random() * 2 - 1) * jitter);
  const gain = ctx.createGain();
  const volume = options.volume ?? 1;
  gain.gain.value = volume;
  source.connect(gain);

  const voice: Voice = {
    name, priority, source, gain, volume,
    refDistance: options.refDistance ?? REF_DISTANCE,
    position: options.position ? { ...options.position } : null,
    filter: null, panner: null, done: false,
  };
  if (voice.position) {
    voice.filter = ctx.createBiquadFilter();
    voice.filter.type = 'lowpass';
    voice.panner = ctx.createStereoPanner();
    gain.connect(voice.filter).connect(voice.panner).connect(mix.sfx);
    spatialize(voice, true);
  } else if (options.pan) {
    const panner = ctx.createStereoPanner();
    panner.pan.value = options.pan;
    gain.connect(panner).connect(mix.sfx);
  } else {
    gain.connect(mix.sfx);
  }

  voices.push(voice);
  source.onended = () => {
    voice.done = true;
    const i = voices.indexOf(voice);
    if (i >= 0) voices.splice(i, 1);
    gain.disconnect();
  };
  source.start(ctx.currentTime + (options.delay ?? 0));

  return {
    stop: (fade = 0.15) => release(voice, fade),
    setVolume(v) {
      voice.volume = v;
      if (voice.position) spatialize(voice, false);
      else if (ctx && !voice.done) voice.gain.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
    },
    setPosition(p) {
      if (!voice.position) return;
      voice.position = { x: p.x, y: p.y, z: p.z };
      spatialize(voice, false);
    },
  };
}
