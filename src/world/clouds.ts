/** 지표 상공의 낮은 구름층. 아래에서는 하늘의 구름, 위에서는 구름 바다로 보인다 */
import * as THREE from 'three';
import { Disposer } from './common';
import { rng } from './noise';
import { GLSL_HAZE, type Atmosphere } from './surfaceSky';
import type { SurfaceId } from '../core/types';

/** 구름층의 높이(m) */
export const CLOUD_ALTITUDE = 450;

/** 이어 붙일 수 있는 2D 값 노이즈 */
function createNoiseTexture(disposer: Disposer): THREE.DataTexture {
  const size = 256;
  const random = rng(61);
  const value = new Float32Array(size * size);
  for (let cells = 4, amp = 0.53; cells <= 64; cells *= 2, amp *= 0.55) {
    const lattice = new Float32Array(cells * cells).map(() => random());
    const step = size / cells;
    for (let y = 0; y < size; y++) {
      const y0 = Math.floor(y / step);
      const v = (y / step - y0) ** 2 * (3 - 2 * (y / step - y0));
      for (let x = 0; x < size; x++) {
        const x0 = Math.floor(x / step);
        const u = (x / step - x0) ** 2 * (3 - 2 * (x / step - x0));
        const at = (i: number, j: number) => lattice[(j % cells) * cells + (i % cells)];
        const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * u;
        const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * u;
        value[y * size + x] += (a + (b - a) * v) * amp;
      }
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < value.length; i++) data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = data[i * 4 + 3] = Math.min(255, value[i] * 255);
  const texture = disposer.add(new THREE.DataTexture(data, size, size));
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function createClouds(disposer: Disposer, scene: THREE.Scene, id: SurfaceId, atmo: Atmosphere) {
  const rocky = id === 'rocky';
  const noise = createNoiseTexture(disposer);
  const geometry = disposer.add(new THREE.PlaneGeometry(16000, 16000).rotateX(-Math.PI / 2));
  const uTime = { value: 0 };
  const group = new THREE.Group();
  for (const [layer, offset] of [-22, 18].entries()) {
    const material = disposer.add(new THREE.ShaderMaterial({
      uniforms: {
        uTime, uNoise: { value: noise }, uLayer: { value: layer },
        uCover: { value: rocky ? 0.5 : 0.54 },
        uColor: { value: rocky ? new THREE.Color(0.2, 0.28, 0.42) : new THREE.Color(0.9, 0.58, 0.36) },
        uHazeSun: { value: atmo.sunDir }, uHazeColor: { value: atmo.horizon }, uHazeGlow: { value: atmo.glow },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime, uCover, uLayer;
        uniform sampler2D uNoise;
        uniform vec3 uColor;
        varying vec3 vWorld;
        ${GLSL_HAZE}
        void main() {
          vec2 p = vWorld.xz + vec2(uTime * 9.0, uTime * 3.0) + uLayer * vec2(530.0, 870.0);
          float n = texture2D(uNoise, p / 4100.0).r * 0.62 + texture2D(uNoise, p / 1300.0 + 0.37).r * 0.28
            + texture2D(uNoise, p / 330.0 + 0.71).r * 0.14;
          float density = smoothstep(uCover, uCover + 0.16, n);
          vec3 toEye = cameraPosition - vWorld;
          float dist = length(toEye);
          float alpha = density * 0.86 * smoothstep(7400.0, 2500.0, dist) * smoothstep(4.0, 45.0, abs(toEye.y));
          if (alpha < 0.004) discard;
          // 위에서 보면 햇빛을 받아 밝고 아래에서 보면 두꺼운 곳이 어둡다
          float above = smoothstep(-30.0, 30.0, toEye.y);
          float shade = mix(1.0 - density * 0.4, 0.8 + 0.45 * density, above);
          vec3 col = mix(uColor * shade, hazeColor(-toEye / dist), smoothstep(900.0, 5200.0, dist));
          gl_FragColor = vec4(col, alpha);
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = CLOUD_ALTITUDE + offset;
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    group.add(mesh);
  }
  scene.add(group);
  return {
    update(time: number, camera: THREE.Camera): void {
      uTime.value = time;
      group.position.set(camera.position.x, 0, camera.position.z);
    },
  };
}
