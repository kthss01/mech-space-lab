import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { THRUSTER_PREFIX } from '../core/types';
import type { Sphere } from '../world/asteroids';
import { createBeacons, type Disposer } from '../world/common';

/*
 * 우주에 떠 있는 전함 해태의 외관. 로컬 +Z가 뱃머리이고 원점은 선체 중심이다.
 * 사출구: 출구 면 z = 150, 폭 20(x = ±10), 높이 16(y = -6..10), 안쪽으로 49m.
 * 모델은 assets/carrier/scripts/로 만든다.
 */

/** 해석이 끝난 원본. 월드를 다시 만들 때도 지오메트리와 재질을 함께 쓰므로 해제하지 않는다 */
let source: THREE.Object3D | null = null;
let pending: Promise<THREE.Object3D> | null = null;

/** 발광 재질의 밝기. 1을 넘어야 화면에서 빛이 번진다 */
const GLOW = 2;

/** 음영 텍스처를 간접광뿐 아니라 직사광에도 적용한다. 그림자 맵이 닿지 않는 먼 거리에서도 입체감이 남는다 */
function shadeDirect(material: THREE.MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', /* glsl */ `
      #include <aomap_fragment>
      #ifdef USE_AOMAP
        float carrierShade = mix(0.35, 1.0, ambientOcclusion);
        reflectedLight.directDiffuse *= carrierShade;
        reflectedLight.directSpecular *= carrierShade;
      #endif`);
  };
  material.customProgramCacheKey = () => 'carrier';
}

function prepare(root: THREE.Object3D): THREE.Object3D {
  const done = new Set<THREE.Material>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const material = o.material as THREE.Material;
    const glow = material instanceof THREE.MeshBasicMaterial;
    o.castShadow = o.receiveShadow = !glow;
    if (done.has(material)) return;
    done.add(material);
    if (glow) material.color.setScalar(GLOW);
    else if (material instanceof THREE.MeshStandardMaterial) {
      shadeDirect(material);
      for (const map of [material.map, material.normalMap, material.roughnessMap]) if (map) map.anisotropy = 8;
    }
  });
  return root;
}

function load(): Promise<THREE.Object3D> {
  return pending ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .loadAsync(`${import.meta.env.BASE_URL}models/carrier.glb`)
    .then((gltf) => (source = prepare(gltf.scene)))
    .catch((e: unknown) => {
      // 다음에 부를 때 다시 시도한다
      pending = null;
      throw e;
    });
}

/**
 * 전함 모델의 복사본. 지오메트리와 재질은 모든 복사본이 함께 쓰므로 dispose하지 않는다.
 * 사출구와 포탑(Turret_*), 추진기 소켓(FX_Thruster_*)의 이름은 assets/carrier/README.md에 있다.
 */
export async function loadCarrierModel(): Promise<THREE.Object3D> {
  return (await load()).clone(true);
}

/** 모델을 내려받는 동안 보이는 단순한 선체 */
function createPlaceholder(disposer: Disposer): THREE.Group {
  const group = new THREE.Group();
  const material = disposer.add(new THREE.MeshStandardMaterial({ color: 0x7d8288, metalness: 0.2, roughness: 0.6 }));
  const parts: [number, number, number, number, number, number][] = [
    // 폭, 높이, 길이, 중심 x, y, z
    [46, 36, 250, 0, -1, 4], [68, 22, 110, 0, -1, 24], [78, 15, 84, 0, -1, -90], [27, 14, 112, 0, 23, -26], [20, 10, 82, 0, 33, -22], [24, 10, 30, 0, 51, -5],
  ];
  for (const [w, h, d, x, y, z] of parts) {
    const mesh = new THREE.Mesh(disposer.add(new THREE.BoxGeometry(w, h, d)), material);
    mesh.position.set(x, y, z);
    group.add(mesh);
  }
  return group;
}

