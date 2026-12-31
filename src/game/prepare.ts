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
}

export function createPreparer(renderer: THREE.WebGLRenderer, actorObject: () => THREE.Object3D) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envs = new Map<WorldId, THREE.WebGLRenderTarget>();
  // 화면 합성기와 같은 형식이어야 같은 셰이더 변형이 컴파일된다
  const offscreen = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.5, 60000);
  let task: Task | null = null;
  /** 최근 작업에서 한 프레임이 가장 오래 붙잡힌 시간(ms) */
  const stats = { worstStep: 0, buildMs: 0 };

  /** 금속 재질이 살아나도록 월드의 환경맵을 붙인다 */
  function environment(world: World): void {
    if (world.scene.environment) return;
    let target = envs.get(world.id);
    if (!target) {
      target = pmrem.fromScene(world.scene, 0.02, 1, 60000, { position: world.spawn.position });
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

  /** 메카의 추진기 조명까지 센 상태로 장면을 컴파일한다 */
  function compileScene(scene: THREE.Scene): Promise<unknown> {
    const stand = new THREE.PointLight();
    scene.add(stand);
    const done = compile(scene, scene);
    scene.remove(stand);
    return done;
  }

  /** 작게 한 번 그려 지오메트리와 텍스처를 GPU에 올린다 */
  function warm(world: World, focus: THREE.Vector3): void {
    const culled: THREE.Object3D[] = [];
    world.scene.traverse((o) => {
      if (o.frustumCulled) culled.push(o);
      o.frustumCulled = false;
    });
    const stand = new THREE.PointLight();
    world.scene.add(stand);
    camera.position.set(focus.x, focus.y + 10, focus.z - 30);
    camera.lookAt(focus);
    camera.updateMatrixWorld();
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(offscreen);
    renderer.render(world.scene, camera);
    renderer.setRenderTarget(previous);
    world.scene.remove(stand);
    for (const o of culled) o.frustumCulled = true;
  }

  async function finish(t: Task): Promise<void> {
    const world = t.world!;
    camera.position.copy(t.focus);
    camera.updateMatrixWorld();
    world.update(0, t.focus, camera);
    if (!world.scene.environment && !envs.has(world.id)) {
      // 환경맵을 굽는 동안 쓰는 셰이더 변형을 먼저 비동기로 컴파일한다
      await compileScene(world.scene);
      if (t.cancelled) return;
    }
    environment(world);
    await compileScene(world.scene);
    if (t.cancelled) return;
    await compile(actorObject(), world.scene);
    if (t.cancelled) return;
    warm(world, t.focus);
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
      task = { id, focus: focus.clone(), steps: buildWorld(id, renderer, focus.clone()), world: null, ready: false, cancelled: false };
      return task;
    },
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
