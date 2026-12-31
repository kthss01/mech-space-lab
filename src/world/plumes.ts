/** 간헐천 증기와 잔해 연기. 움직임은 전부 정점 셰이더에서 계산한다 */
import * as THREE from 'three';
import { Disposer } from './common';
import { rng } from './noise';

export interface PlumeSource {
  x: number;
  y: number;
  z: number;
  /** 분출 주기(초)와 그중 분출하는 비율. 1이면 계속 나온다 */
  period: number;
  duty: number;
}

export interface PlumeStyle {
  color: THREE.Color;
  opacity: number;
  /** 솟는 높이, 퍼지는 폭, 입자 크기(m) */
  height: number;
  spread: number;
  size: number;
  wind: THREE.Vector2;
}

export function createPlumes(disposer: Disposer, sources: PlumeSource[], per: number, style: PlumeStyle) {
  const random = rng(31);
  const count = sources.length * per;
  const origin = new Float32Array(count * 3);
  const data = new Float32Array(count * 4);
  sources.forEach((s, k) => {
    const offset = random();
    for (let i = 0; i < per; i++) {
      const n = k * per + i;
      origin.set([s.x, s.y, s.z], n * 3);
      data.set([i / per, random() * Math.PI * 2, s.period, s.duty + offset * 10], n * 4);
    }
  });
  const geometry = disposer.add(new THREE.BufferGeometry());
  geometry.setAttribute('position', new THREE.BufferAttribute(origin, 3));
  geometry.setAttribute('data', new THREE.BufferAttribute(data, 4));
  const uniforms = {
    uTime: { value: 0 }, uColor: { value: style.color }, uOpacity: { value: style.opacity },
    uShape: { value: new THREE.Vector3(style.height, style.spread, style.size) }, uWind: { value: style.wind },
    uScale: { value: 600 },
  };
  const material = disposer.add(new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 data;
      uniform float uTime, uScale;
      uniform vec3 uShape;
      uniform vec2 uWind;
      varying float vAlpha;
      void main() {
        float duty = fract(data.w * 0.1) * 10.0;
        float offset = floor(data.w) * 0.1;
        // 입자 수명은 2.6초. 분출 구간에서 태어난 것만 보인다
        float age = fract(data.x + uTime / 2.6);
        float born = fract((uTime - age * 2.6) / data.z + offset);
        float on = step(born, duty);
        vec3 p = position;
        float rise = 1.0 - (1.0 - age) * (1.0 - age);
        p.y += rise * uShape.x;
        float r = uShape.y * age * (0.35 + 0.65 * fract(data.y * 7.13));
        p.x += cos(data.y) * r + uWind.x * age * age;
        p.z += sin(data.y) * r + uWind.y * age * age;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uShape.z * (0.35 + age) * uScale / max(-mv.z, 1.0), 0.0, 220.0);
        vAlpha = on * (1.0 - age) * smoothstep(0.0, 0.1, age) * smoothstep(2.0, 12.0, -mv.z);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vAlpha;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = vAlpha * uOpacity * smoothstep(1.0, 0.2, r);
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
    transparent: true, depthWrite: false,
  }));
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  const size = new THREE.Vector2();
  points.onBeforeRender = (renderer) => { uniforms.uScale.value = renderer.getDrawingBufferSize(size).y * 0.85; };
  return { points, uniforms };
}
