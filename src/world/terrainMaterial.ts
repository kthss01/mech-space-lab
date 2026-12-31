import * as THREE from 'three';
import { cachedBake } from './bakeCache';
import { Disposer } from './common';
import { rng } from './noise';
import { GLSL_HAZE, type Atmosphere } from './surfaceSky';
import type { SurfaceId } from '../core/types';

/** 반복 가능한 디테일 텍스처: rgb는 법선, a는 높이 */
function createDetailTexture(disposer: Disposer): THREE.DataTexture {
  const size = 256;
  const random = rng(99);
  const height = new Float32Array(size * size);
  for (let cells = 4, amp = 0.5; cells <= 128; cells *= 2, amp *= 0.62) {
    const lattice = new Float32Array(cells * cells).map(() => random());
    const step = size / cells;
    for (let y = 0; y < size; y++) {
      const fy = y / step;
      const y0 = Math.floor(fy);
      const v = (fy - y0) ** 2 * (3 - 2 * (fy - y0));
      for (let x = 0; x < size; x++) {
        const fx = x / step;
        const x0 = Math.floor(fx);
        const u = (fx - x0) ** 2 * (3 - 2 * (fx - x0));
        const a = lattice[y0 * cells + x0];
        const b = lattice[y0 * cells + ((x0 + 1) % cells)];
        const c = lattice[((y0 + 1) % cells) * cells + x0];
        const d = lattice[((y0 + 1) % cells) * cells + ((x0 + 1) % cells)];
        height[y * size + x] += (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * amp;
      }
    }
  }
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  const n = new THREE.Vector3();
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      n.set((at(x - 1, y) - at(x + 1, y)) * 9, (at(x, y - 1) - at(x, y + 1)) * 9, 1).normalize();
      const o = (y * size + x) * 4;
      data[o] = (n.x * 0.5 + 0.5) * 255;
      data[o + 1] = (n.y * 0.5 + 0.5) * 255;
      data[o + 2] = (n.z * 0.5 + 0.5) * 255;
      data[o + 3] = Math.min(255, Math.max(0, at(x, y) * 255 * 0.85));
    }
  }
  const texture = disposer.add(new THREE.DataTexture(data, size, size));
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** 갈라진 틈 무늬: 값이 클수록 금 간 자리다. 반복되는 보로노이 경계 */
function createCrackTexture(disposer: Disposer): THREE.DataTexture {
  const size = 256;
  const cells = 7;
  const random = rng(123);
  const points = Array.from({ length: cells * cells }, (_, i) => [(i % cells) + random(), Math.floor(i / cells) + random()]);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 선이 곧게 보이지 않도록 좌표를 흔든다
      const u = (x / size) * cells + Math.sin((y / size) * Math.PI * 22) * 0.07 + Math.sin((y / size) * Math.PI * 58) * 0.03;
      const v = (y / size) * cells + Math.sin((x / size) * Math.PI * 26) * 0.07 + Math.sin((x / size) * Math.PI * 46) * 0.03;
      const cx = Math.floor(u);
      const cy = Math.floor(v);
      let a = 9;
      let b = 9;
      for (let j = cy - 1; j <= cy + 1; j++) {
        for (let i = cx - 1; i <= cx + 1; i++) {
          const wi = ((i % cells) + cells) % cells;
          const wj = ((j % cells) + cells) % cells;
          const p = points[wi + wj * cells];
          const d = Math.hypot(u - (p[0] + i - wi), v - (p[1] + j - wj));
          if (d < a) { b = a; a = d; } else if (d < b) b = d;
        }
      }
      const o = (y * size + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = Math.max(0, 1 - (b - a) / 0.09) * 255;
      data[o + 3] = 255;
    }
  }
  const texture = disposer.add(new THREE.DataTexture(data, size, size));
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

