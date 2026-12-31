import * as THREE from 'three';
import { rng } from '../world/noise';
import type { Context } from './context';
import { signTexture, strut, tiledBox } from './kit';
import { HANGAR, MECH_BAYS, SHIP_PAD } from './layout';

const { width: W, depth: D } = HANGAR;
const HALF = Math.PI / 2;

/** 정비대: 메카 뒤쪽(벽 쪽)의 작업 탑과 발판, 로봇 팔 */
function buildBays(ctx: Context): void {
  const { mat, body, beams, posts, lamps, barrels, collision } = ctx;
  for (const bay of MECH_BAYS) {
    const { x, z } = bay.position;
    const side = Math.sign(x);
    const back = x + side * 8.5;
    for (const dz of [-7, 7]) {
      body.add(mat.yellow, tiledBox(1.2, 13, 1.2), back, 6.5, z + dz);
      body.add(mat.dark, tiledBox(2.6, 0.5, 2.6), back, 0.25, z + dz);
      lamps.push({ p: [back - side * 0.65, 9.6, z + dz], s: [0.2, 2.2, 0.5] });
      beams.push(strut([back, 0, z + dz], [back + side * 3, 0.2, z + dz], 0.4));
      collision.add(back, z + dz, 1.6, 13, 1.6);
    }
    body.add(mat.yellow, tiledBox(1, 1, 15), back, 12.6, z);
    // 발판 두 단
    for (const y of [4, 8]) {
      body.add(mat.dark, tiledBox(3, 0.3, 13), back + side * 1.2, y, z);
      body.add(mat.hazard, tiledBox(0.2, 0.36, 13, 1.5), back - side * 0.35, y, z);
      body.add(mat.yellow, new THREE.BoxGeometry(0.08, 0.08, 13), back + side * 2.6, y + 1.25, z);
      for (let dz = -6; dz <= 6; dz += 2) posts.push({ p: [back + side * 2.6, y + 0.15, z + dz] });
      collision.add(back + side * 1.2, z, 3, 0.5, 13, y - 0.2);
    }
    // 로봇 팔
    body.add(mat.dark, new THREE.CylinderGeometry(0.9, 0.9, 1.2, 14), back, 12, z - 3);
    beams.push(strut([back, 12, z - 3], [back - side * 3.4, 10.4, z - 2], 0.7));
    beams.push(strut([back - side * 3.4, 10.4, z - 2], [back - side * 3, 7.6, z - 1.2], 0.45));
    body.add(mat.accent, new THREE.SphereGeometry(0.65, 14, 10), back - side * 3.4, 10.4, z - 2);
    body.add(mat.steel, new THREE.ConeGeometry(0.35, 1.1, 10), back - side * 3, 7.1, z - 1.2, Math.PI);
    body.add(mat.cool, new THREE.SphereGeometry(0.14, 8, 6), back - side * 3, 6.55, z - 1.2);
    // 공구함과 드럼통
    body.add(mat.red, tiledBox(1.4, 1.2, 3), back - side * 0.5, 0.75, z + 10.5);
    body.add(mat.steel, tiledBox(1.6, 0.14, 3.2), back - side * 0.5, 1.42, z + 10.5);
    body.add(mat.screen, new THREE.PlaneGeometry(1.2, 0.7), back - side * 1.25, 2, z + 10.5, 0, -side * HALF);
    collision.add(back - side * 0.5, z + 10.5, 1.6, 1.5, 3.2);
    for (const [dx, dz] of [[1.4, -10], [2.6, -10.4], [2, -9]]) barrels.push({ p: [back + side * dx, 0, z + dz], color: 0x3f6f8c });
    collision.add(back + side * 2, z - 9.8, 2.6, 1.3, 2.6);
  }
}

