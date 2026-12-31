import type { VehicleSpec } from '../core/types';

/** 탈 수 있는 기체 목록. 새 기체는 GLB를 public/models/에 넣고 여기에 한 항목을 더한다 */
export const VEHICLES: readonly VehicleSpec[] = [
  {
    id: 'astra',
    name: '아스트라 VX-01',
    description: '지상과 우주를 모두 다니는 탐사용 메카',
    kind: 'mech',
    file: 'mech.glb',
    height: 8,
    radius: 2.5,
    ground: { walk: 8, run: 20, walkClip: 6.2, runClip: 13.5, jumpHeight: 9 },
    air: { cruise: 45, boost: 140 },
    space: { cruise: 120, boost: 450 },
  },
  {
    id: 'durumi',
    name: '두루미 HT-28',
    description: '메카 한 대를 싣고 행성 사이를 오가는 수송·탐사선',
    kind: 'ship',
    file: 'ship.glb',
    height: 9.7,
    radius: 8,
    air: { cruise: 75, boost: 220 },
    space: { cruise: 260, boost: 900 },
  },
];
