/** 빔 검의 겉모습: 손잡이 GLB, 빛으로 만든 외날 칼날(심지와 번짐), 칼이 지나간 자리의 빛 띠 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/** 손잡이 원점에서 칼날이 시작되는 거리(m) */
export const EMITTER = 0.98;
/** 빛 띠가 기억하는 칼날 자리의 수 */
const SAMPLES = 72;

/* 로컬 +Z가 칼끝, -Y가 날, +Y가 칼등이다. position.z는 0..1이고 길이는 uniform으로 늘인다 */
const CORE_VERT = /* glsl */ `
  uniform float uLength;
  uniform float uOpen;
  uniform float uTime;
  varying float vEdge;
  varying float vAlong;
  void main() {
    vEdge = position.y;
    vAlong = position.z;
    // 꺼내는 동안에는 가늘게 뻗어 나온 뒤 굵어진다
    float swell = mix(0.35, 1.0, smoothstep(0.55, 1.0, uOpen));
    float shiver = 1.0 + 0.07 * sin(uTime * 61.0 - position.z * 31.0) + 0.05 * sin(uTime * 97.0 + position.z * 17.0);
    vec3 p = vec3(position.xy * swell * shiver, ${EMITTER.toFixed(2)} + position.z * uLength * uOpen);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
const CORE_FRAG = /* glsl */ `
  uniform float uHeat;
  varying float vEdge;
  varying float vAlong;
  void main() {
    // 날 쪽은 희게 달아오르고 칼등은 금빛으로 식는다
    float k = smoothstep(0.1, -0.14, vEdge);
    vec3 color = mix(vec3(2.2, 0.95, 0.18), vec3(3.2, 2.5, 1.4), k);
    gl_FragColor = vec4(color * (1.0 + uHeat * 0.45) * mix(1.15, 0.9, clamp(vAlong, 0.0, 1.0)), 1.0);
  }
`;
/* 칼날을 축으로 카메라를 바라보는 판. 선분까지의 거리로 둥글게 번진다 */
const GLOW_VERT = /* glsl */ `
  uniform float uLength;
  uniform float uOpen;
  uniform float uScale;
  varying vec2 vAt;
  varying float vLen;
  const float W = 0.85;
  void main() {
    vec3 a = (modelViewMatrix * vec4(0.0, -0.02, ${EMITTER.toFixed(2)}, 1.0)).xyz;
    vec3 b = (modelViewMatrix * vec4(0.0, -0.02, ${EMITTER.toFixed(2)} + uLength * uOpen, 1.0)).xyz;
    vec3 axis = b - a;
    vLen = length(axis);
    axis = vLen > 1e-4 ? axis / vLen : vec3(0.0, 1.0, 0.0);
    vec3 side = cross(axis, normalize(a));
    float l = length(side);
    side = l > 1e-3 ? side / l : vec3(1.0, 0.0, 0.0);
    float w = W * uScale;
    vAt = vec2(position.x, mix(-w, vLen + w, position.y) / w);
    vLen /= w;
    gl_Position = projectionMatrix * vec4(a + axis * vAt.y * w + side * position.x * w, 1.0);
  }
`;
const GLOW_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpen;
  uniform float uHeat;
  varying vec2 vAt;
  varying float vLen;
  void main() {
    float d = length(vec2(vAt.x, vAt.y - clamp(vAt.y, 0.0, vLen)));
    float a = max(1.0 - d, 0.0);
    float flicker = 0.9 + 0.1 * sin(uTime * 47.0 - vAt.y * 2.3) * sin(uTime * 29.0 + vAt.y * 1.1);
    vec3 color = mix(vec3(1.0, 0.22, 0.03), vec3(1.5, 0.75, 0.22), a);
    gl_FragColor = vec4(color * (1.0 + uHeat * 0.5), a * a * a * 0.62 * flicker * smoothstep(0.0, 0.2, uOpen));
  }
`;
const TRAIL_VERT = /* glsl */ `
  attribute vec2 aTrail;
  varying vec2 vTrail;
  void main() {
    vTrail = aTrail;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const TRAIL_FRAG = /* glsl */ `
  varying vec2 vTrail;
  void main() {
    // x: 남은 밝기, y: 손잡이 쪽 0 .. 칼끝 1
    float across = clamp(vTrail.y, 0.0, 1.0); // 가장자리 표본은 범위를 조금 벗어날 수 있다
    float body = pow(across, 1.7) * (1.0 - smoothstep(0.985, 1.0, across));
    float streaks = 0.72 + 0.28 * sin(across * 47.0) * sin(across * 19.0 + 1.3);
    float rim = smoothstep(0.9, 0.97, across);
    vec3 color = mix(vec3(1.3, 0.24, 0.03), vec3(2.6, 1.5, 0.55), vTrail.x * vTrail.x);
    gl_FragColor = vec4(color + rim * vTrail.x * vec3(1.1, 0.8, 0.4), body * streaks * vTrail.x * vTrail.x * 0.8);
  }
