import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Input } from './core/input';
import type { Destination, HudMarker, SpawnPoint, World, WorldId } from './core/types';
import { createCameraRig, createMech } from './mech';
import { createWorld } from './world';
import { createUi } from './ui';

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const ui = createUi(document.querySelector<HTMLElement>('#ui')!);

async function start(): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const params = new URLSearchParams(location.search);
  let started = params.has('autostart');
  const input = new Input(canvas);
  ui.setLoading(0.1, '메카 불러오는 중');
  const mech = await createMech((p) => ui.setLoading(0.1 + p * 0.6, '메카 불러오는 중'));
  const rig = createCameraRig();

  // 메카의 금속 재질이 살아나도록 월드마다 환경맵을 굽는다. 월드가 직접 지정했으면 그대로 쓴다.
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envTarget: THREE.WebGLRenderTarget | null = null;
  function bakeEnvironment(w: World): void {
    envTarget?.dispose();
    envTarget = null;
    if (w.scene.environment) return;
    envTarget = pmrem.fromScene(w.scene, 0.02, 1, 60000, { position: w.spawn.position });
    w.scene.environment = envTarget.texture;
  }

  function openWorld(id: WorldId, spawn?: SpawnPoint): World {
    const next = createWorld(id, renderer);
    const at = spawn ?? next.spawn;
    next.update(0, at.position, rig.camera);
    bakeEnvironment(next);
    mech.enterWorld(next, at);
    rig.snap(mech, at.yaw);
    return next;
  }

  ui.setLoading(0.8, '우주 생성 중');
  const first = params.get('world');
  let world = openWorld(first === 'rocky' || first === 'desert' ? first : 'space');

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  const renderPass = new RenderPass(world.scene, rig.camera);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.45, 0.5, 1);
  composer.addPass(renderPass);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  function resize(): void {
    renderer.setSize(innerWidth, innerHeight, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(innerWidth, innerHeight);
    rig.camera.aspect = innerWidth / innerHeight;
    rig.camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  let travelling = false;
  async function travel(id: WorldId, spawn: ((w: World) => SpawnPoint) | null, label: string): Promise<void> {
    if (travelling) return;
    travelling = true;
    await ui.fade('out', label);
    const old = world;
    old.scene.remove(mech.object);
    const next = createWorld(id, renderer);
    const at = spawn?.(next) ?? next.spawn;
    next.update(0, at.position, rig.camera);
    bakeEnvironment(next);
    mech.enterWorld(next, at);
    rig.snap(mech, at.yaw);
    world = next;
    renderPass.scene = next.scene;
    old.dispose();
    await ui.fade('in');
    travelling = false;
  }

  const surfaceDistance = (d: Destination) => Math.max(0, d.position.distanceTo(mech.position) - d.radius);

  /** 이륙 후 방금 떠난 행성의 바깥에서 행성을 등지고 나타난다 */
  function orbitSpawn(from: WorldId): (w: World) => SpawnPoint {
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

  const projected = new THREE.Vector3();
  function buildMarkers(): HudMarker[] {
    const margin = 48;
    return world.destinations.map((d) => {
      projected.copy(d.position).project(rig.camera);
      const behind = projected.z > 1;
      let nx = behind ? -projected.x : projected.x;
      let ny = behind ? -projected.y : projected.y;
      const onScreen = !behind && Math.abs(nx) < 0.95 && Math.abs(ny) < 0.92;
      if (!onScreen) {
        const k = 1 / Math.max(Math.abs(nx), Math.abs(ny), 1e-4);
        nx *= k;
        ny *= k;
      }
      return {
        id: d.id, name: d.name, kind: d.kind, color: d.color, distance: surfaceDistance(d), onScreen,
        x: THREE.MathUtils.clamp((nx * 0.5 + 0.5) * innerWidth, margin, innerWidth - margin),
        y: THREE.MathUtils.clamp((-ny * 0.5 + 0.5) * innerHeight, margin, innerHeight - margin),
      };
    });
  }

  let fps = 60;
  const timer = new THREE.Timer();
  timer.connect(document);

  function frame(now?: number): void {
    timer.update(now);
    const raw = timer.getDelta();
    const dt = Math.min(raw, 0.05);
    if (raw > 0) fps += (1 / raw - fps) * 0.05;
    const state = started ? input.poll() : input.idle();
    if (state.pressed.help) ui.toggleHelp();

    if (!travelling) mech.update(dt, state, rig.camera);
    rig.update(dt, state, mech, world);
    world.update(dt, mech.position, rig.camera);

    let nearest: Destination | null = null;
    for (const d of world.destinations) {
      if (!nearest || surfaceDistance(d) < surfaceDistance(nearest)) nearest = d;
    }
    const near = nearest ? surfaceDistance(nearest) : Infinity;
    const landable = !!nearest?.surface && near < (nearest.landingRange ?? 0);

    let prompt: string | null = null;
    if (!travelling) {
      if (world.kind === 'space' && nearest && landable) {
        prompt = `F — ${nearest.name} 착륙`;
        if (state.pressed.interact) void travel(nearest.surface!, null, `${nearest.name} 진입`);
      } else if (world.kind === 'surface') {
        prompt = mech.state.mode === 'air' ? 'F — 궤도로 이탈' : null;
        const leaving = (mech.state.altitude ?? 0) > world.exitAltitude;
        if (leaving || (prompt && state.pressed.interact)) void travel('space', orbitSpawn(world.id), '대기권 이탈');
      }
    }

    ui.update({
      worldName: world.name,
      mech: mech.state,
      markers: world.kind === 'space' ? buildMarkers() : [],
      target: nearest ? { name: nearest.name, description: nearest.description, distance: near, landable } : null,
      prompt,
      fps,
    });
    composer.render(dt);
  }

  // 플레이 테스트에서 상태를 읽고 위치를 옮기기 위한 창구
  Object.assign(window, { __game: { mech, rig, renderer, get world() { return world; }, travel } });

  ui.setLoading(1, '준비 완료');
  renderer.setAnimationLoop(frame);
  if (!params.has('autostart')) {
    await ui.waitForStart();
    started = true;
    input.lock();
  }
}

start().catch((e: unknown) => {
  console.error(e);
  ui.showError(e instanceof Error ? e.message : String(e));
});
