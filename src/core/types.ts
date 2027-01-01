import type * as THREE from 'three';

/**
 * 모듈 사이의 공통 계약.
 * 단위: 1 = 1m, Y가 위, 메카의 정면은 로컬 +Z, 메카 원점은 두 발 사이 바닥이다.
 */
export type WorldId = 'space' | 'rocky' | 'desert' | 'base' | 'carrier';
/** 행성 지표 */
export type SurfaceId = 'rocky' | 'desert';
/** 우주에서 들어갈 수 있는 장소. base는 우주 기지, carrier는 우주전함의 내부 격납고다 */
export type LandingId = SurfaceId | 'base' | 'carrier';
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
  /** 회피 기동 방향(이동 키 두 번 누르기). 누른 프레임에만 있다 */
  dodge?: { x: number; y: number } | null;
  brake: boolean;
  /** 발사(마우스 왼쪽), 조준(마우스 오른쪽) */
  fire: boolean;
  aim: boolean;
  /** 이번 프레임에 막 눌린 동작 */
  pressed: {
    jump: boolean;
    interact: boolean;
    toggleFlight: boolean;
    help: boolean;
    /** 탑승·하차(G) */
    board: boolean;
    /** 무기 교체(R) */
    switchWeapon: boolean;
    /** 근접 무기를 꺼내거나 넣기(T) */
    saber: boolean;
    /** 출격 작전 시작(N) */
    mission?: boolean;
  };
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
  /** site는 지표의 명소 */
  kind: 'planet' | 'moon' | 'station' | 'site';
  position: THREE.Vector3;
  radius: number;
  /** 착륙 가능한 천체면 이동할 지상 월드 */
  surface?: LandingId;
  /** 표면에서 이 거리 안이면 착륙할 수 있다 */
  landingRange?: number;
  /** 사출되어 나올 때의 방향(Y축 회전). 없으면 천체를 등지는 방향 */
  exitYaw?: number;
  color: number;
}

/** 무기에 맞을 수 있는 대상(구 판정) */
export interface Damageable {
  readonly position: THREE.Vector3;
  readonly radius: number;
  readonly alive: boolean;
  /** 남은 체력과 최대 체력. 있으면 조준 표시에 막대로 나온다 */
  readonly hp?: number;
  readonly maxHp?: number;
  hit(damage: number, point: THREE.Vector3): void;
}

export interface ParkingSpot {
  /** src/vehicles/registry.ts의 id */
  vehicle: string;
  at: SpawnPoint;
}

/** 기지의 사출기. 기체를 태워 우주로 쏘아 보내는 연출을 맡는다 */
export interface LaunchDeck {
  /** 이 기체를 지금 사출할 수 있는지(사출 자리 근처, 지상 상태) */
  ready(vehicle: Vehicle): boolean;
  /** 연출 시작. 기체와 카메라를 직접 움직인다 */
  start(vehicle: Vehicle, camera: THREE.PerspectiveCamera): void;
  /** 연출을 진행한다. 기지를 벗어나는 순간 true */
  update(dt: number): boolean;
  /** 우주에 나타날 때의 초기 속력(m/s) */
  readonly exitSpeed: number;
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
  /** 무기에 맞는 대상 */
  readonly targets?: readonly Damageable[];
  /** 주차된 탑승물의 자리. 조종사가 걸어가서 탈 수 있다 */
  readonly parking?: readonly ParkingSpot[];
  /** 사출기. 이것이 있는 월드는 격납고이며 무기를 쓸 수 없다 */
  readonly launch?: LaunchDeck;
  /** 실내 천장의 높이(m). 낮은 격납고에서 카메라가 천장을 잘라 내지 않게 한다 */
  readonly ceiling?: number;
  /** 경보 조명을 켜고 끈다 */
  setAlert?(on: boolean): void;
  /** 월드를 만든 뒤에도 내려받는 중인 모델. 끝나면 장면에 붙어 있다 */
  readonly loading?: Promise<unknown>;
  /** 환경맵을 굽는 위치. 없으면 spawn */
  readonly environmentAt?: THREE.Vector3;
  /** 걸어서 시작하는 자리. 없으면 착륙장 뒤쪽 */
  readonly footSpawn?: SpawnPoint;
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
  /** 회피 기동 중. 이 동안에는 공격에 맞지 않는다 */
  dodging?: boolean;
}

export interface MechController {
  readonly object: THREE.Object3D;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly state: Readonly<MechState>;
  /** 카메라가 바라볼 몸의 높이(m). 없으면 spec.height, 그것도 없으면 MECH_HEIGHT */
  readonly height?: number;
  /** 기본 카메라 거리(m). 없으면 크기에서 정한다 */
  readonly viewDistance?: number;
  /** 월드 진입: object를 world.scene에 붙이고 위치와 모드를 초기화한다 */
  enterWorld(world: World, spawn: SpawnPoint): void;
  update(dt: number, input: InputState, camera: THREE.Camera): void;
}

