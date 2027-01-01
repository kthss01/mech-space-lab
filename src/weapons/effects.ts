import * as THREE from 'three';

/** 파티클 하나의 초기값. 생략한 값은 기본값을 쓴다 */
export interface ParticleInit {
  life: number;
  /** 시작·끝 반지름(m) */
  size: number;
  endSize?: number;
  /** 선형 색. 1을 넘으면 블룸이 번진다 */
  color: readonly [number, number, number];
  endColor?: readonly [number, number, number];
  alpha?: number;
  /** 속도 감쇠(1/s) */
  drag?: number;
  /** 월드 중력에 곱하는 값. 음수면 떠오른다 */
  gravity?: number;
}

const STRIDE = 19;
/**
 * 장소에 들어간 뒤 이만큼의 프레임 동안 크기 0인 것을 하나 그린다.
 * 드라이버는 셰이더를 처음 그리는 순간에 마저 준비하므로, 이것이 없으면 첫 발사 때 화면이 멈춘다
 */
const PRIME = 6;

const PARTICLE_VERT = /* glsl */ `
  attribute vec4 iPosSize;
  attribute vec4 iColor;
  varying vec2 vUv;
  varying vec4 vColor;
  void main() {
    vUv = position.xy;
    vColor = iColor;
    vec4 mv = viewMatrix * vec4(iPosSize.xyz, 1.0);
    mv.xy += position.xy * iPosSize.w;
    gl_Position = projectionMatrix * mv;
  }
`;

const GLOW_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying vec4 vColor;
  void main() {
    float a = max(1.0 - length(vUv), 0.0);
    gl_FragColor = vec4(vColor.rgb, vColor.a * a * a);
  }
`;

const SMOKE_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying vec4 vColor;
  void main() {
    float a = max(1.0 - length(vUv), 0.0);
    gl_FragColor = vec4(vColor.rgb, vColor.a * min(a * 1.8, 1.0));
  }
`;

const STREAK_VERT = /* glsl */ `
  attribute vec3 iStart;
  attribute vec3 iEnd;
  attribute vec4 iColor;
  attribute float iWidth;
  varying vec2 vUv;
  varying vec4 vColor;
  void main() {
    vUv = position.xy;
    vColor = iColor;
    vec3 a = (viewMatrix * vec4(iStart, 1.0)).xyz;
    vec3 b = (viewMatrix * vec4(iEnd, 1.0)).xyz;
    vec3 dir = b - a;
    float len = length(dir);
    dir = len > 1e-5 ? dir / len : vec3(0.0, 0.0, -1.0);
    vec3 p = mix(a, b, position.y);
    vec3 side = cross(dir, p);
    float l = length(side);
    side = l > 1e-4 ? side / l : vec3(1.0, 0.0, 0.0);
    p += side * position.x * iWidth + dir * (position.y * 2.0 - 1.0) * iWidth;
    gl_Position = projectionMatrix * vec4(p, 1.0);
  }
`;

const STREAK_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying vec4 vColor;
  void main() {
    float across = max(1.0 - abs(vUv.x), 0.0);
    float core = across * across * across;
    float tail = 0.15 + 0.85 * clamp(vUv.y, 0.0, 1.0);
    vec3 color = vColor.rgb * across + vec3(core * core * 2.0);
    gl_FragColor = vec4(color, vColor.a * across * tail);
  }
