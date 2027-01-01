import * as THREE from 'three';
import { instances, strut, tiledBox, type Placement } from '../base/kit';
import { rng } from '../world/noise';
import type { Context } from './context';
import { createPlatform } from './hangar';
import { DECK, ELEVATOR } from './layout';
import { signPlane } from './materials';

const HALF = Math.PI / 2;
const SIDES = [-1, 1] as const;
/** 사출 셔틀 윗면의 높이 */
export const SHUTTLE_TOP = 0.35;
/** 승강기 통로의 깊이 */
export const PIT = 14;

/** 사출 연출이 움직이는 부품 */
export interface DeckRig {
  platform: THREE.Object3D;
  shuttle: THREE.Object3D;
  /** 발 네 모서리를 무는 고정쇠. feet는 셔틀 기준 발의 (x, z), close 0..1 */
  setClamps(feet: readonly THREE.Vector2[], half: number, close: number): void;
  setDoor(open: number): void;
  setDeflector(up: number): void;
  /** 신호등과 유도등: reach까지 켜지고, 사출 중에는 z를 따라 전자기 코일이 빛난다 */
  setLights(stage: number, reach: number, go: boolean, z: number, time: number): void;
}

/** 사출 갑판: 승강기가 올라오는 발진실과 뱃머리로 뻗은 좁은 사출 통로 */
export function createDeck(ctx: Context): DeckRig {
  const { disposer, root, mat, shell, body, struts, braces, lamps, battle, boxes, part } = ctx;
  const random = rng(29);
  const { rear, mouth, chamberWidth: CW, chamberHeight: CH, width: W, height: H, door: DOOR, exit: EXIT } = DECK;
  const ew = ELEVATOR.width;
  const ed = ELEVATOR.depth;

  // ── 발진실 ──
  const chamber = mouth - rear;
  const mid = (mouth + rear) / 2;
  for (const s of SIDES) {
    shell.add(mat.plate, tiledBox((CW - ew) / 2 + 1, 1, chamber), s * (ew / 2 + (CW - ew) / 4 + 0.5), -0.5, mid);
    shell.add(mat.wall, tiledBox(1, CH, chamber), s * (CW / 2 + 0.5), CH / 2, mid);
    shell.add(mat.wall, tiledBox(1, 9, chamber), s * (CW / 2 - 2.6), CH - 2.6, mid, 0, 0, s * (Math.PI / 4));
    // 승강기 통로 벽
    shell.add(mat.plate, tiledBox(1, PIT, ed, 6), s * (ew / 2 + 0.5), -PIT / 2 - 1, 0);
    shell.add(mat.plate, tiledBox(ew, PIT, 1, 6), 0, -PIT / 2 - 1, s * (ed / 2 + 0.5));
    for (let y = -3; y > -PIT; y -= 3.5) lamps.push({ p: [s * (ew / 2 - 0.1), y, 0], s: [0.12, 0.25, ed - 4] });
    body.add(mat.hazard, tiledBox(0.7, 0.08, ed + 1.4, 2), s * (ew / 2 + 0.4), 0.02, 0);
    body.add(mat.hazard, tiledBox(ew, 0.08, 0.7, 2), 0, 0.02, s * (ed / 2 + 0.4));
    // 벽면: 기둥, 배관, 통로, 조명
    for (let z = rear + 3; z < mouth; z += 8) {
      body.add(mat.frame, tiledBox(1.4, CH, 1.3), s * (CW / 2 - 0.5), CH / 2, z);
      battle.push({ p: [s * (CW / 2 - 1.25), 8, z], s: [0.1, 3.4, 0.35] });
      struts.push(strut([s * (CW / 2 - 1), 13, z], [s * 8, CH - 0.4, z], 0.5));
      for (let k = 0; k < 7; k++) boxes.push({ p: [s * (CW / 2 - 0.2), 1 + random() * 11, z + 1.5 + random() * 5], s: [0.7 + random() * 0.6, 0.6 + random() * 2, 0.8 + random() * 2] });
    }
    for (const [y, r, m] of [[11.4, 0.4, mat.steel], [10.5, 0.24, mat.red]] as const) body.add(m, new THREE.CylinderGeometry(r, r, chamber, 10), s * (CW / 2 - 0.9), y, mid, HALF);
    body.add(mat.frame, tiledBox(1.8, 0.2, chamber), s * (CW / 2 - 1.4), 5, mid);
    body.add(mat.yellow, new THREE.BoxGeometry(0.08, 0.08, chamber), s * (CW / 2 - 2.2), 6.1, mid);
    for (let z = rear + 1; z < mouth; z += 2.5) ctx.posts.push({ p: [s * (CW / 2 - 2.2), 5.1, z] });
    lamps.push({ p: [s * 8.2, CH - 0.5, mid], s: [0.9, 0.12, chamber - 6] });
    // 통로 입구를 좁히는 격벽
    shell.add(mat.hull, tiledBox((CW - W) / 2, CH, 1.4, 7), s * (W / 2 + (CW - W) / 4), CH / 2, mouth + 0.7);
    body.add(mat.hazard, tiledBox(0.8, H, 0.3, 2), s * (W / 2 + 0.4), H / 2, mouth - 0.1);
  }
  for (const [z0, z1] of [[rear, -ed / 2], [ed / 2, mouth]]) shell.add(mat.plate, tiledBox(ew, 1, z1 - z0), 0, -0.5, (z0 + z1) / 2);
  shell.add(mat.frame, tiledBox(CW, 1, chamber), 0, CH + 0.5, mid);
  shell.add(mat.wall, tiledBox(CW, CH, 1), 0, CH / 2, rear - 0.5);
  shell.add(mat.hull, tiledBox(W, CH - H, 1.4, 7), 0, H + (CH - H) / 2, mouth + 0.7);
  body.add(mat.hazard, tiledBox(W, 0.8, 0.3, 2), 0, H + 0.4, mouth - 0.1);
  body.add(mat.sign, signPlane(7, 13), 0, H + 2.4, mouth - 0.1, 0, Math.PI);
  // 뒷벽의 냉각 팬
  for (const x of [-7.5, 0, 7.5]) {
    body.add(mat.frame, new THREE.TorusGeometry(2.7, 0.35, 8, 28), x, 9, rear + 0.2);
    for (let i = 0; i < 5; i++) body.add(mat.steel, new THREE.BoxGeometry(5, 0.4, 0.15), x, 9, rear + 0.2, 0.5, 0, (i * Math.PI) / 5);
  }

  // ── 사출 통로 ──
  // 안쪽은 비행선 날개가 지나가도록 조금 넓고, 출구 틀에서 폭 20m, 높이 16m로 좁아진다
  const tunnel = EXIT - mouth;
  const tm = (EXIT + mouth) / 2;
  const IW = W + 3;
  shell.add(mat.plate, tiledBox(IW, 1, tunnel), 0, -0.5, tm);
  shell.add(mat.frame, tiledBox(IW, 1, tunnel), 0, H + 1.1, tm);
  for (const s of SIDES) {
    shell.add(mat.wall, tiledBox(1, H + 1, tunnel), s * (IW / 2 + 0.5), H / 2, tm);
    body.add(mat.hull, tiledBox(0.5, 2.4, tunnel - 8, 6), s * (IW / 2 - 0.25), 9.6, tm - 4);
    body.add(mat.red, tiledBox(0.3, 0.35, tunnel - 8), s * (IW / 2 - 0.6), 11, tm - 4);
    body.add(mat.steel, new THREE.CylinderGeometry(0.3, 0.3, tunnel - 8, 10), s * (IW / 2 - 0.6), 13.4, tm - 4, HALF);
    body.add(mat.hazard, tiledBox(0.3, 0.7, tunnel - 8, 2), s * (IW / 2 - 0.15), 0.9, tm - 4);
    // 출구 틀
    body.add(mat.hazard, tiledBox(1.6, H, 2, 3), s * (W / 2 + 0.8), H / 2, EXIT - 1);
    body.add(mat.lamp, new THREE.BoxGeometry(0.3, H - 1, 0.4), s * (W / 2 - 0.05), H / 2, EXIT - 0.5);
  }
  body.add(mat.hazard, tiledBox(W + 3, 1, 2, 3), 0, H + 0.5, EXIT - 1);
  for (let z = mouth + 5; z < DOOR - 2; z += 6) {
    for (const s of SIDES) {
      body.add(mat.frame, tiledBox(1.2, H, 1.2), s * (IW / 2 - 0.4), H / 2, z);
      braces.push(strut([s * (IW / 2 - 0.4), H - 4, z], [s * (IW / 2 - 4.4), H, z], 0.6));
    }
    body.add(mat.frame, tiledBox(IW, 0.9, 1.2), 0, H + 0.2, z);
    lamps.push({ p: [0, H - 0.3, z], s: [5, 0.12, 0.4] });
  }

  // 레일: 승강기 앞에서 출구까지
  const railLength = EXIT - ed / 2;
  for (const s of SIDES) {
    body.add(mat.steel, tiledBox(0.4, 0.12, railLength), s * 2.4, 0.05, ed / 2 + railLength / 2);
    body.add(mat.frame, tiledBox(0.9, 0.5, railLength), s * 3.5, 0.25, ed / 2 + railLength / 2);
  }

  // 켜고 끄는 빛: 레일 사이 전자기 코일, 통로 옆 유도등
  const glow = disposer.add(new THREE.MeshBasicMaterial());
  const guideList: Placement[] = [];
  for (let z = -13; z < EXIT - 1; z += 2) guideList.push({ p: [0, 0.07, z], s: [4, 0.06, 0.7], color: 0x05080a });
  const coils = guideList.length;
  for (let z = mouth + 5; z < DOOR - 2; z += 6) for (const s of SIDES) guideList.push({ p: [s * (IW / 2 - 1.05), 5.2, z], s: [0.16, 5, 0.5], color: 0x0c0806 });
  const guides = instances(disposer, root, new THREE.BoxGeometry(1, 1, 1), glow, guideList, false, false);

  // 사출 자리 양옆의 신호탑(다섯 단)
  const signalList: Placement[] = [];
  for (const s of SIDES) {
    body.add(mat.frame, tiledBox(1.5, 7.6, 0.9), s * 8.2, 3.8, 14.6);
    body.add(mat.yellow, tiledBox(1.8, 0.5, 1.4), s * 8.2, 0.25, 14.6);
    for (let i = 0; i < 5; i++) for (const e of SIDES) signalList.push({ p: [s * 8.2, 1.6 + i * 1.25, 14.6 + e * 0.5], r: [HALF, 0, 0], color: 0x1a0c08 });
  }
  const signals = instances(disposer, root, new THREE.CylinderGeometry(0.46, 0.46, 0.12, 20), glow, signalList, false, false);

  // ── 움직이는 것 ──
  const platform = createPlatform(ctx);
  root.add(platform);

  const shuttle = new THREE.Group();
  part(mat.frame, tiledBox(6.4, SHUTTLE_TOP - 0.05, 7.6, 4), shuttle, 0, SHUTTLE_TOP / 2);
  for (const e of SIDES) {
    part(mat.hazard, tiledBox(6.4, SHUTTLE_TOP, 0.5, 1.5), shuttle, 0, SHUTTLE_TOP / 2 + 0.01, e * 3.9);
    part(mat.cyan, new THREE.BoxGeometry(0.12, 0.1, 6.4), shuttle, e * 3.22, SHUTTLE_TOP / 2);
  }
  root.add(shuttle);
  const clamps = Array.from({ length: 4 }, () => {
    const g = new THREE.Group();
    part(mat.yellow, tiledBox(1.7, 0.6, 0.6), g, 0, 0.3, 0.3);
    part(mat.steel, tiledBox(1.5, 0.28, 0.6), g, 0, 0.62, -0.1);
    part(mat.amber, new THREE.BoxGeometry(0.9, 0.08, 0.1), g, 0, 0.45, 0.62);
    g.position.y = SHUTTLE_TOP;
    shuttle.add(g);
    return g;
  });

  const doors = SIDES.map((s) => {
    const door = new THREE.Group();
    door.position.z = DOOR;
    part(mat.hull, tiledBox(IW / 2, H + 1, 1.6, 7), door, (s * IW) / 4, H / 2);
    for (const y of [3, 8, 13]) part(mat.frame, tiledBox(IW / 2 - 1, 0.9, 2.2), door, (s * IW) / 4, y);
    part(mat.hazard, tiledBox(1.1, H + 1, 2.3, 2), door, s * 0.56, H / 2);
    root.add(door);
    return { door, s };
  });

  const deflector = new THREE.Group();
  deflector.position.set(0, 0.05, -ed / 2 - 1.5);
  part(mat.steel, tiledBox(13, 0.35, 6, 4), deflector, 0, 0, -3);
  part(mat.hazard, tiledBox(13, 0.4, 0.5, 2), deflector, 0, 0, -5.8);
  root.add(deflector);

  const color = new THREE.Color();
  return {
    platform, shuttle,
    setClamps(feet, half, close) {
      clamps.forEach((c, i) => {
        const foot = feet[i >> 1];
        const e = i % 2 ? 1 : -1;
        c.position.x = foot.x;
        c.position.z = foot.y + e * (half + 0.9 * (1 - close));
        c.rotation.y = e > 0 ? 0 : Math.PI;
        c.rotation.x = 0;
      });
    },
    setDoor(open) {
      for (const { door, s } of doors) door.position.x = s * open * (IW / 2 + 0.6);
    },
    setDeflector(up) {
      deflector.rotation.x = -0.95 * up;
    },
    setLights(stage, reach, go, z, time) {
      guideList.forEach((g, i) => {
        const gz = g.p[2];
        if (i < coils) {
          // 셔틀이 지나는 자리의 코일이 밝게 터지고 뒤로 식는다
          const behind = z - gz;
          const pulse = go && behind > -5 ? Math.exp(-Math.max(0, behind) * 0.07) : 0;
          const on = gz < reach ? 0.2 + 0.12 * Math.sin(gz * 0.5 - time * 9) : 0.015;
          color.setRGB(0.3 * on + 1.4 * pulse, 1.3 * on + 2.4 * pulse, 2 * on + 3.6 * pulse);
        } else if (gz > reach) color.setRGB(0.03, 0.012, 0.008);
        else if (go) color.setRGB(0.12, 1.7, 0.8);
        else if (reach - gz < 8 && stage < 5) color.setRGB(3.2, 2.9, 2.4);
        else color.setRGB(1.9, 0.5, 0.04);
        guides.setColorAt(i, color);
      });
      guides.instanceColor!.needsUpdate = true;
      signalList.forEach((_, i) => {
        const level = Math.floor((i % 10) / 2);
        if (go) color.setRGB(0.08, 1.7, 0.45);
        else if (level < stage) color.setRGB(1.9, level > 2 ? 0.62 : 0.07, 0.03);
        else color.setRGB(0.06, 0.02, 0.015);
        signals.setColorAt(i, color);
      });
      signals.instanceColor!.needsUpdate = true;
    },
  };
}
