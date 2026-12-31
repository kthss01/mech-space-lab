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
    id: 'capella',
    name: '카펠라 SR-02',
    description: '가장 빠르게 달리는 경량 정찰형 메카',
    kind: 'mech',
    file: 'capella.glb',
    height: 7,
    radius: 1.8,
    ground: { walk: 9, run: 28, walkClip: 6.6, runClip: 20.4, jumpHeight: 13 },
    air: { cruise: 55, boost: 165 },
    space: { cruise: 125, boost: 440 },
  },
  {
    id: 'dolmen',
    name: '돌멘 HB-03',
    description: '느리지만 단단한 중장갑 포격형 메카',
    kind: 'mech',
    file: 'dolmen.glb',
    height: 7.5,
    radius: 2.9,
    ground: { walk: 5, run: 11, walkClip: 3.3, runClip: 6.8, jumpHeight: 5 },
    air: { cruise: 30, boost: 90 },
    space: { cruise: 85, boost: 300 },
  },
];
