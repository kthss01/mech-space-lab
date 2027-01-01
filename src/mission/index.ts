import * as THREE from 'three';
import { play, type SoundHandle } from '../audio';
import type { Combat, Enemy, EnemyKind } from '../combat';
import type { Destination, HudMarker, Vehicle, World } from '../core/types';
import { createMissionHud } from './hud';
import { RADIO, type Line } from './radio';
import './mission.css';

/** 차례로 몰려오는 편대와, 나타나는 방향(뱃머리 기준 각도, 라디안) */
const WAVES: readonly { title: string; units: readonly EnemyKind[]; bearing: number }[] = [
  { title: '1차 편대', units: ['raider', 'raider', 'raider'], bearing: 0 },
  { title: '2차 편대', units: ['raider', 'raider', 'raider', 'lancer', 'lancer'], bearing: 0.9 },
  { title: '대장기 편대', units: ['warden', 'raider', 'raider', 'lancer', 'lancer'], bearing: -0.6 },
];
/** 우주로 나온 뒤 첫 편대까지, 그리고 편대 사이의 쉬는 시간(초) */
const FIRST_DELAY = 3.5;
const REST = 6;
/** 사출 뒤 이 시간(초) 동안 저절로 속도를 줄여 전함 가까이에 머물게 한다 */
const SETTLE = 3;
/** 플레이어와 전함 가운데 먼 쪽에서 이만큼 더 떨어져 나타난다(m) */
const SPAWN_GAP = 650;
/** 전함에서 이보다 멀어지면 돌아오라고 알린다(m) */
const ZONE = 2400;
/** 쓰러진 뒤 결과 화면까지(초) */
const DOWN_TIME = 3.4;

type Phase = 'off' | 'alert' | 'battle' | 'return' | 'over' | 'result';
export type Outcome = 'clear' | 'playerDown' | 'carrierDown';

export interface Report {
  outcome: Outcome;
  rank: string;
  kills: number;
  seconds: number;
  hits: number;
  armor: number;
  carrier: number;
}

interface Deps {
  combat: Combat;
  camera: THREE.PerspectiveCamera;
  uiRoot: HTMLElement;
  /** 적을 불러올 때 연습용 표적기를 치운다 */
  setPractice(on: boolean): void;
  /** 메카를 타고 전함 격납고로 돌아간다. 이미 격납고면 바로 끝난다 */
  toHangar(): Promise<void>;
  /** 적 모델을 내려받고, 그 셰이더까지 포함해 우주를 다시 준비한다 */
  prepareSpace(): void;
}

export interface MissionFrame {
  world: World;
  vehicle: Vehicle | null;
  /** 장소를 옮기는 중 */
  travelling: boolean;
  /** 탑승·사출 연출 중 */
  filming: boolean;
  /** N 키 */
  start: boolean;
}

function rankOf(r: Omit<Report, 'rank'>): string {
  if (r.outcome !== 'clear') return '—';
  const pace = 1 - THREE.MathUtils.clamp((r.seconds - 150) / 300, 0, 1);
  const score = r.carrier * 0.4 + r.armor * 0.35 + pace * 0.25;
  return score >= 0.85 ? 'S' : score >= 0.68 ? 'A' : score >= 0.48 ? 'B' : 'C';
}