/** 탈 수 있는 기체의 크기와 성능. 값은 src/vehicles/registry.ts에 모은다 */
export interface VehicleSpec {
  id: string;
  name: string;
  description: string;
  kind: 'mech' | 'ship';
  /** public/models/ 아래 GLB 파일 이름 */
  file: string;
  /** 원점(바닥)부터 꼭대기까지의 높이(m) */
  height: number;
  /** 지상 충돌 반지름(m) */
  radius: number;
  /** 속도(m/s). 함선은 ground가 없다 */
  ground?: { walk: number; run: number; walkClip: number; runClip: number; jumpHeight: number };
  air: { cruise: number; boost: number };
  space: { cruise: number; boost: number };
}

/** 조종 가능한 기체. 메카와 함선이 모두 이 형태를 따른다 */
export interface Vehicle extends MechController {
  readonly spec: VehicleSpec;
  /** 조종석 해치. 1이면 완전히 열림 */
  setHatch(open: number): void;
  /** 전원 0(대기)..1(정상). 발광부 밝기를 정하고, 0에서 올리는 동안에는 몸을 일으키는 기동 동작을 한다 */
  setPower?(level: number): void;
}

/**
 * 탑승용 소켓 노드 이름(GLB의 빈 노드, 로컬 +Z가 바라보는 방향).
 * BOARD: 조종사가 올라타기 시작하는 바닥 지점, SEAT: 앉은 조종사의 엉덩이 위치.
 * 해치를 여닫는 동작은 1회 재생 클립 HATCH_CLIP이다(0초 닫힘, 끝 열림).
 */
export const BOARD_SOCKET = 'SOCKET_Board';
export const SEAT_SOCKET = 'SOCKET_Seat';
export const HATCH_CLIP = 'Hatch';

/** 무기를 붙이는 소켓. 없는 소켓의 무기는 생략한다 */
export const WEAPON_SOCKETS = ['SOCKET_HandR', 'SOCKET_HandL', 'SOCKET_ShoulderR', 'SOCKET_ShoulderL'] as const;
/** 총구 노드의 접두사. 로컬 -Y가 발사 방향이다 */
export const MUZZLE_PREFIX = 'FX_Muzzle';

export interface CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  /** 월드가 바뀐 직후 보간 없이 메카 뒤로 옮긴다 */
  snap(mech: MechController, yaw: number): void;
  update(dt: number, input: InputState, mech: MechController, world: World): void;
}

export interface HudMarker {
  id: string;
  name: string;
  kind: Destination['kind'] | 'vehicle' | 'enemy';
  color: number;
  /** 적을 감싸는 상자의 한 변(px) */
  size?: number;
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
  /** 작전 중에는 목적지 창 자리에 작전 목표가 나온다 */
  hideTarget?: boolean;
  /** "F 착륙" 같은 상황별 안내 */
  prompt: string | null;
  fps: number;
  /** 지금 조종하는 대상. 없으면 메카로 본다 */
  actor?: { kind: 'pilot' | VehicleSpec['kind']; name: string };
  /** 탑승·하차 안내("G — 하차") 또는 잠깐 보여 줄 알림 */
  board?: string | null;
  /** 걸어 다닐 때 가장 가까운 기체 */
  nearVehicle?: { name: string; distance: number } | null;
  /** 연출 중이면 계기판을 숨기고 위아래를 가린다 */
  cinematic?: boolean;
}

/** 시작 화면에서 고른 출발 방법 */
export interface StartChoice {
  place: WorldId;
  /** true면 조종사로 걸어서 시작한다 */
  onFoot: boolean;
  /** 출격 작전으로 시작한다 */
  mission?: boolean;
}

export interface GameUi {
  /** 로딩 진행률 0..1 */
  setLoading(progress: number, label: string): void;
  /** 시작 화면을 보여 주고 사용자가 고른 출발 방법을 돌려준다 */
  waitForStart(): Promise<StartChoice>;
  update(data: HudData): void;
  /** 월드 전환용 화면 가림. 애니메이션이 끝나면 완료된다 */
  fade(to: 'in' | 'out', label?: string): Promise<void>;
  /** 다음 fade에 쓸 가림 색. flash는 흰 섬광으로 빠르게 덮는다 */
  setFadeStyle(style: 'normal' | 'flash'): void;
  toggleHelp(): void;
  showError(message: string): void;
}
