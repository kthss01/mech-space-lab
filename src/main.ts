import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createAudio, play } from './audio';
import { createCombat } from './combat';
import { Input } from './core/input';
import type { Destination, HudMarker, InputState, LandingId, LaunchDeck, Vehicle, World } from './core/types';
import { compileBakes } from './world/build';
import { createTravel, groundSpawn, orbitSpawn } from './game/travel';
import { createCameraRig } from './mech';
import { cutAway } from './mech/camera';
import { thrusterLight } from './mech/thrusters';
import { createMission } from './mission';
import { createCrew, createPilot, footSpawn } from './pilot';
import { createUi } from './ui';
import { createTouchControls, isTouchDevice } from './ui/touch';
import { createVehicle } from './vehicles';
import { VEHICLES } from './vehicles/registry';
import { createWeapons } from './weapons';

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const uiRoot = document.querySelector<HTMLElement>('#ui')!;
const ui = createUi(uiRoot);

const ARRIVALS: Record<LandingId, string> = { base: '아르고 기지', carrier: '전함 해태', rocky: '카르곤 착륙', desert: '사하르 착륙' };

async function start(): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
  const touchDevice = isTouchDevice();
  renderer.setPixelRatio(Math.min(devicePixelRatio, touchDevice ? 1 : 1.25));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const params = new URLSearchParams(location.search);
  let started = params.has('autostart');
  const input = new Input(canvas);
  const touch = touchDevice ? createTouchControls(uiRoot, input) : null;
  const bakes = compileBakes(renderer);
  // 소리 장치를 여는 동안 메인 스레드가 멈추므로, 셰이더 컴파일과 내려받기를 시작한 뒤에 연다
  const audio = createAudio();
  ui.setLoading(0.1, '메카 불러오는 중');
  const [mech, pilot] = await Promise.all([
    createVehicle(VEHICLES[0], (p) => ui.setLoading(0.1 + p * 0.6, '메카 불러오는 중')),
    createPilot(),
  ]);
  ui.setLoading(0.75, '행성 준비 중');
  await bakes;
  // 조종 대상(crew.actor)은 조종사와 기체 사이에서 바뀐다
  const crew = createCrew(pilot, mech);
  const rig = createCameraRig();
  const weapons = createWeapons({ mech, camera: rig.camera, uiRoot, input });

  const combat = createCombat();
  combat.guard = weapons.guard;
  weapons.setHostiles(combat.enemies);

  /** 출격 작전이 시작되면 내려받는 적 모델 */
  let enemyModels: Promise<unknown> | null = null;

  const renderPass = new RenderPass(new THREE.Scene(), rig.camera);
  const trip = createTravel({ renderer, rig, ui, actor: () => crew.actor, extras: () => [crew.actor.object, weapons.object, combat.object], pending: () => enemyModels, onWorld: (w) => { renderPass.scene = w.scene; w.scene.add(thrusterLight); crew.enter(w); burstOut(); } });
  const { travel } = trip;

  /** 진행 중인 사출 연출. 우주로 바뀔 때까지 기체와 카메라는 사출기가 움직인다 */
  let deck: LaunchDeck | null = null;
  /** 우주로 튀어나온 직후. 화면 전환이 끝나기 전에도 기체를 앞으로 날린다 */
  let bursting = false;
  /** 사출기가 기지를 벗어나게 하면 흰 섬광 속에서 우주로 넘어간다 */
  async function leaveBase(): Promise<void> {
    ui.setFadeStyle('flash');
    await travel('space', orbitSpawn(trip.world.id), '');
    ui.setFadeStyle('normal');
    bursting = false;
  }
  function burstOut(): void {
    if (!deck || !crew.vehicle) return;
    // 진입 직후 카메라는 기체의 기수 방향을 본다
    rig.camera.getWorldDirection(crew.vehicle.velocity).multiplyScalar(deck.exitSpeed);
    deck = null;
    bursting = true;
  }
  const burstInput = (s: InputState): InputState => ({ ...s, move: { x: 0, y: 1 }, boost: true, brake: false });

  const mission = createMission({
    combat, camera: rig.camera, uiRoot, setPractice: weapons.setPractice,
    prepareSpace: () => {
      enemyModels = combat.preload().catch((e: unknown) => console.warn('적 모델을 준비하지 못했다:', e));
      trip.renew('space');
    },
    toHangar: async () => {
      input.lock();
      if (trip.world.id !== 'carrier') await travel('carrier', groundSpawn, ARRIVALS.carrier);
    },
  });

  ui.setLoading(0.8, '우주 생성 중');
  const asked = params.get('world');
  const first = (['rocky', 'desert', 'base', 'carrier'] as const).find((id) => id === asked) ?? 'space';
  await trip.ready(first);
  // 걸어서 시작할 때는 월드에 들어가기 직전에 조종 대상을 조종사로 바꾼다
  const onFootSpawn = (w: World) => { crew.goOnFoot(); return footSpawn(w); };
  if (first === 'space') trip.open(first);
  else trip.open(first, params.has('foot') ? onFootSpawn : params.has('ground') ? groundSpawn : null);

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

  const surfaceDistance = (d: Destination) => Math.max(0, d.position.distanceTo(crew.actor.position) - d.radius);

  const projected = new THREE.Vector3();
  /** 화면에 보이는 크기에 맞춘 상자(px) */
  function boxSize(position: THREE.Vector3, radius: number): number {
    const perMeter = (innerHeight / 2) * rig.camera.projectionMatrix.elements[5] / Math.max(1, position.distanceTo(rig.camera.position));
    return Math.round(THREE.MathUtils.clamp(radius * 2.3 * perMeter, 20, 240));
  }
  function buildMarkers(world: World): HudMarker[] {
    const margin = 48;
    // 작전 중에는 적과 전함만 표시한다
    const shown = mission.active ? world.destinations.filter((d) => d.surface === 'carrier') : world.destinations;
    const foes = mission.markers().map((m) => ({ ...m, distance: Math.max(0, m.position.distanceTo(crew.actor.position) - m.radius) }));
    const places = world.kind === 'space'
      ? [...foes, ...shown.map((d) => ({ id: d.id, name: d.name, kind: d.kind, color: d.color, position: d.position, distance: surfaceDistance(d) }))]
      : [
          ...world.destinations.map((d) => ({ id: d.id, name: d.name, kind: d.kind, color: d.color, position: d.position, distance: surfaceDistance(d) })),
          ...crew.markers().map((m) => ({ ...m, distance: Math.max(0, m.position.distanceTo(crew.actor.position) - m.radius) })),
        ];
    return places.map((d) => {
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
        id: d.id, name: d.name, kind: d.kind, color: d.color, distance: d.distance, onScreen,
        size: d.kind === 'enemy' ? boxSize(d.position, 'radius' in d ? d.radius : 5) : undefined,
        x: THREE.MathUtils.clamp((nx * 0.5 + 0.5) * innerWidth, margin, innerWidth - margin),
        y: THREE.MathUtils.clamp((-ny * 0.5 + 0.5) * innerHeight, margin, innerHeight - margin),
      };
    });
  }

  let fps = 60;
  /** 발걸음 소리를 맞춰 둔 기체 */
  let heard: Vehicle | null = null;
  let dodged = false;
  /** 시작 화면이나 주소(?mission=1)에서 출격 작전을 골랐다. 조종을 시작하면 바로 경보를 울린다 */
  let sortie = params.has('mission');
  const timer = new THREE.Timer();
  timer.connect(document);

  function frame(now?: number): void {
    timer.update(now);
    const raw = timer.getDelta();
    // 로딩이 길면 첫 프레임의 시각이 타이머를 만든 때보다 앞설 수 있다
    const dt = THREE.MathUtils.clamp(raw, 0, 0.05);
    if (raw > 0) fps += (1 / raw - fps) * 0.05;
    const state = started && !mission.frozen ? input.poll() : input.idle();
    if (state.pressed.help) ui.toggleHelp();

    trip.update(dt, state);
    const travelling = trip.busy;
    const world = trip.world;
    let filming = crew.busy;
    if (deck) {
      if (state.pressed.board) {
        // 사출기의 건너뛰기는 Space 키 이벤트를 듣는다. 터치 버튼(G)도 같은 길로 보낸다
        for (const type of ['keydown', 'keyup']) dispatchEvent(new KeyboardEvent(type, { code: 'Space' }));
      }
      if (!travelling && deck.update(dt)) void leaveBase();
    } else {
      if (!travelling) crew.update(dt, state, rig.camera);
      else if (bursting) crew.update(dt, burstInput(state), rig.camera);
      if (crew.busy) crew.shoot(dt, rig.camera);
      else {
        // 연출이 끝나면 조종 대상의 뒤로 끊어서 돌아온다
        if (filming) rig.snap(crew.actor, crew.heading);
        rig.update(dt, state, crew.actor, world);
      }
    }
    filming = crew.busy || !!deck;
    const actor = crew.actor;
    cutAway(rig.camera, world.launch && !filming && !travelling ? crew.vehicle : null, world.ceiling);
    trip.after(dt);
    world.update(dt, actor.position, rig.camera);
    // 메카를 직접 조종할 때만 무기를 쓴다. 비행선과 조종사는 무기가 없다
    const riding = crew.vehicle;
    const control = !travelling && !filming;
    if (riding?.spec.kind === 'mech') weapons.setVehicle(riding);
    combat.update(dt, { world, focus: actor.position, player: started && control && riding?.spec.kind === 'mech' ? riding : null });
    weapons.update(dt, state, world, started && control && riding?.spec.kind === 'mech');
    mission.update(dt, { world, vehicle: riding?.spec.kind === 'mech' ? riding : null, travelling, filming, start: started && (sortie || !!state.pressed.mission) });
    if (mission.active) sortie = false;
    if (riding?.state.dodging && !dodged) play('boostKick', { rate: 1.3 });
    dodged = !!riding?.state.dodging;
    if (riding && riding !== heard) audio.setVehicle((heard = riding).spec);
    audio.update(dt, control && riding ? riding.state : null, rig.camera, world.id);

    let nearest: Destination | null = null;
    for (const d of world.destinations) {
      if (mission.active && d.surface !== 'carrier') continue;
      if (!nearest || surfaceDistance(d) < surfaceDistance(nearest)) nearest = d;
    }
    const near = nearest ? surfaceDistance(nearest) : Infinity;
    const landable = !!nearest?.surface && near < (nearest.landingRange ?? 0);

    let prompt: string | null = trip.prompt;
    if (!travelling && !filming && !mission.frozen) {
      if (world.kind === 'space' && nearest && landable && mission.engaged) {
        prompt = '교전 중에는 도킹할 수 없습니다';
      } else if (world.kind === 'space' && nearest && landable) {
        prompt = `F — ${nearest.name} ${nearest.kind === 'station' ? '도킹' : '착륙'}`;
        if (state.pressed.interact) void travel(nearest.surface!, null, `${nearest.name} 진입`);
      } else if (crew.vehicle && world.launch?.ready(crew.vehicle)) {
        prompt = 'F — 사출';
        if (state.pressed.interact) {
          deck = world.launch;
          const v = crew.vehicle;
          if (!v.state.grounded) {
            // 떠 있었다면 바닥에 내려선 자세로 시작한다
            const y = world.groundHeight(v.position.x, v.position.z) ?? 0;
            v.enterWorld(world, { position: v.position.clone().setY(y), yaw: crew.heading });
            // 비행 자세에서 선 자세로 다 넘어갈 때까지 미리 돌린다
            const rest = input.idle();
            for (let i = 0; i < 30; i++) v.update(0.05, rest, rig.camera);
          }
          deck.start(v, rig.camera);
          filming = true;
          prompt = null;
        }
      } else if (world.kind === 'surface' && !world.launch) {
        prompt = actor.state.mode === 'air' ? 'F — 궤도로 이탈' : null;
        const leaving = (actor.state.altitude ?? 0) > world.exitAltitude;
        if (leaving || (prompt && state.pressed.interact)) void travel('space', orbitSpawn(world.id), '대기권 이탈');
      }
    }

    const crewHud = crew.hud();
    if (travelling) crewHud.board = null;
    else if (deck) crewHud.board = 'G — 건너뛰기';
    touch?.update(actor.state, prompt, crewHud, filming);
    if (!touch && !prompt && !crewHud.board && !travelling && !filming && document.pointerLockElement !== canvas) {
      prompt = '화면을 클릭하면 마우스로 시점을 돌립니다';
    }

    ui.update({
      worldName: world.name,
      mech: actor.state,
      markers: travelling ? [] : buildMarkers(world),
      hideTarget: mission.active,
      target: nearest ? { name: nearest.name, description: nearest.description, distance: near, landable } : null,
      prompt,
      fps,
      ...crewHud,
      cinematic: filming,
    });
    composer.render(dt);
  }

  // 플레이 테스트에서 상태를 읽고 위치를 옮기기 위한 창구
  Object.assign(window, { __game: { mech, pilot, crew, rig, renderer, weapons, combat, mission, get actor() { return crew.actor; }, get world() { return trip.world; }, travel, trip } });

  ui.setLoading(1, '준비 완료');
  renderer.setAnimationLoop(frame);
  if (!params.has('autostart')) {
    // 시작 화면을 보는 동안 첫 번째 선택지인 전함을 만들어 둔다
    trip.expect('carrier');
    const { place, onFoot, mission: chosen } = await ui.waitForStart();
    sortie = !!chosen;
    input.lock();
    if (place !== 'space') await travel(place, onFoot ? onFootSpawn : groundSpawn, ARRIVALS[place]);
    started = true;
  }
}

start().catch((e: unknown) => {
  console.error(e);
  ui.showError(e instanceof Error ? e.message : String(e));
});