/** 함선 패드 주변: 유도등, 연료 탱크, 이동식 계단 */
function buildShipPad(ctx: Context): void {
  const { mat, body, beams, posts, lamps, collision } = ctx;
  const { x, z } = SHIP_PAD.position;
  for (let dz = -22; dz <= 22; dz += 5.5) {
    for (const dx of [-17.8, 17.8]) lamps.push({ p: [x + dx, 0.15, z + dz], s: [0.4, 0.3, 0.9] });
  }
  for (const side of [-1, 1]) {
    const tx = x + side * 25;
    const tz = z - 14;
    body.add(mat.hull, new THREE.CylinderGeometry(2.4, 2.4, 8, 20), tx, 3.2, tz, HALF);
    for (const e of [-1, 1]) body.add(mat.dark, new THREE.SphereGeometry(2.4, 20, 10), tx, 3.2, tz + e * 4);
    for (const e of [-2.5, 2.5]) body.add(mat.accent, new THREE.TorusGeometry(2.45, 0.18, 6, 28), tx, 3.2, tz + e);
    body.add(mat.dark, tiledBox(4, 1, 9), tx, 0.5, tz);
    body.add(mat.yellow, tiledBox(1.6, 1.8, 1.2), tx - side * 3.2, 0.9, tz + 3);
    body.add(mat.screen, new THREE.PlaneGeometry(1.2, 0.6), tx - side * 4.02, 1.3, tz + 3, 0, -side * HALF);
    const hose = new THREE.CatmullRomCurve3([
      new THREE.Vector3(tx - side * 3.2, 0.9, tz + 3), new THREE.Vector3(tx - side * 4, 0.2, tz + 8),
      new THREE.Vector3(x + side * 16, 0.2, tz + 9), new THREE.Vector3(x + side * 13, 0.2, tz + 5),
    ]);
    body.add(mat.rubber, new THREE.TubeGeometry(hose, 32, 0.18, 8), 0, 0, 0);
    collision.add(tx, tz, 5, 5.6, 13);
    collision.add(tx - side * 3.2, tz + 3, 1.6, 1.8, 1.2);
  }
  // 이동식 탑승 계단
  const sx = x - 22;
  const sz = z + 14;
  for (let i = 0; i < 12; i++) body.add(mat.steel, tiledBox(0.55, 0.12, 2.2), sx + i * 0.55, 0.5 + i * 0.38, sz);
  body.add(mat.yellow, tiledBox(2, 0.2, 2.4), sx + 7.4, 4.9, sz);
  for (const e of [-1.2, 1.2]) {
    beams.push(strut([sx, 0.4, sz + e], [sx + 6.6, 5, sz + e], 0.25));
    beams.push(strut([sx + 6.6, 0.3, sz + e], [sx + 6.6, 5, sz + e], 0.25));
    beams.push(strut([sx, 1.5, sz + e], [sx + 6.6, 6.1, sz + e], 0.09));
    posts.push({ p: [sx + 7.4, 5, sz + e] }, { p: [sx + 8.3, 5, sz + e] });
    body.add(mat.rubber, new THREE.CylinderGeometry(0.4, 0.4, 0.3, 14), sx + 6.2, 0.4, sz + e, HALF);
    body.add(mat.rubber, new THREE.CylinderGeometry(0.4, 0.4, 0.3, 14), sx + 0.6, 0.4, sz + e, HALF);
  }
  collision.add(sx + 4, sz, 9, 5, 2.6);
}

