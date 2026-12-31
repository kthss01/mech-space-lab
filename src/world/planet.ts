import * as THREE from 'three';
import { cachedBake } from './bakeCache';
import { Disposer } from './common';
import { GLSL_KEEP_LOOPS, GLSL_NOISE } from './noise';

export type PlanetStyle = 'rocky' | 'desert' | 'moon';

/** 행성 표면 높이/색 셰이더. 방향 벡터 p(단위 구)를 받는다 */
const SURFACE = /* glsl */ `
// 크레이터: 격자 셀마다 하나씩 놓고 그릇과 테두리를 만든다
float craters(vec3 p, float freq, float density) {
  p *= freq;
  vec3 base = floor(p - 0.5);
  float h = 0.0;
  for (int i = 0; i < 8 + LOOP_EXTRA; i++) {
    vec3 c = base + vec3(float(i & 1), float((i >> 1) & 1), float((i >> 2) & 1));
    vec3 r = hash33(c);
    if (hash13(c + 7.7) > density) continue;
    float rad = 0.18 + 0.32 * r.x * r.x;
    float t = length(p - c - 0.25 - r * 0.5) / rad;
    if (t > 1.6) continue;
    float bowl = t < 1.0 ? -(1.0 - t * t) + 0.35 * t * t * t * t : 0.35 * pow(max(0.0, (1.6 - t) / 0.6), 2.0);
    h += bowl * rad / freq;
  }
  return h;
}
float ridge(vec3 p, int oct) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < oct + LOOP_EXTRA; i++) {
    float n = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
    s += a * n * n;
    p = p * 2.1 + vec3(3.1, 1.7, 9.2);
    a *= 0.5;
  }
  return s;
}
float heightAt(vec3 p) {
#if STYLE == 0
  float cont = fbm(p * 2.2, 5);
  float mount = ridge(p * 5.0, 5) * smoothstep(0.42, 0.62, fbm(p * 1.7 + 4.0, 3));
  return cont * 0.06 + mount * 0.05 + craters(p, 3.0, 0.45) * 0.22 + craters(p, 8.0, 0.55) * 0.18
    + craters(p, 21.0, 0.6) * 0.15 + fbm(p * 40.0, 3) * 0.006;
#elif STYLE == 1
  vec3 w = p + (vec3(fbm(p * 3.0, 4), fbm(p * 3.0 + 9.0, 4), fbm(p * 3.0 + 21.0, 4)) - 0.5) * 0.45;
  float canyon = 1.0 - smoothstep(0.0, 0.07, abs(fbm(w * 2.4, 5) - 0.48));
  float mesa = smoothstep(0.5, 0.54, fbm(w * 4.0 + 2.0, 5));
  float dunes = sin(w.y * 150.0 + fbm(w * 9.0, 3) * 18.0) * 0.5 + 0.5;
  return fbm(w * 2.0, 4) * 0.03 + mesa * 0.012 - canyon * 0.022 + dunes * 0.0016 * (1.0 - mesa)
    + craters(p, 6.0, 0.25) * 0.08 + fbm(p * 45.0, 3) * 0.003;
#else
  return fbm(p * 2.5, 4) * 0.04 + craters(p, 2.5, 0.6) * 0.2 + craters(p, 7.0, 0.65) * 0.2
    + craters(p, 18.0, 0.7) * 0.16 + fbm(p * 30.0, 3) * 0.008;
#endif
}
vec3 albedoAt(vec3 p, float h) {
#if STYLE == 0
  float a = fbm(p * 3.5 + 1.0, 5);
  float b = fbm(p * 11.0, 4);
  vec3 col = mix(vec3(0.035, 0.055, 0.095), vec3(0.17, 0.23, 0.31), smoothstep(0.32, 0.68, a));
  col = mix(col, vec3(0.17, 0.12, 0.10), smoothstep(0.52, 0.66, fbm(p * 2.0 + 7.0, 4)) * 0.8);
  // 발광 광맥
  col = mix(col, vec3(0.04, 0.30, 0.42), (1.0 - smoothstep(0.0, 0.009, abs(fbm(p * 5.5 + 13.0, 5) - 0.5))) * smoothstep(0.48, 0.62, b) * 0.8);
  col *= 0.7 + b * 0.65;
  col *= 1.0 + clamp(h * 9.0 - 0.25, -0.5, 0.7);
  return col;
#elif STYLE == 1
  vec3 w = p + (vec3(fbm(p * 3.0, 4), fbm(p * 3.0 + 9.0, 4), fbm(p * 3.0 + 21.0, 4)) - 0.5) * 0.45;
  float band = fbm(vec3(w.y * 9.0, w.x * 1.2, w.z * 1.2), 5);
  vec3 col = mix(vec3(0.62, 0.34, 0.14), vec3(0.85, 0.62, 0.33), smoothstep(0.36, 0.62, band));
  col = mix(col, vec3(0.42, 0.14, 0.065), smoothstep(0.5, 0.56, fbm(w * 4.0 + 2.0, 5)) * 0.85);
  col = mix(col, vec3(0.95, 0.80, 0.56), smoothstep(0.55, 0.7, fbm(w * 1.6 + 30.0, 4)) * 0.6);
  float canyon = 1.0 - smoothstep(0.0, 0.07, abs(fbm(w * 2.4, 5) - 0.48));
  col = mix(col, vec3(0.20, 0.065, 0.035), canyon * 0.8);
  return col * (0.82 + fbm(p * 22.0, 3) * 0.38);
#else
  vec3 col = mix(vec3(0.17, 0.165, 0.17), vec3(0.46, 0.44, 0.42), smoothstep(0.36, 0.64, fbm(p * 3.0, 5)));
  return col * (0.8 + fbm(p * 14.0, 4) * 0.45) * (1.0 + clamp(h * 6.0, -0.35, 0.5));
#endif
}
`;

