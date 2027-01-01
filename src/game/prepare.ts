/**
 * 다음 월드를 미리 만든다. 지오메트리 생성은 프레임마다 조금씩, 셰이더 컴파일은 비동기로 해서
 * 연출 도중 화면이 멈추지 않게 한다. 환경맵은 월드 종류마다 한 번만 굽고 다시 쓴다.
 */
import * as THREE from 'three';
import type { World, WorldId } from '../core/types';
import { buildWorld } from '../world/build';

export interface Prepared {
  readonly id: WorldId;
  world: World | null;
  ready: boolean;
  cancelled: boolean;
}

interface Task extends Prepared {
  steps: Generator<void, World>;
  focus: THREE.Vector3;
  /** 화면이 가려져 있어 프레임을 나누지 않고 한꺼번에 준비한다 */
  hurry: boolean;
}

/** pending은 extras에 들어올 모델을 내려받는 중이면 그 작업을 돌려준다 */
export function createPreparer(renderer: THREE.WebGLRenderer, extras: () => THREE.Object3D[], pending: () => Promise<unknown> | null = () => null) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envs = new Map<WorldId, THREE.WebGLRenderTarget>();
  // 화면 합성기와 같은 형식이어야 같은 셰이더 변형과 그리기 상태가 준비된다
  const offscreen = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.5, 60000);
  let task: Task | null = null;
  /** 최근 작업에서 한 프레임이 가장 오래 붙잡힌 시간(ms) */
  const stats = { worstStep: 0, buildMs: 0 };

  /** 금속 재질이 살아나도록 월드의 환경맵을 붙인다 */
  function environment(world: World): void {
    if (world.scene.environment) return;
    let target = envs.get(world.id);
    if (!target) {
      target = pmrem.fromScene(world.scene, 0.02, 1, 60000, { position: world.environmentAt ?? world.spawn.position });
      envs.set(world.id, target);
    }
    world.scene.environment = target.texture;
  }

  function compile(object: THREE.Object3D, scene: THREE.Scene): Promise<unknown> {
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(offscreen);
    // 상태 판정은 호출 시점에 끝나므로 바로 되돌려도 된다
    const done = renderer.compileAsync(object, camera, scene);
    renderer.setRenderTarget(previous);
    return done;
  }

  const nextFrame = () => new Promise((r) => setTimeout(r, 16));

  /** 그려지는 객체 목록 */
  function renderables(scene: THREE.Scene): THREE.Object3D[] {
    const list: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if (o.visible && ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine)) list.push(o);
    });
    return list;
  }

  /** 게임 중에는 추진기와 무기 조명이 하나씩 늘 켜져 있다. lamp면 호출하는 동안만 같은 수의 임시 조명을 둔다 */
  function withLamp<T>(scene: THREE.Scene, lamp: boolean, run: () => T): T {
    if (!lamp) return run();
    const stand = [new THREE.PointLight(), new THREE.PointLight()];
    scene.add(...stand);
    const result = run();
    scene.remove(...stand);
    return result;
  }

  /** 셰이더 소스를 만드는 것도 한꺼번에 하면 멈추므로 프레임에 나눠 컴파일한다 */
  async function compileParts(t: Task, parts: THREE.Object3D[], lamp: boolean): Promise<void> {
    const scene = t.world!.scene;
    const pending: Promise<unknown>[] = [];
    let start = performance.now();
    for (const part of parts) {
      pending.push(withLamp(scene, lamp, () => compile(part, scene)));
      if (t.hurry || performance.now() - start < 6) continue;
      await nextFrame();
      if (t.cancelled) return;
      start = performance.now();
    }
    await Promise.all(pending);
  }

  /** 몇 개씩 작게 그려 지오메트리와 텍스처를 GPU에 올리고 드라이버의 첫 그리기 비용을 미리 치른다 */
  async function warm(t: Task, parts: THREE.Object3D[], lamp: boolean): Promise<void> {
    const scene = t.world!.scene;
    camera.position.set(t.focus.x, t.focus.y + 10, t.focus.z - 30);
    camera.lookAt(t.focus);
    camera.updateMatrixWorld();
    const flags = parts.map((o) => [o.visible, o.frustumCulled] as const);
    for (let i = 0, step = 2; i < parts.length; i += step) {
      step = t.hurry ? parts.length : 2;
      parts.forEach((o, k) => {
        o.visible = k >= i && k < i + step;
        o.frustumCulled = false;
      });
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(offscreen);
      withLamp(scene, lamp, () => renderer.render(scene, camera));
      renderer.setRenderTarget(previous);
      parts.forEach((o, k) => ([o.visible, o.frustumCulled] = flags[k]));
      if (!t.hurry) await nextFrame();
      if (t.cancelled) return;
    }
  }

  /** 모델이 늦어도 이 시간(ms)이 지나면 임시 모습으로 시작한다 */
  const MODEL_WAIT = 4000;

  async function finish(t: Task): Promise<void> {
    const world = t.world!;
    camera.position.copy(t.focus);
    camera.updateMatrixWorld();
    world.update(0, t.focus, camera);
    let parts = renderables(world.scene);
    if (!world.scene.environment && !envs.has(world.id)) {
      // 환경맵을 굽는 동안 쓰는 셰이더 변형을 먼저 준비한다.
      // 이때는 메카가 없어 추진기 조명을 세지 않아야 변형이 일치한다
      await compileParts(t, parts, false);
      if (t.cancelled) return;
      await warm(t, parts, false);
      if (t.cancelled) return;
    }
    environment(world);
    await compileParts(t, parts, true);
    if (t.cancelled) return;
    if (world.loading) {
      // 늦게 도착한 모델의 셰이더까지 준비해야 게임 중에 멈추지 않는다
      await Promise.race([world.loading, new Promise((r) => setTimeout(r, MODEL_WAIT))]);
      if (t.cancelled) return;
      const before = new Set(parts);
      parts = renderables(world.scene);
      await compileParts(t, parts.filter((o) => !before.has(o)), true);
      if (t.cancelled) return;
    }
    const late = pending();
    if (late) {
      await Promise.race([late, new Promise((r) => setTimeout(r, MODEL_WAIT))]);
      if (t.cancelled) return;
    }
    await Promise.all(extras().map((o) => withLamp(world.scene, true, () => compile(o, world.scene))));
    if (t.cancelled) return;
    await warm(t, parts, true);
    if (t.cancelled) return;
    t.ready = true;
  }

  function discard(): void {
    if (!task) return;
    task.cancelled = true;
    task.world?.dispose();
    task = null;
  }

  return {
    stats,
    environment,
    get task(): Prepared | null { return task; },
    /** 같은 월드를 이미 준비 중이면 그대로 둔다 */
    prepare(id: WorldId, focus: THREE.Vector3): Prepared {
      if (task?.id === id) return task;
      discard();
      stats.worstStep = stats.buildMs = 0;
      task = { id, focus: focus.clone(), steps: buildWorld(id, renderer, focus.clone()), world: null, ready: false, cancelled: false, hurry: false };
      return task;
    },
    /** 화면이 가려진 동안에는 끊김을 신경 쓰지 않고 서두른다 */
    hurry(): void { if (task) task.hurry = true; },
    /** budget(ms)만큼 생성을 진행한다 */
    pump(budget: number): void {
      const t = task;
      if (!t || t.world) return;
      const start = performance.now();
      let last = start;
      for (;;) {
        const r = t.steps.next();
        const now = performance.now();
        stats.worstStep = Math.max(stats.worstStep, now - last);
        stats.buildMs += now - last;
        last = now;
        if (r.done) {
          t.world = r.value;
          void finish(t).catch((e: unknown) => {
            console.error(e);
            t.ready = true;
          });
          return;
        }
        if (now - start >= budget) return;
      }
    },
    /** 준비된 월드를 꺼낸다. 이후 dispose 책임은 호출자에게 있다 */
    take(id: WorldId): World | null {
      if (task?.id !== id || !task.ready) return null;
      const world = task.world;
      task = null;
      return world;
    },
    discard,
    /** 처음 한 번, 메카와 연출의 셰이더를 컴파일해 둔다 */
    precompile(object: THREE.Object3D, scene: THREE.Scene): Promise<unknown> {
      return compile(object, scene);
    },
  };
}