/** 뒷벽 위의 관제실: 큰 창 너머로 콘솔과 대형 화면이 보인다 */
function buildControlRoom(ctx: Context): void {
  const { disposer, mat, body, beams, lamps, collision, root } = ctx;
  const wall = -D / 2;
  const front = wall + 11;
  const y0 = 16;
  body.add(mat.hull, tiledBox(46, 1.4, 12), 0, y0, wall + 6);
  body.add(mat.hull, tiledBox(46, 1.6, 12.6), 0, y0 + 10, wall + 6);
  body.add(mat.hazard, tiledBox(46, 0.5, 0.2, 2), 0, y0 - 0.2, front + 1.1);
  for (const side of [-1, 1]) {
    body.add(mat.wall, tiledBox(1.4, 9, 11), side * 22.3, y0 + 5, wall + 5.5);
    beams.push(strut([side * 20, y0 - 8, wall], [side * 20, y0 - 0.5, front - 1], 1));
  }
  // 창틀과 유리
  for (let x = -22; x <= 22; x += 7.33) body.add(mat.dark, new THREE.BoxGeometry(0.4, 8.6, 0.4), x, y0 + 5, front + 0.4, -0.12);
  body.add(mat.dark, new THREE.BoxGeometry(44, 0.5, 0.6), 0, y0 + 1, front + 0.9);
  const glass = new THREE.Mesh(disposer.add(new THREE.PlaneGeometry(44, 8.4)), mat.glass);
  glass.position.set(0, y0 + 5, front + 0.4);
  glass.rotation.x = -0.12;
  root.add(glass);
  // 내부: 대형 화면, 콘솔, 의자, 승무원 실루엣
  body.add(mat.screen, new THREE.PlaneGeometry(26, 6), 0, y0 + 5.4, wall + 0.2);
  for (let x = -18; x <= 18; x += 6) {
    body.add(mat.dark, tiledBox(4.4, 1.2, 1.4), x, y0 + 1.3, front - 1.8);
    body.add(mat.screen, new THREE.PlaneGeometry(3.6, 1.1), x, y0 + 2.4, front - 1.9, -0.35, Math.PI);
    body.add(mat.accent, tiledBox(1, 1.6, 0.3), x, y0 + 1.9, front - 3.6);
    if (x % 12 === 0) {
      body.add(mat.rubber, new THREE.CapsuleGeometry(0.4, 0.9, 4, 10), x, y0 + 2.2, front - 3.1);
      body.add(mat.rubber, new THREE.SphereGeometry(0.34, 12, 8), x, y0 + 3.45, front - 3.1);
    }
    lamps.push({ p: [x, y0 + 9.05, wall + 6], s: [3, 0.12, 1] });
  }
  lamps.push({ p: [0, y0 - 0.75, front - 1], s: [34, 0.12, 0.6] });
  collision.add(0, wall + 6, 46, 11.6, 13, y0 - 0.8);

  // 대형 현판
  const sign = disposer.add(new THREE.MeshBasicMaterial({ map: signTexture(disposer, 'ARGO STATION', '아르고 기지 · 제1격납고 관제실') }));
  sign.color.setScalar(1.35);
  body.add(sign, new THREE.PlaneGeometry(40, 7.5), 0, 35, wall + 0.1);

  // 관제실 아래 출입문과 계단
  body.add(mat.dark, tiledBox(6.4, 4.2, 0.8), 0, 2.1, wall + 0.4);
  for (const side of [-1, 1]) body.add(mat.hull, tiledBox(2.5, 3.5, 0.4, 3), side * 1.3, 1.75, wall + 0.9);
  body.add(mat.cool, new THREE.BoxGeometry(6, 0.16, 0.1), 0, 4.0, wall + 0.85);
  for (let i = 0; i < 40; i++) body.add(mat.steel, tiledBox(0.42, 0.1, 2), 6 + i * 0.4, 0.3 + i * 0.39, wall + 1.6);
  beams.push(strut([6, 1.4, wall + 2.6], [22, 17, wall + 2.6], 0.1));
  beams.push(strut([6, 0.1, wall + 2.6], [22, 15.7, wall + 2.6], 0.3));
  body.add(mat.dark, tiledBox(4, 0.3, 3), 23.6, 15.9, wall + 1.8);
  collision.add(14, wall + 1.6, 16, 7, 2.4);
}

