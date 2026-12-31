import * as THREE from 'three';
import type { SurfaceId, World } from '../core/types';
import { drain } from './build';
import { createClouds } from './clouds';
import { createSunLight, Disposer } from './common';
import { createHeightFn } from './heightfield';
import { createLandmarks } from './landmarks';
import { createDrift, createDust } from './particles';
import { createScatter } from './scatter';
import { createStructures } from './structures';
import { ATMOSPHERES, createSurfaceSky } from './surfaceSky';
import { createTerrain } from './terrain';
import { createTerrainMaterial } from './terrainMaterial';

export function createSurfaceWorld(id: SurfaceId, renderer: THREE.WebGLRenderer): World {
  return drain(buildSurfaceWorld(id, renderer));
}

/** 무거운 단계 사이에서 yield해 여러 프레임에 나눠 만든다. focus는 처음 지형을 채울 위치 */
export function* buildSurfaceWorld(
  id: SurfaceId, renderer: THREE.WebGLRenderer, focus = new THREE.Vector3(0, 60, 0),
): Generator<void, World> {
  const rocky = id === 'rocky';
  const disposer = new Disposer();
  const scene = new THREE.Scene();
  const atmo = ATMOSPHERES[id];
  const fog = new THREE.FogExp2(atmo.horizon, atmo.fogDensity);
  scene.fog = fog;
  scene.environmentIntensity = rocky ? 0.7 : 0.45;
  scene.add(createSurfaceSky(renderer, disposer, id, atmo));
  yield;

  const sun = createSunLight(atmo.sunColor, atmo.sunIntensity, atmo.sunDir);
  // 카메라 쪽에서 비추는 보조광
  const fill = new THREE.DirectionalLight(rocky ? 0x8fa8e8 : 0xb8b0e0, rocky ? 0.8 : 0.55);
  fill.position.set(-0.5, 0.4, -0.75);
  const ambient = rocky ? new THREE.HemisphereLight(0x6f8cc0, 0x241c18, 0.55) : new THREE.HemisphereLight(0xa8a8e0, 0x8a4a28, 0.4);
  scene.add(sun.light, sun.light.target, fill, ambient);

  const height = createHeightFn(id);
  const material = createTerrainMaterial(renderer, disposer, id, atmo);
  yield;
  const terrain = createTerrain(disposer, scene, height, material);
  const spawn = new THREE.Vector3(0, 60, 0);
  yield* terrain.prefill(focus);
  terrain.update(focus, true);
  yield;
  const scatter = createScatter(disposer, scene, id, terrain.groundHeight, material);
  scatter.update(focus, true);
  yield;
  const landmarks = yield* createLandmarks(disposer, scene, id, height, material);
  yield;
  const structures = createStructures(disposer, scene, id, height, material);
  yield* structures.build();
  const clouds = createClouds(disposer, scene, id, atmo);
  const dust = rocky
    ? createDust(disposer, 700, new THREE.Color(0.25, 0.4, 0.6), 0.09, 0.5, new THREE.Vector3(1.6, 0.1, 0.7))
    : createDust(disposer, 2600, new THREE.Color(0.85, 0.52, 0.25), 0.16, 0.5, new THREE.Vector3(-9, 0.2, 4));
  const drift = rocky
    ? createDrift(disposer, 70, new THREE.Color(0.13, 0.18, 0.27), 7, 0.28, new THREE.Vector2(3, 1.4), terrain.groundHeight)
    : createDrift(disposer, 220, new THREE.Color(0.78, 0.45, 0.2), 8, 0.4, new THREE.Vector2(-11, 5), terrain.groundHeight);
  scene.add(dust.points, drift.points);

  const normal = new THREE.Vector3();
  let time = 0;
  let first = true;
  return {
    id, name: rocky ? '카르곤 지표' : '사하르 지표', kind: 'surface', scene,
    gravity: rocky ? 9 : 12, exitAltitude: 600, destinations: structures.destinations,
    spawn: { position: spawn.clone(), yaw: 0 },
    groundHeight: terrain.groundHeight,
    resolveCollision(position, radius) {
      const a = scatter.collide(position, radius, normal);
      const b = landmarks.collide(position, radius, normal);
      const c = structures.collide(position, radius, normal);
      return a || b || c ? normal : null;
    },
    update(dt, at, camera) {
      time += dt;
      // 진입 직후에는 도착 지점 기준으로 모두 갱신한다
      terrain.update(at, first);
      scatter.update(at, first);
      first = false;
      sun.follow(at);
      landmarks.update(time);
      structures.update(time, camera);
      clouds.update(time, camera);
      drift.update(time, at);
      dust.uniforms.uTime.value = time;
    },
    dispose() {
      sun.light.dispose();
      disposer.dispose();
    },
  };
}
