/**
 * 메카의 상태 변화를 보고 동작음을 낼 때를 정한다. mode, clip, speed, boosting만 읽는다.
 */
import type { MechClip, MechState, VehicleSpec } from '../core/types';
import type { SoundName } from './sounds';

/** 클립 한 주기의 길이(초). assets/mech/scripts/rig.py의 24프레임·20프레임(30fps) */
const WALK_PERIOD = 24 / 30;
const RUN_PERIOD = 20 / 30;

export type Emit = (name: SoundName, volume: number, pan: number) => void;

const inAir = (s: Readonly<MechState>): boolean => s.mode !== 'ground' || s.clip === 'Jump' || s.clip === 'Fall';

export function createFoley(emit: Emit) {
  let clip: MechClip | null = null;
  let mode: MechState['mode'] = 'ground';
  let airborne = false;
  let boosting = false;
  let speed = 0;
  let airTime = 0;
  /** 걸음 주기 안의 위치. 0과 0.5에서 발이 닿는다(animator.ts와 같은 방식으로 흐른다) */
  let phase = 0;
  let ground: NonNullable<VehicleSpec['ground']> | undefined;

  return {
    setVehicle(spec: VehicleSpec): void {
      ground = spec.ground;
    },
    /** 월드가 바뀌거나 조종을 멈춘 동안에는 직전 상태를 잊는다 */
    reset(): void {
      clip = null;
    },
    update(dt: number, state: Readonly<MechState>): void {
      const air = inAir(state);
      if (clip === null) {
        clip = state.clip;
        mode = state.mode;
        airborne = air;
        boosting = state.boosting;
        speed = state.speed;
        airTime = 0;
        phase = 0;
        return;
      }
      const changed = state.clip !== clip;

      if (state.mode === 'ground') {
        if (state.clip === 'Jump' && changed && !airborne) emit('jump', 1, 0);
        if (airborne && !air) {
          // 아주 잠깐 뜬 것은 가벼운 걸음으로, 높이 떨어질수록 크게
          if (airTime < 0.22) emit('step', 0.5, 0);
          else emit('land', Math.min(1.2, 0.55 + speed / 40), 0);
        }
      }
      if (mode === 'ground' && state.mode === 'air') emit('flightStart', 1, 0);
      else if (mode === 'air' && state.mode === 'ground' && air) emit('flightEnd', 1, 0);
      if (changed && state.mode !== 'ground') {
        if (state.clip === 'Fly' && clip === 'Hover') emit('wingOpen', 1, 0);
        else if (state.clip === 'Hover' && clip === 'Fly') emit('wingClose', 1, 0);
      }
      if (state.boosting && !boosting && state.mode !== 'ground') emit('boostKick', 1, 0);

      if (state.mode === 'ground' && (state.clip === 'Walk' || state.clip === 'Run') && ground) {
        const running = state.clip === 'Run';
        const clipSpeed = running ? ground.runClip : ground.walkClip;
        const period = running ? RUN_PERIOD : WALK_PERIOD;
        if (changed) phase = 0;
        const before = phase;
        phase += (dt * Math.max(0.4, state.speed / clipSpeed)) / period;
        if (Math.floor(phase * 2) > Math.floor(before * 2)) {
          const left = Math.floor(phase * 2) % 2 === 0;
          emit(running ? 'stepRun' : 'step', 1, left ? -0.18 : 0.18);
        }
        // 다리를 앞으로 옮기는 중간에 관절이 돈다
        if (Math.floor(phase * 2 + 0.5) > Math.floor(before * 2 + 0.5)) emit('servo', running ? 1 : 0.8, 0);
        phase %= 1;
      }

      airTime = air ? airTime + dt : 0;
      clip = state.clip;
      mode = state.mode;
      airborne = air;
      boosting = state.boosting;
      speed = state.speed;
    },
  };
}
