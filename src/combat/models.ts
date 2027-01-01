/** 적 기체의 모습: GLB를 내려받아 복제하고, 동작과 발광을 바꾼다 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { MUZZLE_PREFIX, THRUSTER_PREFIX } from '../core/types';
import { createFallbackModel } from '../mech/fallback';
import { ENEMIES } from './specs';
import type { EnemyKind } from './types';

const refresh = THREE.Object3D.prototype.updateMatrixWorld;
export const KINDS: readonly EnemyKind[] = ['raider', 'lancer', 'warden'];
/** 미리 만들어 두는 기체 수. 넘치면 그때 더 만든다 */
const POOL: Record<EnemyKind, number> = { raider: 7, lancer: 4, warden: 2 };

/** normal: 평소, hot: 맞아 번쩍임, bright: 겨누는 중, dark: 쓰러짐 */
export type Look = 'normal' | 'hot' | 'bright' | 'dark';
const LOOKS: readonly Look[] = ['normal', 'hot', 'bright', 'dark'];
type Base = 'Hover' | 'Fly' | 'Aim';
type Once = 'Hit' | 'Slash' | 'Down';

interface Source {
  root: THREE.Object3D;
  clips: THREE.AnimationClip[];
  looks: Map<THREE.Material, Record<Look, THREE.Material>>;
}

/** 상태마다 재질을 하나씩 만들어 모든 기체가 함께 쓴다. 기체별로 다른 것은 어느 재질을 거는지뿐이다 */
function variants(material: THREE.Material): Record<Look, THREE.Material> {
  const make = (look: Look): THREE.Material => {
    if (look === 'normal') return material;
    const glow = material.name.startsWith('glow');
    if (look !== 'hot' && !glow) return material;
    const m = material.clone();
    const gain = look === 'bright' ? 2.6 : look === 'hot' ? 1.6 : 0.03;
    if (m instanceof THREE.MeshStandardMaterial) {
      if (glow) m.emissiveIntensity *= gain;
      else {
        m.emissiveMap = null;
        m.emissive.setRGB(1, 0.62, 0.36);
        m.emissiveIntensity = 0.2;
      }
    } else if (m instanceof THREE.MeshBasicMaterial) m.color.multiplyScalar(gain);
    return m;
  };
  return { normal: material, hot: make('hot'), bright: make('bright'), dark: make('dark') };
}

/** 모델 파일이 없을 때의 임시 기체 */
function placeholder(kind: EnemyKind): { root: THREE.Object3D; clips: THREE.AnimationClip[] } {
  const model = createFallbackModel();
  model.root.scale.setScalar(ENEMIES[kind].height / 8);
  const tint = { raider: 0x3a3f46, lancer: 0x5a2024, warden: 0x2b2026 }[kind];
  model.root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const m = o.material as THREE.MeshStandardMaterial;
    if (m.emissive.getHex()) {
      m.name = 'glow_eye';
      m.emissive.setHex(0xff2a18);
    } else if (m.color.r > 0.5) m.color.setHex(0x8a2018);
    else if (m.color.r > 0.1) m.color.setHex(tint);
  });
  const node = (parent: string, name: string, x: number, y: number, z: number, tilt = 0) => {
    const o = new THREE.Object3D();
    o.name = name;
    o.position.set(x, y, z);
    o.rotation.x = tilt;
    model.root.getObjectByName(parent)!.add(o);
  };
  node('foreR', `${MUZZLE_PREFIX}_R`, 0, -2, 0.4, -1.2);
  if (kind !== 'raider') {
    node('foreL', 'FX_Blade_Root', 0, -1.8, 0.4);
    node('foreL', 'FX_Blade_Tip', 0, -3, 6);
  }
  return model;
}

async function load(kind: EnemyKind): Promise<Source> {
  let model: { root: THREE.Object3D; clips: THREE.AnimationClip[] };
  try {
    const base = `${import.meta.env.BASE_URL}models/enemies/`;
    const res = await fetch(base + ENEMIES[kind].file);
    // 개발 서버는 없는 파일에 HTML을 200으로 돌려줄 수 있다
    if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new Error(`모델 없음 (${res.status})`);
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await res.arrayBuffer(), base);
    model = { root: gltf.scene, clips: gltf.animations };
  } catch (e) {
    console.info(`${ENEMIES[kind].file} 대신 임시 기체를 쓴다:`, e instanceof Error ? e.message : e);
    model = placeholder(kind);
  }
  const looks: Source['looks'] = new Map();
  model.root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    // 그림자 맵은 플레이어 둘레만 덮으므로 적은 그림자를 주고받지 않는다
    o.castShadow = o.receiveShadow = false;
    o.frustumCulled = !(o instanceof THREE.SkinnedMesh);
    const m = o.material as THREE.Material;
    if (m instanceof THREE.MeshBasicMaterial && m.name.startsWith('glow')) m.color.multiplyScalar(2);
    if (!looks.has(m)) looks.set(m, variants(m));
  });
  return { ...model, looks };
}

export interface Body {
  readonly kind: EnemyKind;
  /** 원점이 몸 중심인 묶음 */
  readonly root: THREE.Group;
  readonly thrusters: readonly THREE.Object3D[];
  readonly muzzles: readonly THREE.Object3D[];
  readonly bladeRoot: THREE.Object3D | null;
  readonly bladeTip: THREE.Object3D | null;
  /** 이어지는 동작 */
  play(name: Base): void;
  /** 한 번만 하는 동작. Down은 끝 자세로 멈춘다 */
  once(name: Once, speed?: number): void;
  setLook(look: Look): void;
  update(dt: number): void;
  reset(): void;
}

