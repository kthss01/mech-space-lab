import * as THREE from 'three';
import { strut, tiledBox } from '../base/kit';
import { rng } from '../world/noise';
import type { Context } from './context';
import { ELEVATOR, HANGAR, RACKS, RIB } from './layout';
import { signPlane } from './materials';

const { width: W, height: H, chamfer: C, aft: Z0, fore: Z1 } = HANGAR;
const HALF = Math.PI / 2;
const LENGTH = Z1 - Z0;
const SIDES = [-1, 1] as const;
/** 승강기 구멍 */
const E0 = ELEVATOR.z - ELEVATOR.depth / 2;
const E1 = ELEVATOR.z + ELEVATOR.depth / 2;
const EX = ELEVATOR.width / 2;
/** 정비 통로(거치대 뒤)의 높이와 안쪽 x */
const GALLERY = { y: 4.6, x0: 16.6, x1: 18.8, z0: -62, z1: 25 } as const;
/** 거치대 기둥 */
const COLUMN = { x: 16, dz: 3.9 } as const;
const ribs: number[] = [];
for (let z = RIB.first; z < Z1; z += RIB.step) ribs.push(z);

/** 바닥, 경사진 벽과 천장, 늑골, 승강기 통로 */
function buildShell(ctx: Context): void {
  const { disposer, root, mat, shell, body, lamps, battle, boxes, struts, collision } = ctx;
  const random = rng(17);

  const floor = new THREE.Mesh(disposer.add(new THREE.PlaneGeometry(W, LENGTH)), mat.floor);
  floor.rotation.x = -HALF;
  floor.position.z = (Z0 + Z1) / 2;
  floor.receiveShadow = true;
  root.add(floor);

  const slope = C * Math.SQRT2;
  const mid = (Z0 + Z1) / 2;
  for (const s of SIDES) {
    shell.add(mat.wall, tiledBox(1, H - C, LENGTH), s * (W / 2 + 0.5), (H - C) / 2, mid);
    shell.add(mat.wall, tiledBox(1, slope + 0.8, LENGTH), s * (W / 2 - C / 2 + 0.35), H - C / 2 + 0.35, mid, 0, 0, s * (Math.PI / 4));
    shell.add(mat.plate, tiledBox(W / 2 - C - EX, 1, ELEVATOR.depth), s * ((W / 2 - C + EX) / 2), H + 0.5, ELEVATOR.z);
    // 벽 아랫단 장갑 띠와 배관
    body.add(mat.plate, tiledBox(0.5, 1.5, LENGTH), s * (W / 2 - 0.25), 0.75, mid);
    for (const [y, r, m] of [[9.2, 0.34, mat.steel], [8.4, 0.2, mat.red], [7.95, 0.14, mat.yellow], [3.4, 0.16, mat.steel]] as const) {
      body.add(m, new THREE.CylinderGeometry(r, r, LENGTH, 10), s * (W / 2 - 0.5), y, mid, HALF);
    }
    // 천장 배관 다발과 케이블 선반
    for (const [x, y, r, m] of [[12.9, 13.7, 0.45, mat.hull], [11.8, 14.1, 0.3, mat.steel], [11.1, 14.2, 0.2, mat.red], [13.9, 13.2, 0.18, mat.brass]] as const) {
      body.add(m, new THREE.CylinderGeometry(r, r, E0 - Z0, 10), s * x, y, (Z0 + E0) / 2, HALF);
    }
    body.add(mat.frame, tiledBox(1.6, 0.12, E0 - Z0), s * 6.4, 13.5, (Z0 + E0) / 2);
    for (const dx of [-0.5, -0.1, 0.25, 0.55]) body.add(mat.rubber, new THREE.CylinderGeometry(0.1, 0.1, E0 - Z0, 6), s * (6.4 + dx), 13.66, (Z0 + E0) / 2, HALF);
  }
  shell.add(mat.plate, tiledBox(W - C * 2, 1, E0 - Z0), 0, H + 0.5, (Z0 + E0) / 2);
  shell.add(mat.plate, tiledBox(W - C * 2, 1, Z1 - E1), 0, H + 0.5, (E1 + Z1) / 2);
  for (const [z, s] of [[Z0, -1], [Z1, 1]] as const) shell.add(mat.wall, tiledBox(W, H, 1), 0, H / 2, z + s * 0.5);

  // 승강기 통로: 천장 위로 이어진다
  const top = H + 16;
  for (const s of SIDES) {
    shell.add(mat.plate, tiledBox(1, 16, ELEVATOR.depth, 6), s * (EX + 0.5), H + 9, ELEVATOR.z);
    shell.add(mat.plate, tiledBox(ELEVATOR.width, 16, 1, 6), 0, H + 9, ELEVATOR.z + s * (ELEVATOR.depth / 2 + 0.5));
    for (let y = H + 3; y < top; y += 4) lamps.push({ p: [s * (EX - 0.1), y, ELEVATOR.z], s: [0.12, 0.25, ELEVATOR.depth - 4] });
    // 구멍 테두리
    body.add(mat.hazard, tiledBox(0.5, 0.9, ELEVATOR.depth + 1, 2), s * (EX + 0.25), H - 0.35, ELEVATOR.z);
    body.add(mat.hazard, tiledBox(ELEVATOR.width + 1, 0.9, 0.5, 2), 0, H - 0.35, ELEVATOR.z + s * (ELEVATOR.depth / 2 + 0.25));
    // 승강 안내 레일
    for (const dz of [-11, 11]) {
      body.add(mat.steel, tiledBox(0.5, H + 14, 0.9), s * (EX + 0.35), (H + 14) / 2, ELEVATOR.z + dz);
      collision?.add(s * (EX + 0.35), ELEVATOR.z + dz, 0.6, H, 1);
    }
  }
  shell.add(mat.frame, tiledBox(ELEVATOR.width, 1, ELEVATOR.depth), 0, top + 1, ELEVATOR.z);

  // 늑골: 좁은 공간에 반복되는 깊이감을 만든다
  const innerTop = W / 2 - C;
  ribs.forEach((z, i) => {
    const open = z > E0 && z < E1;
    for (const s of SIDES) {
      body.add(mat.frame, tiledBox(1.3, H - C + 0.4, 1.1), s * (W / 2 - 0.65), (H - C) / 2, z);
      body.add(mat.frame, tiledBox(1.2, slope + 0.4, 1.1), s * (W / 2 - C / 2 - 0.4), H - C / 2 - 0.4, z, 0, 0, s * (Math.PI / 4));
      struts.push(strut([s * (W / 2 - 1), 6.6, z], [s * (innerTop - 1.5), H - 0.6, z], 0.35));
      if (open) body.add(mat.frame, tiledBox(innerTop - EX, 1, 1.1), s * ((innerTop + EX) / 2), H - 0.5, z);
      // 붉은 전투 조명 막대
      battle.push({ p: [s * (W / 2 - 1.36), 6.6, z], s: [0.1, 2.6, 0.3] });
      battle.push({ p: [s * (W / 2 - 1.36), 0.5, z], s: [0.1, 0.18, 0.8] });
    }
    if (!open) {
      shell.add(mat.frame, tiledBox(innerTop * 2, 1.1, 1.1), 0, H - 0.5, z);
      for (const x of [-3.4, 3.4]) battle.push({ p: [x, H - 1.1, z], s: [2.2, 0.1, 0.3] });
    }
    if (i === ribs.length - 1) return;
    const zm = z + RIB.step / 2;
    for (const s of SIDES) {
      // 모서리 작업등
      const on = zm > -36 && zm < 62;
      body.add(mat.frame, tiledBox(0.9, 0.35, 6.4), s * 16.75, 12.35, zm, 0, 0, s * (Math.PI / 4));
      (on ? lamps : battle).push({ p: [s * 16.58, 12.18, zm], r: [0, 0, s * (Math.PI / 4)], s: [on ? 0.45 : 0.2, 0.12, 5.6] });
      // 벽면 기계 상자
      for (let k = 0; k < 9; k++) {
        const h = 0.5 + random() * 1.6;
        boxes.push({ p: [s * (W / 2 - 0.25 - random() * 0.15), 1.8 + random() * 5.4, z + 1.2 + random() * 8.6], s: [0.5 + random() * 0.4, h, 0.6 + random() * 1.8] });
      }
    }
  });

  // 뱃머리 격벽: 도착한 기체가 들어온 문
  body.add(mat.frame, tiledBox(25, 12.6, 0.8), 0, 6.3, Z1 - 0.3);
  for (const s of SIDES) {
    body.add(mat.hull, tiledBox(11.6, 11.4, 0.8, 7), s * 5.95, 5.9, Z1 - 0.7);
    body.add(mat.hazard, tiledBox(0.9, 11.4, 0.2, 2), s * 0.6, 5.9, Z1 - 1.15);
    for (const y of [2.4, 5.9, 9.4]) body.add(mat.frame, tiledBox(9.4, 0.5, 0.35), s * 6.3, y, Z1 - 1.2);
    body.add(mat.amber, new THREE.BoxGeometry(0.5, 0.5, 0.3), s * 13.1, 11.4, Z1 - 0.8);
    body.add(mat.steel, new THREE.CylinderGeometry(0.35, 0.35, 11, 12), s * 12.9, 5.5, Z1 - 1);
  }
  body.add(mat.sign, signPlane(6, 15), 0, 13.4, Z1 - 0.1, 0, Math.PI);
}