/** 사람 크기로 둘러볼 작업장(왼쪽)과 승무원 대기 구역(오른쪽) */
function buildCrewAreas(ctx: Context): void {
  const { mat, body, beams, posts, lamps, barrels, collision } = ctx;
  const wall = -D / 2;

  // 작업대와 공구 걸이
  for (const x of [-38, -30]) {
    body.add(mat.steel, tiledBox(5, 0.16, 1.6), x, 1, wall + 3);
    for (const dx of [-2.3, 2.3]) for (const dz of [-0.6, 0.6]) beams.push(strut([x + dx, 0, wall + 3 + dz], [x + dx, 0.95, wall + 3 + dz], 0.14));
    body.add(mat.dark, tiledBox(5, 1.8, 0.2), x, 2.4, wall + 0.2);
    for (let i = 0; i < 9; i++) body.add(i % 3 ? mat.steel : mat.accent, new THREE.BoxGeometry(0.14, 0.5 + (i % 4) * 0.18, 0.1), x - 2 + i * 0.5, 2.4, wall + 0.36);
    body.add(mat.screen, new THREE.PlaneGeometry(1.2, 0.7), x + 1.4, 1.55, wall + 2.6);
    body.add(mat.yellow, tiledBox(0.9, 0.35, 0.5), x - 1.2, 1.26, wall + 3);
    lamps.push({ p: [x, 3.6, wall + 0.5], s: [4, 0.12, 0.3] });
    collision.add(x, wall + 3, 5, 1.1, 1.6);
  }
  // 분해해 놓은 추진기
  body.add(mat.dark, tiledBox(4, 0.6, 3), -24, 0.3, wall + 11);
  body.add(mat.steel, new THREE.CylinderGeometry(0.8, 1.5, 2.6, 24, 1, true), -24, 1.9, wall + 11);
  body.add(mat.accent, new THREE.CylinderGeometry(0.9, 0.9, 1, 20), -24, 3.6, wall + 11);
  for (const y of [1.4, 2.2, 2.9]) body.add(mat.dark, new THREE.TorusGeometry(1.5 - (y - 0.6) * 0.27, 0.09, 6, 28), -24, y, wall + 11, HALF);
  collision.add(-24, wall + 11, 4, 4, 3);
  // 부품 선반
  for (const z of [wall + 9, wall + 13]) {
    for (const dz of [-1.6, 1.6]) beams.push(strut([-40.5, 0, z + dz], [-40.5, 3.6, z + dz], 0.14));
    for (let y = 0.5; y < 3.6; y += 1.1) {
      body.add(mat.dark, tiledBox(1.2, 0.1, 3.4), -40.5, y, z);
      for (let i = 0; i < 3; i++) body.add([mat.hull, mat.accent, mat.yellow][(i + Math.round(y)) % 3], tiledBox(0.9, 0.55, 0.8, 2), -40.5, y + 0.33, z - 1.1 + i * 1.1);
    }
    collision.add(-40.5, z, 1.3, 3.6, 3.5);
  }
  for (const [x, z] of [[-35, 9], [-33.8, 9.3], [-34.4, 10.4], [-28, 2]]) barrels.push({ p: [x, 0, wall + z], color: 0xb8352c });
  collision.add(-34.4, wall + 9.7, 2.6, 1.3, 2.6);
  collision.add(-28, wall + 2, 1, 1.3, 1);

  // 사물함
  for (let i = 0; i < 9; i++) {
    const x = 28 + i * 1.3;
    body.add(mat.hull, tiledBox(1.2, 2.3, 0.8, 3), x, 1.15, wall + 0.5);
    body.add(mat.dark, new THREE.BoxGeometry(0.5, 0.3, 0.06), x, 1.8, wall + 0.93);
    body.add(i % 4 ? mat.green : mat.warm, new THREE.BoxGeometry(0.08, 0.08, 0.04), x + 0.35, 1.2, wall + 0.93);
  }
  collision.add(33.2, wall + 0.6, 11.8, 2.3, 1.2);
  // 탁자와 벤치
  body.add(mat.steel, new THREE.CylinderGeometry(1.3, 1.3, 0.1, 24), 30, 1, wall + 9);
  body.add(mat.dark, new THREE.CylinderGeometry(0.16, 0.5, 1, 12), 30, 0.5, wall + 9);
  body.add(mat.accent, new THREE.CylinderGeometry(0.1, 0.1, 0.24, 10), 30.4, 1.17, wall + 9.3);
  body.add(mat.screen, new THREE.PlaneGeometry(0.8, 0.5), 29.7, 1.07, wall + 8.8, -HALF);
  for (const dz of [-2.2, 2.2]) {
    body.add(mat.accent, tiledBox(3.2, 0.14, 0.7), 30, 0.55, wall + 9 + dz);
    for (const dx of [-1.3, 1.3]) beams.push(strut([30 + dx, 0, wall + 9 + dz], [30 + dx, 0.5, wall + 9 + dz], 0.2));
  }
  collision.add(30, wall + 9, 3.2, 1.1, 5);
  // 현황판 콘솔
  body.add(mat.dark, tiledBox(1.2, 1.1, 5), 40, 0.55, wall + 8);
  body.add(mat.screen, new THREE.PlaneGeometry(4.6, 1), 39.7, 1.35, wall + 8, -HALF, -0.5, -HALF);
  body.add(mat.screen, new THREE.PlaneGeometry(5, 2.4), 40.3, 2.9, wall + 8, 0, -HALF);
  body.add(mat.dark, tiledBox(0.3, 2.7, 5.4), 40.55, 2.9, wall + 8);
  collision.add(40, wall + 8, 1.4, 4.2, 5.4);
  // 구역 난간
  for (const [x0, x1] of [[20, 26], [36, 42]]) {
    for (let x = x0; x <= x1; x += 2) posts.push({ p: [x, 0, wall + 15] });
    for (const y of [0.6, 1.08]) body.add(mat.yellow, new THREE.BoxGeometry(x1 - x0, 0.1, 0.1), (x0 + x1) / 2, y, wall + 15);
    collision.add((x0 + x1) / 2, wall + 15, x1 - x0, 1.1, 0.3);
  }
}

