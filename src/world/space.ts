import * as THREE from 'three';
import { createCarrierExterior } from '../carrier/exterior';
import type { Destination, World } from '../core/types';
import { createAsteroidBelt, type Sphere } from './asteroids';
import { cachedBake } from './bakeCache';
import { drain } from './build';
import { createSkyDome, createStars, createSunLight, Disposer } from './common';
import { GLSL_KEEP_LOOPS, GLSL_NOISE, rng } from './noise';
import { createPlanet, createRing, renderCube } from './planet';
import { createStation } from './station';

/** 전함 해태의 뱃머리 방향. 시작 지점에서 옆모습이 보인다 */
const CARRIER_YAW = 1.1;

/** 우주의 태양 방향: 스폰 시점의 왼쪽 뒤 */
export const SPACE_SUN = new THREE.Vector3(0.74, 0.36, -0.42).normalize();

/** 성운과 은하수는 한 번만 구워 두고 하늘에서는 샘플링만 한다 */
let nebula: THREE.ShaderMaterial | null = null;

/** 성운을 굽는 재질 */
export function nebulaMaterial(): THREE.ShaderMaterial {
  return nebula ??= new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { uZero: { value: 0 } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      ${GLSL_KEEP_LOOPS}
      ${GLSL_NOISE}
      void main() {
        vec3 d = normalize(vDir);
        vec3 axis = normalize(vec3(0.35, 0.85, 0.25));
        float lat = dot(d, axis);
        vec3 w = d + (vec3(fbm(d * 3.0, 5), fbm(d * 3.0 + 13.0, 5), fbm(d * 3.0 + 29.0, 5)) - 0.5) * 0.9;
        float band = exp(-lat * lat * 14.0);
        float clouds = fbm(w * 5.0, 6);
        float dust = smoothstep(0.45, 0.66, fbm(w * 9.0 + 3.0, 6));
        vec3 col = vec3(0.0015, 0.0022, 0.0055);
        col += mix(vec3(0.05, 0.06, 0.11), vec3(0.13, 0.10, 0.09), smoothstep(0.35, 0.65, fbm(d * 4.0, 4)))
          * band * pow(clouds, 2.0) * 2.4 * (1.0 - dust * 0.85 * exp(-lat * lat * 60.0));
        float n1 = smoothstep(0.46, 0.75, fbm(w * 1.8 + 5.0, 6));
        float n2 = smoothstep(0.50, 0.78, fbm(w * 2.4 + 41.0, 6));
        col += vec3(0.16, 0.035, 0.13) * n1 * n1 * (0.5 + clouds);
        col += vec3(0.012, 0.10, 0.15) * n2 * n2 * (0.5 + clouds);
        // 흐린 잔별
        col += vec3(0.5, 0.55, 0.7) * pow(vnoise(d * 420.0), 22.0) * (0.25 + band);
        gl_FragColor = vec4(sqrt(col), 1.0);
      }`,
  });
}

export function createSpaceWorld(renderer: THREE.WebGLRenderer): World {
  return drain(buildSpaceWorld(renderer));
}

/** 무거운 단계 사이에서 yield해 여러 프레임에 나눠 만든다 */
export function* buildSpaceWorld(renderer: THREE.WebGLRenderer): Generator<void, World> {
  const nebula = cachedBake(renderer, 'nebula', (keep) => renderCube(renderer, keep, nebulaMaterial(), 1024));
  yield;
  const disposer = new Disposer();
  const scene = new THREE.Scene();
  const random = rng(11);

  scene.add(createSkyDome(disposer, /* glsl */ `
    uniform samplerCube uNebula;
    uniform vec3 uSun;
    varying vec3 vDir;
    void main() {
      vec3 d = normalize(vDir);
      vec3 col = textureCube(uNebula, d).rgb;
      col *= col;
      float s = max(dot(d, uSun), 0.0);
      col += vec3(1.0, 0.93, 0.82) * smoothstep(0.99955, 0.99972, s) * 14.0;
      col += vec3(1.0, 0.72, 0.42) * (pow(s, 900.0) * 2.2 + pow(s, 80.0) * 0.28 + pow(s, 9.0) * 0.045);
      gl_FragColor = vec4(col, 1.0);
    }`, { uNebula: { value: nebula }, uSun: { value: SPACE_SUN } }));
  scene.add(createStars(disposer, 7000, random, 1));

  const sun = createSunLight(0xfff0dd, 3.4, SPACE_SUN);
  const fill = new THREE.DirectionalLight(0x5c7cff, 0.55);
  fill.position.set(-0.7, -0.15, 0.6);
  const rim = new THREE.DirectionalLight(0xff6ab0, 0.25);
  rim.position.set(-0.2, 0.6, 0.9);
  scene.add(sun.light, sun.light.target, fill, rim, new THREE.HemisphereLight(0x52669a, 0x1a1420, 0.35));

  const destinations: Destination[] = [
    {
      id: 'rocky', name: '카르곤', description: '회청색 암반과 발광 광맥이 뒤덮인 암석 행성', kind: 'planet',
      position: new THREE.Vector3(-1350, 120, 3230), radius: 600, surface: 'rocky', landingRange: 250, color: 0x9fb4cc,
    },
    {
      id: 'desert', name: '사하르', description: '붉은 협곡과 모래 바다, 고리를 두른 사막 행성', kind: 'planet',
      position: new THREE.Vector3(3500, 450, 5700), radius: 700, surface: 'desert', landingRange: 250, color: 0xe0a060,
    },
    {
      id: 'luma', name: '루마', description: '카르곤을 도는 크레이터투성이 위성', kind: 'moon',
      position: new THREE.Vector3(-2500, 640, 3900), radius: 150, color: 0xc8c4bc,
    },
    {
      id: 'station', name: '아르고 정거장', description: '회전 거주 링과 대형 격납고를 갖춘 궤도 기지', kind: 'station',
      // position은 생성 뒤 격납고 입구로 옮긴다
      position: new THREE.Vector3(250, 20, 620), radius: 50, surface: 'base', landingRange: 130, color: 0x6fd8ff,
    },
    {
      id: 'carrier', name: '전함 해태', description: '메카 네 대를 싣고 순항하는 강습 전함', kind: 'station',
      // position은 생성 뒤 사출구 앞으로 옮긴다
      position: new THREE.Vector3(-620, 60, 900), radius: 40, surface: 'carrier', landingRange: 130, exitYaw: CARRIER_YAW, color: 0xff9a5a,
    },
  ];
  const [kargon, sahar, luma, argo, haetae] = destinations;

  const bodies: [Destination, 'rocky' | 'desert' | 'moon', THREE.Color | null][] = [
    [kargon, 'rocky', new THREE.Color(0.22, 0.48, 0.95)],
    [sahar, 'desert', new THREE.Color(1.0, 0.5, 0.2)],
    [luma, 'moon', null],
  ];
  for (const [d, style, atmosphere] of bodies) {
    const planet = createPlanet(renderer, disposer, { style, radius: d.radius, atmosphere, sunDir: SPACE_SUN });
    planet.position.copy(d.position);
    scene.add(planet);
    yield;
  }
  const ring = createRing(disposer, sahar.radius, SPACE_SUN);
  ring.position.copy(sahar.position);
  ring.rotation.set(-Math.PI / 2 + 0.38, 0.22, 0);
  scene.add(ring);

  const station = createStation(disposer, argo.position, new THREE.Vector3(0, 0, 0));
  scene.add(station.object);
  // 거리 표시와 도킹 판정은 격납고 입구를 기준으로 한다
  argo.position.copy(station.entrance);

  const carrier = createCarrierExterior(disposer, haetae.position, CARRIER_YAW);
  scene.add(carrier.object);
  // 전투(src/combat/battery.ts)가 전함의 포를 꺼내 쓴다
  scene.userData.battery = carrier.battery;
  haetae.position.copy(carrier.entrance);

  const colliders: Sphere[] = [
    ...[kargon, sahar, luma].map((d) => ({ center: d.position, radius: d.radius })),
    ...station.colliders,
    ...carrier.colliders,
    ...createAsteroidBelt(disposer, scene),
  ];

  const normal = new THREE.Vector3();
  let time = 0;
  return {
    loading: carrier.loading,
    id: 'space', name: '심우주', kind: 'space', scene, gravity: 0, exitAltitude: Infinity, destinations,
    spawn: { position: new THREE.Vector3(0, 0, 0), yaw: 0 },
    groundHeight: () => null,
    resolveCollision(position, radius) {
      let hit = false;
      for (const c of colliders) {
        const min = c.radius + radius;
        const dx = position.x - c.center.x;
        const dy = position.y - c.center.y;
        const dz = position.z - c.center.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= min * min || d2 === 0) continue;
        normal.set(dx, dy, dz).divideScalar(Math.sqrt(d2));
        position.copy(c.center).addScaledVector(normal, min);
        hit = true;
      }
      return hit ? normal : null;
    },
    update(dt, focus) {
      time += dt;
      sun.follow(focus);
      station.update(time);
      carrier.update(time);
    },
    dispose() {
      sun.light.dispose();
      disposer.dispose();
    },
  };
}
