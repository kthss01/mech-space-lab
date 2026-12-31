import * as THREE from 'three';
import { createSkyDome, createStars, Disposer } from './common';
import { GLSL_NOISE, rng } from './noise';
import { bakePlanet, GLSL_RING } from './planet';
import type { SurfaceId } from '../core/types';

export interface Atmosphere {
  sunDir: THREE.Vector3;
  sunColor: number;
  sunIntensity: number;
  zenith: THREE.Color;
  horizon: THREE.Color;
  glow: THREE.Color;
  fogDensity: number;
}

export const ATMOSPHERES: Record<SurfaceId, Atmosphere> = {
  rocky: {
    sunDir: new THREE.Vector3(0.82, 0.44, 0.24).normalize(), sunColor: 0xeaf0ff, sunIntensity: 3.1,
    zenith: new THREE.Color(0.001, 0.002, 0.007), horizon: new THREE.Color(0.042, 0.072, 0.13),
    glow: new THREE.Color(0.1, 0.13, 0.19), fogDensity: 0.00042,
  },
  desert: {
    sunDir: new THREE.Vector3(0.86, 0.32, -0.1).normalize(), sunColor: 0xffd29a, sunIntensity: 3.4,
    zenith: new THREE.Color(0.045, 0.075, 0.18), horizon: new THREE.Color(0.56, 0.26, 0.105),
    glow: new THREE.Color(0.45, 0.22, 0.06), fogDensity: 0.00038,
  },
};

/** 안개와 하늘이 같은 색을 쓰도록 하는 지평선 산란 함수 */
export const GLSL_HAZE = /* glsl */ `
uniform vec3 uHazeSun;
uniform vec3 uHazeColor;
uniform vec3 uHazeGlow;
vec3 hazeColor(vec3 dir) {
  float s = max(dot(dir, uHazeSun), 0.0);
  return uHazeColor + uHazeGlow * (s * s * s);
}
`;

const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();