/** 컨테이너 적재장과 화물 운반차 */
function buildCargo(ctx: Context): void {
  const { mat, body, cargo, barrels, collision } = ctx;
  const random = rng(31);
  const colors = [0xc86a2a, 0x3f6f8c, 0x9aa0a8, 0x6c7a45, 0xb8352c];
  const stack = (x: number, z: number, levels: number, turned = false) => {
    for (let i = 0; i < levels; i++) {
      cargo.push({ p: [x, 1.3 + i * 2.6, z], r: [0, (turned ? HALF : 0) + (random() - 0.5) * 0.05, 0], color: colors[Math.floor(random() * colors.length)] });
    }
    collision.add(x, z, turned ? 2.6 : 6, levels * 2.6, turned ? 6 : 2.6);
  };
  for (const side of [-1, 1]) {
    const edge = side * (W / 2 - 10);
    stack(edge, 74, 3);
    stack(edge, 70.8, 2);
    stack(edge - side * 6.6, 74, 2);
    stack(edge - side * 13, 75, 1);
    stack(edge + side * 4, 58, 2, true);
    stack(edge + side * 0.8, 58, 1, true);
    stack(edge, 46, 1);
    stack(side * 50, -64, 2, true);
    stack(side * 53.2, -64, 3, true);
    stack(side * 48, -75, 1);
    for (let i = 0; i < 5; i++) barrels.push({ p: [edge - side * (8 + (i % 3) * 1.2), 0, 62 + Math.floor(i / 3) * 1.2], color: 0xd9a21b });
    collision.add(edge - side * 9.2, 62.6, 3.6, 1.3, 2.4);
  }
  // 화물 운반차
  const cart = (x: number, z: number) => {
    body.add(mat.yellow, tiledBox(3, 1, 5), x, 1, z);
    body.add(mat.dark, tiledBox(2.6, 1.3, 1.4), x, 2.1, z - 1.6);
    body.add(mat.glass, new THREE.BoxGeometry(2.4, 0.9, 0.1), x, 3.1, z - 2.2);
    body.add(mat.hull, tiledBox(2.4, 1.2, 2.6, 3), x, 2.1, z + 0.9);
    body.add(mat.warm, new THREE.BoxGeometry(0.4, 0.25, 0.4), x, 3, z - 1.6);
    for (const dx of [-1.6, 1.6]) for (const dz of [-1.7, 1.7]) {
      body.add(mat.rubber, new THREE.CylinderGeometry(0.65, 0.65, 0.5, 16), x + dx, 0.65, z + dz, 0, 0, HALF);
    }
    collision.add(x, z, 3.8, 3.2, 5);
  };
  cart(-24, 34);
  cart(27, 56);
}

