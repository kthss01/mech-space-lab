import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { h, setText } from '../ui/dom';
import { createMaterialViewer, VIEW_LABELS, type ViewMode } from './materials';
import { fetchModel, loadModelList, ModelMissingError, MODELS_URL, type ModelEntry } from './source';
import { createStage, LIGHTING_LABELS, type LightingId } from './stage';
import { collectStats, formatBytes } from './stats';
import './gallery.css';

// ---- 화면 구성 ----

const root = document.querySelector<HTMLElement>('#gallery')!;
const canvas = h('canvas');
canvas.setAttribute('aria-label', '3D 모델 보기');
const statusTitle = h('strong');
const statusText = h('span');
const retry = h('button', 'g-button', '다시 시도');
retry.type = 'button';
const status = h('div', 'g-status', statusTitle, statusText, retry);
status.setAttribute('role', 'status');

const back = h('a', 'g-back', '게임으로 돌아가기');
back.href = import.meta.env.BASE_URL;
const header = h('header', 'g-header', h('h1', '', '모델 갤러리'), back);
const viewport = h('main', 'g-viewport', canvas, status);

function button(label: string, onClick: () => void): HTMLButtonElement {
  const el = h('button', 'g-button', label);
  el.type = 'button';
  el.addEventListener('click', onClick);
  return el;
}

function select<T extends string>(labels: Record<T, string>, onChange: (value: T) => void): HTMLSelectElement {
  const el = h('select');
  for (const [value, label] of Object.entries<string>(labels)) el.append(new Option(label, value));
  el.addEventListener('change', () => onChange(el.value as T));
  return el;
}

function range(min: number, max: number, step: number, value: number, onInput: (v: number) => void) {
  const input = h('input');
  input.type = 'range';
  Object.assign(input, { min: String(min), max: String(max), step: String(step), value: String(value) });
  const output = h('output', '', value.toFixed(2));
  input.addEventListener('input', () => {
    output.value = Number(input.value).toFixed(2);
    onInput(Number(input.value));
  });
  return { input, output };
}

const field = (label: string, ...children: HTMLElement[]) => h('label', 'g-field', h('span', '', label), ...children);
const section = (title: string, ...children: HTMLElement[]) => h('section', 'g-section', h('h2', '', title), ...children);

const toggle = (el: HTMLButtonElement, on: boolean) => el.setAttribute('aria-pressed', String(on));

const modelList = h('div', 'g-models');
const description = h('p', 'g-description');
const renders = h('div', 'g-renders');

let autoRotate = false;
const rotateButton = button('자동 회전', () => {
  autoRotate = controls.autoRotate = !autoRotate;
  toggle(rotateButton, autoRotate);
});
const resetButton = button('시점 초기화', () => resetView());
let wireframe = false;
const wireButton = button('와이어프레임', () => {
  wireframe = !wireframe;
  toggle(wireButton, wireframe);
  applyView();
});
toggle(rotateButton, false);
toggle(wireButton, false);

let viewMode: ViewMode = 'default';
const viewSelect = select(VIEW_LABELS, (value) => {
  viewMode = value;
  applyView();
});

const clipSelect = h('select');
clipSelect.addEventListener('change', () => playClip(Number(clipSelect.value)));
let paused = false;
const playButton = button('일시정지', () => setPaused(!paused));
let speed = 1;
const speedRange = range(0.1, 2, 0.05, 1, (v) => (speed = v));
const animationSection = section('애니메이션',
  field('클립', clipSelect),
  h('div', 'g-row', playButton),
  field('속도', speedRange.input, speedRange.output),
);

const lightingSelect = select(LIGHTING_LABELS, (value: LightingId) => stage.setPreset(value));
const exposureRange = range(0.2, 2.5, 0.05, 1, (v) => (renderer.toneMappingExposure = v));

const statList = h('dl', 'g-stats');
const STAT_LABELS = ['삼각형', '정점', '메시', '재질', '텍스처', '애니메이션', '파일 용량'];
const statValues = STAT_LABELS.map((label) => {
  const value = h('dd', '', '—');
  statList.append(h('div', '', h('dt', '', label), value));
  return value;
});

