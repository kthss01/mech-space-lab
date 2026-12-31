import type * as THREE from 'three';
import { createBaseWorld } from '../base';
import type { World, WorldId } from '../core/types';
import { createSpaceWorld } from './space';
import { createSurfaceWorld } from './surface';

export function createWorld(id: WorldId, renderer: THREE.WebGLRenderer): World {
  if (id === 'base') return createBaseWorld(renderer);
  return id === 'space' ? createSpaceWorld(renderer) : createSurfaceWorld(id, renderer);
}