/** 분사 불꽃. 소켓마다 가산 혼합 원뿔 하나씩을 한 번에 그린다 */
function createPlumes(disposer: Disposer, root: THREE.Object3D) {
  const sockets: THREE.Object3D[] = [];
  root.traverse((o) => { if (o.name.startsWith(THRUSTER_PREFIX)) sockets.push(o); });
  const geometry = disposer.add(new THREE.CylinderGeometry(0.12, 1, 1, 24, 12, true));
  // 밑면(분사구)이 원점, 로컬 -Y로 뻗는다
  geometry.rotateX(Math.PI).translate(0, -0.5, 0);
  const uniforms = { uTime: { value: 0 } };
  const material = disposer.add(new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying float vT, vFacing;
      void main() {
        vT = -position.y;
        float seed = instanceMatrix[3].x + instanceMatrix[3].y;
        vec3 p = position;
        p.y *= 0.94 + 0.06 * sin(uTime * 21.0 + seed) + 0.03 * sin(uTime * 47.0 + seed * 2.0);
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        vec3 n = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * vec3(normal.x, 0.0, normal.z));
        vFacing = abs(dot(n, normalize(mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vT, vFacing;
      void main() {
        // 보간 오차로 1을 살짝 넘으면 pow가 NaN이 되므로 자른다
        float fade = pow(clamp(1.0 - vT, 0.0, 1.0), 2.4) * smoothstep(0.0, 0.1, vT);
        vec3 color = mix(vec3(0.9, 1.5, 2.4), vec3(0.12, 0.4, 1.4), smoothstep(0.0, 0.5, vT));
        gl_FragColor = vec4(color * fade * pow(clamp(vFacing, 0.0, 1.0), 2.0) * 0.38, 1.0);
      }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  const plumes = new THREE.InstancedMesh(geometry, material, sockets.length);
  disposer.add(plumes);
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const matrix = new THREE.Matrix4();
  sockets.forEach((o, i) => {
    const r = o.name.includes('Vernier') ? 1.5 : o.name.includes('Nacelle') ? 5 : 6;
    matrix.multiplyMatrices(inverse, o.matrixWorld).scale(new THREE.Vector3(r, r * 7.5, r));
    plumes.setMatrixAt(i, matrix);
  });
  plumes.frustumCulled = false;
  root.add(plumes);
  return uniforms;
}

/** 항법등과 사출 통로의 흐르는 유도등 */
function createLights(disposer: Disposer) {
  const list: { position: THREE.Vector3; color: number; size: number; phase: number }[] = [];
  const light = (x: number, y: number, z: number, color: number, size: number, phase: number) =>
    list.push({ position: new THREE.Vector3(x, y, z), color, size, phase });
  // 통로 바닥에서 출구 쪽으로 흐른다
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) light(s * 7.2, -5.6, 106 + i * 5, 0xffb040, 1, i / 9);
  for (const [x, green] of [[1, false], [-1, true]] as const) {
    const color = green ? 0x30ff60 : 0xff3020;
    light(x * 37.2, 37, -124.8, color, 3.2, 0.25);
    light(x * 35, -36, -124.8, color, 3.2, 0.75);
    light(x * 12.6, 36.8, 118, color, 2.4, 0.25);
    light(x * 17, 48, -6, color, 2, -1);
  }
  light(0, 86, -6.7, 0xff3020, 3.4, 0);
  light(0, 69.5, -51, 0xff3020, 2.8, 0.5);
  light(0, -25.5, 30, 0xffffff, 3, 0.6);
  return createBeacons(disposer, list);
}

/** 전투가 겨누고 쏘는 전함의 포 하나. 겨눌 곳이 없으면 천천히 좌우를 살핀다 */
export interface CarrierGun {
  /** 삼연장 주포면 true, 쌍열 대공포면 false */
  readonly main: boolean;
  readonly barrels: number;
  /** 포탑의 회전축(월드) */
  readonly position: THREE.Vector3;
  /** 겨눈 곳을 포신이 가리키고 있다 */
  readonly ready: boolean;
  /** 선체에 가리지 않고 쏠 수 있는 방향인가 */
  reaches(point: THREE.Vector3): boolean;
  /** 겨눌 곳(월드). 매 프레임 부르고, null이면 살피기로 돌아간다 */
  aim(point: THREE.Vector3 | null): void;
  /** 포구의 위치와 방향(월드) */
  muzzle(barrel: number, position: THREE.Vector3, direction: THREE.Vector3): void;
}

/** 전함의 포와 선체 좌표. 포는 모델을 다 받은 뒤에 채워진다 */
export interface CarrierBattery {
  /** 선체 중심(월드) */
  readonly center: THREE.Vector3;
  /** 선체 로컬 → 월드 */
  readonly matrix: THREE.Matrix4;
  readonly guns: readonly CarrierGun[];
}

/** 포탑의 치수(m, 포탑 로컬: +Z가 포구, 원점이 회전축 바닥). assets/carrier/scripts/carrier_parts.py의 turret_main·turret_aa와 맞춘다 */
interface GunShape {
  /** 압축할 때 메시 원점이 옮겨진 거리 */
  offset: THREE.Vector3;
  /** 포신이 오르내리는 축 */
  trunnion: THREE.Vector3;
  /** 포구 위치(trunnion 기준) */
  tips: THREE.Vector3[];
  /** 모델의 포신이 이미 들려 있는 각도 */
  tilt: number;
  /** 이어진 덩어리의 앞뒤 범위로 포신인지 가린다 */
  isBarrel(near: number, far: number): boolean;
  yaw: number;
  pitch: [number, number];
  /** 회전 속도(rad/s) */
  slew: number;
}
const V3 = THREE.Vector3;
const MAIN_GUN: GunShape = {
  offset: new V3(0, 4.75, 8.33), trunnion: new V3(0, 3.2, 5.4), tips: [-3.3, 0, 3.3].map((x) => new V3(x, 0.34, 20)), tilt: 0.02,
  isBarrel: (near) => near > 5, yaw: 2.1, pitch: [-0.02, 0.75], slew: 0.55,
};
const AA_GUN: GunShape = {
  offset: new V3(0, 2, 1.9), trunnion: new V3(0, 2.1, 0.4), tips: [-1.35, 1.35].map((x) => new V3(x, 1, 5.6)), tilt: 0.178,
  isBarrel: (_near, far) => far > 3.2, yaw: 1.6, pitch: [-0.1, 1.4], slew: 2.6,
};

const splits = new Map<THREE.BufferGeometry, [THREE.BufferGeometry, THREE.BufferGeometry]>();
/** 한 덩어리로 합쳐진 포탑 메시를 받침과 포신으로 나눈다. 정점은 함께 쓰고 색인만 나눈다 */
function splitGun(mesh: THREE.Mesh, shape: GunShape): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const found = splits.get(mesh.geometry);
  if (found) return found;
  const { geometry } = mesh;
  const position = geometry.getAttribute('position');
  const index = geometry.index!;
  const parent = Array.from({ length: position.count }, (_, i) => i);
  const top = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  // 모서리에서 갈라진 정점은 위치가 같으면 이어진 것으로 본다
  const at = new Map<string, number>();
  for (let i = 0; i < position.count; i++) {
    const key = `${position.getX(i).toFixed(4)},${position.getY(i).toFixed(4)},${position.getZ(i).toFixed(4)}`;
    const same = at.get(key);
    if (same === undefined) at.set(key, i);
    else parent[top(i)] = top(same);
  }
  for (let i = 0; i < index.count; i += 3) {
    parent[top(index.getX(i + 1))] = top(index.getX(i));
    parent[top(index.getX(i + 2))] = top(index.getX(i));
  }
  const near = new Map<number, number>();
  const far = new Map<number, number>();
  for (let i = 0; i < position.count; i++) {
    const z = position.getZ(i) * mesh.scale.z + shape.offset.z;
    const k = top(i);
    near.set(k, Math.min(near.get(k) ?? Infinity, z));
    far.set(k, Math.max(far.get(k) ?? -Infinity, z));
  }
  const lists: [number[], number[]] = [[], []];
  for (let i = 0; i < index.count; i += 3) {
    const k = top(index.getX(i));
    lists[shape.isBarrel(near.get(k)!, far.get(k)!) ? 1 : 0].push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  }
  const pair = lists.map((list) => {
    const part = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) part.setAttribute(name, attribute);
    part.setIndex(list);
    part.boundingSphere = geometry.boundingSphere ?? (geometry.computeBoundingSphere(), geometry.boundingSphere);
    return part;
  }) as [THREE.BufferGeometry, THREE.BufferGeometry];
  splits.set(geometry, pair);
  return pair;
}

const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
/** 포탑 메시를 좌우로 도는 받침과 위아래로 움직이는 포신으로 바꿔 단다 */
function createGun(mesh: THREE.Mesh, hull: THREE.Object3D, seed: number): CarrierGun & { update(dt: number, time: number): void } {
  const main = mesh.name.startsWith('Turret_Main');
  const shape = main ? MAIN_GUN : AA_GUN;
  const [base, barrel] = splitGun(mesh, shape);
  const mount = new THREE.Group();
  mount.name = mesh.name;
  mount.quaternion.copy(mesh.quaternion);
  mount.position.copy(mesh.position).sub(shape.offset.clone().applyQuaternion(mesh.quaternion));
  const yawNode = new THREE.Group();
  const pitchNode = new THREE.Group();
  pitchNode.position.copy(shape.trunnion);
  const part = (geometry: THREE.BufferGeometry, parent: THREE.Object3D) => {
    const m = new THREE.Mesh(geometry, mesh.material);
    m.scale.copy(mesh.scale);
    m.position.copy(shape.offset).sub(parent.position);
    // 대공포의 가는 포신까지 그림자를 드리울 필요는 없다
    m.castShadow = mesh.castShadow && (main || parent === yawNode);
    m.receiveShadow = mesh.receiveShadow;
    parent.add(m);
  };
  part(base, yawNode);
  part(barrel, pitchNode);
  yawNode.add(pitchNode);
  mount.add(yawNode);
  mesh.parent!.add(mount);
  mesh.removeFromParent();
  hull.updateWorldMatrix(true, false);
  mount.updateWorldMatrix(true, true);

  const world = mount.matrixWorld.clone();
  const inverse = world.clone().invert();
  const local = new THREE.Vector3();
  const rate = main ? 0.05 : 0.16 + (seed % 5) * 0.03;
  const swing = main ? 0.3 : 0.9;
  let yaw = 0;
  let pitch = 0.1;
  let wantYaw = 0;
  let wantPitch = 0.1;
  let aiming = false;
  function solve(point: THREE.Vector3): boolean {
    local.copy(point).applyMatrix4(inverse);
    const a = Math.atan2(local.x, local.z);
    const e = Math.atan2(local.y - shape.trunnion.y, Math.hypot(local.x, local.z) - shape.trunnion.z);
    wantYaw = THREE.MathUtils.clamp(a, -shape.yaw, shape.yaw);
    wantPitch = THREE.MathUtils.clamp(e, shape.pitch[0], shape.pitch[1]);
    return wantYaw === a && wantPitch === e;
  }
  let within = false;
  return {
    main, barrels: shape.tips.length,
    position: new THREE.Vector3().setFromMatrixPosition(world),
    get ready() { return aiming && within && Math.abs(wantYaw - yaw) + Math.abs(wantPitch - pitch) < (main ? 0.03 : 0.12); },
    reaches(point) {
      const keepYaw = wantYaw;
      const keepPitch = wantPitch;
      const ok = solve(point);
      wantYaw = keepYaw;
      wantPitch = keepPitch;
      return ok;
    },
    aim(point) {
      aiming = !!point;
      if (point) within = solve(point);
    },
    muzzle(i, position, direction) {
      const lift = -(pitch - shape.tilt);
      position.copy(shape.tips[i]).applyAxisAngle(AXIS_X, lift).add(shape.trunnion).applyAxisAngle(AXIS_Y, yaw).applyMatrix4(world);
      direction.set(0, Math.sin(pitch), Math.cos(pitch)).applyAxisAngle(AXIS_Y, yaw).transformDirection(world);
    },
    update(dt, time) {
      if (!aiming) {
        wantYaw = Math.sin(time * rate + seed * 1.7) * swing;
        wantPitch = main ? 0.04 : 0.35;
      }
      const step = shape.slew * (aiming ? 1 : 0.35) * dt;
      yaw += THREE.MathUtils.clamp(wantYaw - yaw, -step, step);
      pitch += THREE.MathUtils.clamp(wantPitch - pitch, -step, step);
      yawNode.rotation.y = yaw;
      pitchNode.rotation.x = -(pitch - shape.tilt);
    },
  };
}

/** 선체를 감싸는 구 목록(x, y, z, 반지름). 사출 통로(|x| < 10, y = -6..10, z > 101)와 그 앞은 비운다 */
function hullSpheres(): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let z = -136; z <= 78; z += 18) out.push([-9, -1, z, 20], [9, -1, z, 20]);
  for (const s of [-1, 1]) {
    for (let z = -32; z <= 78; z += 13) out.push([s * 26, -1, z, 12]);
    for (let z = -140; z <= -52; z += 11) out.push([s * 31.5, -1, z, 9]);
    // 통로 벽과 뺨 장갑
    for (let z = 92; z <= 146; z += 6) out.push([s * 18, -1, z, 5.5], [s * 17, 7, z, 4.5]);
    // 방열 날개
    for (let z = -118; z <= -74; z += 11) for (const k of [0.25, 0.55, 0.85]) out.push([s * (15.5 + 22 * k), 16.5 + 20.5 * k, z, 5], [s * (15.5 + 19 * k), -17 - 19 * k, z, 5]);
    for (let z = 82; z <= 146; z += 8) out.push([s * 5, 16.5, z, 5.2], [s * 5, -14, z, 6]);
    out.push([s * 11.3, 27, 128, 3.5]);
  }
  // 상부 구조물
  for (let z = -78; z <= 26; z += 13) out.push([-5, 23, z, 11], [5, 23, z, 11]);
  for (let z = -60; z <= 14; z += 12) out.push([0, 32, z, 11]);
  out.push([0, 43, -4, 9], [-6, 51, -4, 9], [6, 51, -4, 9], [0, 64, -6, 5], [0, 74, -6, 4], [0, 46, -45, 9], [0, 62, -51, 4]);
  // 주포와 용골
  for (const z of [104, 66, -99]) out.push([0, 23, z, 7.5]);
  for (let z = -100; z <= 110; z += 14) out.push([0, -17, z, 9.5]);
  for (const z of [92, 28, -66]) out.push([0, -28, z, 7.5]);
  return out;
}

