import * as THREE from 'three';
import type { ParkingSpot, SpawnPoint, VehicleSpec, World } from '../core/types';
import { VEHICLES } from '../vehicles/registry';

/** 행성 착륙장에 세워 둘 기체와 자리 [x, z]. 전체 기체는 우주 기지에서 고른다 */
const SLOTS: Record<string, [number, number]> = { astra: [0, 15], capella: [-17, 9], durumi: [34, -26] };

/** 걸어서 시작할 때의 자리. 주차 자리들을 바라본다 */
export function footSpawn(world: World): SpawnPoint {
  if (world.footSpawn) return world.footSpawn;
  const { x, z } = world.spawn.position;
  return { position: new THREE.Vector3(x, world.groundHeight(x, z - 10) ?? world.spawn.position.y, z - 10), yaw: 0 };
}

/** 월드가 정한 주차 자리. 없으면 행성 착륙장 둘레의 기본 자리를 쓴다 */
export function parkingSpots(world: World, vehicles: readonly VehicleSpec[] = VEHICLES): readonly ParkingSpot[] {
  if (world.kind !== 'surface') return [];
  if (world.parking) return world.parking;
  const { x, z } = world.spawn.position;
  return vehicles.filter((spec) => spec.id in SLOTS).map((spec) => {
    const [dx, dz] = SLOTS[spec.id];
    const y = world.groundHeight(x + dx, z + dz) ?? 0;
    // 모두 착륙장 중앙을 바라본다
    return { vehicle: spec.id, at: { position: new THREE.Vector3(x + dx, y, z + dz), yaw: Math.atan2(-dx, -dz) } };
  });
}