`;

/** 화면을 향하는 원형 파티클 풀. 살아 있는 것만 앞쪽에 모아 한 번에 그린다 */
function createParticles(capacity: number, additive: boolean) {
  // px py pz vx vy vz age life size0 size1 r0 g0 b0 r1 g1 b1 alpha drag gravity
  const data = new Float32Array(capacity * STRIDE);
  let count = 0;
  let cursor = 0;
  let prime = PRIME;

  const quad = new THREE.PlaneGeometry(2, 2);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.getAttribute('position'));
  const posSize = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const color = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('iPosSize', posSize);
  geometry.setAttribute('iColor', color);
  geometry.instanceCount = 0;
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    vertexShader: PARTICLE_VERT, fragmentShader: additive ? GLOW_FRAG : SMOKE_FRAG,
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = additive ? 11 : 10;

  return {
    mesh,
    spawn(p: THREE.Vector3, vx: number, vy: number, vz: number, o: ParticleInit): void {
      // 가득 차면 돌아가며 덮어쓴다
      const i = count < capacity ? count++ : (cursor = (cursor + 1) % capacity);
      const e = o.endColor ?? o.color;
      data.set([p.x, p.y, p.z, vx, vy, vz, 0, o.life, o.size, o.endSize ?? o.size,
        o.color[0], o.color[1], o.color[2], e[0], e[1], e[2], o.alpha ?? 1, o.drag ?? 0, o.gravity ?? 0], i * STRIDE);
    },
    update(dt: number, gravity: number): void {
      const ps = posSize.array as Float32Array;
      const cs = color.array as Float32Array;
      for (let i = 0; i < count; i++) {
        let o = i * STRIDE;
        data[o + 6] += dt;
        while (data[o + 6] >= data[o + 7]) {
          if (--count <= i) break;
          data.copyWithin(o, count * STRIDE, (count + 1) * STRIDE);
          data[o + 6] += dt;
        }
        if (i >= count) break;
        const t = data[o + 6] / data[o + 7];
        const keep = Math.exp(-data[o + 17] * dt);
        data[o + 3] *= keep;
        data[o + 4] = data[o + 4] * keep - gravity * data[o + 18] * dt;
        data[o + 5] *= keep;
        data[o] += data[o + 3] * dt;
        data[o + 1] += data[o + 4] * dt;
        data[o + 2] += data[o + 5] * dt;
        const k = i * 4;
        ps[k] = data[o];
        ps[k + 1] = data[o + 1];
        ps[k + 2] = data[o + 2];
        ps[k + 3] = data[o + 8] + (data[o + 9] - data[o + 8]) * Math.sqrt(t);
        o += 10;
        cs[k] = data[o] + (data[o + 3] - data[o]) * t;
        cs[k + 1] = data[o + 1] + (data[o + 4] - data[o + 1]) * t;
        cs[k + 2] = data[o + 2] + (data[o + 5] - data[o + 2]) * t;
        cs[k + 3] = data[o + 6] * (1 - t);
      }
      const shown = count || (prime > 0 ? 1 : 0);
      if (prime > 0) prime--;
      if (!count) ps[3] = cs[3] = 0;
      geometry.instanceCount = shown;
      for (const attr of [posSize, color]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, shown * 4);
        attr.needsUpdate = true;
      }
    },
    reset(): void {
      count = 0;
      prime = PRIME;
      geometry.instanceCount = 0;
    },
  };
}

/** 빛줄기(빔, 예광탄). 매 프레임 begin() 뒤에 add()로 다시 채운다 */
function createStreaks(capacity: number) {
  const quad = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.getAttribute('position'));
  const attribute = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage);
  const start = attribute(3);
  const end = attribute(3);
  const color = attribute(4);
  const width = attribute(1);
  geometry.setAttribute('iStart', start);
  geometry.setAttribute('iEnd', end);
  geometry.setAttribute('iColor', color);
  geometry.setAttribute('iWidth', width);
  geometry.instanceCount = 0;
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    vertexShader: STREAK_VERT, fragmentShader: STREAK_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 12;
  let count = 0;
  let prime = PRIME;

  return {
    mesh,
    begin(): void {
      count = 0;
    },
    add(a: THREE.Vector3, b: THREE.Vector3, w: number, rgb: readonly [number, number, number], alpha = 1): void {
      if (count >= capacity) return;
      a.toArray(start.array, count * 3);
      b.toArray(end.array, count * 3);
      color.setXYZW(count, rgb[0], rgb[1], rgb[2], alpha);
      width.array[count] = w;
      count++;
    },
    /** 다음 장소에서 셰이더를 다시 준비한다 */
    reset(): void {
      count = 0;
      prime = PRIME;
      geometry.instanceCount = 0;
    },
    end(): void {
      const shown = count || (prime > 0 ? 1 : 0);
      if (prime > 0) prime--;
      if (!count) {
        width.array[0] = 0;
        color.setW(0, 0);
      }
      geometry.instanceCount = shown;
      for (const attr of [start, end, color, width]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, shown * attr.itemSize);
        attr.needsUpdate = true;
      }
    },
  };
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** lit이 false면 조명을 장면에 넣지 않는다. 장면의 조명 개수는 늘 같아야 하므로 두 번째 묶음부터는 false로 만든다 */
export function createEffects(lit = true) {
  const glow = createParticles(1400, true);
  const smoke = createParticles(900, false);
  const streaks = createStreaks(160);
  // 조명은 하나만 두고 재사용한다. 항상 켜 두어 셰이더가 다시 컴파일되지 않게 한다
  const light = new THREE.PointLight(0xffffff, 0, 70, 2);
  const group = new THREE.Group();
  group.add(smoke.mesh, glow.mesh, streaks.mesh);
  if (lit) group.add(light);

  const v = new THREE.Vector3();
  const p = new THREE.Vector3();
  /** 임의의 단위 방향을 v에 넣는다 */
  function randomDir(): THREE.Vector3 {
    do v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1));
    while (v.lengthSq() > 1 || v.lengthSq() < 0.01);
    return v.normalize();
  }
  function burst(layer: typeof glow, at: THREE.Vector3, count: number, speed: number, bias: THREE.Vector3 | null, init: ParticleInit, jitter = 0): void {
    for (let i = 0; i < count; i++) {
      randomDir();
      p.copy(at).addScaledVector(v, jitter * Math.random());
      if (bias) v.addScaledVector(bias, 0.9).normalize();
      const s = speed * rand(0.35, 1);
      layer.spawn(p, v.x * s, v.y * s, v.z * s, { ...init, life: init.life * rand(0.65, 1.25) });
    }
  }
  function flash(at: THREE.Vector3, color: number, intensity: number): void {
    if (intensity < light.intensity) return;
    light.position.copy(at);
    light.color.setHex(color);
    light.intensity = intensity;
  }

  return {
    group, glow, smoke, streaks, flash,
    /** 총구 화염. dir은 발사 방향, carry는 기체 속도 */
    muzzle(at: THREE.Vector3, dir: THREE.Vector3, carry: THREE.Vector3, kind: 'beam' | 'gun' | 'rocket'): void {
      const color: [number, number, number] = kind === 'beam' ? [1.2, 3.2, 5] : [5, 2.6, 0.8];
      const size = kind === 'gun' ? 0.75 : 1.15;
      glow.spawn(at, carry.x, carry.y, carry.z, { life: 0.07, size, endSize: size * 1.7, color });
      for (let i = 1; i <= 3; i++) {
        p.copy(at).addScaledVector(dir, i * size * 0.6);
        glow.spawn(p, carry.x, carry.y, carry.z, { life: 0.05, size: size * (1 - i * 0.22), color });
      }
      for (let i = 0; i < 4; i++) {
        randomDir().multiplyScalar(5).addScaledVector(dir, rand(10, 30)).add(carry);
        glow.spawn(at, v.x, v.y, v.z, { life: rand(0.08, 0.18), size: 0.16, endSize: 0.03, color, drag: 3 });
      }
      if (kind !== 'beam') {
        randomDir().multiplyScalar(1.2).addScaledVector(dir, 4).add(carry);
        smoke.spawn(at, v.x, v.y, v.z, { life: 0.55, size: 0.3, endSize: 1.4, color: [0.22, 0.22, 0.23], alpha: 0.3, drag: 2.5 });
      }
      flash(at, kind === 'beam' ? 0x66ccff : 0xffaa55, kind === 'gun' ? 90 : 180);
    },
    /** 착탄 불꽃. ground가 있으면 그 색의 먼지를 함께 일으킨다 */
    impact(at: THREE.Vector3, normal: THREE.Vector3, color: readonly [number, number, number], scale: number, ground: readonly [number, number, number] | null): void {
      glow.spawn(at, 0, 0, 0, { life: 0.12, size: 1.4 * scale, endSize: 2.6 * scale, color });
      burst(glow, at, Math.round(9 * scale), 26 * scale, normal, { life: 0.35, size: 0.2, endSize: 0.03, color, drag: 2, gravity: 2 });
      if (ground) {
        burst(smoke, at, Math.round(5 * scale), 9 * scale, normal, { life: 1.3, size: 0.6 * scale, endSize: 2.8 * scale, color: ground, alpha: 0.6, drag: 2.4, gravity: 0.25 });
      } else {
        burst(smoke, at, 2, 4, normal, { life: 0.6, size: 0.4 * scale, endSize: 1.6 * scale, color: [0.2, 0.2, 0.22], alpha: 0.35, drag: 2 });
      }
      flash(at, 0xffcc88, 120 * scale);
    },
    explosion(at: THREE.Vector3, scale: number): void {
      glow.spawn(at, 0, 0, 0, { life: 0.14, size: 3.5 * scale, endSize: 7 * scale, color: [4, 2.6, 1.3], alpha: 0.85 });
      burst(glow, at, Math.round(16 * scale), 14 * scale, null, { life: 0.55, size: 2.1 * scale, endSize: 0.8 * scale, color: [4.5, 1.9, 0.45], endColor: [0.7, 0.08, 0.01], drag: 3.5 }, 1.5 * scale);
      burst(glow, at, Math.round(26 * scale), 46 * scale, null, { life: 0.8, size: 0.3, endSize: 0.04, color: [4, 2.4, 0.8], endColor: [1.6, 0.3, 0.05], drag: 1.6, gravity: 1.5 });
      burst(smoke, at, Math.round(14 * scale), 9 * scale, null, { life: 2.2, size: 1.4 * scale, endSize: 4.6 * scale, color: [0.1, 0.095, 0.09], endColor: [0.22, 0.21, 0.2], alpha: 0.65, drag: 2.2, gravity: -0.2 }, 2 * scale);
      flash(at, 0xff9944, 380 * scale);
    },
    update(dt: number, gravity: number): void {
      glow.update(dt, gravity);
      smoke.update(dt, gravity);
      light.intensity *= Math.exp(-16 * dt);
    },
    reset(): void {
      glow.reset();
      smoke.reset();
      streaks.reset();
      light.intensity = 0;
    },
  };
}

export type Effects = ReturnType<typeof createEffects>;
