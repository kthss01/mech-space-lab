import * as THREE from 'three';
import { hush, play, type SoundHandle, type SoundName } from '../audio';
import { MECH_HEIGHT, MECH_RADIUS, THRUSTER_PREFIX, type LaunchDeck, type Vehicle } from '../core/types';
import type { Disposer } from '../world/common';
import { rng } from '../world/noise';
import { Builder, instances, tiledBox, type Placement } from './kit';
import { CORRIDOR, LAUNCH_PAD } from './layout';
import type { Materials } from './materials';

/*
 * 사출기. 시간표(초)
 * 0 발판 고정 → 1.6 격벽 개방 → 4.1 유도등 점등 → 5.4 자세를 낮추고 점화 → 7.4 정적 → 7.9 급가속 → 11 끝
 */
const T = { lock: 1.6, door: 4.1, lights: 5.4, ignite: 7.4, launch: 7.9, rail: 8.8, chase: 9.5, outside: 10, end: 11 };
/** 화면에 맞춘 소리(시각, 이름, 재생 속도). 문의 '쿵'과 점화의 끊김이 장면 전환과 겹치게 한다 */
const CUES: readonly (readonly [number, SoundName, number])[] = [
  [0, 'launchLock', 1],
  [0.9, 'launchAlarm', 1],
  [T.lock + 0.1, 'launchDoor', 1.2],
  [T.door, 'launchLights', 1],
  [T.lights, 'launchIgnite', 1.15],
  [T.launch, 'launchBlast', 1],
  [T.outside, 'launchExit', 1],
];
const ACCEL = 72;
const SHUTTLE_TOP = 0.3;
const PZ = LAUNCH_PAD.position.z;

const clamp01 = (v: number) => THREE.MathUtils.clamp(v, 0, 1);
const ramp = (t: number, a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b);