/** 사출 레일: 격납고를 가로질러 승강기까지 이어진다 */
function buildRail(ctx: Context): void {
  const { mat, body, lamps } = ctx;
  const from = -33;
  for (const s of SIDES) {
    body.add(mat.steel, tiledBox(0.4, 0.12, E0 - from), s * 2.4, 0.05, (from + E0) / 2);
    body.add(mat.frame, tiledBox(0.25, 0.1, E0 - from), s * 2.95, 0.04, (from + E0) / 2);
  }
  for (let z = from + 1; z < E0; z += 2) body.add(mat.frame, new THREE.BoxGeometry(4.4, 0.06, 0.5), 0, 0.03, z);
  for (let z = from + 2; z < E0 - 1; z += 4) lamps.push({ p: [0, 0.05, z], s: [0.12, 0.05, 1.2] });
  // 레일 끝의 완충기
  body.add(mat.yellow, tiledBox(6, 1, 1.2), 0, 0.5, from - 0.6);
  for (const x of [-1.8, 1.8]) body.add(mat.steel, new THREE.CylinderGeometry(0.25, 0.25, 1.4, 10), x, 0.55, from + 0.5, HALF);
  ctx.collision?.add(0, from - 0.6, 6, 1, 1.4);
}

/** 거치대 한 칸: 기둥, 거치 팔, 급전 케이블, 작업등, 번호판 */
function buildRacks(ctx: Context): void {
  const { mat, body, struts, braces, lamps, collision } = ctx;
  RACKS.forEach((rack, index) => {
    const { x, z } = rack.position;
    const s = Math.sign(x);
    for (const e of SIDES) {
      const cz = z + e * COLUMN.dz;
      body.add(mat.yellow, tiledBox(0.9, 11.4, 0.9), s * COLUMN.x, 5.7, cz);
      body.add(mat.frame, tiledBox(1.5, 0.7, 1.5), s * COLUMN.x, 0.35, cz);
      for (const y of [2.2, 5.4, 8.6]) body.add(mat.frame, tiledBox(1.05, 0.5, 1.05), s * COLUMN.x, y, cz);
      collision?.add(s * COLUMN.x, cz, 1.2, 11.4, 1.2);
      // 어깨를 감싸는 거치 팔
      const a: [number, number, number] = [s * 15.7, 7.4, cz];
      const b: [number, number, number] = [s * 14.3, 7.9, cz + e * 0.2];
      const c: [number, number, number] = [s * 12.9, 6.8, z + e * 3.55];
      braces.push(strut(a, b, 0.5), strut(b, c, 0.38));
      struts.push(strut([s * 15.7, 6.2, cz], [b[0], b[1] - 0.3, b[2]], 0.18));
      for (const q of [a, b]) body.add(mat.frame, new THREE.CylinderGeometry(0.42, 0.42, 0.7, 14), ...q, HALF);
      body.add(mat.rubber, tiledBox(1.1, 0.8, 0.3), c[0], c[1], c[2] - e * 0.1);
      body.add(mat.amber, new THREE.BoxGeometry(0.16, 0.16, 0.16), b[0] - s * 0.4, b[1] + 0.3, b[2]);
      // 발목 고정대
      body.add(mat.frame, tiledBox(1.2, 0.45, 0.5), s * 14.6, 0.22, z + e * 2.3);
      body.add(mat.hazard, tiledBox(0.3, 0.47, 0.5, 1), s * 13.95, 0.22, z + e * 2.3);
      // 급전 케이블
      const cable = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 15, 13, z + e * 1.4), new THREE.Vector3(s * 15.6, 10, z + e * 1.9),
        new THREE.Vector3(s * 15.9, 7.6, z + e * 1.6), new THREE.Vector3(s * 15, 6.2, z + e * 0.7), new THREE.Vector3(s * 14.1, 6.1, z + e * 0.5),
      ]);
      body.add(mat.rubber, new THREE.TubeGeometry(cable, 20, 0.11, 6), 0, 0, 0);
      // 기둥의 세로 작업등
      lamps.push({ p: [s * (COLUMN.x - 0.47), 4.2, cz], s: [0.06, 1.7, 0.22] });
    }
    body.add(mat.yellow, tiledBox(0.9, 0.9, COLUMN.dz * 2 + 0.9), s * COLUMN.x, 11, z);
    body.add(mat.frame, tiledBox(0.3, 1.5, 7.2), s * (COLUMN.x - 0.5), 11.9, z);
    body.add(mat.sign, signPlane(index, 6.8), s * (COLUMN.x - 0.67), 11.95, z, 0, -s * HALF);
    // 등 뒤 급전반과 냉각 덕트
    body.add(mat.plate, tiledBox(0.9, 3.4, 3.4, 5), s * (COLUMN.x + 0.1), 7.4, z);
    body.add(mat.screen, new THREE.PlaneGeometry(1.1, 0.55), s * (COLUMN.x - 0.37), 8.4, z - 0.9, 0, -s * HALF);
    for (const dz of [-1, 0, 1]) body.add(mat.steel, new THREE.CylinderGeometry(0.16, 0.16, 5.6, 8), s * (COLUMN.x + 0.2), 2.9, z + dz);
    // 매달린 작업등
    for (const e of SIDES) {
      struts.push(strut([s * 10, H, z + e * 2.6], [s * 10, 12.6, z + e * 2.6], 0.12));
      body.add(mat.frame, tiledBox(1.2, 0.35, 2), s * 10, 12.5, z + e * 2.6);
      lamps.push({ p: [s * 10, 12.3, z + e * 2.6], s: [0.9, 0.08, 1.7] });
    }
  });
}