/** 출격 작전의 흐름: 경보 → 탑승 → 사출 → 세 차례 교전 → 귀환 → 결과 */
export function createMission({ combat, camera, uiRoot, setPractice, toHangar, prepareSpace }: Deps) {
  let phase: Phase = 'off';
  let outcome: Outcome = 'clear';
  let wave = 0;
  let timer = 0;
  let clock = 0;
  let spawned = false;
  let settle = 0;
  let kills = 0;
  let hits = 0;
  let seconds = 0;
  let shake = 0;
  let alarm: SoundHandle | null = null;
  let alarmTime = 0;
  /** 이미 내보낸 무전. 같은 말을 되풀이하지 않는다 */
  const said = new Set<Line>();
  let world: World | null = null;
  let pilotOf: Vehicle | null = null;

  const inverse = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const from = new THREE.Vector3();
  const names = new WeakMap<Enemy, string>();
  let serial = 0;

  const hud = createMissionHud(uiRoot, {
    begin: () => begin(),
    retry: () => void retry(),
    leave: () => void leave(),
  });

  function say(line: Line, again = false): void {
    if (said.has(line) && !again) return;
    said.add(line);
    hud.say(line);
  }

  const carrierPlace = (): Destination | undefined => world?.destinations.find((d) => d.surface === 'carrier');
  const alive = () => combat.enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0);

  function silence(): void {
    alarm?.stop(0.8);
    alarm = null;
  }

  function begin(): void {
    if (world?.id !== 'carrier' || (phase !== 'off' && phase !== 'result')) return;
    phase = 'alert';
    outcome = 'clear';
    wave = kills = hits = seconds = shake = 0;
    said.clear();
    combat.reset();
    setPractice(false);
    prepareSpace();
    world.setAlert?.(true);
    alarm?.stop(0);
    alarm = play('launchAlarm', { loop: true, volume: 0.45 });
    alarmTime = 7;
    hud.hideReport();
    say(RADIO.alert);
  }

  function stop(): void {
    phase = 'off';
    silence();
    world?.setAlert?.(false);
    combat.reset();
    setPractice(true);
    pilotOf?.setPower?.(1);
    hud.hideReport();
  }

  async function retry(): Promise<void> {
    stop();
    await toHangar();
    if (world?.id === 'carrier') begin();
  }

  async function leave(): Promise<void> {
    stop();
    await toHangar();
  }

  function fail(reason: Outcome): void {
    if (phase !== 'battle' && phase !== 'return') return;
    phase = 'over';
    outcome = reason;
    timer = DOWN_TIME;
    if (reason === 'playerDown') pilotOf?.setPower?.(0);
    shake = 1;
    combat.retreat();
    say(reason === 'playerDown' ? RADIO.playerDown : RADIO.carrierDown);
  }

  function showReport(): void {
    phase = 'result';
    silence();
    world?.setAlert?.(false);
    document.exitPointerLock?.();
    const facts = {
      outcome, kills, hits, seconds,
      armor: combat.player.armor / combat.player.maxArmor,
      carrier: combat.carrier.armor / combat.carrier.maxArmor,
    };
    hud.showReport({ ...facts, rank: rankOf(facts) });
  }

  /** 화면 위쪽을 0으로 하는 방향각. 뒤에 있는 것도 돌아봐야 할 쪽을 가리킨다 */
  function bearing(position: THREE.Vector3): number {
    v.subVectors(position, camera.position).applyQuaternion(inverse.copy(camera.quaternion).invert());
    return Math.atan2(v.x, v.y);
  }

  combat.onEvent((e) => {
    if (phase === 'off' || phase === 'result') return;
    if (e.type === 'enemyDown') {
      if (phase !== 'battle') return;
      kills++;
      if (kills === 1) say(RADIO.firstKill);
      if (e.enemy.kind === 'warden') say(RADIO.wardenDown);
    } else if (e.type === 'playerHit') {
      hud.hit(bearing(e.from), e.blocked);
      if (e.blocked) return;
      hits++;
      shake = Math.min(1, shake + 0.25 + e.damage * 0.012);
      if (combat.player.armor < combat.player.maxArmor * 0.35) say(RADIO.armorLow);
    } else if (e.type === 'playerDown') fail('playerDown');
    else if (e.type === 'carrierDown') fail('carrierDown');
    else if (combat.carrier.armor < combat.carrier.maxArmor * 0.4) say(RADIO.carrierLow);
  });

  function spawnWave(vehicle: Vehicle): void {
    const place = carrierPlace();
    if (!place) return;
    const next = WAVES[wave];
    const yaw = (place.exitYaw ?? 0) + next.bearing;
    from.set(Math.sin(yaw), 0.12, Math.cos(yaw)).normalize();
    combat.spawn(next.units, place.position, from, vehicle.position.distanceTo(place.position) + SPAWN_GAP);
    spawned = true;
    say([RADIO.wave1, RADIO.wave2, RADIO.wave3][wave]);
  }

  function battle(dt: number, vehicle: Vehicle): void {
    seconds += dt;
    settle = Math.max(0, settle - dt);
    // 직접 움직이기 시작하면 간섭하지 않는다
    if (settle > 0 && vehicle.state.throttle < 0.3) vehicle.velocity.multiplyScalar(Math.exp(-1.4 * dt));
    if (!spawned) {
      timer -= dt;
      if (timer <= 0) spawnWave(vehicle);
      return;
    }
    if (alive()) return;
    spawned = false;
    wave++;
    timer = REST;
    if (wave < WAVES.length) say([RADIO.clear1, RADIO.clear2][wave - 1]);
    else {
      phase = 'return';
      say(RADIO.home);
    }
  }

  function objective(frame: MissionFrame): { title: string; text: string; warn: boolean } {
    if (phase === 'alert') {
      return { title: '긴급 출격', text: frame.vehicle ? 'F 키로 사출하세요' : '메카로 걸어가 G 키로 탑승하세요', warn: false };
    }
    const place = carrierPlace();
    if (place && frame.vehicle && frame.vehicle.position.distanceTo(place.position) > ZONE) {
      return { title: '작전 구역 이탈', text: '전함 해태 쪽으로 돌아가세요', warn: true };
    }
    if (phase === 'return') return { title: '귀환', text: '전함 해태에 도킹하세요', warn: false };
    if (phase === 'battle' && spawned) return { title: WAVES[wave].title, text: `남은 적 ${alive()}`, warn: false };
    if (phase === 'battle') return { title: '경계', text: `${WAVES[wave].title} 접근 중`, warn: false };
    return { title: '작전 실패', text: outcome === 'carrierDown' ? '전함 해태 격침' : '기체 대파', warn: true };
  }

  return {
    get phase(): Phase { return phase; },
    get active(): boolean { return phase !== 'off'; },
    /** 조종을 멈춘다: 격추된 뒤와 결과 화면 */
    get frozen(): boolean { return phase === 'over' || phase === 'result'; },
    /** 교전 중에는 도킹하거나 착륙할 수 없다 */
    get engaged(): boolean { return phase === 'battle' || phase === 'over'; },
    begin,
    /** 월드, 카메라, 전투를 갱신한 뒤 그리기 전에 매 프레임 부른다 */
    update(dt: number, frame: MissionFrame): void {
      world = frame.world;
      pilotOf = frame.vehicle ?? pilotOf;
      clock += dt;
      const { vehicle, travelling, filming } = frame;
      const settled = !travelling && !filming;

      if (alarm && (alarmTime -= dt) <= 0) silence();
      if (phase === 'off') {
        if (frame.start && settled) begin();
      } else if (phase === 'alert') {
        if (vehicle && settled && world.id === 'carrier') say(RADIO.boarded);
        if (filming && vehicle) silence();
        if (world.kind === 'space' && !travelling && vehicle) {
          phase = 'battle';
          timer = FIRST_DELAY;
          settle = SETTLE;
          spawned = false;
          say(RADIO.launched);
        } else if (world.id !== 'carrier' && world.kind !== 'space') stop();
      } else if (phase === 'battle' || phase === 'return') {
        if (phase === 'return' && world.id === 'carrier') {
          if (!travelling) {
            say(RADIO.success);
            showReport();
          }
        } else if (world.kind !== 'space') {
          say(RADIO.abort);
          stop();
        } else if (phase === 'battle' && vehicle) battle(dt, vehicle);
      } else if (phase === 'over') {
        timer -= dt;
        if (timer <= 0) showReport();
      }

      if (shake > 0.01) {
        shake *= Math.exp(-4.5 * dt);
        const k = shake * 0.9;
        camera.position.x += Math.sin(clock * 83) * k;
        camera.position.y += Math.sin(clock * 97 + 1.1) * k;
        camera.updateMatrixWorld();
      }

      const fighting = world.kind === 'space' && (phase === 'battle' || phase === 'return' || phase === 'over');
      const aims: number[] = [];
      if (fighting) for (const e of combat.enemies) if (e.alive && e.aiming) aims.push(bearing(e.position));
      hud.update(dt, {
        // 전함 안에서는 작전을 시작하는 버튼을 보여 준다
        offer: phase === 'off' && world.id === 'carrier' && settled,
        objective: phase === 'off' || phase === 'result' || !settled ? null : objective(frame),
        player: fighting && settled ? combat.player : null,
        carrier: phase !== 'off' && phase !== 'alert' && phase !== 'result' && settled ? combat.carrier : null,
        aims: settled ? aims : [],
      });
    },
    /** 화면에 표시할 적 */
    markers(): { id: string; name: string; kind: HudMarker['kind']; color: number; position: THREE.Vector3; radius: number }[] {
      if (phase !== 'battle' && phase !== 'return') return [];
      return combat.enemies.filter((e) => e.alive).map((e) => {
        let id = names.get(e);
        if (!id) names.set(e, (id = `enemy-${serial++}`));
        return { id, name: e.name, kind: 'enemy', color: e.kind === 'warden' ? 0xff4a8a : 0xff5a3c, position: e.position, radius: e.radius };
      });
    },
  };
}

export type Mission = ReturnType<typeof createMission>;
