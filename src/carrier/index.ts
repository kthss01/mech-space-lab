import type * as THREE from 'three';
import { createBaseWorld } from '../base';
import type { World } from '../core/types';

/** 우주전함 해태 내부 격납고. 전용 격납고가 완성될 때까지 우주 기지의 내부를 빌려 쓴다 */
export function createCarrierWorld(renderer: THREE.WebGLRenderer): World {
  return { ...createBaseWorld(renderer), id: 'carrier', name: '전함 해태 격납고' };
}
