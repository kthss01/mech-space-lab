import type * as THREE from 'three';
import type { World, WorldId } from '../core/types';
import { createSpaceWorld } from './space';
import { createSurfaceWorld } from './surface';

export function createWorld(id: WorldId, renderer: THREE.WebGLRenderer): World {
  return id === 'space' ? createSpaceWorld(renderer) : createSurfaceWorld(id, renderer);
}
