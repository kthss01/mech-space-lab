import * as THREE from 'three';
import type { Disposer } from '../world/common';

/** 증기와 불꽃에 쓰는 점 입자 */
export function createParticles(disposer: Disposer, count: number, color: THREE.Color, additive: boolean) {
  const pos = new Float32Array(count * 3);
  const data = new Float32Array(count * 2); // 크기, 불투명도
  const vel = new Float32Array(count * 3);
  const life = new Float32Array(count);
  const max = new Float32Array(count).fill(1);
  const size = new Float32Array(count);
  const geo = disposer.add(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('data', new THREE.BufferAttribute(data, 2));
  const mat = disposer.add(new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color } },
    vertexShader: /* glsl */ `
      attribute vec2 data;
      varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = min(data.x * 800.0 / max(-mv.z, 0.5), 300.0);
        vAlpha = data.y;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(uColor, vAlpha * smoothstep(1.0, 0.1, r));
      }`,
    transparent: true, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  }));
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  let next = 0;
  return {
    points,
    emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, seconds: number, s: number): void {
      const i = next = (next + 1) % count;
      pos.set([x, y, z], i * 3);
      vel.set([vx, vy, vz], i * 3);
      life[i] = max[i] = seconds;
      size[i] = s;
    },
    update(dt: number, gravity: number, grow: number, alpha: number): void {
      for (let i = 0; i < count; i++) {
        life[i] = Math.max(0, life[i] - dt);
        const j = i * 3;
        vel[j + 1] -= gravity * dt;
        for (let k = 0; k < 3; k++) pos[j + k] += vel[j + k] * dt;
        const k = life[i] / max[i];
        data[i * 2] = size[i] * (1 + (1 - k) * grow);
        data[i * 2 + 1] = k * alpha;
      }
      geo.attributes.position.needsUpdate = geo.attributes.data.needsUpdate = true;
    },
    clear(): void {
      life.fill(0);
      data.fill(0);
      geo.attributes.data.needsUpdate = true;
    },
  };
}

/** 추진 불꽃 묶음. 각 불꽃은 로컬 -Y로 뻗는다 */
export function createFlames(disposer: Disposer, parent: THREE.Object3D, count: number) {
  const uniforms = { uTime: { value: 0 }, uPower: { value: 0 } };
  const layer = (color: THREE.Color) => disposer.add(new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uColor: { value: color } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying float vT;
      varying float vFacing;
      void main() {
        vT = -position.y;
        vec3 p = position;
        p.xz *= 1.0 + 0.3 * sin(uTime * 61.0 + vT * 23.0) * vT;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uPower;
      varying float vT;
      varying float vFacing;
      void main() { gl_FragColor = vec4(uColor * uPower * pow(max(1.0 - vT, 0.0), 1.5) * (0.25 + 0.75 * vFacing), 1.0); }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  const outer = layer(new THREE.Color(0.14, 0.36, 1.1));
  const core = layer(new THREE.Color(0.9, 1.5, 2.2));
  const cone = disposer.add(new THREE.ConeGeometry(1, 1, 18, 6, true).rotateX(Math.PI).translate(0, -0.5, 0));
  const list = Array.from({ length: count }, () => {
    const g = new THREE.Group();
    const a = new THREE.Mesh(cone, outer);
    const b = new THREE.Mesh(cone, core);
    a.scale.set(0.5, 1, 0.5);
    b.scale.set(0.24, 0.6, 0.24);
    a.frustumCulled = b.frustumCulled = false;
    g.add(a, b);
    g.scale.setScalar(1e-4);
    parent.add(g);
    return g;
  });
  return { list, uniforms };
}

/** 화면 전체를 덮는 흰 섬광 */
export function createFlash(disposer: Disposer, parent: THREE.Object3D) {
  const material = disposer.add(new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: 0 } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform float uAlpha; void main() { gl_FragColor = vec4(vec3(5.0, 5.6, 6.5), uAlpha); }',
    transparent: true, depthTest: false, depthWrite: false,
  }));
  const mesh = new THREE.Mesh(disposer.add(new THREE.PlaneGeometry(2, 2)), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;
  parent.add(mesh);
  return (alpha: number): void => {
    material.uniforms.uAlpha.value = THREE.MathUtils.clamp(alpha, 0, 1);
    mesh.visible = alpha > 0.001;
  };
}