// 갤러리의 모델은 제자리에서만 움직이므로 바로 조종할 수 있는 장소로 연결한다
const driveLinks = [['기지에서 탑승', 'world=base&foot=1'], ['우주 비행', 'world=space'], ['카르곤 지상', 'world=rocky&ground=1'], ['사하르 지상', 'world=desert&ground=1']].map(([label, query]) => {
  const a = h('a', 'g-button g-drive', label);
  a.href = `${import.meta.env.BASE_URL}?autostart=1&${query}`;
  return a;
});

const panelBody = h('div', 'g-panel-body',
  section('모델', modelList, description, renders),
  section('직접 조종', h('div', 'g-row', ...driveLinks)),
  section('보기',
    h('div', 'g-row', rotateButton, resetButton, wireButton),
    field('재질', viewSelect),
    field('조명', lightingSelect),
    field('노출', exposureRange.input, exposureRange.output),
  ),
  animationSection,
  section('통계', statList),
);
panelBody.id = 'panel-body';
const panelToggle = button('조작 패널', () => setPanelOpen(!panel.classList.contains('open')));
panelToggle.classList.add('g-panel-toggle');
panelToggle.setAttribute('aria-controls', panelBody.id);
const panel = h('aside', 'g-panel', panelToggle, panelBody);
root.append(header, viewport, panel);

function setPanelOpen(open: boolean): void {
  panel.classList.toggle('open', open);
  panelToggle.setAttribute('aria-expanded', String(open));
}
setPanelOpen(false);

function showStatus(title: string, text = '', canRetry = false): void {
  status.hidden = false;
  setText(statusTitle, title);
  setText(statusText, text);
  retry.hidden = !canRetry;
}

// ---- 3D ----

let renderer: THREE.WebGLRenderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch (e) {
  showStatus('3D 화면을 열 수 없습니다', '이 브라우저에서 WebGL을 사용할 수 있는지 확인해 주세요.');
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 1000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.autoRotateSpeed = 1.5;
const stage = createStage(renderer, scene);
stage.setPreset('studio');
stage.ground.visible = false;

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

interface Loaded {
  object: THREE.Group;
  viewer: ReturnType<typeof createMaterialViewer>;
  mixer: THREE.AnimationMixer;
  clips: THREE.AnimationClip[];
  box: THREE.Box3;
}
let current: Loaded | null = null;
let request: AbortController | null = null;

function applyView(): void {
  current?.viewer.apply(viewMode, wireframe);
}

/** 모델 전체가 화면에 들어오도록 카메라를 놓는다 */
function resetView(): void {
  if (!current) return;
  const sphere = current.box.getBoundingSphere(new THREE.Sphere());
  const radius = Math.max(sphere.radius, 0.01);
  const vertical = THREE.MathUtils.degToRad(camera.fov) / 2;
  const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
  const distance = (radius / Math.sin(Math.min(vertical, horizontal))) * 1.12;
  // 남아 있는 관성을 없앤 뒤 위치를 지정한다
  controls.enableDamping = false;
  controls.update();
  controls.target.copy(sphere.center);
  // 메카의 정면(+Z)이 비스듬히 보이는 방향
  camera.position.set(0.55, 0.25, 0.8).normalize().multiplyScalar(distance).add(sphere.center);
  camera.near = radius / 100;
  camera.far = distance + radius * 40;
  camera.updateProjectionMatrix();
  controls.minDistance = radius * 0.3;
  controls.maxDistance = Math.max(distance, radius) * 4;
  controls.update();
  controls.enableDamping = true;
}

function setPaused(value: boolean): void {
  paused = value;
  setText(playButton, paused ? '재생' : '일시정지');
}

function playClip(index: number): void {
  if (!current?.clips[index]) return;
  current.mixer.stopAllAction();
  current.mixer.clipAction(current.clips[index]).reset().play();
  current.mixer.update(0);
}

function unload(): void {
  if (!current) return;
  current.mixer.stopAllAction();
  scene.remove(current.object);
  current.viewer.dispose();
  current = null;
  stage.ground.visible = false;
}

function setControlsEnabled(enabled: boolean): void {
  for (const el of [rotateButton, resetButton, wireButton, viewSelect]) el.disabled = !enabled;
}

function showEntry(entry: ModelEntry): void {
  for (const el of modelList.children) toggle(el as HTMLButtonElement, (el as HTMLElement).dataset.id === entry.id);
  setText(description, entry.description ?? '');
  renders.replaceChildren(...(entry.renders ?? []).map((path, i) => {
    const link = h('a');
    link.href = new URL(path, MODELS_URL).href;
    link.target = '_blank';
    link.rel = 'noopener';
    const image = h('img');
    image.src = link.href;
    image.alt = `${entry.name} 렌더 이미지 ${i + 1}`;
    image.loading = 'lazy';
    image.addEventListener('error', () => link.remove());
    link.append(image);
    return link;
  }));
}

async function openModel(entry: ModelEntry): Promise<void> {
  request?.abort();
  const controller = (request = new AbortController());
  const { signal } = controller;
  showEntry(entry);
  unload();
  setControlsEnabled(false);
  animationSection.hidden = true;
  for (const value of statValues) setText(value, '—');
  showStatus('모델 불러오는 중');
  retry.onclick = () => void openModel(entry);

  try {
    const { url, buffer } = await fetchModel(entry.file, (n) => {
      if (!signal.aborted) showStatus('모델 불러오는 중', formatBytes(n));
    }, signal);
    const gltf = await loader.parseAsync(buffer, new URL('.', url).href);
    if (signal.aborted) {
      createMaterialViewer(gltf.scene).dispose();
      return;
    }

    const object = gltf.scene;
    object.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
      // 애니메이션으로 경계를 벗어나도 사라지지 않게 한다
      if (o instanceof THREE.SkinnedMesh) o.frustumCulled = false;
    });
    const stats = collectStats(object);
    const clips = gltf.animations;
    const mixer = new THREE.AnimationMixer(object);
    const viewer = createMaterialViewer(object);
    scene.add(object);
    current = { object, viewer, mixer, clips, box: new THREE.Box3() };

    clipSelect.replaceChildren(...clips.map((c, i) => new Option(c.name || `클립 ${i + 1}`, String(i))));
    animationSection.hidden = clips.length === 0;
    const idle = Math.max(0, clips.findIndex((c) => c.name === 'Idle'));
    clipSelect.value = String(idle);
    setPaused(false);
    playClip(idle);

    object.updateMatrixWorld(true);
    current.box.setFromObject(object);
    if (current.box.isEmpty()) current.box.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1));
    stage.fit(current.box);
    stage.ground.visible = true;
    applyView();
    resetView();
    setControlsEnabled(true);
    status.hidden = true;

    [stats.triangles, stats.vertices, stats.meshes, stats.materials, stats.textures, clips.length]
      .forEach((n, i) => setText(statValues[i], n.toLocaleString('ko-KR')));
    setText(statValues[6], formatBytes(buffer.byteLength));
  } catch (e) {
    if (signal.aborted) return;
    if (e instanceof ModelMissingError) {
      showStatus('모델 준비 중', `${entry.name} 모델은 아직 제작 중입니다.`, true);
    } else {
      console.error(e);
      showStatus('모델을 불러오지 못했습니다', e instanceof Error ? e.message : String(e), true);
    }
  }
}

