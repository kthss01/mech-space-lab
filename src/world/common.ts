import * as THREE from 'three';

/** dispose 대상 수집기 */
export class Disposer {
  private items: { dispose(): void }[] = [];
  add<T extends { dispose(): void }>(item: T): T {
    this.items.push(item);
    return item;
  }
  dispose(): void {
    for (const item of this.items) item.dispose();
    this.items.length = 0;
  }
}

/** 카메라 평행이동을 무시하고 항상 원경에 그리는 정점 셰이더 */
export const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = vec4(p.xy, p.w * 0.999999, p.w);
}
`;

export function createSkyDome(disposer: Disposer, fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.Mesh {
  const mesh = new THREE.Mesh(
    disposer.add(new THREE.SphereGeometry(1000, 48, 24)),
    disposer.add(new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX, fragmentShader, uniforms,
      side: THREE.BackSide, depthWrite: false,
    })),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}

/** 밝기와 색이 다양한 점 별. holes에 넣은 방향(행성)은 비운다 */
export function createStars(
  disposer: Disposer, count: number, random: () => number, intensity: number,
  holes: { dir: THREE.Vector3; angle: number }[] = [], horizonFade = false,
): THREE.Points {
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const tints = [0x9db8ff, 0xcfdcff, 0xffffff, 0xfff1d6, 0xffd2a1, 0xffb08a];
  const band = new THREE.Vector3(0.35, 0.85, 0.25).normalize();
  const v = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    do {
      v.set(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1);
    } while (v.lengthSq() > 1 || v.lengthSq() < 0.01);
    v.normalize();
    // 절반 가까이는 은하수 띠에 몰아 준다
    if (random() < 0.45) v.addScaledVector(band, -v.dot(band) * 0.85).normalize();
    const hidden = holes.some((h) => v.angleTo(h.dir) < h.angle);
    const m = Math.pow(random(), 9);
    c.setHex(tints[Math.floor(random() * tints.length)]);
    c.multiplyScalar(hidden ? 0 : (0.12 + random() * 0.25 + m * 2.6) * intensity);
    pos.set([v.x * 1000, v.y * 1000, v.z * 1000], i * 3);
    col.set([c.r, c.g, c.b], i * 3);
    size[i] = 1.2 + random() * 0.9 + m * 3.2;
  }
  const geo = disposer.add(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const mat = disposer.add(new THREE.ShaderMaterial({
    uniforms: { uFade: { value: horizonFade ? 1 : 0 }, uAmount: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float size;
      attribute vec3 color;
      uniform float uFade;
      varying vec3 vColor;
      void main() {
        vColor = color * mix(1.0, smoothstep(0.02, 0.45, normalize(position).y), uFade);
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = vec4(p.xy, p.w * 0.999998, p.w);
        gl_PointSize = size;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uAmount;
      varying vec3 vColor;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vColor * smoothstep(1.0, 0.2, r) * uAmount, 1.0);
      }`,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = -999;
  return points;
}

/** focus를 따라다니는 그림자용 태양광. 텍셀 단위로 스냅해 그림자 떨림을 막는다 */
export function createSunLight(color: number, intensity: number, sunDir: THREE.Vector3) {
  const light = new THREE.DirectionalLight(color, intensity);
  const range = 80;
  const mapSize = 2048;
  light.castShadow = true;
  light.shadow.mapSize.set(mapSize, mapSize);
  const cam = light.shadow.camera;
  cam.left = cam.bottom = -range;
  cam.right = cam.top = range;
  cam.near = 1;
  cam.far = 700;
  light.shadow.bias = -0.0004;
  light.shadow.normalBias = 0.12;
  const right = new THREE.Vector3(0, 1, 0).cross(sunDir).normalize();
  const up = new THREE.Vector3().crossVectors(sunDir, right);
  const texel = (range * 2) / mapSize;
  const center = new THREE.Vector3();
  return {
    light,
    follow(focus: THREE.Vector3): void {
      const x = Math.round(focus.dot(right) / texel) * texel;
      const y = Math.round(focus.dot(up) / texel) * texel;
      center.copy(sunDir).multiplyScalar(focus.dot(sunDir)).addScaledVector(right, x).addScaledVector(up, y);
      light.target.position.copy(center);
      light.position.copy(center).addScaledVector(sunDir, 350);
      light.target.updateMatrixWorld();
    },
  };
}

/** 점멸등/유도등. phase가 음수면 상시 점등 */
export function createBeacons(
  disposer: Disposer,
  lights: { position: THREE.Vector3; color: number; size: number; phase: number }[],
) {
  const pos = new Float32Array(lights.length * 3);
  const col = new Float32Array(lights.length * 3);
  const data = new Float32Array(lights.length * 2);
  const c = new THREE.Color();
  lights.forEach((l, i) => {
    l.position.toArray(pos, i * 3);
    c.setHex(l.color).toArray(col, i * 3);
    data.set([l.size, l.phase], i * 2);
  });
  const geo = disposer.add(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('data', new THREE.BufferAttribute(data, 2));
  const uniforms = { uTime: { value: 0 }, uScale: { value: 900 } };
  const mat = disposer.add(new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute vec2 data;
      uniform float uTime, uScale;
      varying vec3 vColor;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float on = data.y < 0.0 ? 1.0 : 0.08 + 0.92 * pow(max(0.0, sin((uTime * 0.8 - data.y) * 6.2831)), 8.0);
        vColor = color * on * 5.0;
        gl_PointSize = clamp(data.x * uScale / -mv.z, 2.0, 40.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = smoothstep(0.45, 0.2, r) + 0.18 * max(0.0, 1.0 - r);
        gl_FragColor = vec4(vColor * a, 1.0);
      }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  }));
  const points = new THREE.Points(geo, mat);
  return { points, uniforms };
}

/** 속이 빛나는 결정 재질: 면마다 밝기가 달라지고 가장자리가 강하게 빛난다 */
export function createCrystalMaterial(disposer: Disposer, color: number): THREE.MeshStandardMaterial {
  const material = disposer.add(new THREE.MeshStandardMaterial({
    color: 0x14303c, emissive: color, emissiveIntensity: 1, roughness: 0.14, metalness: 0.5,
  }));
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShard;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShard = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShard;')
      .replace('#include <emissivemap_fragment>', /* glsl */ `
      #include <emissivemap_fragment>
      {
        float facing = abs(dot(normal, normalize(vViewPosition)));
        vec3 wn = inverseTransformDirection(normal, viewMatrix);
        float facet = 0.5 + 0.5 * sin(wn.x * 7.0 + wn.z * 11.0 + wn.y * 5.0);
        // 결정 속을 지나는 빛줄기
        float vein = pow(0.5 + 0.5 * sin(vShard.y * 0.13 + sin(vShard.x * 0.31) * 1.4 + sin(vShard.z * 0.27) * 1.4), 6.0);
        totalEmissiveRadiance *= 0.08 + 0.42 * facet * facet + 0.35 * vein + 1.5 * pow(1.0 - facing, 3.0);
      }`);
  };
  material.customProgramCacheKey = () => 'crystal';
  return material;
}