const STYLE_INDEX: Record<PlanetStyle, number> = { rocky: 0, desert: 1, moon: 2 };

export interface PlanetMaps {
  albedo: THREE.CubeTexture;
  normal: THREE.CubeTexture;
}

/** 표면 색과 법선을 큐브맵에 한 번만 굽는다. 결과는 캐시에 남는다 */
export function bakePlanet(renderer: THREE.WebGLRenderer, style: PlanetStyle, size: number): PlanetMaps {
  return cachedBake(renderer, `planet-${style}-${size}`, (keep) => bakePlanetMaps(renderer, keep, style, size));
}

const materials = new Map<string, THREE.ShaderMaterial>();

/** 색(kind 0)과 법선(kind 1)을 굽는 재질. 크기가 달라도 같은 셰이더를 다시 쓴다 */
export function planetMaterial(style: PlanetStyle, kind: number): THREE.ShaderMaterial {
  const key = `${style}-${kind}`;
  let material = materials.get(key);
  if (!material) {
    material = new THREE.ShaderMaterial({
      defines: { STYLE: STYLE_INDEX[style], KIND: kind },
      uniforms: { uZero: { value: 0 } },
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        ${GLSL_KEEP_LOOPS}
        ${GLSL_NOISE}
        ${SURFACE}
        void main() {
          vec3 p = normalize(vDir);
        #if KIND == 0
          float h = heightAt(p);
          gl_FragColor = vec4(sqrt(clamp(albedoAt(p, h), 0.0, 1.0)), 1.0);
        #else
          vec3 t = normalize(cross(p, abs(p.y) < 0.9 ? vec3(0,1,0) : vec3(1,0,0)));
          vec3 b = cross(p, t);
          const float e = 0.0022;
          // 높이 함수가 한 번만 컴파일되도록 세 지점을 반복문으로 구한다
          float h = 0.0, hx = 0.0, hy = 0.0;
          for (int i = 0; i < 3 + LOOP_EXTRA; i++) {
            float v = heightAt(i == 0 ? p : normalize(p + (i == 1 ? t : b) * e));
            if (i == 0) h = v;
            else if (i == 1) hx = v;
            else hy = v;
          }
          vec3 n = normalize(p - (t * (hx - h) + b * (hy - h)) / e * 1.1);
          gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
        #endif
        }`,
    });
    materials.set(key, material);
  }
  return material;
}

function bakePlanetMaps(renderer: THREE.WebGLRenderer, disposer: Disposer, style: PlanetStyle, size: number): PlanetMaps {
  const bake = (kind: number) => renderCube(renderer, disposer, planetMaterial(style, kind), size);
  return { albedo: bake(0), normal: bake(1) };
}

/** 셰이더로 큐브맵 하나를 그린다 */
export function renderCube(renderer: THREE.WebGLRenderer, disposer: Disposer, material: THREE.ShaderMaterial, size: number): THREE.CubeTexture {
  const target = disposer.add(new THREE.WebGLCubeRenderTarget(size, {
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: false,
  }));
  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry(2, 2, 2);
  scene.add(new THREE.Mesh(geometry, material));
  const previous = renderer.getRenderTarget();
  new THREE.CubeCamera(0.1, 10, target).update(renderer, scene);
  renderer.setRenderTarget(previous);
  geometry.dispose();
  return target.texture;
}

export interface PlanetOptions {
  style: PlanetStyle;
  radius: number;
  atmosphere: THREE.Color | null;
  sunDir: THREE.Vector3;
}

/** 우주에서 보는 행성: 구운 큐브맵 + 낮밤 경계 + 대기광 */
export function createPlanet(renderer: THREE.WebGLRenderer, disposer: Disposer, o: PlanetOptions): THREE.Group {
  const maps = bakePlanet(renderer, o.style, o.style === 'moon' ? 512 : 1024);
  const group = new THREE.Group();
  const atmosphere = o.atmosphere ?? new THREE.Color(0, 0, 0);
  const geometry = disposer.add(new THREE.SphereGeometry(o.radius, 128, 80));
  const material = disposer.add(new THREE.ShaderMaterial({
    uniforms: {
      uAlbedo: { value: maps.albedo }, uNormal: { value: maps.normal },
      uSun: { value: o.sunDir }, uAtmo: { value: atmosphere },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      varying vec3 vWorld;
      void main() {
        vDir = normalize(position);
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform samplerCube uAlbedo, uNormal;
      uniform vec3 uSun, uAtmo;
      varying vec3 vDir;
      varying vec3 vWorld;
      ${GLSL_NOISE}
      void main() {
        vec3 p = normalize(vDir);
        vec3 base = textureCube(uAlbedo, p).rgb;
        base *= base;
        vec3 n = normalize(textureCube(uNormal, p).xyz * 2.0 - 1.0);
        // 가까이 갔을 때의 미세 결
        float near = smoothstep(1400.0, 250.0, distance(cameraPosition, vWorld));
        if (near > 0.0) base *= 1.0 + (fbm(p * 260.0, 3) - 0.44) * 0.7 * near;
        float geo = dot(p, uSun);
        float day = smoothstep(-0.06, 0.22, geo);
        float diff = max(dot(n, uSun), 0.0) * day;
        vec3 col = base * (diff * vec3(2.3, 2.15, 2.0) + vec3(0.006, 0.009, 0.016));
        vec3 v = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - max(dot(p, v), 0.0), 2.5);
        col = mix(col, uAtmo * day * 0.9, fres * 0.75);
        col += uAtmo * exp(-abs(geo) * 9.0) * 0.06;
        gl_FragColor = vec4(col, 1.0);
      }`,
  }));
  group.add(new THREE.Mesh(geometry, material));

  if (o.atmosphere) {
    const outer = o.radius * 1.09;
    const shell = disposer.add(new THREE.SphereGeometry(outer, 96, 64));
    const glow = disposer.add(new THREE.ShaderMaterial({
      uniforms: { uSun: { value: o.sunDir }, uAtmo: { value: atmosphere }, uRadius: { value: o.radius }, uOuter: { value: outer } },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        varying vec3 vCenter;
        void main() {
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          vCenter = modelMatrix[3].xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSun, uAtmo;
        uniform float uRadius, uOuter;
        varying vec3 vWorld;
        varying vec3 vCenter;
        void main() {
          vec3 rd = normalize(vWorld - cameraPosition);
          vec3 oc = vCenter - cameraPosition;
          vec3 closest = cameraPosition + rd * max(dot(oc, rd), 0.0) - vCenter;
          float d = length(closest);
          float k = clamp((uOuter - d) / (uOuter - uRadius), 0.0, 1.0);
          float day = smoothstep(-0.35, 0.5, dot(closest / d, uSun));
          gl_FragColor = vec4(uAtmo * pow(k, 2.6) * (0.04 + day * 1.25), 1.0);
        }`,
      side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    group.add(new THREE.Mesh(shell, glow));
  }
  return group;
}

/** 고리 밀도 프로파일. 행성 고리와 지상 하늘이 함께 쓴다. r은 0(안쪽)..1(바깥) */
export const GLSL_RING = /* glsl */ `
vec4 ringColor(float r) {
  if (r < 0.0 || r > 1.0) return vec4(0.0);
  float n = vnoise(vec3(r * 38.0, 0.5, 0.5)) * 0.6 + vnoise(vec3(r * 140.0, 2.5, 0.5)) * 0.4;
  float a = smoothstep(0.0, 0.08, r) * smoothstep(1.0, 0.9, r) * smoothstep(0.18, 0.75, n);
  a *= 1.0 - 0.92 * smoothstep(0.035, 0.0, abs(r - 0.62));
  vec3 col = mix(vec3(0.55, 0.36, 0.22), vec3(0.95, 0.80, 0.60), vnoise(vec3(r * 17.0, 7.5, 0.5)));
  return vec4(col, a);
}
`;

export function createRing(disposer: Disposer, radius: number, sunDir: THREE.Vector3): THREE.Mesh {
  const inner = radius * 1.35;
  const outer = radius * 2.3;
  const geometry = disposer.add(new THREE.RingGeometry(inner, outer, 192, 1));
  const material = disposer.add(new THREE.ShaderMaterial({
    uniforms: { uSun: { value: sunDir }, uInner: { value: inner }, uOuter: { value: outer }, uRadius: { value: radius } },
    vertexShader: /* glsl */ `
      varying vec2 vLocal;
      varying vec3 vWorld;
      varying vec3 vCenter;
      void main() {
        vLocal = position.xy;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        vCenter = modelMatrix[3].xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun;
      uniform float uInner, uOuter, uRadius;
      varying vec2 vLocal;
      varying vec3 vWorld;
      varying vec3 vCenter;
      ${GLSL_NOISE}
      ${GLSL_RING}
      void main() {
        vec4 c = ringColor((length(vLocal) - uInner) / (uOuter - uInner));
        // 행성이 고리에 드리우는 그림자
        vec3 rel = vWorld - vCenter;
        float b = dot(rel, uSun);
        float shadow = (b < 0.0 && length(rel - uSun * b) < uRadius) ? 0.12 : 1.0;
        gl_FragColor = vec4(c.rgb * 1.1 * shadow, c.a * 0.9);
      }`,
    side: THREE.DoubleSide, transparent: true, depthWrite: false,
  }));
  return new THREE.Mesh(geometry, material);
}