export function createSurfaceSky(renderer: THREE.WebGLRenderer, disposer: Disposer, id: SurfaceId, atmo: Atmosphere): THREE.Group {
  const rocky = id === 'rocky';
  // 암석 행성 하늘: 고리를 두른 사하르와 위성 루마 / 사막 하늘: 위성과 카르곤
  const big = rocky
    ? { dir: dir(-0.36, 0.215, 0.9), angle: 0.085, maps: bakePlanet(renderer, 'desert', 512) }
    : { dir: dir(-0.42, 0.25, 0.87), angle: 0.075, maps: bakePlanet(renderer, 'moon', 512) };
  const small = rocky
    ? { dir: dir(0.45, 0.27, 0.8), angle: 0.04, maps: bakePlanet(renderer, 'moon', 256) }
    : { dir: dir(0.62, 0.45, 0.62), angle: 0.035, maps: bakePlanet(renderer, 'rocky', 256) };

  const uniforms = {
    uZenith: { value: atmo.zenith }, uSun: { value: atmo.sunDir },
    uHazeSun: { value: atmo.sunDir }, uHazeColor: { value: atmo.horizon }, uHazeGlow: { value: atmo.glow },
    uBigDir: { value: big.dir }, uBigSize: { value: Math.sin(big.angle) },
    uBigAlbedo: { value: big.maps.albedo }, uBigNormal: { value: big.maps.normal },
    uSmallDir: { value: small.dir }, uSmallSize: { value: Math.sin(small.angle) },
    uSmallAlbedo: { value: small.maps.albedo }, uSmallNormal: { value: small.maps.normal },
    // 고리 면의 법선
    uRingN: { value: rocky ? dir(0.22, 0.86, -0.46) : dir(0.55, 0.45, -0.7) },
  };

  const group = new THREE.Group();
  group.add(createSkyDome(disposer, /* glsl */ `
    uniform vec3 uZenith, uSun, uBigDir, uSmallDir, uRingN;
    uniform float uBigSize, uSmallSize;
    uniform samplerCube uBigAlbedo, uBigNormal, uSmallAlbedo, uSmallNormal;
    varying vec3 vDir;
    ${GLSL_NOISE}
    ${GLSL_RING}
    ${GLSL_HAZE}

    // 하늘에 떠 있는 천체를 해석적 구로 그린다. rgb는 빛, a는 가림
    vec4 body(vec3 rd, vec3 c, float r, samplerCube albedo, samplerCube normalMap, out float t) {
      t = 1e9;
      float b = dot(rd, c);
      float d2 = 1.0 - b * b;
      if (b < 0.0 || d2 > r * r) return vec4(0.0);
      t = b - sqrt(r * r - d2);
      vec3 p = (rd * t - c) / r;
      vec3 base = textureCube(albedo, p).rgb;
      vec3 n = normalize(textureCube(normalMap, p).xyz * 2.0 - 1.0);
      float lit = max(dot(n, uSun), 0.0) * smoothstep(-0.05, 0.2, dot(p, uSun));
      return vec4(base * base * lit * 1.5, smoothstep(r, r * 0.985, sqrt(d2)));
    }

    void main() {
      vec3 rd = normalize(vDir);
      float up = max(rd.y, 0.0);
      vec3 sky = mix(hazeColor(rd), uZenith, pow(smoothstep(0.0, 0.75, up), 0.6));
      // 높이 올라가면 하늘이 어두워지고 지평선에만 대기 띠가 남는다
      float high = smoothstep(280.0, 1050.0, cameraPosition.y);
      vec3 limb = vec3(0.001, 0.0018, 0.005) + hazeColor(rd) * exp(-max(rd.y, 0.0) * 9.0) * 1.3;
      sky = mix(sky, limb, high);
      // 대기 투과율
      float trans = mix(smoothstep(-0.02, 0.3, rd.y) * ${rocky ? '0.95' : '0.7'}, smoothstep(-0.02, 0.06, rd.y), high);
      vec3 space = vec3(0.0);

      float tBig, tSmall;
      vec4 small = body(rd, uSmallDir, uSmallSize, uSmallAlbedo, uSmallNormal, tSmall);
      space = mix(space, small.rgb, small.a);
      vec4 big = body(rd, uBigDir, uBigSize, uBigAlbedo, uBigNormal, tBig);
      space = mix(space, big.rgb, big.a);
    #if ${rocky ? 1 : 0}
      // 사하르의 고리
      float tr = dot(uBigDir, uRingN) / dot(rd, uRingN);
      if (tr > 0.0) {
        vec4 ring = ringColor((length(rd * tr - uBigDir) / uBigSize - 1.35) / 0.95);
        if (tr < tBig) space = mix(space, ring.rgb * 0.75, ring.a);
      }
    #else
      // 사하르 자신의 고리가 하늘을 가로지른다
      float tr = -uRingN.y / dot(rd, uRingN);
      if (tr > 0.0 && rd.y > -0.02) {
        vec4 ring = ringColor((length(vec3(0.0, 1.0, 0.0) + rd * tr) - 1.35) / 0.95);
        space = mix(space, ring.rgb * 0.85, ring.a * 0.9);
        sky *= 1.0 - ring.a * 0.12;
      }
    #endif
      vec3 col = sky + space * trans;

      // 옅은 높은 구름
      vec3 cp = vec3(rd.x, 0.0, rd.z) / (up + 0.12);
      float cloud = smoothstep(0.45, 0.85, fbm(cp * vec3(1.6, 1.0, 0.7) + fbm(cp * 3.0, 3), 5));
      col += hazeColor(rd) * cloud * smoothstep(0.02, 0.2, up) * smoothstep(0.8, 0.2, up) * ${rocky ? '0.25' : '0.4'} * (1.0 - high);

      float s = max(dot(rd, uSun), 0.0);
      col += vec3(1.0, 0.9, 0.75) * smoothstep(0.9995, 0.9997, s) * 30.0;
      col += ${rocky ? 'vec3(0.6, 0.7, 1.0)' : 'vec3(1.0, 0.7, 0.35)'} * (pow(s, 700.0) * 1.2 + pow(s, 60.0) * 0.18);
      gl_FragColor = vec4(col, 1.0);
    }`, uniforms));

  const ringHole = { dir: big.dir, angle: big.angle * 1.8 };
  const stars = createStars(disposer, 4500, rng(23), 0.7, [ringHole, { dir: small.dir, angle: small.angle }], true);
  if (!rocky) {
    // 사막은 낮이라 높이 올라갔을 때만 별이 보인다
    const amount = (stars.material as THREE.ShaderMaterial).uniforms.uAmount;
    amount.value = 0;
    stars.onBeforeRender = (_r, _s, camera) => { amount.value = THREE.MathUtils.smoothstep(camera.position.y, 500, 1100); };
  }
  group.add(stars);
  return group;
}
