import * as THREE from 'three';
import type { Vehicle, World } from '../core/types';
import { createCable } from './cable';
import { SIT_HIP, type Pilot } from './controller';
import { createPoints, readPoints, seatNode } from './sockets';

const WALK_SPEED = 2.2;
/** 좌석이 이보다 낮으면 줄 없이 바로 올라탄다(m) */
const LIFT_MIN = 1.2;

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => THREE.MathUtils.clamp(t, 0, 1);
/** 오르내리는 조종사와 기체가 함께 보이는 카메라 거리 */
const rideDistance = (v: Vehicle) => Math.max(7, v.spec.height * 1.15);
/** Hang 자세에서 줄은 몸 앞 이만큼 떨어져 있다(m) */
const CABLE_AHEAD = 0.28;
const turn = (from: number, to: number, t: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * t;

/** 조종사가 기체에 타고 내리는 연출. 한 번에 하나만 진행한다 */
export function createBoarding(pilot: Pilot) {
  const points = createPoints();
  const cable = createCable();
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
  let footDistance = 5;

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
    refresh();
    start.copy(pilot.position);
    startYaw = pilot.yaw;
    const rise = points.seat.y - points.board.y;
    liftTime = rise > LIFT_MIN ? THREE.MathUtils.clamp(rise * 0.32, 0.9, 2.6) : 0.5;
    walkTime = isBoarding ? Math.min(Math.hypot(points.board.x - start.x, points.board.z - start.z) / WALK_SPEED, 2.2) : 0;
    cable.object.visible = rise > LIFT_MIN;
    w.scene.add(cable.object);
  }

  function finish(): void {
    cable.object.visible = false;
    cable.object.removeFromParent();
    pilot.viewDistance = footDistance;
    pilot.viewYaw = null;
    vehicle = null;
  }

  return {
    get active(): boolean { return !!vehicle; },
    get vehicle(): Vehicle | null { return vehicle; },
    get isBoarding(): boolean { return boarding; },
    /** 해치가 열려 있어야 하는지 */
    get hatchOpen(): boolean {
      if (!vehicle) return false;
      return boarding ? time > walkTime * 0.4 && time < walkTime + liftTime + 1.3 : true;
    },
    board(v: Vehicle, w: World): void {
      footDistance = pilot.viewDistance;
      begin(v, w, true);
    },
    /** 조종사는 좌석에서 시작한다. pilot.object는 미리 월드에 붙어 있어야 한다 */
    alight(v: Vehicle, w: World): void {
      footDistance = pilot.viewDistance;
      begin(v, w, false);
    },
    /** 끝나면 true */
    update(dt: number): boolean {
      if (!vehicle || !world) return false;
      time += dt;
      refresh();
      const seatYaw = Math.atan2(points.facing.x, points.facing.z);
      // 줄을 탈 때는 기체를 마주 본다
      const inYaw = Math.atan2(points.seat.x - points.board.x, points.seat.z - points.board.z);
      const lifted = cable.object.visible;
      const enter = 0.9;
      const close = 0.7;
      let k: number; // 줄 진행도

      if (boarding) {
        const ready = walkTime + 0.45; // 해치가 열리기를 기다린다
        if (time < walkTime) {
          const t = time / walkTime;
          at.lerpVectors(start, points.board, t);
          at.y = world.groundHeight(at.x, at.z) ?? THREE.MathUtils.lerp(start.y, points.board.y, t);
          const heading = Math.atan2(points.board.x - start.x, points.board.z - start.z);
          pilot.pose(dt, at, turn(turn(startYaw, heading, clamp01(t * 5)), inYaw, smooth(clamp01((t - 0.75) * 4))), 'Walk', WALK_SPEED / 1.55);
          k = 0;
        } else if (time < ready + liftTime) {
          k = smooth(clamp01((time - ready) / liftTime));
          ride(k);
          pilot.pose(dt, at, turn(pilot.yaw, inYaw, clamp01(dt * 10)), lifted ? 'Hang' : k > 0 ? 'Walk' : 'Idle');
        } else {
          k = 1;
          const t = smooth(clamp01((time - ready - liftTime) / enter));
          at.lerpVectors(lip, seated, t);
          pilot.pose(dt, at, turn(inYaw, seatYaw, t), 'Sit');
        }
        const total = ready + liftTime + enter + close;
        pilot.viewDistance = THREE.MathUtils.lerp(footDistance, rideDistance(vehicle), clamp01((time - ready) / liftTime));
        if (time >= total) {
          finish();
          return true;
        }
      } else {
        const open = 0.8;
        // 기체에 가리지 않게 카메라를 조종사 뒤로 돌린다
        pilot.viewYaw = inYaw;
        const out = open + enter;
        if (time < open) {
          k = 1;
          pilot.pose(dt, seated, seatYaw, 'Sit');
        } else if (time < out) {
          k = 1;
          const t = smooth((time - open) / enter);
          at.lerpVectors(seated, lip, t);
          pilot.pose(dt, at, turn(seatYaw, inYaw, t), t < 0.4 ? 'Sit' : lifted ? 'Hang' : 'Idle');
        } else {
          k = 1 - smooth(clamp01((time - out) / liftTime));
          ride(k);
          pilot.pose(dt, at, inYaw, lifted ? 'Hang' : 'Walk');
        }
        pilot.viewDistance = THREE.MathUtils.lerp(rideDistance(vehicle), footDistance, clamp01((time - out) / liftTime));
        if (time >= out + liftTime) {
          pilot.pose(0, points.board, inYaw, 'Idle');
          finish();
          return true;
        }
      }

      if (lifted) {
        // 걷는 동안에는 줄이 먼저 내려온다
        ride(boarding && time < walkTime ? 1 - smooth(clamp01((time / walkTime - 0.3) / 0.6)) : k);
        at.x += Math.sin(inYaw) * CABLE_AHEAD;
        at.z += Math.cos(inYaw) * CABLE_AHEAD;
        cable.place(anchor, at, inYaw);
      }
      return false;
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
      }
    },
  };
}
