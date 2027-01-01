/** 전투 전용 효과: 적 추진기 불꽃, 실드 막, 파편. 조명은 쓰지 않는다 */
import * as THREE from 'three';
import { createEffects, type ParticleInit } from '../weapons/effects';
import type { Body } from './models';

const MAX_PLUMES = 220;
const MAX_DEBRIS = 90;
const SHIELD_HITS = 4;

/** 모든 적의 분사 불꽃을 한 번에 그린다 */
function createPlumes() {
  const geometry = new THREE.CylinderGeometry(0.14, 1, 1, 10, 6, true).rotateX(Math.PI).translate(0, -0.5, 0);
  const uniforms = { uTime: { value: 0 } };
  const mesh = new THREE.InstancedMesh(geometry, new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying float vT, vFacing;
      void main() {
        vT = -position.y;
        float seed = float(gl_InstanceID) * 1.7;
        vec3 p = position;
        p.y *= 0.9 + 0.1 * sin(uTime * 43.0 + seed) + 0.05 * sin(uTime * 71.0 + seed * 2.0);
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        vec3 n = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * vec3(normal.x, 0.0, normal.z));
        vFacing = abs(dot(n, normalize(mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vT, vFacing;
      void main() {
        float fade = pow(clamp(1.0 - vT, 0.0, 1.0), 1.7) * pow(clamp(vFacing, 0.0, 1.0), 1.5);
        gl_FragColor = vec4(mix(vec3(3.4, 1.9, 1.1), vec3(1.9, 0.28, 0.06), smoothstep(0.0, 0.45, vT)) * fade, 1.0);
      }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }), MAX_PLUMES);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  return {
    mesh,
    begin(dt: number): void {
      uniforms.uTime.value += dt;
      mesh.count = 0;
    },
    /** thrust 0..2 */
    add(body: Body, thrust: number, size: number): void {
      const r = 0.34 * size * (0.8 + thrust * 0.25);
      scale.set(r, (0.8 + 3.6 * thrust) * size, r);
      for (const socket of body.thrusters) {
        if (mesh.count >= MAX_PLUMES) return;
        mesh.setMatrixAt(mesh.count++, matrix.copy(socket.matrixWorld).scale(scale));
      }
    },
    end(): void { mesh.instanceMatrix.needsUpdate = true; },
  };
}

/** 맞은 곳을 중심으로 육각 무늬가 잠깐 퍼지는 실드 막 */
function createShield() {
  const hits = Array.from({ length: SHIELD_HITS }, () => new THREE.Vector4(0, 1, 0, 9));
  const uniforms = { uHits: { value: hits }, uWhole: { value: 0 }, uBreak: { value: 0 } };
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      varying float vRim;
      void main() {
        vDir = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vRim = 1.0 - abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec4 uHits[${SHIELD_HITS}];
      uniform float uWhole, uBreak;
      varying vec3 vDir;
      varying float vRim;
      // 육각 칸의 가장자리까지 거리(0: 모서리, 0.5: 가운데)
      float hexEdge(vec2 p) {
        const vec2 s = vec2(1.0, 1.7320508);
        vec4 c = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
        vec4 h = vec4(p - c.xy * s, p - (c.zw + 0.5) * s);
        vec2 q = abs(dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw);
        return 0.5 - max(dot(q, s * 0.5), q.x);
      }
      vec2 around(vec3 d, vec3 axis) {
        vec3 side = normalize(abs(axis.y) < 0.95 ? cross(axis, vec3(0.0, 1.0, 0.0)) : cross(axis, vec3(1.0, 0.0, 0.0)));
        vec3 up = cross(side, axis);
        vec2 flat2 = vec2(dot(d, side), dot(d, up));
        return flat2 / max(length(flat2), 1e-4) * acos(clamp(dot(d, axis), -1.0, 1.0));
      }
      void main() {
        vec3 d = normalize(vDir);
        vec3 color = vec3(0.0);
        for (int i = 0; i < ${SHIELD_HITS}; i++) {
          float age = uHits[i].w;
          if (age > 1.0) continue;
          vec2 p = around(d, uHits[i].xyz);
          float r = length(p);
          float line = smoothstep(0.1, 0.02, hexEdge(p * 5.5));
          float wave = exp(-pow((r - age * 1.5) * 5.0, 2.0));
          float core = exp(-r * r * 9.0) * (1.0 - age);
          float fade = (1.0 - age) * smoothstep(1.5, 0.2, r);
          color += vec3(0.25, 0.85, 1.7) * (line * (0.35 * fade + wave * fade * 1.3) + core * 0.55 + wave * fade * 0.12);
        }
        if (uWhole + uBreak > 0.0) {
          float line = smoothstep(0.09, 0.02, hexEdge(around(d, vec3(0.0, 1.0, 0.0)) * 5.5));
          color += vec3(0.25, 0.85, 1.7) * (uWhole * (line * 0.35 + pow(vRim, 2.5) * 0.5) + uBreak * line * 1.1);
        }
        gl_FragColor = vec4(color, 1.0);
      }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  mesh.visible = false;
  mesh.renderOrder = 9;
  let cursor = 0;
  return {
    mesh,
    /** direction은 몸 중심에서 맞은 쪽(단위) */
    hit(direction: THREE.Vector3): void {
      cursor = (cursor + 1) % SHIELD_HITS;
      hits[cursor].set(direction.x, direction.y, direction.z, 0);
    },
    /** 실드가 깨졌다 */
    shatter(): void { uniforms.uBreak.value = 1; },
    /** 실드가 다시 차기 시작했다 */
    restore(): void { uniforms.uWhole.value = 0.8; },
    update(dt: number, center: THREE.Vector3 | null, radius: number): void {
      let on = false;
      for (const h of hits) {
        h.w += dt / 0.55;
        if (h.w < 1) on = true;
      }
      uniforms.uWhole.value = Math.max(0, uniforms.uWhole.value - dt * 1.2);
      uniforms.uBreak.value = Math.max(0, uniforms.uBreak.value - dt * 2.6);
      mesh.visible = !!center && (on || uniforms.uWhole.value > 0 || uniforms.uBreak.value > 0);
      if (!center) return;
      mesh.position.copy(center);
      mesh.scale.setScalar(radius * (1 + (1 - uniforms.uBreak.value) * uniforms.uBreak.value * 0.5));
    },
  };
}

interface Chunk {
  life: number;
  size: number;
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  axis: THREE.Vector3;
  rate: number;
}

/** 격파된 기체의 장갑 조각 */
function createDebris() {
  const geometry = new THREE.IcosahedronGeometry(1, 0).scale(1, 0.28, 0.62);
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ color: 0x4a4648, metalness: 0.6, roughness: 0.5, flatShading: true, emissive: 0x2a0a04 }), MAX_DEBRIS);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  const chunks: Chunk[] = Array.from({ length: MAX_DEBRIS }, () => ({
    life: 0, size: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), axis: new THREE.Vector3(), rate: 0,
  }));
  const turn = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  let cursor = 0;
  return {
    mesh,
    burst(at: THREE.Vector3, carry: THREE.Vector3, count: number, size: number): void {
      for (let i = 0; i < count; i++) {
        const c = chunks[(cursor = (cursor + 1) % MAX_DEBRIS)];
        c.life = 4 + Math.random() * 4;
        c.size = size * (0.3 + Math.random() * Math.random() * 1.3);
        c.v.randomDirection();
        c.p.copy(at).addScaledVector(c.v, size * 2);
        c.v.multiplyScalar(12 + Math.random() * 38).addScaledVector(carry, 0.6);
        c.q.random();
        c.axis.randomDirection();
        c.rate = 1 + Math.random() * 7;
      }
    },
    update(dt: number): void {
      let n = 0;
      for (const c of chunks) {
        if (c.life <= 0) continue;
        c.life -= dt;
        c.p.addScaledVector(c.v, dt);
        c.v.multiplyScalar(1 - 0.12 * dt);
        c.q.premultiply(turn.setFromAxisAngle(c.axis, c.rate * dt));
        // 사라질 때는 작아진다
        mesh.setMatrixAt(n++, matrix.compose(c.p, c.q, scale.setScalar(c.size * Math.min(1, Math.max(0, c.life)))));
      }
      mesh.count = n;
      if (n) mesh.instanceMatrix.needsUpdate = true;
    },
    reset(): void {
      for (const c of chunks) c.life = 0;
      mesh.count = 0;
    },
  };
}

