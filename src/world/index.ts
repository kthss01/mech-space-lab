import type * as THREE from 'three';
import type { World, WorldId } from '../core/types';
import { createSpaceWorld } from './space';
import { createSurfaceWorld } from './surface';

export function createWorld(id: WorldId, renderer: THREE.WebGLRenderer): World {
  if (id === 'base') throw new Error('우주 기지 내부는 아직 만들지 않았습니다');
  return id === 'space' ? createSpaceWorld(renderer) : createSurfaceWorld(id, renderer);
}
