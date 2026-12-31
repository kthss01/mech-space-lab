import * as THREE from 'three';
import { createBeacons, createSkyDome, createStars, type Disposer } from '../world/common';
import { GLSL_NOISE, rng } from '../world/noise';
import { createPlanet } from '../world/planet';
import { CORRIDOR, HANGAR } from './layout';

const { depth: D, doorWidth: DW, doorHeight: DH } = HANGAR;

/** 출입구 너머의 우주: 성운 하늘, 별, 행성, 접근 유도등, 그리고 입구의 역장 */
export function createOutside(disposer: Disposer, scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  scene.add(createSkyDome(disposer, /* glsl */ `
    varying vec3 vDir;
    ${GLSL_NOISE}
    void main() {
      vec3 d = normalize(vDir);
      float n = smoothstep(0.45, 0.8, fbm(d * 2.2 + 5.0, 4));
      float m = smoothstep(0.5, 0.82, fbm(d * 3.1 + 31.0, 4));
      vec3 col = vec3(0.002, 0.003, 0.008) + vec3(0.09, 0.025, 0.09) * n * n + vec3(0.01, 0.06, 0.1) * m * m;
      gl_FragColor = vec4(col, 1.0);
    }`, {}));
  scene.add(createStars(disposer, 3500, rng(5), 1));

  const planet = createPlanet(renderer, disposer, {
    style: 'rocky', radius: 620, atmosphere: new THREE.Color(0.22, 0.48, 0.95),
    sunDir: new THREE.Vector3(0.6, 0.5, -0.45).normalize(),
  });
  planet.position.set(-650, -420, 1700);
  scene.add(planet);

  const lights: { position: THREE.Vector3; color: number; size: number; phase: number }[] = [];
  for (let i = 0; i < 9; i++) {
    for (const side of [-1, 1]) {
      lights.push({ position: new THREE.Vector3(side * (22 + i * 2), 0.5, CORRIDOR.end + 12 + i * 16), color: 0x40d8ff, size: 2.4, phase: 1 - (8 - i) / 9 });
    }
  }
  // 출입구 양옆 경고등
  for (const side of [-1, 1]) {
    for (const y of [3, DH - 3]) {
      lights.push({ position: new THREE.Vector3(side * (DW / 2 - 1), y, D / 2 - 2.6), color: 0xff5030, size: 1.6, phase: side > 0 ? 0 : 0.5 });
    }
  }
  const beacons = createBeacons(disposer, lights);
  scene.add(beacons.points);

  // 공기를 가두는 역장
  const uniforms = { uTime: { value: 0 } };
  const field = new THREE.Mesh(
    disposer.add(new THREE.PlaneGeometry(DW, DH)),
    disposer.add(new THREE.ShaderMaterial({
      uniforms,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vec2 m = vUv * vec2(${DW}.0, ${DH}.0);
          if (abs(m.x - ${DW / 2}.0) < ${CORRIDOR.width / 2}.0 && m.y < ${CORRIDOR.height}.0) discard;
          float edge = min(min(m.x, ${DW}.0 - m.x), min(m.y, ${DH}.0 - m.y));
          float scan = pow(0.5 + 0.5 * sin(m.y * 2.4 - uTime * 2.0), 8.0);
          float wave = pow(0.5 + 0.5 * sin(m.y * 0.22 + m.x * 0.05 - uTime * 0.9), 20.0);
          float a = 0.012 + exp(-edge * 0.55) * 0.3 + scan * 0.012 + wave * 0.03;
          gl_FragColor = vec4(vec3(0.25, 0.75, 1.0) * a, 1.0);
        }`,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    })),
  );
  field.position.set(0, DH / 2, D / 2 - 0.2);
  scene.add(field);

  return (time: number): void => {
    uniforms.uTime.value = time;
    beacons.uniforms.uTime.value = time;
  };
}
