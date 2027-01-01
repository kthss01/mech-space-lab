import * as THREE from 'three';
import { Builder, instances, tiledBox, type Placement } from '../base/kit';
import type { Disposer } from '../world/common';
import { rng } from '../world/noise';
import { DECK, HULL_OPENING } from './layout';
import type { Materials } from './materials';

/*
 * 사출 마지막 장면에서 선체 밖에 보이는 전함.
 *
 * 외관 모델로 바꿔 끼우는 곳은 여기 한 곳이다. 좌표 규칙은 외관 모델과 같다:
 * 원점은 선체 중심, 로컬 +Z가 뱃머리, 사출구는 바닥 y=-6, 폭 20, 높이 16, 출구 면 z=+150.
 * createHull이 돌려주는 group에서 placeholder를 떼고 loadCarrierModel()의 결과를 add하면 된다.
 *   const model = await loadCarrierModel(); hull.swap(model);
 * 셰이더와 텍스처가 사출 도중에 올라가지 않도록 월드에 들어가기 전에 끼우는 편이 좋다.
 * 그림자는 드리우지 않는다. 마지막 1.7초에만 보이는데, 그 순간 그림자용 셰이더가 새로 컴파일되어 0.3초쯤 멈추기 때문이다.
 */
export function createHull(disposer: Disposer, mat: Materials) {
  const group = new THREE.Group();
  group.position.set(DECK.x, -HULL_OPENING.floor, DECK.exit - HULL_OPENING.z);
  const placeholder = new THREE.Group();
  buildPlaceholder(disposer, mat, placeholder);
  group.add(placeholder);
  return {
    group,
    /** 임시 뱃머리를 떼고 외관 모델을 끼운다 */
    swap(model: THREE.Object3D): void {
      placeholder.removeFromParent();
      model.traverse((o) => { o.castShadow = false; });
      group.add(model);
    },
  };
}

/** 팔각 단면: z, 반폭, 위, 아래, 모서리 깎기 */
type Ring = [z: number, half: number, top: number, bottom: number, cut: number];

