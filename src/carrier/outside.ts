import * as THREE from 'three';
import { createSkyDome, createStars, type Disposer } from '../world/common';
import { GLSL_NOISE, rng } from '../world/noise';
import { createPlanet } from '../world/planet';
import { DECK } from './layout';

/** 뱃머리 문 너머의 우주: 성운 하늘, 별, 출구 정면에 걸린 행성 */
export function createOutside(disposer: Disposer, scene: THREE.Scene, renderer: THREE.WebGLRenderer): THREE.Group {
  const group = new THREE.Group();
  group.add(createSkyDome(disposer, /* glsl */ `
    varying vec3 vDir;
    ${GLSL_NOISE}
    void main() {
      vec3 d = normalize(vDir);
      float n = smoothstep(0.45, 0.8, fbm(d * 2.2 + 5.0, 4));
      float m = smoothstep(0.5, 0.82, fbm(d * 3.1 + 31.0, 4));
      vec3 col = vec3(0.002, 0.003, 0.008) + vec3(0.09, 0.025, 0.09) * n * n + vec3(0.01, 0.06, 0.1) * m * m;
      gl_FragColor = vec4(col, 1.0);
    }`, {}));
  group.add(createStars(disposer, 3500, rng(8), 1));
  const planet = createPlanet(renderer, disposer, {
    style: 'rocky', radius: 620, atmosphere: new THREE.Color(0.22, 0.48, 0.95),
    sunDir: new THREE.Vector3(0.75, 0.55, -0.35).normalize(),
  });
  planet.position.set(DECK.x - 540, -450, 2100);
  group.add(planet);
  scene.add(group);
  return group;
}