/** position은 선체 중심, yaw는 뱃머리 방향이다 */
export function createCarrierExterior(disposer: Disposer, position: THREE.Vector3, yaw: number) {
  const root = new THREE.Group();
  root.position.copy(position);
  root.rotation.y = yaw;
  root.updateMatrixWorld(true);

  const beacons = createLights(disposer);
  root.add(beacons.points);
  const guns: ReturnType<typeof createGun>[] = [];
  let radar: THREE.Object3D | undefined;
  let plumes: { uTime: THREE.IUniform<number> } | null = null;
  let alive = true;
  let loading: Promise<unknown> = Promise.resolve();
  disposer.add({ dispose: () => { alive = false; } });

  function attach(original: THREE.Object3D): void {
    const model = original.clone(true);
    root.add(model);
    const turrets: THREE.Mesh[] = [];
    model.traverse((o) => {
      if (o.name === 'Radar') radar = o;
      if (o instanceof THREE.Mesh && o.name.startsWith('Turret_')) turrets.push(o);
    });
    for (const mesh of turrets) guns.push(createGun(mesh, model, guns.length));
    plumes = createPlumes(disposer, model);
  }
  // 이미 받아 둔 모델은 바로 붙여야 월드를 준비하는 동안 셰이더까지 함께 컴파일된다
  if (source) attach(source);
  else {
    const placeholder = createPlaceholder(disposer);
    root.add(placeholder);
    loading = load().then((model) => {
      if (!alive) return;
      root.remove(placeholder);
      attach(model);
    }).catch((e: unknown) => console.warn('전함 모델을 불러오지 못했다:', e instanceof Error ? e.message : e));
  }

  const colliders: Sphere[] = hullSpheres().map(([x, y, z, radius]) => ({ center: new THREE.Vector3(x, y, z).applyMatrix4(root.matrixWorld), radius }));
  let last = 0;
  const battery: CarrierBattery = { center: root.position, matrix: root.matrixWorld, guns };
  return {
    object: root,
    battery,
    loading,
    colliders,
    /** 사출구 앞. 도킹 거리와 사출 뒤 나타나는 자리의 기준이다 */
    entrance: new THREE.Vector3(0, 0, 165).applyMatrix4(root.matrixWorld),
    update(time: number): void {
      beacons.uniforms.uTime.value = time;
      if (plumes) plumes.uTime.value = time;
      if (radar) radar.rotation.y = time * 0.7;
      const dt = THREE.MathUtils.clamp(time - last, 0, 0.1);
      last = time;
      for (const gun of guns) gun.update(dt, time);
    },
  };
}
