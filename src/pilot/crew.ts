import * as THREE from 'three';
import { play } from '../audio';
import type { HudData, HudMarker, InputState, MechController, SpawnPoint, Vehicle, World } from '../core/types';
import { createVehicle } from '../vehicles';
import { VEHICLES } from '../vehicles/registry';
import { createBoarding } from './boarding';
import type { Pilot } from './controller';
import { parkingSpots } from './parking';
import { createPoints, readPoints } from './sockets';

/** 탑승 지점이나 기체 외곽에서 이 거리 안이면 탈 수 있다(m) */
const REACH = 3;
const HATCH_SPEED = 1.6;
const NOTICE_TIME = 2.6;
/** 내린 뒤 발광부가 꺼지는 데 걸리는 시간(초) */
const POWER_DOWN = 1.2;

const IDLE: InputState = {
  move: { x: 0, y: 0 }, look: { x: 0, y: 0 }, zoom: 0, vertical: 0, roll: 0, boost: false, brake: false, fire: false, aim: false,
  pressed: { jump: false, interact: false, toggleFlight: false, help: false, board: false, switchWeapon: false, saber: false },
};

interface Parked {
  vehicle: Vehicle;
  /** 남은 정착 시간. 0이 되면 갱신을 멈춰 전원이 꺼진 기체처럼 서 있는다 */
  settle: number;
  /** 발광부 밝기. 내리면 서서히 0이 된다 */
  power: number;
}