function createBody(kind: EnemyKind, source: Source): Body {
  const model = cloneSkinned(source.root);
  const root = new THREE.Group();
  model.position.y -= ENEMIES[kind].height / 2;
  root.add(model);
  // 뼈대의 행렬은 아래 update에서 프레임마다 한 번만 계산한다. 그릴 때 다시 계산하지 않게 막는다
  root.updateMatrixWorld = () => {};

  const meshes: { mesh: THREE.Mesh; looks: Record<Look, THREE.Material> }[] = [];
  const thrusters: THREE.Object3D[] = [];
  const muzzles: THREE.Object3D[] = [];
  model.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push({ mesh: o, looks: source.looks.get(o.material as THREE.Material)! });
    if (o.name.startsWith(THRUSTER_PREFIX) && !o.parent?.name.startsWith(THRUSTER_PREFIX)) thrusters.push(o);
    if (o.name.startsWith(MUZZLE_PREFIX) && !o.parent?.name.startsWith(MUZZLE_PREFIX)) muzzles.push(o);
  });

  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const name of ['Hover', 'Fly', 'Aim', 'Hit', 'Slash', 'Down']) {
    const clip = source.clips.find((c) => c.name === name || c.name.endsWith(`|${name}`));
    if (!clip) continue;
    const action = mixer.clipAction(clip);
    if (name === 'Hit' || name === 'Slash' || name === 'Down') {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    actions.set(name, action);
  }

  let current: THREE.AnimationAction | null = null;
  let base: Base = 'Hover';
  /** 한 번 하는 동작이 끝날 때까지 남은 시간 */
  let busy = 0;
  let look: Look = 'normal';
  function to(action: THREE.AnimationAction | undefined, fade: number): void {
    if (!action || action === current) return;
    action.reset().play();
    if (current) action.crossFadeFrom(current, fade, false);
    current = action;
  }
  return {
    kind, root, thrusters, muzzles,
    bladeRoot: model.getObjectByName('FX_Blade_Root') ?? null,
    bladeTip: model.getObjectByName('FX_Blade_Tip') ?? null,
    play(name) {
      if (base === name) return;
      base = name;
      if (busy <= 0) to(actions.get(name) ?? actions.get('Hover'), 0.25);
    },
    once(name, speed = 1) {
      const action = actions.get(name);
      if (!action) return;
      if (action === current) action.reset().play();
      else to(action, 0.08);
      action.timeScale = speed;
      busy = name === 'Down' ? Infinity : action.getClip().duration / speed - 0.12;
    },
    setLook(next) {
      if (look === next) return;
      look = next;
      for (const { mesh, looks } of meshes) mesh.material = looks[next];
    },
    update(dt) {
      if (busy > 0 && (busy -= dt) <= 0) to(actions.get(base) ?? actions.get('Hover'), 0.25);
      mixer.update(dt);
      // 총구와 추진기 위치를 바로 쓰므로 여기서 갱신한다
      refresh.call(root, true);
    },
    reset() {
      mixer.stopAllAction();
      current = null;
      busy = 0;
      base = 'Hover';
      to(actions.get('Hover'), 0);
      this.setLook('normal');
      // 여러 대가 똑같이 움직이지 않게 시작 시점을 흩는다
      if (current) (current as THREE.AnimationAction).time = Math.random() * 2;
    },
  };
}

/** 적 기체의 보관소. 쓰지 않는 기체는 숨긴 묶음에 두어 셰이더를 미리 컴파일하게 한다 */
export function createHangar(active: THREE.Object3D) {
  const idle = new THREE.Group();
  idle.name = 'EnemyPool';
  idle.visible = false;
  // 숨은 기체 수십 대의 행렬을 매 프레임 계산하지 않는다
  idle.updateMatrixWorld = () => {};
  const sources = new Map<EnemyKind, Source>();
  const free: Record<EnemyKind, Body[]> = { raider: [], lancer: [], warden: [] };
  let loading: Promise<void> | null = null;

  function put(body: Body): void {
    idle.add(body.root);
    free[body.kind].push(body);
  }
  async function loadAll(): Promise<void> {
    await Promise.all(KINDS.map(async (kind) => {
      const source = await load(kind);
      // 다른 상태의 재질도 컴파일되도록 그 재질을 건 견본을 하나씩 둔다
      for (const look of LOOKS.slice(1)) {
        const sample = createBody(kind, source);
        sample.setLook(look);
        idle.add(sample.root);
      }
      for (let i = 0; i < POOL[kind]; i++) put(createBody(kind, source));
      sources.set(kind, source);
    }));
  }
  return {
    idle,
    get ready(): boolean { return sources.size === KINDS.length; },
    load: (): Promise<void> => (loading ??= loadAll()),
    take(kind: EnemyKind): Body | null {
      const source = sources.get(kind);
      if (!source) return null;
      const body = free[kind].pop() ?? createBody(kind, source);
      active.add(body.root);
      body.reset();
      return body;
    },
    give: put,
    /** 몇 프레임 동안 눈에 띄지 않게 작게 그려, 텍스처와 첫 그리기 비용을 미리 치른다 */
    expose(at: THREE.Vector3 | null): void {
      idle.visible = !!at;
      if (!at) return;
      idle.position.copy(at);
      idle.scale.setScalar(1e-4);
      refresh.call(idle, true);
      for (const body of idle.children) refresh.call(body, true);
    },
  };
}
export type Hangar = ReturnType<typeof createHangar>;
