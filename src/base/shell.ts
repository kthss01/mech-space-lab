import * as THREE from 'three';
import type { Context } from './context';
import { signTexture, strut, tiledBox } from './kit';
import { HANGAR, MECH_BAYS } from './layout';

const { width: W, depth: D, height: H, doorWidth: DW, doorHeight: DH } = HANGAR;

/** 바닥, 벽, 천장 트러스, 큰 출입구, 캣워크 */
export function buildShell(ctx: Context): void {
  const { disposer, root, mat, shell, body, beams, posts, lamps, collision } = ctx;
  const HALF = Math.PI / 2;

  const floor = new THREE.Mesh(disposer.add(new THREE.PlaneGeometry(W, D)), mat.floor);
  floor.rotation.x = -HALF;
  floor.receiveShadow = true;
  root.add(floor);

  // 벽과 천장
  for (const side of [-1, 1]) shell.add(mat.wall, tiledBox(1, H, D), side * (W / 2 + 0.5), H / 2, 0);
  shell.add(mat.wall, tiledBox(W, H, 1), 0, H / 2, -D / 2 - 0.5);
  shell.add(mat.dark, tiledBox(W, 1, D), 0, H + 0.5, 0);
  const jamb = (W - DW) / 2;
  for (const side of [-1, 1]) shell.add(mat.wall, tiledBox(jamb, H, 3), side * (DW / 2 + jamb / 2), H / 2, D / 2 + 1.5);
  shell.add(mat.wall, tiledBox(DW, H - DH, 3), 0, DH + (H - DH) / 2, D / 2 + 1.5);

  // 벽 기둥과 허리 띠, 가로 조명
  for (const side of [-1, 1]) {
    for (let z = -D / 2 + 1; z <= D / 2; z += 22) {
      shell.add(mat.dark, tiledBox(2, H, 2), side * (W / 2 - 0.6), H / 2, z);
      lamps.push({ p: [side * (W / 2 - 1.7), 24, z], s: [0.25, 7, 0.6] });
    }
    shell.add(mat.accent, tiledBox(0.3, 0.6, D), side * (W / 2 - 0.1), 3.4, 0);
    shell.add(mat.cool, new THREE.BoxGeometry(0.2, 0.18, D - 2), side * (W / 2 - 0.15), 11.6, 0);
    // 배관
    for (const [y, r] of [[27.5, 0.7], [29.4, 0.45], [30.6, 0.3]]) {
      body.add(y === 29.4 ? mat.accent : mat.steel, new THREE.CylinderGeometry(r, r, D - 3, 10), side * (W / 2 - 1.2), y, 0, HALF);
    }
  }

  // 천장 트러스와 조명
  for (let z = -D / 2 + 12; z < D / 2; z += 22) {
    for (const y of [42.5, 47]) beams.push(strut([-W / 2, y, z], [W / 2, y, z], 0.7));
    for (let x = -W / 2, i = 0; x < W / 2; x += 8, i++) {
      beams.push(strut([x, i % 2 ? 47 : 42.5, z], [x + 8, i % 2 ? 42.5 : 47, z], 0.4));
    }
  }
  for (let z = -D / 2 + 23; z < D / 2; z += 22) {
    for (const x of [-42, -14, 14, 42]) {
      body.add(mat.dark, new THREE.BoxGeometry(11, 0.8, 3.6), x, H - 0.4, z);
      lamps.push({ p: [x, H - 0.9, z], s: [10, 0.2, 2.6] });
    }
  }

  // ── 큰 출입구 ──
  for (const side of [-1, 1]) {
    body.add(mat.dark, tiledBox(3, DH + 3, 4), side * (DW / 2 + 1.5), (DH + 3) / 2, D / 2);
    body.add(mat.hazard, tiledBox(1.4, DH, 0.4, 3), side * (DW / 2 + 0.7), DH / 2, D / 2 - 2.2);
    body.add(mat.cool, new THREE.BoxGeometry(0.4, DH, 0.4), side * (DW / 2 - 0.2), DH / 2, D / 2 - 0.4);
    // 옆으로 접혀 들어간 문짝
    body.add(mat.hull, tiledBox(12, DH - 1, 1.2), side * (DW / 2 + 7.5), DH / 2, D / 2 - 1.2);
    for (let y = 5; y < DH; y += 8) body.add(mat.accent, tiledBox(11, 0.8, 0.3), side * (DW / 2 + 7.5), y, D / 2 - 2);
  }
  body.add(mat.dark, tiledBox(DW + 6, 3, 4), 0, DH + 1.5, D / 2);
  body.add(mat.hazard, tiledBox(DW, 1.2, 0.4, 3), 0, DH + 0.6, D / 2 - 2.2);
  body.add(mat.cool, new THREE.BoxGeometry(DW, 0.4, 0.4), 0, DH - 0.2, D / 2 - 0.4);
  body.add(mat.steel, tiledBox(DW, 0.3, 1.5), 0, 0.02, D / 2 - 0.8);
  const exitSign = disposer.add(new THREE.MeshBasicMaterial({ map: signTexture(disposer, '▲ 사출 갑판', '발판에 올라 F · 비행 이탈 가능', '#ffc24d') }));
  exitSign.color.setScalar(1.4);
  body.add(exitSign, new THREE.PlaneGeometry(32, 6), 0, DH + 8, D / 2 - 0.1, 0, Math.PI);

  // 유도등
  for (let z = D / 2 - 6; z > -22; z -= 6) {
    for (const x of [-10.5, 10.5]) lamps.push({ p: [x, 0.08, z], s: [0.5, 0.12, 1.6] });
  }

  // ── 캣워크(양옆 벽, y=13) ──
  const deckY = 13;
  const z0 = -82;
  const z1 = 70;
  const length = z1 - z0;
  const mid = (z0 + z1) / 2;
  for (const side of [-1, 1]) {
    body.add(mat.dark, tiledBox(4, 0.4, length), side * (W / 2 - 2), deckY, mid);
    body.add(mat.hazard, tiledBox(0.2, 0.5, length, 2), side * (W / 2 - 4.05), deckY, mid);
    for (let z = z0; z <= z1; z += 2) posts.push({ p: [side * (W / 2 - 3.85), deckY + 0.2, z] });
    for (const y of [0.75, 1.28]) body.add(mat.yellow, new THREE.BoxGeometry(0.1, 0.1, length), side * (W / 2 - 3.85), deckY + y, mid);
    for (let z = z0 + 4; z <= z1; z += 11) beams.push(strut([side * (W / 2), deckY - 4, z], [side * (W / 2 - 3.6), deckY, z], 0.4));
    // 사다리
    for (const z of [-7, 33]) {
      for (const dz of [-0.6, 0.6]) beams.push(strut([side * (W / 2 - 4.3), 0, z + dz], [side * (W / 2 - 4.3), deckY + 1.3, z + dz], 0.14));
      for (let y = 0.4; y < deckY; y += 0.45) beams.push(strut([side * (W / 2 - 4.3), y, z - 0.6], [side * (W / 2 - 4.3), y, z + 0.6], 0.07));
      collision.add(side * (W / 2 - 4.3), z, 0.4, deckY, 1.5);
    }
    collision.add(side * (W / 2 - 2), mid, 4, 1.7, length, deckY - 0.3);

    // 바닥층의 사람용 문과 벽 단말기
    for (const z of [-55, -7, 40]) {
      const x = side * (W / 2 - 0.25);
      body.add(mat.dark, new THREE.BoxGeometry(0.5, 2.9, 2.2), x, 1.45, z + 3.6);
      body.add(mat.hull, tiledBox(0.6, 2.4, 1.6, 3), x, 1.2, z + 3.6);
      body.add(mat.green, new THREE.BoxGeometry(0.1, 0.14, 1.4), side * (W / 2 - 0.6), 2.65, z + 3.6);
      body.add(mat.screen, new THREE.PlaneGeometry(1.4, 0.8), side * (W / 2 - 0.56), 1.6, z + 6, 0, -side * HALF);
      body.add(mat.red, new THREE.CylinderGeometry(0.16, 0.16, 0.7, 10), side * (W / 2 - 0.4), 0.9, z + 1.8);
    }
  }

  // 정비대 번호판
  MECH_BAYS.forEach((bay, i) => {
    const side = Math.sign(bay.position.x);
    const map = signTexture(disposer, `BAY ${i + 1}`, '메카 정비대');
    const material = disposer.add(new THREE.MeshBasicMaterial({ map }));
    material.color.setScalar(1.35);
    body.add(material, new THREE.PlaneGeometry(14, 2.6), side * (W / 2 - 1.75), 19, bay.position.z, 0, -side * HALF);
  });
}
