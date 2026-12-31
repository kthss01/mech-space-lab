import * as THREE from 'three';
import { damp } from './util';

const PARTICLES = 320;
const LIFE = 0.35;

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
  }
`;

const FLAME_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  varying float vT;
  varying float vFacing;
  varying float vNoise;
  ${NOISE}
  void main() {
    vT = -position.y;
    float a = atan(position.z, position.x);
    vNoise = noise(vec2(a * 3.0 + uSeed, vT * 5.0 - uTime * 18.0));
    vec3 p = position;
    p.xz *= 1.0 + (vNoise - 0.5) * 0.7 * vT;
    p.x += (noise(vec2(uTime * 23.0, uSeed)) - 0.5) * 0.5 * vT * vT;
    p.z += (noise(vec2(uSeed, uTime * 19.0)) - 0.5) * 0.5 * vT * vT;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
    gl_Position = projectionMatrix * mv;
  }
`;

const FLAME_FRAG = /* glsl */ `
  uniform float uPower;
  uniform float uBoost;
  varying float vT;
  varying float vFacing;
  varying float vNoise;
  void main() {
    float fade = pow(max(1.0 - vT, 0.0), 1.4) * pow(max(vFacing, 0.0), 1.3);
    vec3 core = mix(vec3(0.9, 1.9, 3.0), vec3(1.5, 1.9, 3.4), uBoost);
    vec3 tail = mix(vec3(0.08, 0.3, 1.5), vec3(0.55, 0.25, 1.6), uBoost);
    vec3 color = mix(core, tail, smoothstep(0.0, 0.65, vT)) * (0.75 + vNoise * 0.6);
    gl_FragColor = vec4(color, fade * uPower);
  }
`;

// 노즐 앞의 원형 플레어. 정점 셰이더에서 화면을 향하게 만든다.
const FLARE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mv.xy += position.xy * length(modelMatrix[0].xyz);
    mv.z += 0.3;
    gl_Position = projectionMatrix * mv;
  }
`;

const FLARE_FRAG = /* glsl */ `
  uniform float uPower;
  uniform float uBoost;
  varying vec2 vUv;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float a = pow(max(1.0 - d, 0.0), 2.2);
    gl_FragColor = vec4(mix(vec3(0.5, 1.2, 2.4), vec3(0.9, 1.1, 2.6), uBoost), a * uPower * 0.3);
  }
`;

const SPARK_VERT = /* glsl */ `
  attribute float life;
  uniform float uScale;
  varying float vLife;
  void main() {
    vLife = life;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = min(10.0, 0.16 * life * uScale / max(-mv.z, 1.0));
    gl_Position = projectionMatrix * mv;
  }
`;

const SPARK_FRAG = /* glsl */ `
  varying float vLife;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0 || vLife <= 0.0) discard;
    gl_FragColor = vec4(vec3(0.5, 1.2, 2.4), (1.0 - d) * vLife * 0.45);
  }
