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
