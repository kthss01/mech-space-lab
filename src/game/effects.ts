/**
 * 대기권 돌파와 순항 연출. 월드와 상관없이 한 번만 만들고, 지금 월드의 장면에 옮겨 붙인다.
 * 그래서 셰이더는 처음 한 번만 컴파일된다.
 */
import * as THREE from 'three';

/** MSAA에서 화면 밖 값이 보간될 수 있으므로 pow에는 항상 max를 쓴다 */
const NOISE = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise21(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + 1.0), f.x), f.y);
}
/** 각도 방향이 이어지는 방사형 노이즈 */
float radial(float angle, float r, float scale) {
  vec2 c = vec2(cos(angle), sin(angle)) * scale;
  return noise21(c + r) * 0.65 + noise21(c * 2.3 - r * 1.7 + 11.0) * 0.35;
}
`;

const EMBERS = 420;
const STREAKS = 500;
const STREAK_BOX = 320;

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };

/** 화면 전체를 덮는 층: 대기 테두리, 마찰 화염, 구름 가림 */
function createOverlay() {
  const uniforms = {
    uTime: { value: 0 }, uAspect: { value: 16 / 9 },
    uFire: { value: 0 }, uCover: { value: 0 }, uCoverColor: { value: new THREE.Color() },
    uRim: { value: 0 }, uRimAngle: { value: 0 }, uRimDir: { value: new THREE.Vector3(0, 0, 1) }, uRimColor: { value: new THREE.Color() },
    uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() },
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec2 vNdc;
      void main() {
        vNdc = position.xy;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uAspect, uFire, uCover, uRim, uRimAngle;
      uniform vec3 uCoverColor, uRimDir, uRimColor;
      uniform mat4 uProjInv, uCamWorld;
      varying vec2 vNdc;
      ${NOISE}
      void main() {
        // 앞의 색은 더해지고 alpha만큼 장면을 가린다
        vec3 add = vec3(0.0);
        float alpha = 0.0;

        if (uRim > 0.001) {
          vec4 v = uProjInv * vec4(vNdc, 1.0, 1.0);
          vec3 dir = normalize(mat3(uCamWorld) * (v.xyz / v.w));
          float x = acos(clamp(dot(dir, uRimDir), -1.0, 1.0)) - uRimAngle;
          float band = x > 0.0 ? exp(-x * 9.0) : exp(x * 3.5);
          add += uRimColor * band * uRim * uRim * 1.0;
          alpha = max(alpha, smoothstep(0.12, -0.25, x) * uRim * uRim * 0.32);
          add += uRimColor * smoothstep(0.12, -0.25, x) * uRim * uRim * 0.14;
        }

        vec2 p = vNdc * vec2(uAspect, 1.0);
        float r = length(p) / length(vec2(uAspect, 1.0));
        float a = atan(p.y, p.x);

        if (uFire > 0.001) {
          float n = radial(a, r * 3.5 - uTime * 7.0, 9.0);
          float n2 = radial(a, r * 7.0 - uTime * 13.0, 26.0);
          float edge = 1.3 - uFire * 1.45;
          float body = smoothstep(edge, edge + 0.6, r + (n - 0.5) * 0.7);
          float streak = smoothstep(0.62, 0.92, n2) * smoothstep(edge - 0.3, edge + 0.3, r);
          vec3 col = mix(vec3(0.2, 0.02, 0.008), vec3(0.72, 0.17, 0.025), smoothstep(0.3, 0.75, n));
          col = mix(col, vec3(1.35, 0.68, 0.2), smoothstep(0.6, 0.95, n * 0.6 + n2 * 0.55));
          float full = smoothstep(0.86, 1.0, uFire);
          float cover = max(body * mix(0.72, 1.0, full), full);
          add = add * (1.0 - cover) + col * cover + vec3(0.9, 0.32, 0.07) * streak * uFire;
          alpha = max(alpha, cover);
        }

        if (uCover > 0.001) {
          float n = radial(a, r * 2.2 - uTime * 3.5, 4.0);
          float n2 = radial(a, r * 5.0 - uTime * 8.0, 13.0);
          float full = smoothstep(0.75, 1.0, uCover);
          float cover = clamp(uCover * (0.55 + n * 0.9 + (n2 - 0.5) * 0.5), 0.0, 1.0);
          cover = mix(cover, 1.0, full);
          vec3 col = uCoverColor * (0.8 + n * 0.35 + n2 * 0.15);
          add = mix(add, col, cover);
          alpha = max(alpha, cover);
        }

        gl_FragColor = vec4(add, alpha);
      }`,
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 10000;
  return { mesh, uniforms };
}