const ALBEDO: Record<SurfaceId, string> = {
  rocky: /* glsl */ `
    float strata = texture2D(uDetail, vec2(vWPos.y / 52.0 + mid * 0.5, (vWPos.x + vWPos.z) / 420.0)).a;
    vec3 col = mix(vec3(0.052, 0.064, 0.085), vec3(0.17, 0.195, 0.23), smoothstep(0.3, 0.68, macro));
    col = mix(col, vec3(0.135, 0.112, 0.098), smoothstep(0.52, 0.68, mid) * 0.7);
    float cliff = smoothstep(0.16, 0.42, slope);
    float crag = texture2D(uDetail, vec2(vWPos.x + vWPos.z, vWPos.y * 1.6) / 46.0).a;
    col = mix(col, (vec3(0.05, 0.058, 0.076) + vec3(0.075, 0.084, 0.1) * smoothstep(0.35, 0.7, strata)) * (0.45 + 1.15 * crag), cliff);
    // 높은 봉우리의 밝은 먼지
    col = mix(col, vec3(0.36, 0.41, 0.48), smoothstep(70.0, 190.0, vWPos.y + mid * 60.0) * (1.0 - cliff * 0.8));
    col *= 0.62 + 0.76 * fine;
    col *= 1.0 - 0.3 * smoothstep(0.55, 0.3, mid) * (1.0 - cliff);
  `,
  desert: /* glsl */ `
    vec3 col = mix(vec3(0.47, 0.215, 0.07), vec3(0.66, 0.36, 0.13), smoothstep(0.3, 0.7, macro));
    col = mix(col, vec3(0.72, 0.46, 0.21), smoothstep(0.55, 0.72, mid) * 0.6);
    float cliff = smoothstep(0.2, 0.42, slope);
    float band = texture2D(uDetail, vec2(vWPos.y / 34.0 + mid * 0.12, 0.37)).a;
    float band2 = texture2D(uDetail, vec2(vWPos.y / 9.0, 0.81 + (vWPos.x + vWPos.z) / 1400.0)).a;
    vec3 rock = mix(vec3(0.19, 0.045, 0.022), vec3(0.50, 0.17, 0.065), smoothstep(0.38, 0.6, band));
    rock = mix(rock, vec3(0.62, 0.34, 0.17), smoothstep(0.55, 0.68, band2) * 0.6);
    col = mix(col, rock * (0.7 + 0.6 * fine), cliff);
    col *= 0.86 + 0.28 * fine;
  `,
};

/** 지면 디테일과 균열 텍스처. 두 행성이 함께 쓰며 한 번만 만든다 */
export function terrainTextures(renderer: THREE.WebGLRenderer): { detail: THREE.DataTexture; cracks: THREE.DataTexture } {
  return cachedBake(renderer, 'terrain-textures', (keep) => ({ detail: createDetailTexture(keep), cracks: createCrackTexture(keep) }));
}

