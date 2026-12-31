/**
 * 효과음. 게임 루프에서는 createAudio().update()만 부르고,
 * 사건이 있는 곳에서는 play('이름')을 부른다. 호출 지점은 docs/audio.md에 있다.
 */
import type * as THREE from 'three';
import type { MechState, VehicleSpec, WorldId } from '../core/types';
import { VEHICLES } from '../vehicles/registry';
import { createBeds, type Beds } from './beds';
import { createVolumeControl } from './controls';
import { audioState, history, hush, installAudio, listen, play, setVolume } from './engine';
import { createFoley } from './foley';
import type { Preview } from './soundboard';
import { prerenderAll } from './sounds';

export { hush, play, setVolume };
export type { PlayOptions, SoundHandle } from './engine';
export type { SoundName } from './sounds';

const SILENT = { throttle: 0, boosting: false, speed: 0 };

export function createAudio() {
  let beds: Beds | null = null;
  let preview: Preview | null = null;
  let place: WorldId | null = null;
  const foley = createFoley((name, volume, pan) => play(name, { volume, pan }));
  foley.setVehicle(VEHICLES[0]);

  installAudio((ctx, mix) => {
    beds = createBeds(ctx, mix.bed);
  });
  createVolumeControl();
  prerenderAll();

  // 시작 화면 등의 버튼. UI 코드를 고치지 않고 여기서 듣는다
  document.addEventListener('click', (e) => {
    if ((e.target as Element).closest?.('.ui-button')) play('uiConfirm');
  }, { capture: true });
  document.addEventListener('pointerover', (e) => {
    const button = (e.target as Element).closest?.('.ui-button');
    if (button && e.pointerType === 'mouse' && !button.contains(e.relatedTarget as Node | null)) play('uiSelect');
  });

  if (import.meta.env.DEV) {
    Object.assign(window, { __audio: { play, hush, history, state: audioState } });
    if (new URLSearchParams(location.search).has('sounds')) {
      void import('./soundboard').then((m) => m.createSoundBoard((p) => (preview = p)));
    }
  }

  return {
    play,
    hush,
    /** 조종하는 기체가 바뀌면 부른다. 걸음 간격을 그 기체의 보폭에 맞춘다 */
    setVehicle(spec: VehicleSpec): void {
      foley.setVehicle(spec);
      foley.reset();
    },
    /**
     * 매 프레임 부른다. state가 null이면(시작 화면, 장소 이동, 탑승 연출 등)
     * 추진기와 동작음을 멈추고 배경음만 남긴다.
     */
    update(dt: number, state: Readonly<MechState> | null, camera: THREE.Camera, world: WorldId): void {
      listen(camera.matrixWorld.elements);
      if (world !== place) {
        place = world;
        foley.reset();
      }
      if (state) foley.update(dt, state);
      else foley.reset();
      beds?.setPlace(preview?.place ?? world);
      beds?.setMotion(preview ?? state ?? SILENT);
    },
  };
}
