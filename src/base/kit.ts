import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Disposer } from '../world/common';

/** 우주 기지 외관과 내부가 함께 쓰는 모델링 도구 */

/** 재질별로 지오메트리를 모아 한 번에 병합한다(드로우콜 절약) */
export class Builder {
  private buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private matrix = new THREE.Matrix4();
  private quat = new THREE.Quaternion();
  private euler = new THREE.Euler();

  add(material: THREE.Material, geometry: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
    this.quat.setFromEuler(this.euler.set(rx, ry, rz));
    geometry.applyMatrix4(this.matrix.compose(new THREE.Vector3(x, y, z), this.quat, new THREE.Vector3(1, 1, 1)));
    let list = this.buckets.get(material);
    if (!list) this.buckets.set(material, (list = []));
    list.push(geometry);
  }

  build(disposer: Disposer, parent: THREE.Object3D, cast = true, receive = true): void {
    for (const [material, list] of this.buckets) {
      const mesh = new THREE.Mesh(disposer.add(mergeGeometries(list)), material);
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      parent.add(mesh);
      for (const g of list) g.dispose();
    }
    this.buckets.clear();
  }
}

/** UV를 미터 단위로 맞춘 상자. 크기가 달라도 텍스처 무늬 크기가 같다 */
export function tiledBox(w: number, h: number, d: number, tile = 12): THREE.BoxGeometry {
  const geometry = new THREE.BoxGeometry(w, h, d);
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  // 면 순서: +x, -x, +y, -y, +z, -z (면마다 정점 4개)
  const sizes = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let face = 0; face < 6; face++) {
    for (let v = 0; v < 4; v++) {
      const i = face * 4 + v;
      uv.setXY(i, (uv.getX(i) * sizes[face][0]) / tile, (uv.getY(i) * sizes[face][1]) / tile);
    }
  }
  return geometry;
}

export interface Placement {
  p: [number, number, number];
  r?: [number, number, number];
  s?: [number, number, number];
  color?: number;
}

/** 반복 부품을 InstancedMesh 하나로 그린다 */
export function instances(
  disposer: Disposer, parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material,
  list: Placement[], cast = true, receive = true,
): THREE.InstancedMesh {
  const mesh = disposer.add(new THREE.InstancedMesh(disposer.add(geometry), material, list.length));
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  list.forEach((it, i) => {
    dummy.position.set(...it.p);
    dummy.rotation.set(...(it.r ?? [0, 0, 0]));
    dummy.scale.set(...(it.s ?? [1, 1, 1]));
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (it.color !== undefined) mesh.setColorAt(i, color.setHex(it.color));
  });
  mesh.computeBoundingSphere();
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  parent.add(mesh);
  return mesh;
}

/** 두 점을 잇는 막대의 배치값(길이 1짜리 +Y 지오메트리용) */
export function strut(a: [number, number, number], b: [number, number, number], thickness: number): Placement {
  const va = new THREE.Vector3(...a);
  const dir = new THREE.Vector3(...b).sub(va);
  const length = dir.length();
  const euler = new THREE.Euler().setFromQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()),
  );
  const mid = va.addScaledVector(dir, length / 2);
  return { p: [mid.x, mid.y, mid.z], r: [euler.x, euler.y, euler.z], s: [thickness, length, thickness] };
}

export function canvasTexture(
  disposer: Disposer, width: number, height: number, draw: (g: CanvasRenderingContext2D) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = disposer.add(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** 패널 이음매와 볼트가 있는 선체/벽 텍스처 */
export function panelTexture(disposer: Disposer, random: () => number, tone = 178): THREE.CanvasTexture {
  return canvasTexture(disposer, 512, 512, (g) => {
    g.fillStyle = `rgb(${tone},${tone + 5},${tone + 13})`;
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 90; i++) {
      const v = tone - 30 + Math.floor(random() * 60);
      g.fillStyle = `rgb(${v},${v + 4},${v + 11})`;
      g.fillRect(Math.floor(random() * 8) * 64, Math.floor(random() * 8) * 64, 64 * (1 + Math.floor(random() * 2)), 64);
    }
    g.strokeStyle = 'rgba(25,30,40,0.65)';
    g.lineWidth = 2;
    for (let i = 0; i <= 512; i += 128) {
      g.strokeRect(i, -2, 0.5, 516);
      g.strokeRect(-2, i, 516, 0.5);
    }
    g.fillStyle = 'rgba(30,36,48,0.6)';
    for (let x = 12; x < 512; x += 128) {
      for (let y = 12; y < 512; y += 128) {
        for (const [dx, dy] of [[0, 0], [104, 0], [0, 104], [104, 104]]) g.fillRect(x + dx, y + dy, 4, 4);
      }
    }
    // 통풍구
    for (let i = 0; i < 7; i++) {
      const x = Math.floor(random() * 7) * 64 + 14;
      const y = Math.floor(random() * 7) * 64 + 16;
      for (let k = 0; k < 5; k++) g.fillRect(x, y + k * 7, 38, 3);
    }
  });
}

/** 노랑·검정 경고 줄무늬 */
export function hazardTexture(disposer: Disposer): THREE.CanvasTexture {
  return canvasTexture(disposer, 128, 128, (g) => {
    g.fillStyle = '#d9a21b';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#17181c';
    for (let x = -128; x < 128; x += 64) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + 32, 0);
      g.lineTo(x + 160, 128);
      g.lineTo(x + 128, 128);
      g.fill();
    }
  });
}

/** 글자 간판. 배경이 어두워 발광 재질에 그대로 쓸 수 있다 */
export function signTexture(disposer: Disposer, title: string, sub: string, color = '#7fe4ff'): THREE.CanvasTexture {
  return canvasTexture(disposer, 1024, 192, (g) => {
    g.fillStyle = '#0b1220';
    g.fillRect(0, 0, 1024, 192);
    g.strokeStyle = color;
    g.lineWidth = 6;
    g.strokeRect(10, 10, 1004, 172);
    g.fillStyle = color;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 88px sans-serif';
    g.fillText(title, 512, sub ? 78 : 98, 960);
    if (sub) {
      g.font = '40px sans-serif';
      g.fillText(sub, 512, 148, 960);
    }
  });
}
