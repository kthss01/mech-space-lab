/** 모든 소리의 목록. 새 소리는 분류 파일에 항목을 더하면 여기에 자동으로 들어온다 */
import { finish, rng, SR, type Channels } from '../dsp';
import { BOARDING_SOUNDS, UI_SOUNDS } from './boarding';
import { COMBAT_SOUNDS } from './combat';
import type { SoundDef } from './def';
import { ENEMY_SOUNDS } from './enemy';
import { LAUNCH_SOUNDS } from './launch';
import { MECH_SOUNDS } from './mech';
import { MELEE_SOUNDS } from './melee';
import { TRAVEL_SOUNDS } from './travel';

export type { SoundDef };

const all = {
  ...LAUNCH_SOUNDS,
  ...BOARDING_SOUNDS,
  ...COMBAT_SOUNDS,
  ...ENEMY_SOUNDS,
  ...MELEE_SOUNDS,
  ...TRAVEL_SOUNDS,
  ...MECH_SOUNDS,
  ...UI_SOUNDS,
};

export type SoundName = keyof typeof all;
export const SOUNDS: Readonly<Record<SoundName, SoundDef>> = all;
export const SOUND_NAMES = Object.keys(all) as SoundName[];

const cache = new Map<string, AudioBuffer>();

/** 처음 쓸 때 파형을 만들어 두고 다시 쓴다. AudioContext 없이도 만들 수 있다 */
export function soundBuffer(name: SoundName, variant = 0): AudioBuffer {
  const key = `${name}:${variant}`;
  let buffer = cache.get(key);
  if (!buffer) {
    const def = SOUNDS[name];
    let seed = 7 + variant * 101;
    for (const c of name) seed = (seed * 31 + c.charCodeAt(0)) | 0;
    buffer = toBuffer(finish(def.render(rng(seed)), def.level, def.loop));
    cache.set(key, buffer);
  }
  return buffer;
}

export function toBuffer(channels: Channels): AudioBuffer {
  const buffer = new AudioBuffer({ numberOfChannels: channels.length, length: channels[0].length, sampleRate: SR });
  channels.forEach((ch, i) => buffer.getChannelData(i).set(ch));
  return buffer;
}

/** 게임이 멈칫하지 않도록 틈틈이 하나씩 미리 만든다. 사출 소리가 목록 앞이라 먼저 준비된다 */
export function prerenderAll(): void {
  const queue = SOUND_NAMES.flatMap((name) => Array.from({ length: SOUNDS[name].variants ?? 1 }, (_, v) => [name, v] as const));
  const next = (): void => {
    const item = queue.shift();
    if (!item) return;
    soundBuffer(item[0], item[1]);
    setTimeout(next, 30);
  };
  setTimeout(next, 200);
}
