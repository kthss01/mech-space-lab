import type { Vehicle, VehicleSpec } from '../core/types';
import { createMech } from '../mech';

interface ShipModule {
  createShip(spec: VehicleSpec): Promise<Vehicle>;
}

/**
 * 비행선 연결 자리: src/ship/index.ts가 createShip(spec): Promise<Vehicle>를 내보내면 자동으로 쓰인다.
 * 파일이 아직 없어도 빌드가 되도록 glob으로 찾는다.
 */
const shipModules = import.meta.glob<ShipModule>('../ship/index.ts');

/** 규격에 맞는 기체를 만든다. 새로운 kind는 여기서 갈라진다 */
export async function createVehicle(spec: VehicleSpec, onProgress?: (p: number) => void): Promise<Vehicle> {
  if (spec.kind === 'mech') return createMech(spec, onProgress);
  const load = shipModules['../ship/index.ts'];
  if (!load) throw new Error(`${spec.name}: src/ship/index.ts가 아직 없습니다`);
  return (await load()).createShip(spec);
}