/** 거치대 뒤의 정비 통로, 사다리, 단말기 */
function buildGallery(ctx: Context): void {
  const { mat, body, struts, posts, battle, collision } = ctx;
  const { y, x0, x1, z0, z1 } = GALLERY;
  const length = z1 - z0;
  const mid = (z0 + z1) / 2;
  for (const s of SIDES) {
    body.add(mat.frame, tiledBox(x1 - x0, 0.2, length), s * ((x0 + x1) / 2), y, mid);
    body.add(mat.hazard, tiledBox(0.12, 0.3, length, 1.2), s * x0, y, mid);
    for (const h of [0.6, 1.1]) body.add(mat.yellow, new THREE.BoxGeometry(0.07, 0.07, length), s * (x0 + 0.1), y + h, mid);
    for (let z = z0; z <= z1; z += 2) posts.push({ p: [s * (x0 + 0.1), y, z] });
    for (const z of ribs) if (z > z0 && z < z1) struts.push(strut([s * (W / 2 - 0.8), y - 1.8, z], [s * (x0 + 0.2), y - 0.1, z], 0.22));
    battle.push({ p: [s * (x0 + 0.02), y - 0.2, mid], s: [0.05, 0.06, length] });
    collision?.add(s * ((x0 + x1) / 2), mid, x1 - x0, 1.4, length, y - 0.2);
    for (const z of [-25, 20]) {
      // 사다리
      for (const e of [-0.35, 0.35]) struts.push(strut([s * (x0 - 0.2), 0, z + e], [s * (x0 - 0.2), y + 1.2, z + e], 0.09));
      for (let h = 0.3; h < y; h += 0.35) struts.push(strut([s * (x0 - 0.2), h, z - 0.35], [s * (x0 - 0.2), h, z + 0.35], 0.05));
      collision?.add(s * (x0 - 0.2), z, 0.3, y, 0.9);
      // 벽면 단말기와 소화기
      body.add(mat.frame, tiledBox(0.9, 1.3, 1.6), s * 18.9, 0.65, z + 2.4);
      body.add(mat.screen, new THREE.PlaneGeometry(1.4, 0.7), s * 18.6, 1.6, z + 2.4, 0, -s * HALF);
      body.add(mat.red, new THREE.CylinderGeometry(0.17, 0.17, 0.75, 10), s * 19.1, 1.1, z + 3.9);
      collision?.add(s * 18.9, z + 2.4, 1, 1.9, 1.7);
    }
  }
}