`;

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };

/**
 * 포인트 라이트는 게임 전체에 하나만 둔다. 개수가 바뀌면 모든 셰이더를 다시 컴파일하므로
 * 항상 지금 월드의 장면에 두고(main.ts), 분사 중인 기체의 위치와 밝기만 옮긴다.
 */
export const thrusterLight = new THREE.PointLight(0x66aaff, 0, 40, 2);
const light = thrusterLight;
/** 조명을 쓰고 있는 기체 */
let lit: THREE.Object3D | null = null;

/** size: 8m 메카를 1로 본 불꽃 크기 배율 */
export function createThrusters(container: THREE.Object3D, sockets: THREE.Object3D[], size = 1) {
  const uTime = { value: 0 };
  const uPower = { value: 0 };
  const uBoost = { value: 0 };

  const cone = new THREE.CylinderGeometry(1, 0.12, 1, 16, 8, true).translate(0, -0.5, 0);
  const quad = new THREE.PlaneGeometry(2, 2);
  const flare = new THREE.ShaderMaterial({ uniforms: { uPower, uBoost }, vertexShader: FLARE_VERT, fragmentShader: FLARE_FRAG, ...additive });

  const flames = sockets.map((socket, i) => {
    const group = new THREE.Group();
    const flame = new THREE.Mesh(cone, new THREE.ShaderMaterial({
      uniforms: { uTime, uPower, uBoost, uSeed: { value: i * 7.31 } },
      vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG, side: THREE.DoubleSide, ...additive,
    }));
    const glow = new THREE.Mesh(quad, flare);
    flame.frustumCulled = glow.frustumCulled = false;
    group.add(flame, glow);
    group.visible = false;
    container.add(group);
    return { socket, group, flame, glow };
  });

  // 파티클은 월드 좌표계에서 움직인다
  const positions = new Float32Array(PARTICLES * 3);
  const velocities = new Float32Array(PARTICLES * 3);
  const lives = new Float32Array(PARTICLES);
  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const lifeAttr = new THREE.BufferAttribute(lives, 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('life', lifeAttr);
  const uScale = { value: 600 };
  const sparks = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms: { uScale }, vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG, ...additive,
  }));
  sparks.frustumCulled = false;
  const bufferSize = new THREE.Vector2();
  sparks.onBeforeRender = (renderer) => { uScale.value = renderer.getDrawingBufferSize(bufferSize).y; };

  let cursor = 0;
  let pending = 0;
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const invQuat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const dir = new THREE.Vector3();

  return {
    sparks,
    reset(): void {
      lives.fill(0);
      lifeAttr.needsUpdate = true;
      uPower.value = uBoost.value = 0;
      if (lit === container) light.intensity = 0;
      for (const f of flames) f.group.visible = false;
    },
    update(dt: number, throttle: number, boosting: boolean, velocity: THREE.Vector3): void {
      uTime.value += dt;
      uPower.value += (throttle - uPower.value) * damp(12, dt);
      uBoost.value += ((boosting ? 1 : 0) - uBoost.value) * damp(8, dt);
      const power = uPower.value < 0.02 ? 0 : uPower.value;
      const boost = uBoost.value;
      const flicker = 0.92 + 0.08 * Math.sin(uTime.value * 47) * Math.sin(uTime.value * 31);
      container.updateWorldMatrix(true, true);
      if (power > 0) lit = container;
      if (lit === container) {
        light.intensity = power * (40 + boost * 50) * flicker;
        container.localToWorld(light.position.set(0, 3, -3).multiplyScalar(size));
      }
      container.getWorldQuaternion(invQuat).invert();
      pending = Math.min(pending + dt * power * (90 + boost * 160), 40);

      for (const f of flames) {
        f.group.visible = power > 0;
        if (!power) continue;
        f.socket.matrixWorld.decompose(pos, quat, scale);
        container.worldToLocal(f.group.position.copy(pos));
        f.group.quaternion.multiplyQuaternions(invQuat, quat);
        const radius = (0.3 + 0.12 * boost) * size;
        f.flame.scale.set(radius, (0.8 + 2.4 * power + 3.5 * boost) * flicker * size, radius);
        f.glow.scale.setScalar((0.35 + 0.35 * power + 0.3 * boost) * flicker * size);
      }

      // 새 파티클을 소켓에 번갈아 배치
      while (pending >= 1 && flames.length && power) {
        pending -= 1;
        const f = flames[cursor % flames.length];
        f.socket.matrixWorld.decompose(pos, quat, scale);
        dir.set(0, -1, 0).applyQuaternion(quat);
        const i = cursor % PARTICLES;
        const i3 = i * 3;
        const speed = 18 + 25 * boost;
        const back = Math.random() * dt; // 프레임 사이 빈틈 메우기
        positions[i3] = pos.x - velocity.x * back + (Math.random() - 0.5) * 0.3;
        positions[i3 + 1] = pos.y - velocity.y * back + (Math.random() - 0.5) * 0.3;
        positions[i3 + 2] = pos.z - velocity.z * back + (Math.random() - 0.5) * 0.3;
        velocities[i3] = velocity.x * 0.85 + dir.x * speed + (Math.random() - 0.5) * 5;
        velocities[i3 + 1] = velocity.y * 0.85 + dir.y * speed + (Math.random() - 0.5) * 5;
        velocities[i3 + 2] = velocity.z * 0.85 + dir.z * speed + (Math.random() - 0.5) * 5;
        lives[i] = 1;
        cursor = (cursor + 1) % (PARTICLES * Math.max(flames.length, 1));
      }

      for (let i = 0; i < PARTICLES; i++) {
        if (lives[i] <= 0) continue;
        lives[i] = Math.max(0, lives[i] - dt / LIFE);
        const i3 = i * 3;
        positions[i3] += velocities[i3] * dt;
        positions[i3 + 1] += velocities[i3 + 1] * dt;
        positions[i3 + 2] += velocities[i3 + 2] * dt;
      }
      posAttr.needsUpdate = true;
      lifeAttr.needsUpdate = true;
    },
  };
}
