import * as THREE from 'three';
import type { CameraRig, GameUi, MechController, SpawnPoint, World, WorldId } from '../core/types';
import { createWorld } from '../world';

interface Deps {
  renderer: THREE.WebGLRenderer;
  rig: CameraRig;
  ui: GameUi;
  /** 지금 조종 중인 대상 */
  actor: () => MechController;
  /** 화면에 그릴 월드가 바뀌었을 때 */
  onWorld: (world: World) => void;
}

/** 바로 걸을 수 있도록 착륙장 지면에 세운다 */
export function groundSpawn(w: World): SpawnPoint {
  const p = w.spawn.position.clone();
  p.y = w.groundHeight(p.x, p.z) ?? p.y;
  return { position: p, yaw: w.spawn.yaw };
}

/** 이륙 후 방금 떠난 천체의 바깥에서 천체를 등지고 나타난다 */
export function orbitSpawn(from: WorldId): (w: World) => SpawnPoint {
  return (w) => {
    const d = w.destinations.find((x) => x.surface === from);
    if (!d) return w.spawn;
    const out = w.spawn.position.clone().sub(d.position).setY(0).normalize();
    return {
      position: d.position.clone().addScaledVector(out, d.radius + (d.landingRange ?? 200) * 1.6),
      yaw: Math.atan2(out.x, out.z),
    };
  };
}

/** 월드 생성과 월드 사이의 전환을 맡는다 */
export function createTravel({ renderer, rig, ui, actor, onWorld }: Deps) {
  // 금속 재질이 살아나도록 월드마다 환경맵을 굽는다. 월드가 직접 지정했으면 그대로 쓴다.
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envTarget: THREE.WebGLRenderTarget | null = null;
  let world: World | null = null;
  let busy = false;

  function open(id: WorldId, spawn?: ((w: World) => SpawnPoint) | null): World {
    const next = createWorld(id, renderer);
    const at = spawn?.(next) ?? next.spawn;
    next.update(0, at.position, rig.camera);
    envTarget?.dispose();
    envTarget = null;
    if (!next.scene.environment) {
      envTarget = pmrem.fromScene(next.scene, 0.02, 1, 60000, { position: next.spawn.position });
      next.scene.environment = envTarget.texture;
    }
    actor().enterWorld(next, at);
    rig.snap(actor(), at.yaw);
    world = next;
    onWorld(next);
    return next;
  }

  return {
    get world(): World { return world!; },
    /** 전환 중이면 true. 이동안 조종을 멈춘다 */
    get busy(): boolean { return busy; },
    open,
    async travel(id: WorldId, spawn: ((w: World) => SpawnPoint) | null, label: string): Promise<void> {
      if (busy) return;
      busy = true;
      await ui.fade('out', label);
      const old = world;
      old?.scene.remove(actor().object);
      open(id, spawn);
      old?.dispose();
      await ui.fade('in');
      busy = false;
    },
  };
}