/** 뒤쪽 탄약고: 포탄 거치대, 상자 더미, 미사일 받침, 작업대, 뒷벽 통제실 */
function buildMagazine(ctx: Context): void {
  const { disposer, root, mat, body, struts, braces, crates, shells, lamps, battle, collision } = ctx;
  const random = rng(43);

  // 왼쪽: 세워 둔 포탄
  for (let row = 0; row < 3; row++) {
    const z = -41.5 - row * 6.2;
    const x = -14.5;
    for (const y of [0.25, 2.25]) {
      body.add(mat.frame, tiledBox(6.4, 0.18, 2.2), x, y, z);
      body.add(mat.red, tiledBox(6.4, 0.12, 0.1), x, y + 0.9, z + 1.1);
      body.add(mat.red, tiledBox(6.4, 0.12, 0.1), x, y + 0.9, z - 1.1);
      for (let i = 0; i < 12; i++) for (const dz of [-0.55, 0, 0.55]) if (random() > 0.06) shells.push({ p: [x - 2.9 + i * 0.52, y + 0.1, z + dz] });
    }
    for (const dx of [-3.2, 3.2]) for (const dz of [-1.1, 1.1]) struts.push(strut([x + dx, 0, z + dz], [x + dx, 4.3, z + dz], 0.16));
    body.add(mat.frame, tiledBox(6.6, 0.14, 2.4), x, 4.3, z);
    lamps.push({ p: [x, 4.2, z], s: [5, 0.06, 0.16] });
    collision?.add(x, z, 6.6, 4.4, 2.5);
  }
  // 오른쪽: 탄약 상자 더미
  const pile = (x: number, z: number, nx: number, ny: number, nz: number) => {
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      const top = ny - (random() < 0.35 ? 1 : 0);
      for (let j = 0; j < top; j++) crates.push({ p: [x + (i - (nx - 1) / 2) * 2, 0.48 + j * 0.97, z + (k - (nz - 1) / 2) * 1.18], r: [0, (random() - 0.5) * 0.06, 0], color: [0x6a6f52, 0x59604a, 0x747560, 0x4d5a5c][Math.floor(random() * 4)] });
    }
    collision?.add(x, z, nx * 2, ny * 0.97, nz * 1.18);
  };
  pile(15, -41, 3, 3, 3);
  pile(15.6, -47.5, 2, 4, 4);
  pile(11.5, -49, 1, 2, 2);
  pile(15, -54.5, 3, 3, 2);
  // 거치대 사이의 소량
  pile(-17.6, -3, 1, 2, 2);
  pile(17.6, -3, 1, 2, 3);
  pile(-15.2, 24, 2, 2, 2);
  pile(15.6, 24, 2, 3, 2);

  // 이동식 미사일 받침
  for (const [x, z] of [[9.6, -40.5], [-9.4, -56]] as const) {
    body.add(mat.yellow, tiledBox(1.7, 0.3, 4.6), x, 0.75, z);
    for (const dx of [-0.75, 0.75]) for (const dz of [-1.7, 1.7]) body.add(mat.rubber, new THREE.CylinderGeometry(0.32, 0.32, 0.26, 12), x + dx, 0.32, z + dz, 0, 0, HALF);
    for (const [dx, y] of [[-0.42, 1.2], [0.42, 1.2], [0, 1.9]] as const) {
      body.add(mat.hull, new THREE.CylinderGeometry(0.34, 0.34, 3.8, 14), x + dx, y, z, HALF);
      body.add(mat.red, new THREE.ConeGeometry(0.34, 0.9, 14), x + dx, y, z + 2.35, HALF);
      for (const r of [0.8, 0.8 + HALF]) body.add(mat.frame, new THREE.BoxGeometry(1.1, 0.05, 0.6), x + dx, y, z - 1.5, 0, 0, r);
    }
    collision?.add(x, z, 2, 2.3, 5.4);
  }

  // 작업대
  for (const s of SIDES) {
    const x = s * 15;
    const z = -63;
    body.add(mat.steel, tiledBox(6.5, 0.14, 1.5), x, 1, z);
    for (const dx of [-3, 3]) body.add(mat.frame, tiledBox(0.5, 1, 1.3), x + dx, 0.5, z);
    body.add(mat.red, tiledBox(1.2, 0.85, 1.2), x + 1.6, 0.5, z);
    body.add(mat.screen, new THREE.PlaneGeometry(1.3, 0.65), x - 1.4, 1.55, z - 0.3);
    body.add(mat.yellow, tiledBox(0.8, 0.35, 0.5), x + 0.4, 1.25, z);
    lamps.push({ p: [x, 2.9, z - 0.4], s: [5, 0.08, 0.2] });
    struts.push(strut([x - 2.5, 1, z - 0.6], [x - 2.5, 2.9, z - 0.5], 0.08), strut([x + 2.5, 1, z - 0.6], [x + 2.5, 2.9, z - 0.5], 0.08));
    collision?.add(x, z, 6.5, 1.2, 1.5);
  }

  // 뒷벽: 방폭문과 그 위의 통제실 창
  const wall = Z0 + 0.1;
  body.add(mat.frame, tiledBox(9.4, 6.6, 0.9), 0, 3.3, wall + 0.3);
  body.add(mat.hull, tiledBox(8, 5.8, 0.6, 5), 0, 2.9, wall + 0.8);
  body.add(mat.hazard, tiledBox(8, 0.6, 0.2, 2), 0, 0.5, wall + 1.15);
  body.add(mat.steel, new THREE.TorusGeometry(1, 0.13, 8, 28), 0, 3.2, wall + 1.35);
  for (let i = 0; i < 3; i++) body.add(mat.steel, new THREE.BoxGeometry(2, 0.14, 0.14), 0, 3.2, wall + 1.35, 0, 0, (i * Math.PI) / 3);
  for (const s of SIDES) braces.push(strut([s * 4.3, 0.3, wall + 1.2], [s * 4.3, 6.2, wall + 1.2], 0.35));
  body.add(mat.plate, tiledBox(23, 0.8, 3.4), 0, 7.6, wall + 1.7);
  body.add(mat.plate, tiledBox(23, 1, 3.4), 0, 11.6, wall + 1.7);
  body.add(mat.screen, new THREE.PlaneGeometry(16, 2.6), 0, 9.7, wall + 0.25);
  for (let x = -11.3; x <= 11.4; x += 3.77) body.add(mat.frame, new THREE.BoxGeometry(0.3, 3.5, 0.3), x, 9.6, wall + 3.3);
  for (const x of [-7, -2.4, 2.4, 7]) {
    body.add(mat.rubber, new THREE.CapsuleGeometry(0.34, 0.8, 4, 10), x, 8.7, wall + 1.8);
    body.add(mat.rubber, new THREE.SphereGeometry(0.28, 12, 8), x, 9.72, wall + 1.8);
  }
  const glass = new THREE.Mesh(disposer.add(new THREE.PlaneGeometry(22.6, 3.3)), mat.glass);
  glass.position.set(0, 9.6, wall + 3.35);
  root.add(glass);
  battle.push({ p: [0, 7.15, wall + 3.1], s: [20, 0.1, 0.25] });
  body.add(mat.sign, signPlane(4, 14), 0, 12.95, wall + 3.5);
  for (const s of SIDES) body.add(mat.sign, signPlane(5, 7.4), s * 18.6, 6.7, -47, 0, -s * HALF);
  collision?.add(0, wall + 1.7, 23, 5, 3.6, 7.2);
}

