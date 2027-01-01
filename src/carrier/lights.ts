import * as THREE from 'three';
import type { Disposer } from '../world/common';
import { createSunLight } from '../world/common';
import { DECK } from './layout';

/** 점광원 하나의 상태: 색, 밝기, 위치, 닿는 거리 */
type Lamp = [color: number, intensity: number, x: number, y: number, z: number, distance: number];
export type Stage = 'hangar' | 'deck' | 'outside';

const X = DECK.x;
const WHITE = 0xe4eeff;
const RED = 0xff2412;
/** 마지막 하나는 추진 불꽃용이라 장면마다 자리만 비워 둔다 */
const PRESETS: Record<Stage, { sun: number; sky: number; lamps: Lamp[] }> = {
  hangar: {
    sun: 0.55, sky: 0.5,
    lamps: [
      [WHITE, 190, 0, 11.5, 8, 42],
      [WHITE, 170, 0, 11.5, -14, 42],
      [WHITE, 150, 0, 12, 44, 40],
      [RED, 130, -9, 7, 27, 40],
      [RED, 130, 9, 7, -32, 40],
      [0xffb878, 110, 0, 8, -56, 36],
    ],
  },
  deck: {
    sun: 0.5, sky: 0.45,
    lamps: [
      [WHITE, 380, X + 5, 13, 7, 44],
      [RED, 90, X - 12, 7, -24, 30],
      [RED, 60, X + 12, 7, -6, 26],
      [0xbcd2ff, 190, X + 5, 15, -15, 34],
      [WHITE, 120, X, 11, 56, 40],
      [0x9cc4ff, 140, X, 9, 78, 40],
    ],
  },
  outside: {
    sun: 2.6, sky: 0.22,
    lamps: [
      [WHITE, 260, X, 10, 84, 40],
      [RED, 300, X - 22, 4, 106, 60],
      [0x86b4ff, 700, X + 34, 2, 120, 110],
      [0x86b4ff, 400, X - 30, -12, 118, 90],
      [WHITE, 120, X, 11, 70, 40],
      [0xffa050, 200, X, 26, 112, 60],
    ],
  },
};

/**
 * 조명은 월드를 만들 때 전부 넣고 값만 바꾼다. 개수가 바뀌면 모든 셰이더를 다시 컴파일한다.
 * 점광원 7개(장면 6 + 추진 불꽃 1), 그림자 광원 1, 반구광 1.
 */
export function createLights(disposer: Disposer, scene: THREE.Scene) {
  const key = createSunLight(0xe6eeff, 1, new THREE.Vector3(0.22, 1, 0.34).normalize());
  const sky = new THREE.HemisphereLight(0x9fb2c8, 0x2a1512, 1);
  scene.add(key.light, key.light.target, sky);
  const points = Array.from({ length: 6 }, () => new THREE.PointLight(WHITE, 1, 40, 1.7));
  const jet = new THREE.PointLight(0x74b4ff, 0, 60, 1.6);
  scene.add(...points, jet);
  for (const l of [key.light, ...points, jet]) disposer.add(l);

  return {
    jet,
    follow: key.follow,
    /** 붉은 조명의 맥동 등 밝기 배율을 함께 준다 */
    set(stage: Stage, red = 1, white = 1): void {
      const p = PRESETS[stage];
      key.light.intensity = p.sun;
      sky.intensity = p.sky;
      p.lamps.forEach(([color, intensity, x, y, z, distance], i) => {
        const l = points[i];
        l.color.setHex(color);
        l.intensity = intensity * (color === RED ? red : color === WHITE ? white : 1);
        l.position.set(x, y, z);
        l.distance = distance;
      });
    },
  };
}