/** 프레임마다 겹쳐 그리는 빛이 주사율과 상관없이 같은 밝기가 되게 하는 불투명도 */
export const steady = (dt: number, life: number): number => Math.min(1, (dt / life) * 1.3);

export function createCombatEffects() {
  const group = new THREE.Group();
  /** 적의 탄과 폭발 */
  const main = createEffects(false);
  /** 전함의 포. 대공 탄막이 적의 탄을 밀어내지 않도록 따로 둔다 */
  const flak = createEffects(false);
  const plumes = createPlumes();
  const shield = createShield();
  const debris = createDebris();
  group.add(main.group, flak.group, plumes.mesh, shield.mesh, debris.mesh);

  const p = new THREE.Vector3();
  const v = new THREE.Vector3();
  const CORE = { life: 0.13, size: 1, endSize: 1, color: [5, 3.2, 1.7] as const };
  const BALL = { life: 1, size: 1, endSize: 1, color: [4.2, 1.5, 0.35] as const, endColor: [0.35, 0.03, 0.01] as const, alpha: 0.6, drag: 2.6 };
  const SPARK = { life: 1, size: 0.4, endSize: 0.05, color: [5, 2.6, 0.9] as const, endColor: [1.6, 0.2, 0.05] as const, drag: 0.9 };
  const DARK = { life: 1, size: 1, endSize: 1, color: [0.035, 0.03, 0.032] as const, endColor: [0.07, 0.065, 0.07] as const, alpha: 0.5, drag: 1.8 };
  /** 우주의 폭발: 짧은 섬광, 식어 가는 불덩이, 멀리 튀는 불티, 옅은 그을음. carry는 터진 물체의 속도 */
  function blast(at: THREE.Vector3, scale: number, carry: THREE.Vector3 | null = null): void {
    const cx = (carry?.x ?? 0) * 0.5;
    const cy = (carry?.y ?? 0) * 0.5;
    const cz = (carry?.z ?? 0) * 0.5;
    CORE.size = 2.2 * scale;
    CORE.endSize = 5.5 * scale;
    main.glow.spawn(at, cx, cy, cz, CORE);
    const scatter = (layer: typeof main.glow, count: number, reach: number, speed: number, init: { life: number } & ParticleInit, life: number) => {
      for (let i = 0; i < count; i++) {
        v.randomDirection();
        p.copy(at).addScaledVector(v, reach * Math.random());
        v.multiplyScalar(speed * (0.3 + Math.random() * 0.7));
        init.life = life * (0.6 + Math.random() * 0.7);
        layer.spawn(p, v.x + cx, v.y + cy, v.z + cz, init);
      }
    };
    BALL.size = 1.3 * scale;
    BALL.endSize = 2.5 * scale;
    scatter(main.glow, Math.round(10 + 6 * scale), 1.3 * scale, 8 * scale, BALL, 0.7);
    SPARK.size = 0.25 + 0.08 * scale;
    scatter(main.glow, Math.round(10 + 16 * scale), scale, 38 + 26 * scale, SPARK, 1.1);
    DARK.size = 1.2 * scale;
    DARK.endSize = 4 * scale;
    scatter(main.smoke, Math.round(4 + 3 * scale), 1.5 * scale, 7 * scale, DARK, 1.8);
  }
  return {
    group, main, flak, plumes, shield, debris, blast,
    reset(): void {
      main.reset();
      flak.reset();
      debris.reset();
      plumes.mesh.count = 0;
      shield.mesh.visible = false;
    },
  };
}
export type CombatEffects = ReturnType<typeof createCombatEffects>;