/** 작업등 아래로 퍼지는 빛줄기 */
function buildBeams(ctx: Context): void {
  const { disposer, root } = ctx;
  const cone = new THREE.CylinderGeometry(0.5, 3.4, 11, 20, 1, true).translate(0, -5.5, 0);
  const list: [number, number, number][] = [];
  for (const { position: p } of RACKS) for (const e of SIDES) list.push([Math.sign(p.x) * 10, 12.3, p.z + e * 2.6]);
  const mesh = disposer.add(new THREE.InstancedMesh(disposer.add(cone), disposer.add(new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying float vDepth;
      varying float vFacing;
      void main() {
        vDepth = -position.y / 11.0;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vDepth;
      varying float vFacing;
      void main() { gl_FragColor = vec4(vec3(0.75, 0.88, 1.0) * 0.09 * pow(max(1.0 - vDepth, 0.0), 1.6) * vFacing * vFacing, 1.0); }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  })), list.length));
  const m = new THREE.Matrix4();
  list.forEach((p, i) => mesh.setMatrixAt(i, m.makeTranslation(...p)));
  mesh.computeBoundingSphere();
  root.add(mesh);
}

/** 천장 크레인. 탄약 상자를 매달고 레일을 따라 천천히 오간다 */
function buildCrane(ctx: Context): (time: number) => void {
  const { mat, body, root, part } = ctx;
  for (const s of SIDES) {
    body.add(mat.frame, tiledBox(0.7, 0.7, E0 - Z0 - 2), s * 9, 13.2, (Z0 + E0) / 2);
    body.add(mat.steel, tiledBox(0.25, 0.15, E0 - Z0 - 2), s * 9, 12.8, (Z0 + E0) / 2);
  }
  const crane = new THREE.Group();
  part(mat.yellow, tiledBox(19, 0.9, 0.7), crane, 0, 12.4, -0.9);
  part(mat.yellow, tiledBox(19, 0.9, 0.7), crane, 0, 12.4, 0.9);
  const trolley = new THREE.Group();
  part(mat.frame, tiledBox(2.2, 1, 2.6), trolley, 0, 12.9, 0);
  part(mat.rubber, new THREE.BoxGeometry(0.1, 2.4, 0.1), trolley, 0, 11.2, 0);
  part(mat.yellow, tiledBox(1.3, 0.7, 0.8), trolley, 0, 10.1, 0);
  part(mat.steel, new THREE.TorusGeometry(0.34, 0.1, 8, 18, Math.PI * 1.5), trolley, 0, 9.5, 0);
  part(mat.amber, new THREE.BoxGeometry(0.35, 0.25, 0.35), trolley, 0, 9.95, 0.5);
  crane.add(trolley);
  root.add(crane);
  return (time) => {
    crane.position.z = -24 + Math.sin(time * 0.05) * 9;
    trolley.position.x = Math.sin(time * 0.11 + 1) * 4.5;
  };
}

