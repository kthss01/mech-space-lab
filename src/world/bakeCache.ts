import type * as THREE from 'three';
import { Disposer } from './common';

/**
 * 행성·성운 큐브맵은 결정적이므로 한 번만 굽고 월드를 다시 만들 때 재사용한다.
 * 개수가 정해져 있어 왕복해도 GPU 메모리가 늘지 않는다.
 */
const cache = new WeakMap<THREE.WebGLRenderer, Map<string, unknown>>();
/** 캐시된 렌더 타깃은 앱이 끝날 때까지 유지한다 */
const persistent = new Disposer();

export function cachedBake<T>(renderer: THREE.WebGLRenderer, key: string, bake: (keep: Disposer) => T): T {
  let map = cache.get(renderer);
  if (!map) cache.set(renderer, (map = new Map()));
  if (!map.has(key)) map.set(key, bake(persistent));
  return map.get(key) as T;
}