// ---- 크기 조정과 렌더 루프 ----

new ResizeObserver(() => {
  const { clientWidth: width, clientHeight: height } = viewport;
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  const narrowed = width / height < camera.aspect * 0.8;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  // 화면이 크게 좁아지면 모델이 잘리지 않게 다시 맞춘다
  if (narrowed) resetView();
}).observe(viewport);

const timer = new THREE.Timer();
timer.connect(document);
renderer.setAnimationLoop((now) => {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.1);
  if (current && !paused) current.mixer.update(dt * speed);
  controls.update(dt);
  renderer.render(scene, camera);
});

async function start(): Promise<void> {
  setControlsEnabled(false);
  animationSection.hidden = true;
  showStatus('모델 목록 불러오는 중');
  retry.onclick = () => void start();
  try {
    const models = await loadModelList();
    if (!models.length) {
      showStatus('등록된 모델이 없습니다');
      return;
    }
    modelList.replaceChildren(...models.map((entry) => {
      const el = button(entry.name, () => {
        history.replaceState(null, '', `?model=${encodeURIComponent(entry.id)}`);
        void openModel(entry);
      });
      el.dataset.id = entry.id;
      return el;
    }));
    const wanted = new URLSearchParams(window.location.search).get('model');
    await openModel(models.find((m) => m.id === wanted) ?? models[0]);
  } catch (e) {
    console.error(e);
    showStatus('모델 목록을 불러오지 못했습니다', e instanceof Error ? e.message : String(e), true);
  }
}

void start();