/** 사출 연출이 움직이는 부품 */
export interface HangarRig {
  /** 승강기 발판. y=0이 바닥과 같은 높이다 */
  platform: THREE.Object3D;
  /** 천장의 승강기 덮개를 연다 0..1 */
  setHatch(open: number): void;
  /** 거치 팔: 기체 중심의 z, 손의 높이, 기체 중심에서 손까지의 거리(없으면 접는다) */
  setGrip(z: number, y: number, reach: number | null): void;
  animate(time: number): void;
}

/** 승강기 발판과 그 위의 레일. 격납고와 사출 갑판이 같은 모양을 쓴다 */
export function createPlatform(ctx: Context): THREE.Group {
  const group = new THREE.Group();
  const { mat, part } = ctx;
  const { width: w, depth: d } = ELEVATOR;
  part(mat.plate, tiledBox(w - 0.1, 0.7, d - 0.1, 11), group, 0, -0.35);
  for (const s of SIDES) {
    part(mat.hazard, tiledBox(0.6, 0.06, d - 0.1, 2), group, s * (w / 2 - 0.35), 0.01);
    part(mat.steel, tiledBox(0.4, 0.12, d - 0.1), group, s * 2.4, 0.05);
  }
  group.traverse((o) => { o.castShadow = false; });
  return group;
}

