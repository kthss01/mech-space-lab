import type * as THREE from 'three';

/**
 * 모듈 사이의 공통 계약.
 * 단위: 1 = 1m, Y가 위, 메카의 정면은 로컬 +Z, 메카 원점은 두 발 사이 바닥이다.
 */
export type WorldId = 'space' | 'rocky' | 'desert';
export type SurfaceId = Exclude<WorldId, 'space'>;
export type ControlMode = 'ground' | 'air' | 'space';

export const MECH_HEIGHT = 8;
export const MECH_RADIUS = 2.5;

/** mech.glb에 들어가는 애니메이션 클립 이름. Jump와 Land만 1회 재생이다. */
export const MECH_CLIPS = ['Idle', 'Walk', 'Run', 'Jump', 'Fall', 'Land', 'Hover', 'Fly'] as const;
export type MechClip = (typeof MECH_CLIPS)[number];

/** 추진기 소켓 노드의 접두사. 노드의 로컬 -Y 방향이 분사 방향이다. */
export const THRUSTER_PREFIX = 'FX_Thruster';

export interface InputState {
  /** 이동축: x는 오른쪽 +, y는 전진 + (-1..1) */
  move: { x: number; y: number };
  /** 이번 프레임의 시점 이동량(라디안) */
  look: { x: number; y: number };
  /** 이번 프레임의 휠 값. +는 축소(멀어짐) */
  zoom: number;
  /** 상승 1, 하강 -1 */
  vertical: number;
  /** 롤: 오른쪽 + */
  roll: number;
  boost: boolean;
  brake: boolean;
  /** 이번 프레임에 막 눌린 동작 */
  pressed: { jump: boolean; interact: boolean; toggleFlight: boolean; help: boolean };
}

export interface SpawnPoint {
  position: THREE.Vector3;
  /** Y축 회전(라디안). 0이면 +Z를 바라본다 */
  yaw: number;
}

export interface Destination {
  id: string;
  name: string;
  description: string;
  kind: 'planet' | 'moon' | 'station';
  position: THREE.Vector3;
  radius: number;
  /** 착륙 가능한 천체면 이동할 지상 월드 */
  surface?: SurfaceId;
  /** 표면에서 이 거리 안이면 착륙할 수 있다 */
  landingRange?: number;
  color: number;
}

export interface World {
  readonly id: WorldId;
  readonly name: string;
  readonly kind: 'space' | 'surface';
  readonly scene: THREE.Scene;
  /** m/s². 우주는 0 */
  readonly gravity: number;
  readonly spawn: SpawnPoint;
  /** 지상 월드에서 이 고도를 넘으면 우주로 나간다 */
  readonly exitAltitude: number;
  readonly destinations: readonly Destination[];
  /** 지형 높이. 우주에서는 null */
  groundHeight(x: number, z: number): number | null;
  /** 지형 외의 충돌체(행성, 정거장, 큰 바위)에서 position을 밀어낸다. 접촉 법선 또는 null */
  resolveCollision(position: THREE.Vector3, radius: number): THREE.Vector3 | null;
  update(dt: number, focus: THREE.Vector3, camera: THREE.Camera): void;
  dispose(): void;
}

export interface MechState {
  mode: ControlMode;
  grounded: boolean;
  boosting: boolean;
  /** 추진 세기 0..1 */
  throttle: number;
  /** m/s */
  speed: number;
  /** 지형 기준 고도(m). 우주에서는 null */
  altitude: number | null;
  /** 부스터 잔량 0..1 */
  boostFuel: number;
  clip: MechClip;
}

export interface MechController {
  readonly object: THREE.Object3D;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly state: Readonly<MechState>;
  /** 월드 진입: object를 world.scene에 붙이고 위치와 모드를 초기화한다 */
  enterWorld(world: World, spawn: SpawnPoint): void;
  update(dt: number, input: InputState, camera: THREE.Camera): void;
}

export interface CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  /** 월드가 바뀐 직후 보간 없이 메카 뒤로 옮긴다 */
  snap(mech: MechController, yaw: number): void;
  update(dt: number, input: InputState, mech: MechController, world: World): void;
}

export interface HudMarker {
  id: string;
  name: string;
  kind: Destination['kind'];
  color: number;
  /** 표면까지의 거리(m) */
  distance: number;
  /** 화면 좌표(px). onScreen이 false면 가장자리로 고정된 위치 */
  x: number;
  y: number;
  onScreen: boolean;
}

export interface HudData {
  worldName: string;
  mech: Readonly<MechState>;
  markers: HudMarker[];
  /** 가장 가까운 목적지 */
  target: { name: string; description: string; distance: number; landable: boolean } | null;
  /** "F 착륙" 같은 상황별 안내 */
  prompt: string | null;
  fps: number;
}

export interface GameUi {
  /** 로딩 진행률 0..1 */
  setLoading(progress: number, label: string): void;
  /** 시작 화면을 보여 주고 사용자가 시작을 누르면 완료된다 */
  waitForStart(): Promise<void>;
  update(data: HudData): void;
  /** 월드 전환용 화면 가림. 애니메이션이 끝나면 완료된다 */
  fade(to: 'in' | 'out', label?: string): Promise<void>;
  toggleHelp(): void;
  showError(message: string): void;
}
