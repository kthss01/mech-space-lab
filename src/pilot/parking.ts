import * as THREE from 'three';
import type { ParkingSpot, SpawnPoint, VehicleSpec, World } from '../core/types';
import { VEHICLES } from '../vehicles/registry';

/** 착륙장 중앙을 비워 두고 둘러선 기본 자리: [x, z] */
const SLOTS: [number, number][] = [[0, 15], [-17, 9], [17, 9], [-19, -9], [19, -9], [0, -21]];

/** 걸어서 시작할 때의 자리. 주차 자리들을 바라본다 */
export function footSpawn(world: World): SpawnPoint {
  const { x, z } = world.spawn.position;
  return { position: new THREE.Vector3(x, world.groundHeight(x, z - 10) ?? world.spawn.position.y, z - 10), yaw: 0 };
}

/** 월드가 정한 주차 자리. 없으면 행성 지표에서는 착륙장 둘레에 모든 기체를 세운다 */
export function parkingSpots(world: World, vehicles: readonly VehicleSpec[] = VEHICLES): readonly ParkingSpot[] {
  if (world.kind !== 'surface') return [];
  if (world.parking) return world.parking;
  const { x, z } = world.spawn.position;
  return vehicles.slice(0, SLOTS.length).map((spec, i) => {
    const [dx, dz] = SLOTS[i];
    const y = world.groundHeight(x + dx, z + dz) ?? 0;
    // 모두 착륙장 중앙을 바라본다
    return { vehicle: spec.id, at: { position: new THREE.Vector3(x + dx, y, z + dz), yaw: Math.atan2(-dx, -dz) } };
  });
}
