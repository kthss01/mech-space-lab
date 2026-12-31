import * as THREE from 'three';
import { play } from '../audio';
import type { Vehicle, World } from '../core/types';
import { createCable } from './cable';
import { SIT_HIP, type Pilot } from './controller';
import { createFilm, type Shot } from './film';
import { createPoints, readPoints, seatNode } from './sockets';

const WALK_SPEED = 2.2;
/** 좌석이 이보다 낮으면 줄 없이 바로 올라탄다(m) */
const LIFT_MIN = 1.2;
/** 연출 단계의 길이(초) */
const T = { ready: 0.3, enter: 0.8, close: 0.7, power: 1.6, open: 0.6, leave: 0.7 };
/** Hang 자세에서 줄은 몸 앞 이만큼 떨어져 있다(m) */
const CABLE_AHEAD = 0.28;

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => THREE.MathUtils.clamp(t, 0, 1);
const turn = (from: number, to: number, t: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * t;

/** 조종사가 기체에 타고 내리는 연출. 한 번에 하나만 진행한다 */
export function createBoarding(pilot: Pilot) {
  const points = createPoints();
  const cable = createCable();
  const film = createFilm();
  const start = new THREE.Vector3();
  const lip = new THREE.Vector3();
  const anchor = new THREE.Vector3();
  const at = new THREE.Vector3();
  const seated = new THREE.Vector3();

  let vehicle: Vehicle | null = null;
  let world: World | null = null;
  let boarding = true;
  let time = 0;
  let walkTime = 0;
  let liftTime = 0;
  let startYaw = 0;
  let shot: Shot = 'ride';
  let lifting = false;
  let powered = false;

  /** 해치 앞에 섰을 때 발의 위치와 승강 팔이 나오는 지점을 갱신한다 */
  function refresh(): void {
    readPoints(vehicle!, world!, points);
    seated.copy(points.seat).y -= SIT_HIP;
    lip.copy(points.seat).addScaledVector(points.facing, 0.95);
    lip.y -= 0.35;
    anchor.copy(points.seat);
    anchor.y += 1.9;
  }

  /** 바닥(0)에서 해치 앞(1)까지. 위로 먼저 오른 뒤 안쪽으로 당겨져 다리와 부딪히지 않는다 */
  function ride(k: number): void {
    const inward = k * k * k;
    at.lerpVectors(points.board, lip, inward);
    at.y = THREE.MathUtils.lerp(points.board.y, lip.y, k);
  }

  function begin(v: Vehicle, w: World, isBoarding: boolean): void {
    vehicle = v;
    world = w;
    boarding = isBoarding;
    time = 0;
    lifting = powered = false;
    refresh();
    start.copy(pilot.position);
    startYaw = pilot.yaw;
    const rise = points.seat.y - points.board.y;
    const lifted = rise > LIFT_MIN;
    liftTime = lifted ? THREE.MathUtils.clamp(rise * (isBoarding ? 0.3 : 0.22), 0.8, 2.2) : 0.5;
    walkTime = isBoarding ? Math.min(Math.hypot(points.board.x - start.x, points.board.z - start.z) / WALK_SPEED, 0.9) : 0;
    shot = isBoarding ? 'ride' : 'cockpit';
    cable.object.visible = lifted;
    w.scene.add(cable.object);
  }

  function finish(): void {
    cable.object.visible = false;
    cable.object.removeFromParent();
    vehicle = null;
  }

  /** 끝난 상태로 맞추고 연출을 마친다 */
  function complete(): void {
    refresh();
    if (boarding) vehicle!.setPower?.(1);
    else pilot.pose(0, points.board, Math.atan2(points.seat.x - points.board.x, points.seat.z - points.board.z), 'Idle');
    finish();
  }

  function updateBoarding(dt: number, inYaw: number, seatYaw: number, lifted: boolean): number {
    const lift = walkTime + T.ready; // 해치가 열리기를 기다린다
    const enter = lift + liftTime;
    const close = enter + T.enter;
    const power = close + T.close;
    shot = time < enter + 0.15 ? 'ride' : time < power - 0.1 ? 'cockpit' : 'rise';
    if (time < walkTime) {
      const t = time / walkTime;
      at.lerpVectors(start, points.board, t);
      at.y = world!.groundHeight(at.x, at.z) ?? THREE.MathUtils.lerp(start.y, points.board.y, t);
      const heading = Math.atan2(points.board.x - start.x, points.board.z - start.z);
      pilot.pose(dt, at, turn(turn(startYaw, heading, clamp01(t * 5)), inYaw, smooth(clamp01((t - 0.75) * 4))), 'Walk', WALK_SPEED / 1.55);
      return 0;
    }
    if (time < enter) {
      if (lifted && !lifting && time > lift) {
        lifting = true;
        play('lift', { rate: THREE.MathUtils.clamp(3.2 / liftTime, 1, 1.5) });
      }
      const k = smooth(clamp01((time - lift) / liftTime));
      ride(k);
      pilot.pose(dt, at, turn(pilot.yaw, inYaw, clamp01(dt * 10)), lifted ? 'Hang' : k > 0 ? 'Walk' : 'Idle');
      return k;
    }
    const t = smooth(clamp01((time - enter) / T.enter));
    at.lerpVectors(lip, seated, t);
    pilot.pose(dt, at, turn(inYaw, seatYaw, t), 'Sit');
    if (time > power) {
      if (!powered) {
        powered = true;
        play('cockpitPower');
      }
      // 해치가 닫힌 뒤에는 조종석 안이 보이지 않는다
      if (vehicle!.spec.kind === 'mech') pilot.object.visible = false;
      vehicle!.setPower?.(clamp01((time - power) / T.power));
    }
    return 1;
  }

  function updateAlighting(dt: number, inYaw: number, seatYaw: number, lifted: boolean): number {
    const out = T.open + T.leave;
    shot = time < out ? 'cockpit' : 'ride';
    if (time < T.open) {
      pilot.pose(dt, seated, seatYaw, 'Sit');
      return 1;
    }
    if (time < out) {
      const t = smooth((time - T.open) / T.leave);
      at.lerpVectors(seated, lip, t);
      pilot.pose(dt, at, turn(seatYaw, inYaw, t), t < 0.4 ? 'Sit' : lifted ? 'Hang' : 'Idle');
      return 1;
    }
    if (lifted && !lifting) {
      lifting = true;
      play('lift', { rate: 1.5, volume: 0.8 });
    }
    const k = 1 - smooth(clamp01((time - out) / liftTime));
    ride(k);
    pilot.pose(dt, at, inYaw, lifted ? 'Hang' : 'Walk');
    return k;
  }

  return {
    get active(): boolean { return !!vehicle; },
    get vehicle(): Vehicle | null { return vehicle; },
    get isBoarding(): boolean { return boarding; },
    /** 해치가 열려 있어야 하는지 */
    get hatchOpen(): boolean {
      if (!vehicle) return false;
      return !boarding || (time > walkTime * 0.4 && time < walkTime + T.ready + liftTime + T.enter);
    },
    board(v: Vehicle, w: World, camera: THREE.Camera): void {
      begin(v, w, true);
      film.begin(camera, v);
    },
    /** 조종사는 좌석에서 시작한다. pilot.object는 미리 월드에 붙어 있어야 한다 */
    alight(v: Vehicle, w: World, camera: THREE.Camera): void {
      begin(v, w, false);
      film.begin(camera, v);
    },
    /** 시작하자마자 눌린 입력으로는 건너뛰지 않는다 */
    get skippable(): boolean { return time > 0.4; },
    /** 끝나면 true. skip이면 바로 끝낸다 */
    update(dt: number, skip = false): boolean {
      if (!vehicle || !world) return false;
      time += dt;
      const total = boarding ? walkTime + T.ready + liftTime + T.enter + T.close + T.power : T.open + T.leave + liftTime;
      if (skip || time >= total) {
        complete();
        return true;
      }
      refresh();
      const seatYaw = Math.atan2(points.facing.x, points.facing.z);
      // 줄을 탈 때는 기체를 마주 본다
      const inYaw = Math.atan2(points.seat.x - points.board.x, points.seat.z - points.board.z);
      const lifted = liftTime > 0.5;
      const k = (boarding ? updateBoarding : updateAlighting)(dt, inYaw, seatYaw, lifted);

      if (lifted) {
        // 걷는 동안에는 줄이 먼저 내려온다
        ride(boarding && time < walkTime ? 1 - smooth(clamp01((time / walkTime - 0.3) / 0.6)) : k);
        at.x += Math.sin(inYaw) * CABLE_AHEAD;
        at.z += Math.cos(inYaw) * CABLE_AHEAD;
        cable.place(anchor, at, inYaw);
        // 해치가 닫히기 시작하면 팔을 거둔다
        cable.object.visible = !boarding || time < walkTime + T.ready + liftTime + T.enter * 0.8;
      }
      return false;
    },
    /** 이번 장면에 맞게 카메라를 놓는다 */
    shoot(dt: number, camera: THREE.PerspectiveCamera): void {
      if (vehicle && world) film.shoot(dt, camera, shot, vehicle, pilot, points, world);
    },
    /** 탄 채로 보이게 둘 기체면 좌석에 붙이고, 아니면 숨긴다 */
    settle(v: Vehicle): void {
      const seat = seatNode(v);
      if (v.spec.kind === 'ship' && seat) {
        seat.add(pilot.object);
        pilot.pose(0.3, at.set(0, -SIT_HIP, 0), 0, 'Sit');
        pilot.object.visible = true;
      } else {
        pilot.object.removeFromParent();
        pilot.object.visible = true;
      }
    },
  };
}