export function createHangar(ctx: Context): HangarRig {
  const { mat, root, part, body, collision } = ctx;
  buildShell(ctx);
  buildRail(ctx);
  buildRacks(ctx);
  buildGallery(ctx);
  buildMagazine(ctx);
  buildBeams(ctx);
  const animate = buildCrane(ctx);

  const platform = createPlatform(ctx);
  platform.position.z = ELEVATOR.z;
  root.add(platform);

  const doors = SIDES.map((s) => {
    const door = new THREE.Group();
    const leaf = part(mat.hull, tiledBox(EX, 0.5, ELEVATOR.depth, 15), door, s * (EX / 2), H + 1.5, ELEVATOR.z);
    const edge = part(mat.hazard, tiledBox(0.6, 0.6, ELEVATOR.depth, 2), door, s * 0.35, H + 1.45, ELEVATOR.z);
    leaf.castShadow = edge.castShadow = false;
    root.add(door);
    return { door, s };
  });

  // 승강기 양옆 벽을 따라 움직이는 거치 팔
  for (const s of SIDES) body.add(mat.steel, tiledBox(0.5, 0.25, 34), s * 13.6, 0.1, ELEVATOR.z - 5);
  const arms = SIDES.map((s) => {
    const tower = new THREE.Group();
    part(mat.yellow, tiledBox(1.8, 9.4, 1.8), tower, s * 13.6, 4.7);
    part(mat.frame, tiledBox(2.6, 1, 3), tower, s * 13.6, 0.5);
    part(mat.hazard, tiledBox(1.84, 1.2, 1.84, 2), tower, s * 13.6, 1.7);
    for (const e of SIDES) part(mat.steel, new THREE.CylinderGeometry(0.16, 0.16, 8, 10), tower, s * 12.55, 5, e * 0.6);
    part(mat.frame, tiledBox(2.1, 0.6, 2.1), tower, s * 13.6, 9.5);
    part(mat.amber, new THREE.BoxGeometry(0.4, 0.3, 0.4), tower, s * 13.6, 9.95);
    const arm = new THREE.Group();
    part(mat.frame, tiledBox(2.4, 1.7, 2.4), arm, s * 13.6);
    part(mat.yellow, tiledBox(6, 0.9, 0.9), arm, s * 11.2);
    const hand = new THREE.Group();
    part(mat.steel, tiledBox(8, 0.5, 0.5), hand, s * 4.4);
    part(mat.frame, tiledBox(0.9, 1.7, 2.6), hand, s * 0.55);
    for (const e of SIDES) part(mat.yellow, tiledBox(1.3, 0.5, 0.45), hand, s * -0.2, 0, e * 1.3);
    part(mat.amber, new THREE.BoxGeometry(0.2, 0.3, 0.9), hand, s * 1.05, 0.6);
    arm.add(hand);
    tower.add(arm);
    root.add(tower);
    return { s, tower, arm, hand };
  });
  const parked = { z: 26.5, y: 7.4 };
  for (const s of SIDES) collision?.add(s * 13.6, parked.z, 2.8, 9.4, 3);

  const rig: HangarRig = {
    platform,
    setHatch(open) {
      for (const { door, s } of doors) door.position.x = s * open * (EX + 0.3);
    },
    setGrip(z, y, reach) {
      for (const { s, tower, arm, hand } of arms) {
        tower.position.z = z;
        arm.position.y = y;
        hand.position.x = s * (reach ?? 9);
      }
    },
    animate,
  };
  rig.setHatch(0);
  rig.setGrip(parked.z, parked.y, null);
  return rig;
}

/** 거치 팔이 쉬는 자리의 z */
export const GRIP_PARK = 26.5;