/** 조종사와 기체들을 관리한다: 누구를 조종하는지, 어디에 무엇이 서 있는지, 타고 내리는 흐름 */
export function createCrew(pilot: Pilot, first: Vehicle) {
  const boarding = createBoarding(pilot);
  const fleet = new Map<string, Promise<Vehicle | null>>([[first.spec.id, Promise.resolve(first)]]);
  const hatches = new Map<Vehicle, number>();
  const parked: Parked[] = [];
  const points = createPoints();
  const forward = new THREE.Vector3();

  let world: World | null = null;
  /** 타고 있는 기체. null이면 걸어 다닌다 */
  let riding: Vehicle | null = first;
  let nearest: { vehicle: Vehicle; distance: number; reach: boolean } | null = null;
  let notice: string | null = null;
  let noticeTime = 0;
  let wasMoving = false;

  function load(id: string): Promise<Vehicle | null> {
    let job = fleet.get(id);
    if (!job) {
      const spec = VEHICLES.find((v) => v.id === id);
      job = spec
        ? createVehicle(spec).catch((e: unknown) => {
            console.warn(`기체를 준비하지 못했다(${id}):`, e instanceof Error ? e.message : e);
            return null;
          })
        : Promise.resolve(null);
      fleet.set(id, job);
    }
    return job;
  }

  function park(vehicle: Vehicle, at: SpawnPoint | null): void {
    if (at) {
      vehicle.enterWorld(world!, at);
      vehicle.setPower?.(0);
    }
    parked.push({ vehicle, settle: 1.5, power: at ? 0 : 1 });
  }

  function say(text: string): void {
    notice = text;
    noticeTime = NOTICE_TIME;
  }

  const stopped = (v: Vehicle) => {
    const s = v.state;
    const down = s.mode === 'ground' ? s.grounded : s.mode === 'air' && s.altitude !== null && s.altitude < 0.3;
    return down && s.speed < 1;
  };

  let hatchTarget: Vehicle | null = null;
  /** 해치를 목표까지 일정한 속도로 여닫는다 */
  function moveHatches(dt: number): void {
    const target = boarding.active && boarding.hatchOpen ? boarding.vehicle : null;
    if (target && !hatches.has(target)) hatches.set(target, 0);
    if (target !== hatchTarget) {
      if (target) play('hatchOpen');
      else play('hatchClose');
      hatchTarget = target;
    }
    for (const [v, open] of hatches) {
      const next = THREE.MathUtils.clamp(open + (v === target ? 1 : -1) * HATCH_SPEED * dt, 0, 1);
      v.setHatch(THREE.MathUtils.smoothstep(next, 0, 1));
      if (next === 0 && v !== target) {
        hatches.delete(v);
      } else {
        hatches.set(v, next);
        // 멈춰 있던 기체도 해치가 움직이는 동안은 갱신한다
        const p = parked.find((x) => x.vehicle === v);
        if (p) p.settle = Math.max(p.settle, 0.3);
      }
    }
  }

  /** 서 있는 기체를 통과하지 못하게 옆으로 밀어낸다 */
  function pushOut(actor: MechController, own: number): void {
    for (const { vehicle } of parked) {
      const min = vehicle.spec.radius * (actor === pilot ? 0.5 : 0.9) + own;
      const dx = actor.position.x - vehicle.position.x;
      const dz = actor.position.z - vehicle.position.z;
      const d = Math.hypot(dx, dz);
      const dy = actor.position.y - vehicle.position.y;
      if (d >= min || d === 0 || dy > vehicle.spec.height || dy < -(actor.height ?? 8)) continue;
      actor.position.x += (dx / d) * (min - d);
      actor.position.z += (dz / d) * (min - d);
    }
  }

  function findNearest(): void {
    nearest = null;
    for (const { vehicle } of parked) {
      const distance = Math.max(0, Math.hypot(vehicle.position.x - pilot.position.x, vehicle.position.z - pilot.position.z) - vehicle.spec.radius);
      if (nearest && distance >= nearest.distance) continue;
      let reach = false;
      if (distance < 30 && Math.abs(vehicle.position.y - pilot.position.y) < 5) {
        readPoints(vehicle, world!, points);
        reach = distance < REACH || Math.hypot(points.board.x - pilot.position.x, points.board.z - pilot.position.z) < REACH;
      }
      nearest = { vehicle, distance, reach };
    }
  }

  function toggle(camera: THREE.Camera): void {
    if (!riding) {
      if (nearest?.reach && pilot.state.grounded) boarding.board(nearest.vehicle, world!, camera);
      return;
    }
    if (world!.kind === 'space') say('우주에서는 내릴 수 없습니다. 행성이나 기지에 착륙하세요');
    else if (!stopped(riding)) say('지상에 완전히 멈춘 뒤 내릴 수 있습니다');
    else {
      const vehicle = riding;
      readPoints(vehicle, world!, points);
      pilot.object.removeFromParent();
      pilot.enterWorld(world!, { position: points.seat, yaw: Math.atan2(points.facing.x, points.facing.z) });
      riding = null;
      park(vehicle, null);
      boarding.alight(vehicle, world!, camera);
    }
  }

  return {
    pilot,
    /** 카메라와 월드가 따라갈 대상 */
    get actor(): MechController { return riding ?? pilot; },
    /** 타고 있는 기체 */
    get vehicle(): Vehicle | null { return riding; },
    get parked(): readonly Vehicle[] { return parked.map((p) => p.vehicle); },
    /** 타고 내리는 중 */
    get busy(): boolean { return boarding.active; },

    /** 새 월드로 들어가기 직전에 조종 대상을 조종사로 바꾼다 */
    goOnFoot(): void {
      riding?.setPower?.(1);
      riding = null;
      pilot.object.removeFromParent();
    },

    /** 월드가 바뀌면 다른 기체들을 새 주차 자리에 세운다 */
    enter(next: World): void {
      world = next;
      parked.length = 0;
      nearest = null;
      noticeTime = 0;
      for (const spot of parkingSpots(next)) {
        void load(spot.vehicle).then((v) => {
          // 불러오는 사이에 월드가 바뀌었거나 이미 타고 온 기체면 세우지 않는다
          if (v && world === next && v !== riding && !parked.some((p) => p.vehicle === v)) park(v, spot.at);
        });
      }
    },

    update(dt: number, input: InputState, camera: THREE.Camera): void {
      if (!world) return;
      noticeTime = Math.max(0, noticeTime - dt);
      if (noticeTime === 0) notice = null;

      // 연출 중에는 이동 키를 새로 누르거나 G를 누르면 건너뛴다
      const moving = input.move.x !== 0 || input.move.y !== 0;
      const skip = boarding.active && boarding.skippable && (input.pressed.board || (moving && !wasMoving));
      wasMoving = moving;
      if (!boarding.active && input.pressed.board) toggle(camera);
      moveHatches(dt);
      for (const p of parked) {
        if (p.power > 0 && !(boarding.active && boarding.isBoarding && boarding.vehicle === p.vehicle)) {
          p.power = Math.max(0, p.power - dt / POWER_DOWN);
          p.vehicle.setPower?.(p.power);
        }
        if (p.settle <= 0) continue;
        p.settle -= dt;
        p.vehicle.update(dt, IDLE, camera);
      }

      if (boarding.active) {
        const { vehicle, isBoarding } = boarding;
        for (const p of parked) if (p.vehicle === vehicle) p.settle = 1.5;
        if (boarding.update(dt, skip) && isBoarding) {
          riding = vehicle!;
          parked.splice(parked.findIndex((p) => p.vehicle === riding), 1);
          boarding.settle(riding);
        }
      } else if (riding) {
        riding.update(dt, input, camera);
        if (world.kind === 'surface') pushOut(riding, riding.spec.radius * 0.9);
      } else {
        pilot.update(dt, input, camera);
        pushOut(pilot, 0.4);
        findNearest();
      }
    },

    /** 연출 중의 카메라 */
    shoot(dt: number, camera: THREE.PerspectiveCamera): void {
      boarding.shoot(dt, camera);
    },

    /** 조종 대상이 바라보는 방향. 연출이 끝나면 카메라를 이 뒤에 놓는다 */
    get heading(): number {
      if (!riding) return pilot.yaw;
      forward.set(0, 0, 1).applyQuaternion(riding.object.quaternion);
      return Math.atan2(forward.x, forward.z);
    },

    /** HUD에 보여 줄 조종 대상과 탑승 안내 */
    hud(): Required<Pick<HudData, 'actor' | 'board' | 'nearVehicle'>> {
      let board = notice;
      if (boarding.active) board = boarding.skippable ? 'G — 건너뛰기' : null;
      else if (!board) {
        if (riding) board = world?.kind === 'surface' && stopped(riding) ? 'G — 하차' : null;
        else if (nearest?.reach) board = `G — ${nearest.vehicle.spec.name} 탑승`;
      }
      return {
        actor: riding ? { kind: riding.spec.kind, name: riding.spec.name } : { kind: 'pilot', name: '조종사' },
        board,
        nearVehicle: riding || !nearest ? null : { name: nearest.vehicle.spec.name, distance: nearest.distance },
      };
    },

    /** 걸어 다닐 때 화면에 표시할 기체 위치 */
    markers(): { id: string; name: string; color: number; position: THREE.Vector3; radius: number; kind: HudMarker['kind'] }[] {
      if (riding || boarding.active) return [];
      return parked.map(({ vehicle: v }) => ({
        id: `vehicle-${v.spec.id}`, name: v.spec.name, color: 0xd9a648, radius: v.spec.radius, kind: 'vehicle',
        position: v.position.clone().setY(v.position.y + v.spec.height + 1),
      }));
    },
  };
}

export type Crew = ReturnType<typeof createCrew>;