export function createTerrainMaterial(
  renderer: THREE.WebGLRenderer, disposer: Disposer, id: SurfaceId, atmo: Atmosphere,
): THREE.MeshStandardMaterial {
  const { detail, cracks } = terrainTextures(renderer);
  const material = disposer.add(new THREE.MeshStandardMaterial({ roughness: id === 'rocky' ? 0.86 : 0.93, metalness: 0.02 }));
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = { value: detail };
    shader.uniforms.uCracks = { value: cracks };
    shader.uniforms.uHazeSun = { value: atmo.sunDir };
    shader.uniforms.uHazeColor = { value: atmo.horizon };
    shader.uniforms.uHazeGlow = { value: atmo.glow };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNormal;')
      .replace('#include <fog_vertex>', /* glsl */ `
        #include <fog_vertex>
        vec4 wp = vec4(transformed, 1.0);
        vec3 wn = objectNormal;
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
          wn = mat3(instanceMatrix) * wn;
        #endif
        vWPos = (modelMatrix * wp).xyz;
        vWNormal = normalize(mat3(modelMatrix) * wn);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uDetail;\nuniform sampler2D uCracks;\nvarying vec3 vWPos;\nvarying vec3 vWNormal;\n${GLSL_HAZE}`)
      .replace('#include <color_fragment>', /* glsl */ `
        #include <color_fragment>
        {
          vec3 wn = normalize(vWNormal);
          float slope = 1.0 - wn.y;
          float macro = texture2D(uDetail, vWPos.xz / 610.0).a;
          float mid = texture2D(uDetail, vWPos.xz / 71.0 + 0.3).a;
          vec3 tw = pow(abs(wn), vec3(4.0));
          tw /= tw.x + tw.y + tw.z;
          // 회전한 두 표본을 섞어 타일 반복이 드러나지 않게 한다
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          float flatFine = 0.5 * (texture2D(uDetail, rot * vWPos.xz / 7.3).a + texture2D(uDetail, vWPos.xz * rot / 17.9 + 0.4).a);
          float fine = flatFine * tw.y
            + texture2D(uDetail, vWPos.zy / 7.3).a * tw.x + texture2D(uDetail, vWPos.xy / 7.3).a * tw.z;
          // 멀리서는 반복 무늬가 보이므로 미세 결을 평균값으로 되돌린다
          float farFade = smoothstep(70.0, 320.0, length(vViewPosition));
          fine = mix(fine, 0.42, farFade);
          ${ALBEDO[id]}
          // 가까운 평지의 균열. 군데군데만 나타난다
          float crackNear = smoothstep(55.0, 14.0, length(vViewPosition)) * smoothstep(0.82, 0.95, wn.y);
          float patchy = smoothstep(${id === 'rocky' ? '0.34, 0.5' : '0.52, 0.66'}, texture2D(uDetail, vWPos.xz / 43.0 + 0.7).a);
          col *= 1.0 - 0.55 * crackNear * patchy * texture2D(uCracks, vWPos.xz / 13.0).r;
          diffuseColor.rgb = col;
        }`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        #include <normal_fragment_maps>
        {
          vec3 wn = normalize(vWNormal);
          vec3 tw = pow(abs(wn), vec3(4.0));
          tw /= tw.x + tw.y + tw.z;
          vec3 bump = vec3(0.0);
          for (int i = 0; i < 2; i++) {
            float s = i == 0 ? 3.1 : 23.0;
            float w = 1.0 - smoothstep(s * 8.0, s * 24.0, length(vViewPosition));
            vec2 nx = texture2D(uDetail, vWPos.zy / s).xy * 2.0 - 1.0;
            mat2 rot = i == 0 ? mat2(0.8, 0.6, -0.6, 0.8) : mat2(0.28, -0.96, 0.96, 0.28);
            vec2 ny = (texture2D(uDetail, rot * vWPos.xz / s).xy * 2.0 - 1.0) * rot;
            vec2 nz = texture2D(uDetail, vWPos.xy / s).xy * 2.0 - 1.0;
            bump += w * (tw.x * vec3(0.0, nx.y, nx.x) + tw.y * vec3(ny.x, 0.0, ny.y) + tw.z * vec3(nz.x, nz.y, 0.0));
          }
          ${id === 'desert' ? `
          // 모래 물결
          float fade = smoothstep(90.0, 20.0, length(vViewPosition)) * smoothstep(0.82, 0.96, wn.y);
          vec2 rdir = vec2(0.34, 0.94);
          float phase = dot(vWPos.xz, rdir) * 5.2 + texture2D(uDetail, vWPos.xz / 19.0).a * 14.0;
          bump = bump * 0.4 + vec3(rdir.x, 0.0, rdir.y) * cos(phase) * 0.3 * fade;
          ` : 'bump *= 0.9;'}
          normal = normalize(normal + mat3(viewMatrix) * bump);
        }`)
      .replace('#include <fog_fragment>', /* glsl */ `
        {
          float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(normalize(vWPos - cameraPosition)), fogFactor);
        }`);
  };
  material.customProgramCacheKey = () => `terrain-${id}`;
  return material;
}
