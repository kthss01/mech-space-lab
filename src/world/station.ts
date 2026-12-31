import * as THREE from 'three';
import { Builder, canvasTexture, hazardTexture, instances, panelTexture, signTexture, strut, tiledBox, type Placement } from '../base/kit';
import type { Sphere } from './asteroids';
import { createBeacons, Disposer } from './common';
import { rng } from './noise';

/*
 * 아르고 우주 기지 외관. 로컬 +Z가 정면(격납고 입구)이다.
 * 뒤에서부터: 방열판 → 태양전지판 → 원자로 탱크 → 거주 모듈 → 회전 링(z=0) → 격납고(z=36..140)
 */

/** 격납고 바깥 크기와 입구 크기 */
const HANGAR = { width: 116, height: 60, back: 36, front: 140, mouthW: 92, mouthH: 36, backWall: 10 };
const RING_R = 150;

export function createStation(disposer: Disposer, position: THREE.Vector3, facing: THREE.Vector3) {
  const random = rng(7);
  const hullMap = panelTexture(disposer, random);
  const solarMap = canvasTexture(disposer, 256, 256, (g) => {
    g.fillStyle = '#8a93a8';
    g.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 8; x++) {
      for (let y = 0; y < 16; y++) {
        const v = Math.floor(random() * 25);
        g.fillStyle = `rgb(${14 + v / 2},${32 + v},${88 + v * 2})`;
        g.fillRect(x * 32 + 2, y * 16 + 1, 29, 14);
      }
    }
  });

  const std = (p: THREE.MeshStandardMaterialParameters) => disposer.add(new THREE.MeshStandardMaterial(p));
  const glow = (r: number, g: number, b: number) => disposer.add(new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) }));
  const hull = std({ map: hullMap, metalness: 0.65, roughness: 0.42 });
  const dark = std({ color: 0x3a404b, metalness: 0.7, roughness: 0.5 });
  const accent = std({ color: 0xc86a2a, metalness: 0.4, roughness: 0.45 });
  const solar = std({ map: solarMap, metalness: 0.55, roughness: 0.22, emissive: 0x050a1c });
  const hazard = std({ map: hazardTexture(disposer), metalness: 0.3, roughness: 0.55 });
  // 입구 안쪽은 햇빛이 안 들어도 보이도록 약하게 자체 발광한다
  const inside = std({ map: hullMap, color: 0x8a93a5, metalness: 0.4, roughness: 0.6, emissive: 0x2a3348, emissiveMap: hullMap });
  const windowWarm = glow(2.6, 1.9, 1.0);
  const windowCool = glow(0.6, 1.8, 2.6);
  const lampWhite = glow(2.4, 2.6, 2.9);

  const cyl = (r0: number, r1: number, h: number, seg = 24, open = false) => new THREE.CylinderGeometry(r0, r1, h, seg, 1, open);
  const box = (w: number, h: number, d: number) => tiledBox(w, h, d, 16);
  const torus = (r: number, t: number, ts: number, rs: number) => new THREE.TorusGeometry(r, t, ts, rs);
  const HALF = Math.PI / 2;

  const root = new THREE.Group();
  root.position.copy(position);
  // 격납고 입구(로컬 +Z)가 비스듬히 스폰을 향하게 한다
  root.lookAt(facing);
  root.rotateY(-0.42);
  root.rotateX(0.12);

  const body = new Builder();
  const warm: Placement[] = [];
  const cool: Placement[] = [];
  const struts: Placement[] = [];
  const greebles: Placement[] = [];
  const posts: Placement[] = [];
  const window_ = (list: Placement[], p: [number, number, number], s: [number, number, number], r?: [number, number, number]) =>
    list.push({ p, s, r });
  const lights: { position: THREE.Vector3; color: number; size: number; phase: number }[] = [];
  const light = (x: number, y: number, z: number, color: number, size: number, phase: number) =>
    lights.push({ position: new THREE.Vector3(x, y, z), color, size, phase });

  // ── 격납고 ──
  const { width: W, height: H, back, front, mouthW, mouthH, backWall } = HANGAR;
  const depth = front - back;
  const midZ = (front + back) / 2;
  const sideT = (W - mouthW) / 2;
  const slabT = (H - mouthH) / 2;
  for (const side of [-1, 1]) {
    body.add(hull, box(sideT, mouthH, depth), side * (mouthW / 2 + sideT / 2), 0, midZ);
    body.add(hull, box(W, slabT, depth), 0, side * (mouthH / 2 + slabT / 2), midZ);
    // 바깥 보강 리브
    for (let z = back + 8; z < front; z += 24) {
      body.add(dark, box(2.4, H + 3, 3), side * (W / 2 + 0.2), 0, z);
      body.add(dark, box(W + 3, 2.4, 3), 0, side * (H / 2 + 0.2), z);
    }
    body.add(accent, box(0.6, 3, depth - 6), side * (W / 2 + 0.4), -H / 2 + 8, midZ);
    // 배관
    for (const y of [-6, -2.5]) body.add(dark, cyl(1.1, 1.1, depth - 4, 8), side * (W / 2 + 1.6), y, midZ, HALF);
    // 측면 창문 두 줄
    for (const y of [6, 14]) {
      for (let z = back + 14; z < front - 8; z += 4) {
        if (random() < 0.28) continue;
        window_(random() < 0.2 ? cool : warm, [side * (W / 2 + 0.15), y, z], [0.4, 1.5, 2.4]);
      }
    }
  }
  body.add(hull, box(mouthW, mouthH, backWall), 0, 0, back + backWall / 2);
  // 입구 테두리: 두꺼운 문틀과 경고 줄무늬
  for (const side of [-1, 1]) {
    body.add(dark, box(5, mouthH + 12, 5), side * (mouthW / 2 + 2.5), 0, front);
    body.add(dark, box(mouthW + 10, 5, 5), 0, side * (mouthH / 2 + 3.5), front);
    body.add(hazard, tiledBox(mouthW, 1.6, 0.6, 3), 0, side * (mouthH / 2 + 0.8), front + 2.7);
    body.add(hazard, tiledBox(1.6, mouthH, 0.6, 3), side * (mouthW / 2 + 0.8), 0, front + 2.7);
    // 문틀을 따라 도는 발광선
    body.add(windowCool, box(0.5, mouthH, 0.5), side * (mouthW / 2), 0, front - 1);
    body.add(windowCool, box(mouthW, 0.5, 0.5), 0, side * (mouthH / 2), front - 1);
  }
  for (let i = 0; i <= 8; i++) {
    const x = -mouthW / 2 + (i / 8) * mouthW;
    light(x, mouthH / 2 + 3.5, front + 3.2, 0x39ffb0, 2.2, i / 9);
    light(x, -mouthH / 2 - 3.5, front + 3.2, 0x39ffb0, 2.2, i / 9);
  }

  // 입구 안쪽: 바닥, 벽, 조명, 컨테이너, 내부 문
  const floorY = -mouthH / 2;
  const innerZ = back + backWall;
  const innerDepth = front - innerZ;
  body.add(inside, box(mouthW, 0.4, innerDepth), 0, floorY + 0.2, innerZ + innerDepth / 2);
  body.add(inside, box(mouthW, 0.4, innerDepth), 0, -floorY - 0.2, innerZ + innerDepth / 2);
  for (const side of [-1, 1]) {
    body.add(inside, box(0.4, mouthH - 0.8, innerDepth), side * (mouthW / 2 - 0.2), 0, innerZ + innerDepth / 2);
    body.add(windowCool, box(0.4, 0.5, innerDepth - 4), side * (mouthW / 2 - 0.6), floorY + 9, innerZ + innerDepth / 2);
    body.add(dark, box(4, 1, innerDepth - 4), side * (mouthW / 2 - 2.4), floorY + 16, innerZ + innerDepth / 2);
    body.add(hazard, tiledBox(1.2, 0.1, innerDepth, 3), side * 16, floorY + 0.45, innerZ + innerDepth / 2);
    for (let z = innerZ + 6; z < front - 4; z += 8) posts.push({ p: [side * (mouthW / 2 - 4.3), floorY + 17, z] });
  }
  body.add(inside, box(mouthW - 0.8, mouthH - 0.8, 0.4), 0, 0, innerZ + 0.2);
  body.add(dark, box(30, 22, 0.6), 0, floorY + 11, innerZ + 0.6);
  body.add(windowWarm, box(1, 21, 0.4), 0, floorY + 10.8, innerZ + 1);
  body.add(dark, box(44, 6, 3), 0, floorY + 27, innerZ + 1.5);
  for (let x = -20; x <= 20; x += 4) window_(x % 8 === 0 ? cool : warm, [x, floorY + 27, innerZ + 3.1], [3, 2.6, 0.3]);
  for (let z = innerZ + 10; z < front - 6; z += 16) {
    for (const x of [-26, 0, 26]) body.add(lampWhite, box(9, 0.4, 2), x, -floorY - 0.6, z);
  }
  const cargo: Placement[] = [];
  const cargoColors = [0xc86a2a, 0x3f6f8c, 0x8a8f96, 0x6c7a45];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const stack = i % 3 === 0 ? 2 : 1;
      for (let k = 0; k < stack; k++) {
        cargo.push({ p: [side * (31 + (i % 2) * 8), floorY + 1.8 + k * 2.8, innerZ + 8 + i * 9], color: cargoColors[(i + k + (side > 0 ? 1 : 0)) % 4] });
      }
    }
  }
  // 유도등: 바닥 두 줄이 안쪽으로 흐른다
  for (let z = front - 2, i = 0; z > innerZ + 4; z -= 7, i++) {
    light(-12, floorY + 1, z, 0xffb040, 1.6, -i / 8 + 2);
    light(12, floorY + 1, z, 0xffb040, 1.6, -i / 8 + 2);
  }
  // 접근 유도 부표
  const buoys: Placement[] = [];
  for (let i = 0; i < 6; i++) {
    const z = front + 24 + i * 22;
    const spread = mouthW / 2 + 4 + i * 2;
    for (const side of [-1, 1]) {
      buoys.push({ p: [side * spread, floorY - 2, z] });
      light(side * spread, floorY - 0.4, z, i === 5 ? 0xff5030 : 0x40d8ff, 3.4, 1 - (5 - i) / 7);
    }
  }

  // 현판
  const sign = disposer.add(new THREE.MeshBasicMaterial({ map: signTexture(disposer, 'ARGO DOCK', '아르고 기지 · 제1격납고') }));
  sign.color.setScalar(1.6);
  body.add(dark, box(48, 10, 3), 0, H / 2 + 3, front - 2);
  body.add(sign, new THREE.PlaneGeometry(45, 8.4), 0, H / 2 + 3, front - 0.4);

  // 지붕: 관제탑, 안테나, 접시, 난간
  const roof = H / 2;
  body.add(hull, box(20, 12, 20), 0, roof + 6, back + 24);
  body.add(dark, box(30, 6, 26), 0, roof + 15, back + 24);
  body.add(hull, box(22, 2, 20), 0, roof + 19, back + 24);
  for (let x = -12; x <= 12; x += 4) window_(cool, [x, roof + 15.4, back + 37.1], [3.2, 2.6, 0.3]);
  for (let z = back + 14; z <= back + 34; z += 4) {
    for (const side of [-1, 1]) window_(warm, [side * 15.1, roof + 15.4, z], [0.3, 2.6, 3.2]);
  }
  body.add(dark, cyl(0.5, 1, 32, 8), 6, roof + 36, back + 20);
  for (const y of [42, 47, 50]) body.add(dark, box(y === 50 ? 4 : 9, 0.5, 0.5), 6, roof + y, back + 20);
  light(6, roof + 52.5, back + 20, 0xff3020, 4.5, 0);
  body.add(dark, cyl(1, 1.4, 8, 8), -30, roof + 4, back + 60);
  body.add(hull, new THREE.SphereGeometry(12, 28, 8, 0, Math.PI * 2, 0, 0.8), -30, roof + 18, back + 60, Math.PI - 0.5);
  body.add(accent, cyl(0.4, 0.4, 11, 6), -30, roof + 12, back + 62, 0.45);
  for (let x = 24; x <= 40; x += 8) {
    body.add(dark, cyl(0.25, 0.25, 14 + x / 4, 6), x, roof + 7, back + 70);
    light(x, roof + 14.5 + x / 8, back + 70, 0xffffff, 1.6, x / 40);
  }
  for (let z = back + 4; z <= front - 4; z += 4) {
    for (const side of [-1, 1]) posts.push({ p: [side * (W / 2 - 1.5), roof + 1, z] });
  }
  for (const side of [-1, 1]) body.add(dark, box(0.25, 0.25, depth - 8), side * (W / 2 - 1.5), roof + 1.9, midZ);
  // 지붕과 바닥의 잔 구조물
  for (let i = 0; i < 260; i++) {
    const side = i % 2 ? 1 : -1;
    const x = (random() - 0.5) * (W - 14);
    const z = back + 6 + random() * (depth - 14);
    if (side > 0 && Math.abs(x) < 17 && z < back + 40) continue;
    greebles.push({ p: [x, side * (roof + 0.4), z], s: [1.5 + random() * 4, 0.6 + random() * 1.8, 1.5 + random() * 5] });
  }

  // ── 중심부와 후방 ──
  body.add(hull, cyl(26, 26, 40, 32), 0, 0, 8, HALF);
  body.add(hull, cyl(26, 16, 14, 32), 0, 0, -19, HALF);
  body.add(accent, torus(26.3, 1.2, 8, 48), 0, 0, 16);
  body.add(accent, torus(26.3, 1.2, 8, 48), 0, 0, -6);
  for (let i = 0; i < 90; i++) {
    const a = random() * Math.PI * 2;
    greebles.push({ p: [Math.cos(a) * 26.4, Math.sin(a) * 26.4, random() * 30 - 8], r: [0, 0, a + HALF], s: [2 + random() * 3, 1 + random() * 2, 2 + random() * 5] });
  }
  body.add(dark, cyl(7, 7, 214, 20), 0, 0, -130, HALF);
  for (let i = 0; i < 3; i++) {
    const z = -62 - i * 28;
    body.add(hull, cyl(14, 14, 22, 28), 0, 0, z, HALF);
    body.add(dark, torus(14.1, 1, 6, 36), 0, 0, z + 11);
    body.add(dark, torus(14.1, 1, 6, 36), 0, 0, z - 11);
    for (let k = 0; k < 20; k++) {
      const a = (k / 20) * Math.PI * 2;
      for (const dz of [-4, 4]) {
        if (random() < 0.3) continue;
        window_(k % 5 === 0 ? cool : warm, [Math.cos(a) * 14, Math.sin(a) * 14, z + dz], [0.5, 1.8, 2.8], [0, 0, a]);
      }
    }
  }
  for (const side of [-1, 1]) {
    body.add(hull, cyl(7, 7, 34), side * 28, 0, -150, 0, 0, HALF);
    body.add(hull, new THREE.SphereGeometry(11, 28, 18), side * 48, 0, -150);
    body.add(accent, torus(11.1, 0.8, 6, 36), side * 48, 0, -150, HALF);
  }

  // ── 도킹 암 ──
  const truss = (from: THREE.Vector3, to: THREE.Vector3, half: number, bays: number) => {
    const axis = to.clone().sub(from).normalize();
    const u = new THREE.Vector3(0, 0, 1).cross(axis);
    if (u.lengthSq() < 0.01) u.set(1, 0, 0);
    u.normalize();
    const v = axis.clone().cross(u);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const at = (t: number, c: number): [number, number, number] => from.clone().lerp(to, t)
      .addScaledVector(u, corners[c][0] * half).addScaledVector(v, corners[c][1] * half).toArray();
    for (let c = 0; c < 4; c++) {
      struts.push(strut(at(0, c), at(1, c), 0.7));
      for (let i = 0; i < bays; i++) {
        struts.push(strut(at(i / bays, c), at((i + 1) / bays, (c + 1) % 4), 0.35));
        struts.push(strut(at((i + 1) / bays, c), at((i + 1) / bays, (c + 1) % 4), 0.35));
      }
    }
  };
  /** 암 끝의 도킹 칼라. 정면(+Z)을 향한다 */
  const collar = (x: number, y: number, z: number) => {
    body.add(hull, cyl(8, 8, 12), x, y, z, HALF);
    body.add(dark, torus(7.2, 1.3, 10, 32), x, y, z + 6);
    body.add(hazard, torus(4.8, 0.6, 6, 32), x, y, z + 6.2);
    body.add(dark, new THREE.CircleGeometry(6.5, 32), x, y, z + 6.05);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      body.add(accent, box(1.4, 3, 4), x + Math.cos(a) * 8, y + Math.sin(a) * 8, z + 6, 0, 0, a - HALF);
      light(x + Math.cos(a) * 9.8, y + Math.sin(a) * 9.8, z + 7.5, 0x39ffb0, 1.5, i / 6);
    }
  };
  for (const side of [-1, 1]) {
    truss(new THREE.Vector3(side * W / 2, 0, 76), new THREE.Vector3(side * 96, 0, 76), 3, 4);
    collar(side * 102, 0, 78);
    body.add(dark, box(5, 3, 10), side * 96, 0, 73);
    truss(new THREE.Vector3(0, side * 7, -40), new THREE.Vector3(0, side * 100, -40), 3.6, 9);
    collar(0, side * 108, -38);
  }
  // 정박한 화물 모듈
  body.add(accent, cyl(9, 9, 30), 0, -108, -59, HALF);
  body.add(hull, cyl(5, 9, 8), 0, -108, -78, -HALF);
  for (const z of [-52, -60, -68]) body.add(dark, torus(9.1, 0.8, 6, 32), 0, -108, z);

  // ── 태양전지판 ──
  truss(new THREE.Vector3(-214, 0, -196), new THREE.Vector3(214, 0, -196), 2.4, 40);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const x = side * (58 + i * 42);
      for (const up of [-1, 1]) {
        body.add(solar, new THREE.BoxGeometry(37, 68, 0.8), x, up * 40, -196, 0.35);
        for (const edge of [-34, 0, 34]) {
          body.add(dark, box(38.4, 1.2, 1.4), x, up * 40 + edge * Math.cos(0.35), -196 + edge * Math.sin(0.35), 0.35);
        }
        body.add(dark, box(0.8, 76, 0.8), x, up * 38, -196.6, 0.35);
      }
    }
  }
  // 방열판
  for (const up of [-1, 1]) {
    for (let i = 0; i < 3; i++) body.add(accent, box(1, 44, 8), 0, up * 30, -214 - i * 10);
  }
  body.add(hull, cyl(10, 14, 16), 0, 0, -238, HALF);
  body.add(windowCool, torus(8, 0.8, 8, 32), 0, 0, -246.5);

  body.build(disposer, root);

  // ── 회전 거주 링 ──
  const ring = new THREE.Group();
  const spin = new Builder();
  const ringWarm: Placement[] = [];
  const ringCool: Placement[] = [];
  const R = RING_R;
  spin.add(dark, torus(R, 6, 10, 144), 0, 0, 0);
  spin.add(accent, torus(R + 11.6, 1, 6, 192), 0, 0, 0);
  spin.add(dark, torus(R - 11, 1.4, 6, 144), 0, 0, 8);
  spin.add(dark, torus(R - 11, 1.4, 6, 144), 0, 0, -8);
  const segments = 44;
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const big = i % 11 === 0;
    const len = ((Math.PI * 2 * R) / segments) * 0.86;
    spin.add(hull, box(big ? 28 : 20, len, big ? 26 : 18), c * R, s * R, 0, 0, 0, a);
    spin.add(dark, box(big ? 14 : 9, len * 0.6, big ? 29 : 20.6), c * R, s * R, 0, 0, 0, a);
    for (let k = -3; k <= 3; k++) {
      if (random() < 0.2) continue;
      const da = a + (k * 2.6) / R;
      for (const face of [-1, 1]) {
        const r = R + (big ? 10.4 : 7.4);
        ringWarm.push({ p: [Math.cos(da) * r, Math.sin(da) * r, face * (big ? 13.1 : 9.1)], r: [0, 0, da], s: [2.8, 1.6, 0.4] });
      }
      const inner = R - (big ? 14.1 : 10.1);
      (k % 2 ? ringWarm : ringCool).push({ p: [Math.cos(da) * inner, Math.sin(da) * inner, 0], r: [0, 0, da], s: [0.4, 1.6, 3] });
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const mid = (26 + R) / 2;
    spin.add(hull, cyl(4.2, 4.2, R - 30, 14), c * mid, s * mid, 0, 0, 0, a - HALF);
    spin.add(dark, cyl(6.4, 6.4, 14, 14), c * mid, s * mid, 0, 0, 0, a - HALF);
    spin.add(accent, box(1.4, R - 38, 1.4), c * mid, s * mid, 5.2, 0, 0, a - HALF);
    for (let r = 40; r < R - 16; r += 6) ringCool.push({ p: [c * r, s * r, 4.3], r: [0, 0, a], s: [1.8, 0.9, 0.3] });
  }
  spin.build(disposer, ring);
  root.add(ring);

  // ── 반복 부품(인스턴싱) ──
  const unit = () => new THREE.BoxGeometry(1, 1, 1);
  instances(disposer, root, unit(), windowWarm, warm, false, false);
  instances(disposer, root, unit(), windowCool, cool, false, false);
  instances(disposer, ring, unit(), windowWarm, ringWarm, false, false);
  instances(disposer, ring, unit(), windowCool, ringCool, false, false);
  instances(disposer, root, unit(), dark, struts);
  instances(disposer, root, unit(), dark, greebles);
  instances(disposer, root, new THREE.BoxGeometry(0.3, 2, 0.3), accent, posts, false);
  instances(disposer, root, new THREE.BoxGeometry(9, 2.6, 4.4), std({ metalness: 0.4, roughness: 0.6 }), cargo);
  instances(disposer, root, new THREE.OctahedronGeometry(1.6), dark, buoys, false);

  light(0, 114, -44, 0xff3020, 4, 0);
  light(0, -120, -44, 0xff3020, 4, 0.5);
  light(214, 0, -196, 0x30ff60, 4.5, 0.25);
  light(-214, 0, -196, 0xff3020, 4.5, 0.25);
  light(0, 0, -250, 0xffffff, 3.5, 0.75);
  const beacons = createBeacons(disposer, lights);
  root.add(beacons.points);

  const ringLights: typeof lights = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ringLights.push({ position: new THREE.Vector3(Math.cos(a) * (R + 16), Math.sin(a) * (R + 16), 0), color: 0xffb040, size: 3.2, phase: i / 16 });
  }
  const ringBeacons = createBeacons(disposer, ringLights);
  ring.add(ringBeacons.points);

  // 충돌은 구 여러 개로 근사한다. 격납고 입구와 그 앞은 비워 둔다
  root.updateMatrixWorld(true);
  const colliders: Sphere[] = [];
  const sphere = (x: number, y: number, z: number, radius: number) =>
    colliders.push({ center: new THREE.Vector3(x, y, z).applyMatrix4(root.matrixWorld), radius });
  /** 벽 두께 안을 구로 채운다 */
  const fillWall = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    const radius = Math.min(x1 - x0, y1 - y0, z1 - z0) / 2;
    const steps = (a: number, b: number) => {
      const n = Math.max(1, Math.ceil((b - a - radius * 2) / (radius * 1.4)) + 1);
      return Array.from({ length: n }, (_, i) => (n === 1 ? (a + b) / 2 : a + radius + (i / (n - 1)) * (b - a - radius * 2)));
    };
    for (const x of steps(x0, x1)) for (const y of steps(y0, y1)) for (const z of steps(z0, z1)) sphere(x, y, z, radius);
  };
  for (const side of [-1, 1]) {
    const x = [side * (mouthW / 2), side * (W / 2)].sort((a, b) => a - b);
    fillWall(x[0], x[1], -H / 2, H / 2, back, front);
    const y = [side * (mouthH / 2), side * (H / 2)].sort((a, b) => a - b);
    fillWall(-W / 2, W / 2, y[0], y[1], back, front);
    sphere(side * 102, 0, 78, 9);
    sphere(side * 76, 0, 76, 6);
    sphere(side * 48, 0, -150, 11);
    sphere(side * 28, 0, -150, 8);
    for (let d = 20; d <= 90; d += 12) sphere(0, side * d, -40, 6);
    sphere(0, side * 108, -38, 9);
    for (let x2 = 48; x2 <= 204; x2 += 18) {
      for (const y2 of [-56, -26, 26, 56]) sphere(side * x2, y2, -196 + y2 * 0.34, 15);
    }
  }
  fillWall(-mouthW / 2, mouthW / 2, -mouthH / 2, mouthH / 2, back, innerZ);
  sphere(0, roof + 8, back + 24, 14);
  sphere(0, 0, 8, 28);
  sphere(0, -108, -59, 16);
  for (let z = -24; z >= -236; z -= 14) sphere(0, 0, z, z > -130 ? 15 : 9);
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    sphere(Math.cos(a) * R, Math.sin(a) * R, 0, 13);
  }

  return {
    object: root,
    colliders,
    /** 격납고 입구 중앙(월드 좌표). 도킹 판정과 표지의 기준점이다 */
    entrance: new THREE.Vector3(0, 0, front).applyMatrix4(root.matrixWorld),
    update(time: number): void {
      ring.rotation.z = time * 0.035;
      beacons.uniforms.uTime.value = time;
      ringBeacons.uniforms.uTime.value = time;
    },
  };
}