/** 천장 갠트리 크레인. 트롤리는 매 프레임 좌우로 움직인다 */
function buildCrane(ctx: Context): (time: number) => void {
  const { disposer, root, mat, body, beams, lamps, collision } = ctx;
  const y = 36;
  const z = -4;
  const rail = W / 2 - 5;
  for (const side of [-1, 1]) {
    body.add(mat.dark, tiledBox(1.4, 1.6, D - 6), side * rail, y - 1, 0);
    for (let k = -D / 2 + 12; k < D / 2; k += 22) beams.push(strut([side * (W / 2), y - 4, k], [side * rail, y - 1.6, k], 0.7));
    body.add(mat.yellow, tiledBox(3, 3, 8), side * rail, y + 1, z);
  }
  for (const dz of [-2.4, 2.4]) {
    body.add(mat.yellow, tiledBox(rail * 2, 2.2, 1.2), 0, y + 1.4, z + dz);
    body.add(mat.hazard, tiledBox(rail * 2, 0.5, 0.2, 2), 0, y + 0.5, z + dz + Math.sign(dz) * 0.65);
  }
  for (let x = -rail; x <= rail; x += 9) lamps.push({ p: [x, y + 0.2, z], s: [1.4, 0.2, 1.4] });
  collision.add(0, z, rail * 2, 3.5, 7, y - 1);

  const trolley = new THREE.Group();
  trolley.position.set(0, y, z);
  const part = (material: THREE.Material, geometry: THREE.BufferGeometry, px: number, py: number, pz: number) => {
    const mesh = new THREE.Mesh(disposer.add(geometry), material);
    mesh.position.set(px, py, pz);
    mesh.castShadow = true;
    trolley.add(mesh);
  };
  part(mat.dark, new THREE.BoxGeometry(5, 2, 6.4), 0, 3, 0);
  for (const dx of [-1.4, 1.4]) part(mat.rubber, new THREE.CylinderGeometry(0.1, 0.1, 9, 6), dx, -2.4, 0);
  part(mat.yellow, new THREE.BoxGeometry(5.4, 1, 2), 0, -7.2, 0);
  part(mat.steel, new THREE.TorusGeometry(0.9, 0.25, 8, 20, Math.PI * 1.5), 0, -8.8, 0);
  part(mat.warm, new THREE.BoxGeometry(0.6, 0.3, 0.6), 0, 4.2, 0);
  root.add(trolley);
  return (time) => {
    trolley.position.x = Math.sin(time * 0.07) * (rail - 8);
  };
}

export function buildProps(ctx: Context): (time: number) => void {
  buildBays(ctx);
  buildShipPad(ctx);
  buildControlRoom(ctx);
  buildCrewAreas(ctx);
  buildCargo(ctx);
  return buildCrane(ctx);
}