/** 기체 앞의 충격파와 뒤로 흐르는 불꽃. 로컬 +Z가 진행 방향이다 */
function createShock() {
  const uniforms = { uTime: { value: 0 }, uPower: { value: 0 } };
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= 28; i++) {
    const t = i / 28;
    const radius = 0.05 + Math.sqrt(t) * 7.5;
    profile.push(new THREE.Vector2(radius, 7.5 - t * t * 17));
  }
  const geometry = new THREE.LatheGeometry(profile, 56).rotateX(Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying float vFacing;
      void main() {
        vUv = uv;
        vec3 p = position;
        float wobble = sin(uv.x * 62.8 + uTime * 31.0) * sin(uv.y * 23.0 - uTime * 47.0);
        p.xy *= 1.0 + wobble * 0.05 * uv.y;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uPower;
      varying vec2 vUv;
      varying float vFacing;
      ${NOISE}
      void main() {
        float a = vUv.x * 6.28318;
        float flow = radial(a, vUv.y * 4.0 - uTime * 9.0, 7.0);
        float fine = radial(a, vUv.y * 9.0 - uTime * 17.0, 19.0);
        float rim = pow(max(1.0 - vFacing, 0.0), 1.5);
        float nose = smoothstep(0.35, 0.0, vUv.y);
        float tail = smoothstep(1.0, 0.45, vUv.y);
        float streak = smoothstep(0.45, 0.85, flow * 0.6 + fine * 0.55);
        float k = (rim * 0.75 + nose * 0.45 + streak * 0.9) * tail;
        vec3 col = mix(vec3(2.4, 1.3, 0.55), vec3(1.5, 0.22, 0.03), smoothstep(0.0, 0.55, vUv.y));
        gl_FragColor = vec4(col * k * uPower * 0.3, 1.0);
      }`,
    side: THREE.DoubleSide, ...additive,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

/** 진행 방향 뒤로 튀는 불티 */
function createEmbers() {
  const seed = new Float32Array(EMBERS * 3).map(() => Math.random());
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(seed, 3));
  const uniforms = { uTime: { value: 0 }, uPower: { value: 0 }, uScale: { value: 600 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime, uScale;
      varying float vLife;
      void main() {
        float age = fract(position.z + uTime * (1.1 + position.x * 1.4));
        float a = position.x * 6.28318 + position.y * 31.0;
        float radius = 2.0 + position.y * 6.0 + age * 9.0 * position.y;
        vec3 p = vec3(cos(a) * radius, sin(a) * radius, 9.0 - age * (45.0 + position.x * 40.0));
        p.xy += vec2(sin(uTime * 13.0 + a * 7.0), cos(uTime * 11.0 + a * 5.0)) * age * 1.4;
        vLife = (1.0 - age) * smoothstep(0.0, 0.08, age);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((0.14 + position.y * 0.22) * uScale / max(-mv.z, 1.0), 0.0, 14.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uPower;
      varying float vLife;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        vec3 col = mix(vec3(1.6, 0.25, 0.03), vec3(4.0, 2.2, 0.8), vLife);
        gl_FragColor = vec4(col * smoothstep(1.0, 0.1, r) * vLife * uPower, 1.0);
      }`,
    ...additive,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return { points, uniforms };
}

/** 순항할 때 뒤로 늘어나는 별 줄기 */
function createStreaks() {
  const position = new Float32Array(STREAKS * 6);
  const end = new Float32Array(STREAKS * 2);
  for (let i = 0; i < STREAKS; i++) {
    const p = [Math.random() * STREAK_BOX, Math.random() * STREAK_BOX, Math.random() * STREAK_BOX];
    position.set([...p, ...p], i * 6);
    end[i * 2 + 1] = 1;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('end', new THREE.BufferAttribute(end, 1));
  const uniforms = { uOffset: { value: new THREE.Vector3() }, uTail: { value: new THREE.Vector3() }, uPower: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute float end;
      uniform vec3 uOffset, uTail;
      varying float vAlpha;
      void main() {
        const float box = ${STREAK_BOX.toFixed(1)};
        vec3 rel = mod(position - uOffset - cameraPosition, box) - box * 0.5;
        float d = length(rel);
        vAlpha = (1.0 - end) * smoothstep(14.0, 40.0, d) * smoothstep(box * 0.5, box * 0.25, d);
        gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + rel + uTail * end, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uPower;
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(vec3(0.75, 0.9, 1.5) * vAlpha * uPower * 1.6, 1.0);
      }`,
    ...additive,
  });
  const lines = new THREE.LineSegments(geometry, material);
  lines.frustumCulled = false;
  return { lines, uniforms };
}

export function createEffects() {
  const overlay = createOverlay();
  const shock = createShock();
  const embers = createEmbers();
  const streaks = createStreaks();
  const front = new THREE.Group();
  front.add(shock.mesh, embers.points);
  const root = new THREE.Group();
  root.name = 'TravelEffects';
  root.add(front, streaks.lines, overlay.mesh);

  const forward = new THREE.Vector3(0, 0, 1);
  const tail = new THREE.Vector3();

  return {
    root,
    overlay: overlay.uniforms,
    /** 컴파일할 때는 모두 보이게 해 두고, 그릴 때는 update가 꺼 준다 */
    showAll(): void {
      front.visible = streaks.lines.visible = overlay.mesh.visible = true;
    },
    /**
     * heat는 충격파와 불티의 세기, warp는 별 줄기의 세기(0..1).
     * center는 기체 몸통 위치, velocity는 진행 속도다.
     */
    update(dt: number, camera: THREE.PerspectiveCamera, center: THREE.Vector3, velocity: THREE.Vector3, heat: number, warp: number): void {
      const speed = velocity.length();
      shock.uniforms.uTime.value += dt;
      embers.uniforms.uTime.value += dt;
      shock.uniforms.uPower.value = embers.uniforms.uPower.value = heat;
      embers.uniforms.uScale.value = innerHeight;
      front.visible = heat > 0.002;
      front.position.copy(center);
      if (speed > 1) front.quaternion.setFromUnitVectors(forward, tail.copy(velocity).divideScalar(speed));

      streaks.lines.visible = warp > 0.002;
      streaks.uniforms.uPower.value = warp;
      if (streaks.lines.visible) {
        // 실제 속도보다 느리게 흘려야 줄기가 눈에 남는다
        const offset = streaks.uniforms.uOffset.value.addScaledVector(velocity, dt * 0.35);
        offset.set(offset.x % STREAK_BOX, offset.y % STREAK_BOX, offset.z % STREAK_BOX);
        streaks.uniforms.uTail.value.copy(velocity).multiplyScalar(-0.025 * warp);
      }

      const o = overlay.uniforms;
      o.uTime.value += dt;
      o.uAspect.value = camera.aspect;
      o.uProjInv.value.copy(camera.projectionMatrixInverse);
      o.uCamWorld.value.copy(camera.matrixWorld);
      overlay.mesh.visible = o.uFire.value > 0.002 || o.uCover.value > 0.002 || o.uRim.value > 0.002;
    },
  };
}