/** 증기와 스파크에 쓰는 점 입자 */
function createParticles(disposer: Disposer, count: number, color: THREE.Color, additive: boolean) {
  const pos = new Float32Array(count * 3);
  const data = new Float32Array(count * 2); // 크기, 불투명도
  const vel = Array.from({ length: count }, () => new THREE.Vector3());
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
    emit(p: THREE.Vector3, v: THREE.Vector3, seconds: number, s: number): void {
      const i = next = (next + 1) % count;
      p.toArray(pos, i * 3);
      vel[i].copy(v);
      life[i] = max[i] = seconds;
      size[i] = s;
    },
    update(dt: number, gravity: number, grow: number, alpha: number): void {
      for (let i = 0; i < count; i++) {
        life[i] = Math.max(0, life[i] - dt);
        vel[i].y -= gravity * dt;
        pos[i * 3] += vel[i].x * dt;
        pos[i * 3 + 1] = Math.max(0.05, pos[i * 3 + 1] + vel[i].y * dt);
        pos[i * 3 + 2] += vel[i].z * dt;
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

export function createLaunchDeck(disposer: Disposer, scene: THREE.Scene, mat: Materials) {
  const random = rng(77);
  const { width: W, height: H, start: Z0, end: Z1 } = CORRIDOR;
  const length = Z1 - Z0;
  const root = new THREE.Group();
  scene.add(root);

  // ── 통로 ──
  const body = new Builder();
  const lamps: Placement[] = [];
  body.add(mat.hull, tiledBox(W + 4, 1, length, 8), 0, -0.52, Z0 + length / 2);
  for (const side of [-1, 1]) {
    const x = side * (W / 2 + 0.6);
    body.add(mat.wall, tiledBox(1.2, 9, length), x, 4.5, Z0 + length / 2);
    body.add(mat.wall, tiledBox(1.2, 7, length), x, H - 3.5, Z0 + length / 2);
    body.add(mat.dark, tiledBox(4, 0.8, length), side * (W / 2 - 4), H, Z0 + length / 2);
    body.add(mat.hazard, tiledBox(0.3, 0.5, length, 2), side * (W / 2 - 0.1), 1.4, Z0 + length / 2);
    body.add(mat.accent, tiledBox(0.3, 0.5, length), side * (W / 2 - 0.1), 8.6, Z0 + length / 2);
    body.add(mat.steel, new THREE.BoxGeometry(0.35, 0.28, Z1 - PZ + 16), side * 3, 0.14, (PZ - 16 + Z1) / 2);
    // 사출문 기둥
    body.add(mat.dark, tiledBox(3, H + 3, 3), side * (W / 2 + 1.5), (H + 3) / 2, Z0);
  }
  body.add(mat.dark, tiledBox(W + 6, 3, 3), 0, H + 1.5, Z0);
  body.add(mat.cool, new THREE.BoxGeometry(0.3, 0.06, Z1 - PZ), 0, 0.04, (PZ + Z1) / 2);
  // 뼈대 아치: 빠르게 스쳐 지나가며 속도감을 만든다
  for (let z = Z0 + 14; z <= Z1; z += 13) {
    for (const side of [-1, 1]) {
      body.add(mat.yellow, tiledBox(1.4, H, 1.4), side * (W / 2 - 0.4), H / 2, z);
      lamps.push({ p: [side * (W / 2 - 1.2), 14, z], s: [0.3, 5, 0.6] });
    }
    body.add(mat.dark, tiledBox(W, 1.2, 1.4), 0, H, z);
  }
  // 출구 테두리
  for (const side of [-1, 1]) {
    body.add(mat.lamp, new THREE.BoxGeometry(0.6, H, 0.6), side * (W / 2 - 0.3), H / 2, Z1);
    body.add(mat.lamp, new THREE.BoxGeometry(W, 0.6, 0.6), 0, side > 0 ? H - 0.3 : 0.1, Z1);
  }
  body.build(disposer, root, false, true);
  instances(disposer, root, new THREE.BoxGeometry(1, 1, 1), mat.lamp, lamps, false, false);

  // 유도등: 앞쪽으로 차례로 켜진다
  const guideList: Placement[] = [];
  const guideZ: number[] = [];
  for (let z = PZ - 8; z < Z1 - 2; z += 5) {
    for (const [x, y] of [[-6, 0.1], [6, 0.1], [-(W / 2 - 0.2), 3], [W / 2 - 0.2, 3]]) {
      guideList.push({ p: [x, y, z], s: [0.35, 0.22, 2.4], color: 0x101820 });
      guideZ.push(z);
    }
  }
  const glowWhite = disposer.add(new THREE.MeshBasicMaterial());
  const guides = instances(disposer, root, new THREE.BoxGeometry(1, 1, 1), glowWhite, guideList, false, false);

  // 문 위의 신호등 다섯 개
  const signals = Array.from({ length: 5 }, (_, i) => {
    const m = disposer.add(new THREE.MeshBasicMaterial({ color: 0x1a0c08 }));
    const mesh = new THREE.Mesh(disposer.add(new THREE.SphereGeometry(0.9, 16, 10)), m);
    mesh.position.set((i - 2) * 3.4, H + 4.6, Z0 - 1);
    root.add(mesh);
    return m;
  });

  const mesh = (material: THREE.Material, geometry: THREE.BufferGeometry, parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(disposer.add(geometry), material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // 격벽문 두 짝
  const doors = [-1, 1].map((side) => {
    const door = new THREE.Group();
    door.position.z = Z0;
    mesh(mat.hull, tiledBox(W / 2, H, 1.4, 8), door, side * (W / 4), H / 2);
    for (const y of [4, 13, 22]) mesh(mat.dark, tiledBox(W / 2 - 1, 1.4, 1.8), door, side * (W / 4), y);
    mesh(mat.hazard, tiledBox(1.4, H, 1.9, 2), door, side * 0.75, H / 2);
    root.add(door);
    return { door, side };
  });

  // 발판(셔틀)과 고정쇠
  const shuttle = new THREE.Group();
  shuttle.position.set(0, 0, PZ);
  mesh(mat.dark, tiledBox(9, SHUTTLE_TOP, 11, 4), shuttle, 0, SHUTTLE_TOP / 2);
  mesh(mat.hazard, tiledBox(9, 0.32, 0.6, 2), shuttle, 0, 0.17, 5.6);
  mesh(mat.hazard, tiledBox(9, 0.32, 0.6, 2), shuttle, 0, 0.17, -5.6);
  const clamps = [-1, 1].map((side) => {
    const clamp = mesh(mat.yellow, new THREE.BoxGeometry(0.8, 0.9, 4), shuttle, side * 4, 0.6);
    mesh(mat.cool, new THREE.BoxGeometry(0.2, 0.15, 3.4), clamp, 0, 0.55);
    return { clamp, side };
  });
  root.add(shuttle);

  // 발판 뒤에서 솟는 분사 가림판
  const deflector = new THREE.Group();
  deflector.position.set(0, 0.06, PZ - 17);
  mesh(mat.steel, tiledBox(16, 0.4, 6, 4), deflector, 0, 0, -3);
  mesh(mat.hazard, tiledBox(16, 0.45, 0.6, 2), deflector, 0, 0, -5.8);
  root.add(deflector);

  // 회전 경고등
  const bladeMat = disposer.add(new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.2, 0.45, 0.05), transparent: true, opacity: 0.11,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  }));
  const beaconGeo = disposer.add(new THREE.ConeGeometry(1.3, 7, 12, 1, true).rotateZ(Math.PI / 2).translate(3.5, 0, 0));
  const spinners = [PZ - 4, PZ + 14].flatMap((z) => [-1, 1].map((side) => {
    const g = new THREE.Group();
    g.position.set(side * (W / 2 - 1), 11, z);
    mesh(mat.warm, new THREE.SphereGeometry(0.7, 12, 8), g);
    for (const a of [0, Math.PI]) {
      const blade = new THREE.Mesh(beaconGeo, bladeMat);
      blade.rotation.y = a;
      g.add(blade);
    }
    root.add(g);
    return g;
  }));
  const amber = new THREE.PointLight(0xff7a20, 0, 60, 1.6);
  amber.position.set(0, 14, PZ);
  const jetLight = new THREE.PointLight(0x70b0ff, 0, 70, 1.6);
  root.add(amber, jetLight);

  // 추진 불꽃(분사 방향은 로컬 -Z)
  const flameMat = (color: THREE.Color) => disposer.add(new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color }, uPower: { value: 0 }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying float vT;
      void main() {
        vT = -position.z;
        vec3 p = position;
        p.xy *= 1.0 + 0.25 * sin(uTime * 61.0 + vT * 23.0) * vT;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uPower;
      varying float vT;
      void main() { gl_FragColor = vec4(uColor * uPower * pow(1.0 - vT, 1.5), 1.0); }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  const outer = flameMat(new THREE.Color(0.7, 0.24, 0.06));
  const core = flameMat(new THREE.Color(0.35, 0.8, 1.6));
  const flameGeo = disposer.add(new THREE.ConeGeometry(1, 1, 16, 6, true).translate(0, 0.5, 0).rotateX(-Math.PI / 2));
  const flames = Array.from({ length: 8 }, () => {
    const g = new THREE.Group();
    const o = new THREE.Mesh(flameGeo, outer);
    const c = new THREE.Mesh(flameGeo, core);
    o.scale.set(0.42, 0.42, 1);
    c.scale.set(0.2, 0.2, 0.6);
    g.add(o, c);
    g.visible = false;
    root.add(g);
    return g;
  });

  const steam = createParticles(disposer, 260, new THREE.Color(0.55, 0.6, 0.68), false);
  const sparks = createParticles(disposer, 500, new THREE.Color(4, 2.1, 0.6), true);
  root.add(steam.points, sparks.points);

  // 속도선
  const linePos = new Float32Array(160 * 6);
  for (let i = 0; i < 160; i++) {
    const x = (random() < 0.5 ? -1 : 1) * (4 + random() * (W / 2 - 5));
    const y = 0.5 + random() * (H - 2);
    const z = Z0 + random() * (length + 30);
    linePos.set([x, y, z, x, y, z + 7], i * 6);
  }
  const lineGeo = disposer.add(new THREE.BufferGeometry());
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  const lineMat = disposer.add(new THREE.LineBasicMaterial({
    color: 0x9fd8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  root.add(new THREE.LineSegments(lineGeo, lineMat));

  // 통로를 빠져나갈 때의 섬광
  const flashMat = disposer.add(new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: 0 } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform float uAlpha; void main() { gl_FragColor = vec4(vec3(5.0, 5.6, 6.5), uAlpha); }',
    transparent: true, depthTest: false, depthWrite: false,
  }));
  const flash = mesh(flashMat, new THREE.PlaneGeometry(2, 2), root);
  flash.frustumCulled = false;
  flash.renderOrder = 1000;
  flash.visible = false;

  // ── 연출 ──
  let vehicle: Vehicle | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  let t = 0;
  let done = false;
  let cue = 0;
  let hushed = false;
  const voices: SoundHandle[] = [];
  let height: number = MECH_HEIGHT;
  let radius: number = MECH_RADIUS;
  let sockets: THREE.Object3D[] = [];
  const from = new THREE.Vector3();
  const fromQuat = new THREE.Quaternion();
  const forward = new THREE.Quaternion();
  const lean = new THREE.Quaternion();
  const eye = new THREE.Vector3();
  const look = new THREE.Vector3();
  const p = new THREE.Vector3();
  const v = new THREE.Vector3();
  const color = new THREE.Color();

  const onKey = (e: KeyboardEvent) => {
    if (e.code !== 'Space' || e.repeat) return;
    e.preventDefault();
    if (t > T.outside) return;
    // 건너뛰면 남은 소리를 거두고 빠져나가는 소리만 낸다
    for (const voice of voices) voice.stop(0.15);
    cue = CUES.length;
    play('launchExit');
    t = T.end - 0.35;
  };

  function sound(): void {
    for (; cue < CUES.length && t >= CUES[cue][0]; cue++) {
      const voice = play(CUES[cue][1], { rate: CUES[cue][2] });
      if (voice) voices.push(voice);
    }
    if (!hushed && t >= T.ignite) {
      hushed = true;
      hush(T.launch - T.ignite);
    }
  }

  function setGuides(time: number): void {
    const reach = PZ - 10 + ramp(time, T.door, T.lights) * (Z1 - PZ + 12);
    for (let i = 0; i < guideZ.length; i++) {
      const on = guideZ[i] < reach;
      // 켜지는 맨 앞은 흰색, 발진 중에는 앞으로 흐른다
      const head = on && reach - guideZ[i] < 10 && time < T.lights;
      const flow = time > T.launch ? 0.5 + 0.5 * Math.sin(guideZ[i] * 0.25 - time * 22) : 1;
      if (head) color.setRGB(3, 3.2, 3.4);
      else if (on) color.setRGB(0.3 * flow, 2.4 * flow, 1.5 * flow);
      else color.setRGB(0.01, 0.02, 0.03);
      guides.setColorAt(i, color);
    }
    guides.instanceColor!.needsUpdate = true;
  }

  /** 기체가 발판에서 떨어진 거리(z) */
  const vehicleZ = (time: number) => PZ + 0.5 * ACCEL * Math.max(0, time - T.launch) ** 2;

  function placeCamera(z: number): number {
    const cam = camera!;
    const h = height;
    const s = Math.max(1, radius / MECH_RADIUS);
    let fov = 55;
    if (t < T.lock) {
      // 정면에서 기체를 올려다본다
      const k = ramp(t, 0, T.lock);
      eye.set(3.5 * s * (1 - k), h * 0.45, PZ + 17 * s - 3 * k);
      look.set(0, h * 0.55, PZ);
    } else if (t < T.door) {
      // 뒤 위에서 열리는 격벽을 본다
      const k = ramp(t, T.lock, T.door);
      eye.set(-9 * s, h * 1.35, PZ - 22 * s + 5 * k);
      look.set(0, h * 0.9, Z0);
      fov = 58;
    } else if (t < T.lights) {
      // 발밑 레일에서 앞으로 켜지는 유도등을 따라간다
      eye.set(4.6 * s, 1.1, PZ - 7 * s);
      look.set(0, 1.6 + ramp(t, T.door, T.lights) * 2, PZ + 40);
      fov = 68;
    } else if (t < T.launch) {
      // 옆 뒤에서 점화를 지켜본다
      const k = ramp(t, T.lights, T.launch);
      eye.set((11 - 4 * k) * s, h * (0.75 - 0.2 * k), PZ - (13 - 3 * k) * s);
      look.set(0, h * 0.5, PZ + 3);
      fov = 55 - 6 * ramp(t, T.ignite, T.launch);
    } else if (t < T.rail) {
      // 뒤를 쫓는다: 처음에는 기체가 튀어 나가고 곧 따라붙는다
      const lag = (z - PZ) * 0.55;
      eye.set(2.5, h * 0.95, z - 15 * s - Math.min(lag, 14));
      look.set(0, h * 0.55, z + 12);
      fov = 55 + 40 * ramp(t, T.launch, T.launch + 0.6);
    } else if (t < T.chase) {
      // 레일 옆에 고정: 기체가 스쳐 지나간다
      eye.set(10, 2.2, vehicleZ((T.rail + T.chase) / 2) + 4);
      look.set(0, h * 0.5, z);
      fov = 80;
    } else if (t < T.outside) {
      eye.set(-3, h * 1.05, z - 13 * s);
      look.set(0, h * 0.5, z + 20);
      fov = 102;
    } else {
      // 통로 밖에서 뛰쳐나오는 모습을 본다
      eye.set(17, h * 1.1, Z1 + 34);
      look.set(0, h * 0.6, z);
      fov = 62;
    }
    const shake = t > T.launch ? (t < T.outside ? 0.3 : 0.12) : 0.05 * ramp(t, T.lights, T.ignite) * (1 - ramp(t, T.ignite, T.ignite + 0.2));
    eye.x += Math.sin(t * 71) * shake;
    eye.y += Math.sin(t * 89 + 1) * shake;
    cam.position.copy(eye);
    cam.up.set(0, 1, 0);
    cam.lookAt(look);
    cam.rotateZ(Math.sin(t * 47) * shake * 0.03);
    return fov;
  }

  function step(dt: number): void {
    const ship = vehicle!;
    const z = vehicleZ(t);
    const s = Math.max(1, radius / MECH_RADIUS);

    // 발판으로 옮겨 고정한다
    const k = ramp(t, 0, 1.2);
    ship.position.set(LAUNCH_PAD.position.x, SHUTTLE_TOP, z).lerp(from, t > 1.2 ? 0 : 1 - k);
    if (t > T.outside - 0.3) ship.position.y += (t - (T.outside - 0.3)) * 3;
    const crouch = ramp(t, T.lights, T.ignite);
    lean.setFromAxisAngle(v.set(1, 0, 0), 0.22 * crouch);
    ship.object.quaternion.slerpQuaternions(fromQuat, forward, k).multiply(lean);

    const shuttleZ = Math.min(z, Z1 - 8);
    shuttle.position.z = shuttleZ;
    shuttle.scale.set(s, 1, s);
    const lock = ramp(t, 1.0, T.lock);
    for (const c of clamps) c.clamp.position.x = c.side * (4.2 - 2.3 * lock);
    deflector.rotation.x = -0.9 * ramp(t, T.lights - 0.4, T.lights + 0.5);
    const open = ramp(t, T.lock + 0.2, T.door);
    for (const d of doors) d.door.position.x = d.side * open * (W / 2 + 0.5);

    // 경고등과 신호등
    const alarm = ramp(t, T.lock - 0.3, T.lock) * (1 - ramp(t, T.launch + 0.6, T.launch + 1.2));
    for (const sp of spinners) sp.rotation.y = t * 7;
    bladeMat.opacity = 0.11 * alarm;
    amber.intensity = alarm * (350 + 300 * Math.sin(t * 9));
    signals.forEach((m, i) => {
      if (t > T.launch) m.color.setRGB(0.2, 3, 0.8);
      else if (t > T.lock + i * 0.95) m.color.setRGB(3, 0.5, 0.15);
      else m.color.setHex(0x1a0c08);
    });
    setGuides(t);

    // 추진 불꽃: 점화 → 잠깐 조여듦(정적) → 폭발적 분사
    const ignite = ramp(t, T.lights + 0.3, T.ignite);
    const hush = ramp(t, T.ignite, T.ignite + 0.15) * (1 - ramp(t, T.launch - 0.05, T.launch));
    const blast = ramp(t, T.launch, T.launch + 0.15);
    const power = ignite * (1 - 0.65 * hush) + blast;
    outer.uniforms.uPower.value = power * (1 - hush);
    core.uniforms.uPower.value = power;
    outer.uniforms.uTime.value = core.uniforms.uTime.value = t;
    const reach = (2 + 2.5 * ignite + 9 * blast) * (1 - 0.7 * hush);
    ship.object.updateMatrixWorld(true);
    flames.forEach((flame, i) => {
      const socket = sockets[i];
      const fallback = !sockets.length && i < 2;
      flame.visible = power > 0.01 && (!!socket || fallback);
      if (!flame.visible) return;
      if (socket) socket.getWorldPosition(flame.position);
      else flame.position.set((i ? 1 : -1) * radius * 0.4, height * 0.55, -radius * 0.5).add(ship.position);
      flame.scale.set(s, s, reach * s);
      flame.rotation.x = -0.12;
    });
    jetLight.position.set(0, height * 0.4, z - 6);
    jetLight.intensity = power * 70;

    // 증기와 스파크
    const vent = (t > 1.2 && t < 2.6) || (t > T.lights && t < T.ignite) || (t > T.launch && t < T.rail);
    if (vent) {
      for (let i = 0; i < 4; i++) {
        const side = i % 2 ? 1 : -1;
        const back = t > T.lights;
        p.set(side * (back ? 2 : 5 * s), 0.6, (back ? PZ - 8 : PZ) + (random() - 0.5) * 8);
        v.set(side * (2 + random() * 6), 0.6 + random() * 2.5, back ? -4 - random() * 14 : (random() - 0.5) * 3);
        steam.emit(p, v, 0.9 + random() * 1.2, 2 + random() * 2.5);
      }
    }
    if ((t > 1.45 && t < 1.65) || (t > T.launch && z < Z1)) {
      for (let i = 0; i < (t > T.launch ? 14 : 8); i++) {
        const side = random() < 0.5 ? -1 : 1;
        p.set(side * 3, 0.3, shuttleZ - random() * 6);
        v.set(side * (1 + random() * 8), 2 + random() * 7, t > T.launch ? -5 - random() * 30 : (random() - 0.5) * 8);
        sparks.emit(p, v, 0.25 + random() * 0.6, 0.18 + random() * 0.25);
      }
    }
    steam.update(dt, -0.4, 2.2, 0.34);
    sparks.update(dt, 20, 0, 1);
    lineMat.opacity = blast * (1 - ramp(t, T.outside, T.outside + 0.2)) * 0.55;

    const cam = camera!;
    const fov = placeCamera(z);
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();

    // 출발 순간의 번쩍임과 마지막 백색 섬광
    const pop = t > T.launch ? Math.max(0, 1 - (t - T.launch) / 0.25) * 0.5 : 0;
    flashMat.uniforms.uAlpha.value = clamp01(Math.max(pop, ramp(t, T.end - 0.45, T.end)));
    flash.visible = flashMat.uniforms.uAlpha.value > 0.001;
  }

  /** 발판·문·효과를 대기 상태로 되돌린다 */
  function reset(): void {
    shuttle.position.z = PZ;
    shuttle.scale.set(1, 1, 1);
    for (const c of clamps) c.clamp.position.x = c.side * 4.2;
    for (const d of doors) d.door.position.x = 0;
    deflector.rotation.x = 0;
    bladeMat.opacity = amber.intensity = jetLight.intensity = lineMat.opacity = 0;
    for (const m of signals) m.color.setHex(0x1a0c08);
    for (const f of flames) f.visible = false;
    steam.clear();
    sparks.clear();
    flash.visible = false;
    setGuides(0);
  }
  reset();

  const deck: LaunchDeck = {
    exitSpeed: ACCEL * (T.outside - T.launch),
    ready(candidate) {
      if (vehicle && !done) return false;
      const size = candidate.spec?.radius ?? MECH_RADIUS;
      const grounded = candidate.state.grounded || (candidate.state.altitude ?? Infinity) < 1.5;
      return grounded && Math.hypot(candidate.position.x - LAUNCH_PAD.position.x, candidate.position.z - PZ) < 10 + size * 2;
    },
    start(next, view) {
      reset();
      vehicle = next;
      camera = view;
      t = 0;
      done = false;
      cue = 0;
      hushed = false;
      voices.length = 0;
      height = next.spec?.height ?? MECH_HEIGHT;
      radius = next.spec?.radius ?? MECH_RADIUS;
      from.copy(next.position);
      fromQuat.copy(next.object.quaternion);
      sockets = [];
      next.object.traverse((o) => {
        if (o.name.startsWith(THRUSTER_PREFIX) && !o.parent?.name.startsWith(THRUSTER_PREFIX)) sockets.push(o);
      });
      addEventListener('keydown', onKey);
      step(0);
    },
    update(dt) {
      if (!vehicle || done) return done;
      t = Math.min(t + dt, T.end);
      sound();
      step(dt);
      if (t >= T.end) {
        done = true;
        removeEventListener('keydown', onKey);
      }
      return done;
    },
  };

  return {
    deck,
    dispose(): void {
      removeEventListener('keydown', onKey);
      amber.dispose();
      jetLight.dispose();
    },
  };
}