`;

/** 얇은 마름모 단면의 외날. 칼끝은 날 쪽이 짧게 비스듬히 잘린다 */
function bladeGeometry(): THREE.BufferGeometry {
  const rows = [[0, 0.75], [0.04, 1], [0.86, 0.9], [1, 0]];
  const position: number[] = [];
  const index: number[] = [];
  rows.forEach(([z, w], i) => {
    const back = 0.1 * Math.max(w, 0.35);
    // 마지막 단면은 칼등 쪽 한 점에 모인다
    const edge = i === rows.length - 1 ? back - 0.02 : -0.17 * w;
    position.push(0, back, z, 0.042 * w, 0.02 * w + (1 - w) * back, z, 0, edge, z, -0.042 * w, 0.02 * w + (1 - w) * back, z);
    if (i === 0) return;
    const a = (i - 1) * 4;
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) % 4;
      index.push(a + k, a + n, a + 4 + k, a + n, a + 4 + n, a + 4 + k);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

export function createSaberModel() {
  const group = new THREE.Group();
  group.name = 'Saber';
  const hilt = new THREE.Group();
  const url = `${import.meta.env.BASE_URL}models/weapons/saber.glb`;
  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url).then((gltf) => {
    gltf.scene.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
    hilt.add(gltf.scene);
  }).catch((e: unknown) => console.warn(`무기 모델을 불러오지 못했다: ${url}`, e));

  const uniforms = {
    uLength: { value: 6 }, uOpen: { value: 0 }, uTime: { value: 0 }, uHeat: { value: 0 }, uScale: { value: 1 },
  };
  const core = new THREE.Mesh(bladeGeometry(), new THREE.ShaderMaterial({ vertexShader: CORE_VERT, fragmentShader: CORE_FRAG, uniforms, side: THREE.DoubleSide }));
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0), new THREE.ShaderMaterial({
    vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, uniforms,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
  core.frustumCulled = glow.frustumCulled = false;
  glow.renderOrder = 12;
  hilt.add(core, glow);

  // 빛 띠: 표본마다 안쪽과 바깥쪽 꼭짓점 한 쌍. 기체를 기준으로 기억해 빠르게 날아도 호가 일그러지지 않는다
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(SAMPLES * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const fade = new THREE.BufferAttribute(new Float32Array(SAMPLES * 4), 2).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', position);
  geometry.setAttribute('aTrail', fade);
  const index: number[] = [];
  for (let i = 1; i < SAMPLES; i++) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  geometry.setIndex(index);
  geometry.setDrawRange(0, 0);
  const trail = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    vertexShader: TRAIL_VERT, fragmentShader: TRAIL_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
  trail.frustumCulled = false;
  trail.renderOrder = 11;
  group.add(hilt, trail);

  const samples = Array.from({ length: SAMPLES }, () => ({ inner: new THREE.Vector3(), outer: new THREE.Vector3(), age: 0, life: 1 }));
  let count = 0;

  return {
    group,
    /** 손잡이. 위치와 방향을 밖에서 정한다 */
    hilt,
    /** 칼날 자리를 하나 더한다. 좌표는 기체 위치를 뺀 값이다. life가 0이면 앞의 호와 이어지지 않게 끊는다 */
    mark(inner: THREE.Vector3, outer: THREE.Vector3, life: number): void {
      if (count === SAMPLES) samples.push(samples.shift()!);
      else count++;
      const s = samples[count - 1];
      s.inner.copy(inner);
      s.outer.copy(outer);
      s.age = 0;
      s.life = life;
    },
    update(dt: number, at: THREE.Vector3, length: number, open: number, heat: number, scale: number): void {
      uniforms.uTime.value = (uniforms.uTime.value + dt) % 100;
      uniforms.uLength.value = length / scale;
      uniforms.uOpen.value = open;
      uniforms.uHeat.value = heat;
      uniforms.uScale.value = scale;
      core.visible = glow.visible = open > 0.01;
      hilt.scale.setScalar(scale);

      for (let i = 0; i < count; i++) samples[i].age += dt;
      while (count && samples[0].age >= samples[0].life) {
        samples.push(samples.shift()!);
        count--;
      }
      for (let i = 0; i < count; i++) {
        const s = samples[i];
        s.inner.toArray(position.array, i * 6);
        s.outer.toArray(position.array, i * 6 + 3);
        const left = s.life > 0 ? 1 - s.age / s.life : 0;
        fade.array.set([left, 0, left, 1], i * 4);
      }
      geometry.setDrawRange(0, Math.max(0, count - 1) * 6);
      position.needsUpdate = fade.needsUpdate = true;
      trail.position.copy(at);
    },
    reset(): void {
      count = 0;
      geometry.setDrawRange(0, 0);
    },
  };
}

export type SaberModel = ReturnType<typeof createSaberModel>;