/** 단면들을 이어 선체 겉면을 만든다. UV는 미터 단위 */
function loft(rings: Ring[], tile = 30): THREE.BufferGeometry {
  const outline = ([z, w, t, b, c]: Ring) => [
    [-w, b + c], [-w, t - c], [-w + c, t], [w - c, t], [w, t - c], [w, b + c], [w - c, b], [-w + c, b],
  ].map(([x, y]) => new THREE.Vector3(x, y, z));
  const pos: number[] = [];
  const uv: number[] = [];
  const edge = new THREE.Vector3();
  for (let r = 0; r < rings.length - 1; r++) {
    const a = outline(rings[r]);
    const b = outline(rings[r + 1]);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      const width = edge.subVectors(a[j], a[i]).length();
      const quad = [a[i], a[j], b[j], a[i], b[j], b[i]];
      const u = [0, width, width, 0, width, 0];
      quad.forEach((p, k) => {
        pos.push(p.x, p.y, p.z);
        uv.push(u[k] / tile, p.z / tile);
      });
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

/** 색인 없는 지오메트리끼리만 병합되므로 상자도 색인을 푼다 */
const box = (w: number, h: number, d: number, tile = 30) => tiledBox(w, h, d, tile).toNonIndexed();

function buildPlaceholder(disposer: Disposer, mat: Materials, parent: THREE.Object3D): void {
  const body = new Builder();
  const random = rng(97);
  const exit = HULL_OPENING.z;
  const y0 = HULL_OPENING.floor;
  const y1 = y0 + DECK.height;
  const half = DECK.width / 2;

  const front: Ring = [exit, 20, 16, -13, 6];
  body.add(mat.hull, loft([[20, 27, 21, -21, 9], [112, 28, 22, -22, 9], [138, 24, 19, -17, 7], front]), 0, 0, 0);
  // 사출구가 뚫린 앞면
  const [, w, t, b, c] = front;
  const face = new THREE.Shape([[-w, b + c], [-w + c, b], [w - c, b], [w, b + c], [w, t - c], [w - c, t], [-w + c, t], [-w, t - c]].map(([x, y]) => new THREE.Vector2(x, y)));
  face.holes.push(new THREE.Path([[-half, y0], [-half, y1], [half, y1], [half, y0]].map(([x, y]) => new THREE.Vector2(x, y))));
  body.add(mat.plate, new THREE.ShapeGeometry(face).toNonIndexed(), 0, 0, exit);

  // 사출구 테두리와 유도등
  for (const s of [-1, 1]) {
    body.add(mat.hazard, box(1.4, DECK.height + 2.8, 1.2, 3), s * (half + 0.7), (y0 + y1) / 2, exit + 0.5);
    body.add(mat.lamp, box(0.35, DECK.height - 1, 0.5), s * (half - 0.1), (y0 + y1) / 2, exit + 0.9);
    // 사출구 양옆으로 내민 뱃머리 갑각
    body.add(mat.hull, loft([[-22, 4.6, 12, -13, 2], [4, 3.6, 10, -11, 2], [13, 1.8, 4, -7, 1], [13.3, 1, 3, -6, 0.6], [13.35, 0.02, -1, -1.1, 0.01]], 26), s * 16.4, 0, exit);
    body.add(mat.frame, loft([[-20, 4.8, 3.6, 1.6, 0.3], [4, 3.85, 3.6, 1.6, 0.3], [11.5, 2.4, 2.8, 1.6, 0.3]]), s * 16.4, 0, exit);
    body.add(mat.red, loft([[-20, 4.7, 7.4, 6.5, 0.2], [4, 3.75, 7, 6.2, 0.2]]), s * 16.4, 0, exit);
    body.add(mat.battle, box(0.25, 5, 0.3), s * 16.4, -2, exit + 13.4);
    // 옆구리 장갑판
    for (let i = 0; i < 4; i++) body.add(i % 2 ? mat.hull : mat.plate, box(1.6, 15, 18), s * 28.4, -1, 104 - i * 21);
    body.add(mat.frame, box(1.2, 1.6, 90), s * 28.9, 8, 68);
  }
  body.add(mat.hazard, box(DECK.width + 2.8, 1.4, 1.2, 3), 0, y1 + 0.7, exit + 0.5);
  body.add(mat.frame, box(DECK.width + 2.8, 1.6, 6), 0, y0 - 0.9, exit + 2);
  body.add(mat.lamp, box(DECK.width - 2, 0.3, 0.4), 0, y0 + 0.1, exit + 4.8);
  // 윗갑판 층과 포탑
  body.add(mat.hull, box(30, 5, 40), 0, 24, 88);
  body.add(mat.plate, box(20, 5, 30), 0, 29, 78);
  body.add(mat.frame, box(12, 9, 14), 0, 35, 70);
  body.add(mat.lamp, box(11, 0.7, 0.3), 0, 37, 77.2);
  for (const [x, y, z] of [[0, 21.5, 122], [-17, 21, 98], [17, 21, 98]] as const) {
    body.add(mat.frame, new THREE.CylinderGeometry(3.4, 3.8, 1.6, 20).toNonIndexed(), x, y, z);
    body.add(mat.plate, box(5, 2.6, 6.4, 6), x, y + 2, z);
    for (const dx of [-1.1, 1.1]) body.add(mat.steel, new THREE.CylinderGeometry(0.32, 0.4, 11, 12).toNonIndexed(), x + dx, y + 2.3, z + 8, Math.PI / 2 - 0.08);
  }
  // 아래턱
  body.add(mat.plate, box(22, 5, 30), 0, -17, exit - 16, 0.12);
  body.build(disposer, parent, false, true);

  // 표면 기계와 창문
  const greebles: Placement[] = [];
  const windows: Placement[] = [];
  for (let i = 0; i < 170; i++) {
    const s = random() < 0.5 ? -1 : 1;
    if (i % 3) greebles.push({ p: [s * (28 + random() * 0.8), -11 + random() * 24, 30 + random() * 84], s: [1 + random(), 0.6 + random() * 2.6, 1 + random() * 5] });
    else greebles.push({ p: [s * random() * 17, 22 + random() * 0.4, 30 + random() * 90], s: [1 + random() * 3, 0.8 + random(), 1 + random() * 4] });
  }
  for (const s of [-1, 1]) for (const y of [11, -11]) for (let z = 34; z < 108; z += 2.2) if (random() > 0.35) windows.push({ p: [s * 28.05, y, z], s: [0.3, 0.3, 0.9] });
  instances(disposer, parent, new THREE.BoxGeometry(1, 1, 1), mat.frame, greebles, false);
  instances(disposer, parent, new THREE.BoxGeometry(1, 1, 1), mat.lamp, windows, false, false);
}
