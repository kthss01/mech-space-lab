import * as THREE from 'three';
import { Disposer } from './common';
import { rng } from './noise';

/** 카메라 주위를 순환하며 바람에 흐르는 먼지 */
export function createDust(disposer: Disposer, count: number, color: THREE.Color, size: number, opacity: number, wind: THREE.Vector3) {
  const random = rng(17);
  const data = new Float32Array(count * 3).map(() => random() * 160);
  const geometry = disposer.add(new THREE.BufferGeometry());
  geometry.setAttribute('position', new THREE.BufferAttribute(data, 3));
  const uniforms = {
    uTime: { value: 0 }, uColor: { value: color }, uSize: { value: size }, uOpacity: { value: opacity }, uWind: { value: wind },
  };
  const material = disposer.add(new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime, uSize, uOpacity;
      uniform vec3 uWind;
      varying float vAlpha;
      void main() {
        vec3 p = position + uWind * uTime * (0.6 + fract(position.x * 0.37) * 0.8);
        p.y += sin(uTime * 0.7 + position.x) * 1.5;
        p = mod(p - cameraPosition + 80.0, 160.0) - 80.0;
        float d = length(p);
        vec4 mv = viewMatrix * vec4(p + cameraPosition, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uSize * 600.0 / -mv.z, 1.0, 12.0);
        vAlpha = uOpacity * smoothstep(3.0, 14.0, d) * smoothstep(80.0, 40.0, d);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(uColor, vAlpha * smoothstep(1.0, 0.0, r));
      }`,
    transparent: true, depthWrite: false,
  }));
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return { points, uniforms };
}

/** 지면을 따라 흘러가는 흙먼지 덩어리. 높이는 지형을 따라 CPU에서 갱신한다 */
export function createDrift(
  disposer: Disposer, count: number, color: THREE.Color, size: number, opacity: number, wind: THREE.Vector2,
  height: (x: number, z: number) => number,
) {
  const random = rng(29);
  const span = 90;
  const seeds = Array.from({ length: count }, () => ({ x: random() * span, z: random() * span, lift: 0.4 + random() * 2.2, speed: 0.6 + random() * 0.8 }));
  const position = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const geometry = disposer.add(new THREE.BufferGeometry());
  geometry.setAttribute('position', position);
  const uniforms = { uColor: { value: color }, uSize: { value: size }, uOpacity: { value: opacity }, uScale: { value: 600 } };
  const material = disposer.add(new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uSize, uScale;
      varying float vAlpha;
      void main() {
        vec4 mv = viewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uSize * uScale / max(-mv.z, 1.0), 0.0, 160.0);
        vAlpha = smoothstep(4.0, 16.0, -mv.z) * smoothstep(48.0, 30.0, distance(position.xz, cameraPosition.xz));
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vAlpha;
      void main() {
        vec2 p = (gl_PointCoord - 0.5) * 2.0;
        // 납작한 띠 모양
        float r = length(vec2(p.x, p.y * 3.2));
        float a = vAlpha * uOpacity * smoothstep(1.0, 0.0, r);
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
    transparent: true, depthWrite: false,
  }));
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  const buffer = new THREE.Vector2();
  points.onBeforeRender = (renderer) => { uniforms.uScale.value = renderer.getDrawingBufferSize(buffer).y * 0.85; };
  const wrap = (v: number, c: number) => ((((v - c + span / 2) % span) + span) % span) + c - span / 2;
  return {
    points,
    update(time: number, focus: THREE.Vector3): void {
      const a = position.array as Float32Array;
      seeds.forEach((s, i) => {
        const x = wrap(s.x + wind.x * time * s.speed, focus.x);
        const z = wrap(s.z + wind.y * time * s.speed, focus.z);
        a[i * 3] = x;
        a[i * 3 + 1] = height(x, z) + s.lift;
        a[i * 3 + 2] = z;
      });
      position.needsUpdate = true;
    },
  };
}
