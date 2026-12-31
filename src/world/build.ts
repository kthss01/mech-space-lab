import type * as THREE from 'three';
import type { World, WorldId } from '../core/types';
import { createWorld } from '.';
import { bakePlanet } from './planet';
import { buildSpaceWorld } from './space';
import { buildSurfaceWorld } from './surface';
import { terrainTextures } from './terrainMaterial';

/**
 * createWorld를 여러 프레임에 나눠 실행하는 버전. next()를 한 번 부를 때마다 한 조각씩 만든다.
 * focus는 지표에서 처음 지형을 채울 위치다.
 */
export function* buildWorld(id: WorldId, renderer: THREE.WebGLRenderer, focus?: THREE.Vector3): Generator<void, World> {
  if (id === 'space') return yield* buildSpaceWorld(renderer);
  if (id === 'rocky' || id === 'desert') return yield* buildSurfaceWorld(id, renderer, focus);
  return createWorld(id, renderer);
}

/** 조각 생성기를 한 번에 끝낸다 */
export function drain<T>(steps: Generator<void, T>): T {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/** 지표가 함께 쓰는 천체 큐브맵과 텍스처를 로딩 화면에서 미리 만든다. 게임 중에는 굽지 않는다 */
export function prebakeSurfaces(renderer: THREE.WebGLRenderer): void {
  terrainTextures(renderer);
  bakePlanet(renderer, 'desert', 512);
  bakePlanet(renderer, 'moon', 512);
  bakePlanet(renderer, 'moon', 256);
  bakePlanet(renderer, 'rocky', 256);
}
