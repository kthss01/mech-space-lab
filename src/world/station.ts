import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Sphere } from './asteroids';
import { createBeacons, Disposer } from './common';
import { rng } from './noise';

/** 재질별로 지오메트리를 모아 한 번에 병합한다(드로우콜 절약) */
class Builder {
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

  build(disposer: Disposer, parent: THREE.Object3D, shadows = true): void {
    for (const [material, list] of this.buckets) {
      const mesh = new THREE.Mesh(disposer.add(mergeGeometries(list)), material);
      mesh.castShadow = mesh.receiveShadow = shadows;
      parent.add(mesh);
      for (const g of list) g.dispose();
    }
    this.buckets.clear();
  }
}

function canvasTexture(disposer: Disposer, size: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!);
  const texture = disposer.add(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

export function createStation(disposer: Disposer, position: THREE.Vector3, facing: THREE.Vector3) {
  const random = rng(7);
  const hullMap = canvasTexture(disposer, 256, (g) => {
    g.fillStyle = '#b9bfc8';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 160; i++) {
      const v = 140 + Math.floor(random() * 80);
      g.fillStyle = `rgb(${v},${v + 3},${v + 9})`;
      g.fillRect(Math.floor(random() * 16) * 16, Math.floor(random() * 16) * 16, 16 * (1 + Math.floor(random() * 3)), 16);
    }
    g.strokeStyle = 'rgba(30,35,45,0.55)';
    for (let i = 0; i <= 256; i += 32) {
      g.strokeRect(i, -1, 0.5, 258);
      g.strokeRect(-1, i, 258, 0.5);
    }
  });
  const solarMap = canvasTexture(disposer, 256, (g) => {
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
  const hull = std({ map: hullMap, metalness: 0.65, roughness: 0.42 });
  const dark = std({ color: 0x3a404b, metalness: 0.7, roughness: 0.5 });
  const accent = std({ color: 0xc86a2a, metalness: 0.4, roughness: 0.45 });
  const solar = std({ map: solarMap, metalness: 0.55, roughness: 0.22, emissive: 0x050a1c });
  const windowWarm = disposer.add(new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.9, 1.0) }));
  const windowCool = disposer.add(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 1.8, 2.6) }));

  const cyl = (r0: number, r1: number, h: number, seg = 24, open = false) => new THREE.CylinderGeometry(r0, r1, h, seg, 1, open);
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const torus = (r: number, t: number, ts: number, rs: number) => new THREE.TorusGeometry(r, t, ts, rs);
  const HALF = Math.PI / 2;

  const root = new THREE.Group();
  root.position.copy(position);
  // 고리 면(로컬 XY)이 비스듬히 스폰을 향하게 한다
  root.lookAt(facing);
  root.rotateY(-0.5);
  root.rotateX(0.22);

  const body = new Builder();
  // 중심축
  body.add(dark, cyl(6, 6, 170), 0, 0, -15, HALF);
  body.add(hull, cyl(20, 20, 34, 32), 0, 0, 0, HALF);
  body.add(hull, cyl(12, 20, 12, 32), 0, 0, 23, HALF);
  body.add(hull, cyl(20, 14, 10, 32), 0, 0, -22, HALF);
  body.add(accent, torus(20.3, 1.1, 8, 48), 0, 0, 10);
  body.add(accent, torus(20.3, 1.1, 8, 48), 0, 0, -10);
  // 전방 도킹 베이
  body.add(hull, cyl(10, 10, 16), 0, 0, 37, HALF);
  body.add(dark, torus(11, 2.2, 10, 32), 0, 0, 46);
  body.add(windowCool, torus(8, 0.45, 6, 32), 0, 0, 45.4);
  body.add(dark, new THREE.CircleGeometry(9, 32), 0, 0, 45.2);
  // 후방 거주 모듈
  for (let i = 0; i < 3; i++) {
    const z = -44 - i * 24;
    body.add(hull, cyl(11.5, 11.5, 18), 0, 0, z, HALF);
    body.add(dark, torus(11.6, 0.9, 6, 32), 0, 0, z + 9);
    body.add(dark, torus(11.6, 0.9, 6, 32), 0, 0, z - 9);
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      body.add(k % 5 === 0 ? windowCool : windowWarm, box(0.5, 1.8, 2.6), Math.cos(a) * 11.5, Math.sin(a) * 11.5, z + (k % 2) * 4 - 2, 0, 0, a);
    }
  }
  for (const side of [-1, 1]) {
    body.add(hull, cyl(6, 6, 30), side * 25, 0, -68, 0, 0, HALF);
    body.add(hull, new THREE.SphereGeometry(8.5, 24, 16), side * 42, 0, -68);
    body.add(accent, torus(8.6, 0.7, 6, 32), side * 42, 0, -68, HALF);
  }
  // 태양전지판: 축 뒤쪽에서 양옆으로 뻗는다
  body.add(dark, cyl(1.8, 1.8, 290, 10), 0, 0, -96, 0, 0, HALF);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const x = side * (66 + i * 33);
      for (const up of [-1, 1]) {
        body.add(solar, box(29, 52, 0.8), x, up * 30, -96, 0.35);
        body.add(dark, box(30.4, 1.2, 1.4), x, up * 30 + 26 * Math.cos(0.35), -96 + 26 * Math.sin(0.35), 0.35);
        body.add(dark, box(30.4, 1.2, 1.4), x, up * 30 - 26 * Math.cos(0.35), -96 - 26 * Math.sin(0.35), 0.35);
        body.add(dark, box(0.8, 56, 0.8), x, up * 29, -96, 0.35);
      }
    }
  }
  // 방열판과 안테나
  for (const up of [-1, 1]) {
    body.add(accent, box(1, 30, 16), 0, up * 26, -116);
    body.add(dark, cyl(0.5, 0.9, 46, 8), 0, up * 40, 4);
    body.add(dark, box(9, 0.6, 0.6), 0, up * 55, 4);
    body.add(dark, box(6, 0.6, 0.6), 0, up * 61, 4);
  }
  body.add(dark, cyl(1, 1, 14, 8), 0, 17, -40);
  body.add(hull, new THREE.SphereGeometry(13, 24, 8, 0, Math.PI * 2, 0, 0.75), 0, 34, -40, Math.PI);
  for (let i = 0; i < 70; i++) {
    const a = random() * Math.PI * 2;
    const z = random() * 30 - 15;
    body.add(random() < 0.5 ? dark : hull, box(2 + random() * 3, 1 + random() * 2, 2 + random() * 5), Math.cos(a) * 20.4, Math.sin(a) * 20.4, z, 0, 0, a + HALF);
  }
  body.build(disposer, root);

  // 회전 거주 링
  const ring = new THREE.Group();
  const spin = new Builder();
  const R = 108;
  spin.add(dark, torus(R, 5, 10, 120), 0, 0, 0);
  spin.add(accent, torus(R + 9.6, 0.9, 6, 160), 0, 0, 0);
  spin.add(dark, torus(R - 9, 1.2, 6, 120), 0, 0, 7);
  spin.add(dark, torus(R - 9, 1.2, 6, 120), 0, 0, -7);
  const segments = 36;
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const big = i % 6 === 0;
    const len = ((Math.PI * 2 * R) / segments) * 0.86;
    spin.add(hull, box(big ? 24 : 17, len, big ? 22 : 15), c * R, s * R, 0, 0, 0, a);
    spin.add(dark, box(big ? 12 : 8, len * 0.6, big ? 25 : 17.5), c * R, s * R, 0, 0, 0, a);
    for (let k = -2; k <= 2; k++) {
      if (random() < 0.18) continue;
      const da = a + (k * 2.8) / R;
      // 앞뒤 면과 안쪽 면의 창문
      for (const face of [-1, 1]) {
        const r = R + (big ? 8.8 : 6.2);
        spin.add(windowWarm, box(2.6, 1.6, 0.4), Math.cos(da) * r, Math.sin(da) * r, face * (big ? 11.1 : 7.6), 0, 0, da);
      }
      const inner = R - (big ? 12.1 : 8.6);
      spin.add(k % 2 ? windowWarm : windowCool, box(0.4, 1.6, 3), Math.cos(da) * inner, Math.sin(da) * inner, 0, 0, 0, da);
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const mid = (20 + R) / 2;
    spin.add(hull, cyl(3.4, 3.4, R - 22, 12), c * mid, s * mid, 0, 0, 0, a - HALF);
    spin.add(dark, cyl(5.2, 5.2, 12, 12), c * mid, s * mid, 0, 0, 0, a - HALF);
    spin.add(accent, box(1.2, R - 30, 1.2), c * mid, s * mid, 4.2, 0, 0, a - HALF);
  }
  spin.build(disposer, ring);
  root.add(ring);

  const lights: { position: THREE.Vector3; color: number; size: number; phase: number }[] = [];
  const light = (x: number, y: number, z: number, color: number, size: number, phase: number) =>
    lights.push({ position: new THREE.Vector3(x, y, z), color, size, phase });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    light(Math.cos(a) * 11, Math.sin(a) * 11, 48.5, 0x39ffb0, 1.8, i / 16);
  }
  light(0, 63, 4, 0xff3020, 4, 0);
  light(0, -63, 4, 0xff3020, 4, 0.5);
  light(147, 0, -96, 0x30ff60, 4, 0.25);
  light(-147, 0, -96, 0xff3020, 4, 0.25);
  light(0, 0, -103, 0xffffff, 3, 0.75);
  const beacons = createBeacons(disposer, lights);
  root.add(beacons.points);

  const ringLights: typeof lights = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ringLights.push({ position: new THREE.Vector3(Math.cos(a) * (R + 14), Math.sin(a) * (R + 14), 0), color: 0xffb040, size: 3, phase: i / 12 });
  }
  const ringBeacons = createBeacons(disposer, ringLights);
  ring.add(ringBeacons.points);

  // 충돌은 구 여러 개로 근사한다
  root.updateMatrixWorld(true);
  const colliders: Sphere[] = [];
  const sphere = (x: number, y: number, z: number, radius: number) =>
    colliders.push({ center: new THREE.Vector3(x, y, z).applyMatrix4(root.matrixWorld), radius });
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2;
    sphere(Math.cos(a) * R, Math.sin(a) * R, 0, 12);
  }
  sphere(0, 0, 0, 23);
  sphere(0, 0, 36, 13);
  for (let z = -20; z >= -96; z -= 12) sphere(0, 0, z, 13);
  for (const side of [-1, 1]) {
    sphere(side * 42, 0, -68, 9);
    sphere(side * 24, 0, -68, 7);
    for (let x = 60; x <= 144; x += 14) {
      for (const y of [-42, -18, 18, 42]) sphere(side * x, y, -96 + y * 0.34, 12);
    }
  }

  return {
    object: root,
    colliders,
    update(time: number): void {
      ring.rotation.z = time * 0.035;
      beacons.uniforms.uTime.value = time;
      ringBeacons.uniforms.uTime.value = time;
    },
  };
}
