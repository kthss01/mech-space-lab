import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createAudio } from './audio';
import { Input } from './core/input';
import type { Destination, HudMarker, World } from './core/types';
import { createTravel, groundSpawn, orbitSpawn } from './game/travel';
import { createCameraRig, createMech } from './mech';
import { createUi } from './ui';
import { createTouchControls, isTouchDevice } from './ui/touch';
import { createWeapons } from './weapons';

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const uiRoot = document.querySelector<HTMLElement>('#ui')!;
const ui = createUi(uiRoot);

async function start(): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
  const touchDevice = isTouchDevice();
  renderer.setPixelRatio(Math.min(devicePixelRatio, touchDevice ? 1 : 1.25));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const params = new URLSearchParams(location.search);
  let started = params.has('autostart');
  const audio = createAudio();
  const input = new Input(canvas);
  const touch = touchDevice ? createTouchControls(uiRoot, input) : null;
  ui.setLoading(0.1, '메카 불러오는 중');
  const mech = await createMech((p) => ui.setLoading(0.1 + p * 0.6, '메카 불러오는 중'));
  const rig = createCameraRig();
  const weapons = createWeapons({ mech, camera: rig.camera, uiRoot, input });

  const renderPass = new RenderPass(new THREE.Scene(), rig.camera);
  const trip = createTravel({ renderer, rig, ui, actor: () => mech, onWorld: (w) => { renderPass.scene = w.scene; } });
  const { travel } = trip;

  ui.setLoading(0.8, '우주 생성 중');
  const first = params.get('world');
  if (first === 'rocky' || first === 'desert') trip.open(first, params.has('ground') ? groundSpawn : null);
  else trip.open('space');

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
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

  const surfaceDistance = (d: Destination) => Math.max(0, d.position.distanceTo(mech.position) - d.radius);

  const projected = new THREE.Vector3();
  function buildMarkers(world: World): HudMarker[] {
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

    const travelling = trip.busy;
    const world = trip.world;
    if (!travelling) mech.update(dt, state, rig.camera);
    rig.update(dt, state, mech, world);
    world.update(dt, mech.position, rig.camera);
    weapons.update(dt, state, world, started && !travelling);
    audio.update(dt, travelling ? null : mech.state, rig.camera, world.id);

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

    touch?.update(mech.state, prompt);
    if (!touch && !prompt && !travelling && document.pointerLockElement !== canvas) {
      prompt = '화면을 클릭하면 마우스로 시점을 돌립니다';
    }

    ui.update({
      worldName: world.name,
      mech: mech.state,
      markers: world.kind === 'space' ? buildMarkers(world) : [],
      target: nearest ? { name: nearest.name, description: nearest.description, distance: near, landable } : null,
      prompt,
      fps,
    });
    composer.render(dt);
  }

  // 플레이 테스트에서 상태를 읽고 위치를 옮기기 위한 창구
  Object.assign(window, { __game: { mech, rig, renderer, weapons, get world() { return trip.world; }, travel } });

  ui.setLoading(1, '준비 완료');
  renderer.setAnimationLoop(frame);
  if (!params.has('autostart')) {
    const place = await ui.waitForStart();
    input.lock();
    if (place !== 'space') await travel(place, groundSpawn, place === 'rocky' ? '카르곤 착륙' : '사하르 착륙');
    started = true;
  }
}

start().catch((e: unknown) => {
  console.error(e);
  ui.showError(e instanceof Error ? e.message : String(e));
});
