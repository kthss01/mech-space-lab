import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Sphere } from './asteroids';
import { createBeacons, createCrystalMaterial, Disposer } from './common';
import type { HeightFn } from './heightfield';
import { noise2, rng, smoothstep } from './noise';
import type { SurfaceId } from '../core/types';

type Light = { position: THREE.Vector3; color: number; size: number; phase: number };

export function merge(disposer: Disposer, scene: THREE.Scene, list: THREE.BufferGeometry[], material: THREE.Material): THREE.Mesh {
  // 병합하려면 인덱스 유무가 같아야 한다
  const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
  const mesh = new THREE.Mesh(disposer.add(mergeGeometries(flat)), material);
  for (const g of new Set([...list, ...flat])) g.dispose();
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function createPadTexture(disposer: Disposer, accent: string): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const c = size / 2;
  g.fillStyle = '#4a4f57';
  g.fillRect(0, 0, size, size);
  const random = rng(5);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(${random() < 0.5 ? '0,0,0' : '190,200,210'},${0.03 + random() * 0.08})`;
    g.fillRect(random() * size, random() * size, 4 + random() * 40, 2 + random() * 14);
  }
  g.strokeStyle = 'rgba(15,18,22,0.8)';
  g.lineWidth = 4;
  for (let i = 0; i <= size; i += 128) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i, size);
    g.moveTo(0, i);
    g.lineTo(size, i);
    g.stroke();
  }
  const ring = (r: number, w: number, color: string, dash: number[] = []) => {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.setLineDash(dash);
    g.beginPath();
    g.arc(c, c, r, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
  };
  ring(490, 26, accent, [60, 34]);
  ring(400, 10, '#d8dde4');
  ring(210, 18, accent);
  ring(180, 4, '#d8dde4');
  g.fillStyle = '#d8dde4';
  // 착륙 표식과 진행 방향 화살표
  g.fillRect(c - 90, c - 100, 36, 200);
  g.fillRect(c + 54, c - 100, 36, 200);
  g.fillRect(c - 60, c - 18, 120, 36);
  g.fillStyle = accent;
  for (let i = 0; i < 4; i++) {
    g.save();
    g.translate(c, c);
    g.rotate((i * Math.PI) / 2);
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      g.moveTo(-40, -250 - k * 45);
      g.lineTo(0, -280 - k * 45);
      g.lineTo(40, -250 - k * 45);
      g.lineTo(40, -232 - k * 45);
      g.lineTo(0, -262 - k * 45);
      g.lineTo(-40, -232 - k * 45);
      g.fill();
    }
    g.restore();
  }
  const texture = disposer.add(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** 메사: 각도와 높이 비율에 대한 반지름. 메시와 충돌이 함께 쓴다 */
interface Mesa {
  x: number;
  z: number;
  base: number;
  radius: number;
  height: number;
  seed: number;
}

function mesaRadius(m: Mesa, angle: number, t: number): number {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const outline = 1 + noise2(c * 1.6 + m.seed, s * 1.6) * 0.45 + noise2(c * 5 + m.seed, s * 5 + t * 1.5) * 0.16;
  // 아래는 무너진 돌 비탈, 위는 층층이 깎인 절벽
  const talus = 0.62 * (1 - smoothstep(0, 0.34, t)) ** 1.5;
  const step = Math.floor(t * 9);
  const strata = noise2(step * 7.31 + m.seed, 0.5) * 0.11 - t * 0.12;
  return m.radius * outline * (1 + talus + strata);
}

function mesaGeometry(m: Mesa): THREE.BufferGeometry {
  const around = 56;
  const up = 27;
  const geometry = new THREE.CylinderGeometry(1, 1, 1, around, up, false);
  const p = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const t = p.getY(i) + 0.5;
    const rim = Math.hypot(x, z);
    const angle = Math.atan2(z, x);
    const r = rim * mesaRadius(m, angle, t);
    const bumps = t > 0.99 ? noise2(x * 3 + m.seed, z * 3) * 0.06 * m.height : 0;
    const y = m.base - 14 + t * (m.height + 14) + bumps * rim;
    p.setXYZ(i, m.x + Math.cos(angle) * r, y, m.z + Math.sin(angle) * r);
  }
  uv.needsUpdate = false;
  const flat = geometry.toNonIndexed();
  geometry.dispose();
  flat.computeVertexNormals();
  return flat;
}

/** 곡선을 따라 굵기가 불규칙한 바위 관을 만든다 */
export function rockTube(curve: THREE.Curve<THREE.Vector3>, radius: number, segments: number, seed: number): THREE.BufferGeometry {
  const radial = 20;
  const geometry = new THREE.TubeGeometry(curve, segments, radius, radial, false);
  const p = geometry.attributes.position;
  const v = new THREE.Vector3();
  const center = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, center);
    const foot = 1 + 0.9 * Math.abs(t * 2 - 1) ** 4;
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      const a = ((j % radial) / radial) * Math.PI * 2;
      const n = 1 + noise2(t * 9 + seed, Math.cos(a) * 1.7) * 0.5 + noise2(t * 26, Math.sin(a) * 4 + seed) * 0.22;
      v.fromBufferAttribute(p, k).sub(center).multiplyScalar(n * foot).add(center);
      p.setXYZ(k, v.x, v.y, v.z);
    }
  }
  const flat = geometry.toNonIndexed();
  geometry.dispose();
  flat.computeVertexNormals();
  return flat;
}

/** 메사처럼 무거운 지오메트리 사이에서 yield한다 */
export function* createLandmarks(disposer: Disposer, scene: THREE.Scene, id: SurfaceId, height: HeightFn, rockMaterial: THREE.Material) {
  const spheres: Sphere[] = [];
  const mesas: Mesa[] = [];
  const lights: Light[] = [];
  const random = rng(id === 'rocky' ? 71 : 83);
  const addLight = (x: number, y: number, z: number, color: number, size: number, phase: number) =>
    lights.push({ position: new THREE.Vector3(x, y, z), color, size, phase });
  const sphere = (x: number, y: number, z: number, radius: number) => spheres.push({ center: new THREE.Vector3(x, y, z), radius });

  const std = (p: THREE.MeshStandardMaterialParameters) => disposer.add(new THREE.MeshStandardMaterial(p));
  const metal = std({ color: 0x8d98a6, metalness: 0.7, roughness: 0.42, side: THREE.DoubleSide });
  const darkMetal = std({ color: 0x2c313a, metalness: 0.7, roughness: 0.5 });
  const accentHex = id === 'rocky' ? 0x40d8ff : 0xffa030;
  const glow = disposer.add(new THREE.MeshBasicMaterial({ color: new THREE.Color(accentHex).multiplyScalar(2.6) }));

  // 착륙장
  const pad = new THREE.Mesh(
    disposer.add(new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2)),
    std({ map: createPadTexture(disposer, id === 'rocky' ? '#3fb8e0' : '#e8922c'), metalness: 0.15, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  pad.position.y = 0.06;
  pad.receiveShadow = true;
  scene.add(pad);

  const metals: THREE.BufferGeometry[] = [];
  const darks: THREE.BufferGeometry[] = [];
  const glows: THREE.BufferGeometry[] = [];
  darks.push(new THREE.TorusGeometry(30.4, 0.45, 6, 96).rotateX(Math.PI / 2).translate(0, 0.0, 0));
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    addLight(Math.cos(a) * 28.6, 0.45, Math.sin(a) * 28.6, accentHex, 0.55, i / 32);
  }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const x = Math.cos(a) * 34;
    const z = Math.sin(a) * 34;
    darks.push(new THREE.CylinderGeometry(1.5, 2, 1.6, 8).translate(x, 0.8, z));
    metals.push(new THREE.CylinderGeometry(0.28, 0.45, 9, 8).translate(x, 6, z));
    glows.push(new THREE.BoxGeometry(0.75, 1.6, 0.75).translate(x, 8.4, z));
    addLight(x, 11, z, 0xff4030, 1.1, i / 4);
    for (let y = 1.5; y <= 9; y += 2.5) sphere(x, y, z, 1.2);
  }
  // 접근 유도등
  for (let i = 1; i <= 7; i++) {
    for (const side of [-1, 1]) {
      const z = -30 - i * 9;
      const y = height(side * 9, z);
      darks.push(new THREE.CylinderGeometry(0.3, 0.4, 0.8, 6).translate(side * 9, y + 0.3, z));
      addLight(side * 9, y + 1, z, 0xffffff, 0.6, (7 - i) / 7);
    }
  }

  const rocks: THREE.BufferGeometry[] = [];

  if (id === 'rocky') {
    // 거대 수정 군락
    const cx = -85;
    const cz = 215;
    const cy = height(cx, cz);
    const crystals: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 17; i++) {
      const a = i * 2.4;
      const r = i === 0 ? 0 : 7 + random() * 20;
      const h = i === 0 ? 62 : 12 + random() * 30;
      const w = h * (0.09 + random() * 0.04);
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      const tilt = i === 0 ? 0.08 : 0.18 + random() * 0.35;
      const shaft = new THREE.CylinderGeometry(w * 0.8, w, h, 6, 1).translate(0, h / 2, 0);
      const tip = new THREE.CylinderGeometry(0, w * 0.8, w * 2.2, 6, 1).translate(0, h + w * 1.1, 0);
      for (const g of [shaft, tip]) {
        g.rotateX(Math.sin(a) * tilt).rotateZ(-Math.cos(a) * tilt).translate(x, cy - 3, z);
        const flat = g.toNonIndexed();
        flat.computeVertexNormals();
        crystals.push(flat);
        g.dispose();
      }
      for (let y = 0; y < h; y += w * 1.5) sphere(x + Math.cos(a) * Math.sin(tilt) * y, cy - 3 + y * Math.cos(tilt), z + Math.sin(a) * Math.sin(tilt) * y, w);
    }
    merge(disposer, scene, crystals, createCrystalMaterial(disposer, 0x22b8ee));

    // 통신 중계탑
    const tx = 95;
    const tz = 165;
    const ty = height(tx, tz);
    darks.push(new THREE.CylinderGeometry(9, 11, 6, 8).translate(tx, ty + 1, tz));
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      metals.push(new THREE.CylinderGeometry(0.35, 0.7, 52, 6)
        .rotateX(-Math.sin(a) * 0.085).rotateZ(Math.cos(a) * 0.085)
        .translate(tx + Math.cos(a) * 3, ty + 29, tz + Math.sin(a) * 3));
    }
    for (let y = 8; y < 54; y += 7.5) metals.push(new THREE.TorusGeometry(5.2 - y * 0.075, 0.22, 4, 3).rotateX(Math.PI / 2).translate(tx, ty + y, tz));
    metals.push(new THREE.SphereGeometry(10, 32, 8, 0, Math.PI * 2, 0, 0.8).scale(1, 0.55, 1).rotateX(Math.PI + 0.9).translate(tx, ty + 43, tz - 4));
    darks.push(new THREE.CylinderGeometry(0.4, 0.4, 14, 6).rotateX(0.9 - Math.PI / 2).translate(tx, ty + 41, tz - 6));
    metals.push(new THREE.CylinderGeometry(0.12, 0.3, 12, 6).translate(tx, ty + 60, tz));
    glows.push(new THREE.TorusGeometry(9.2, 0.25, 4, 40).rotateX(Math.PI / 2).translate(tx, ty + 4.2, tz));
    addLight(tx, ty + 67, tz, 0xff3020, 3, 0);
    for (let y = 0; y <= 56; y += 6) sphere(tx, ty + y, tz, y < 8 ? 10 : 4.5);
  } else {
    // 거대 아치
    const ax = -20;
    const az = 290;
    const ay = Math.min(height(ax - 60, az), height(ax + 60, az));
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ax - 62, ay - 14, az), new THREE.Vector3(ax - 56, ay + 32, az + 3),
      new THREE.Vector3(ax - 30, ay + 63, az - 2), new THREE.Vector3(ax + 8, ay + 68, az + 2),
      new THREE.Vector3(ax + 42, ay + 54, az - 3), new THREE.Vector3(ax + 60, ay + 24, az), new THREE.Vector3(ax + 66, ay - 14, az),
    ]);
    rocks.push(rockTube(curve, 11, 90, 4.2));
    for (let i = 0; i <= 30; i++) {
      const p = curve.getPointAt(i / 30);
      sphere(p.x, p.y, p.z, 11 * (1 + 0.8 * Math.abs(i / 15 - 1) ** 4));
    }

    // 메사 군
    const fixed = [
      [170, 370, 48, 78], [-240, 430, 70, 105], [-190, 150, 22, 36], [360, 120, 55, 66],
      [-420, -180, 90, 90], [90, 720, 120, 140], [250, -380, 60, 70],
    ];
    for (const [x, z, radius, h] of fixed) mesas.push({ x, z, radius, height: h, base: height(x, z), seed: random() * 40 });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + random() * 0.3;
      const d = 900 + random() * 1200;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      mesas.push({ x, z, radius: 50 + random() * 110, height: 70 + random() * 130, base: height(x, z), seed: random() * 40 });
    }
    for (const m of mesas) {
      rocks.push(mesaGeometry(m));
      yield;
    }

    // 모래에 반쯤 묻힌 고대 고리
    const rx = 78;
    const rz = 135;
    const ry = height(rx, rz);
    darks.push(new THREE.TorusGeometry(22, 2.6, 8, 64, Math.PI * 1.55).rotateZ(-0.45).rotateY(-0.5).translate(rx, ry + 9, rz));
    glows.push(new THREE.TorusGeometry(18.8, 0.3, 4, 64, Math.PI * 1.55).rotateZ(-0.45).rotateY(-0.5).translate(rx, ry + 9, rz));
    metals.push(new THREE.CylinderGeometry(1.2, 2.6, 34, 4).rotateZ(0.12).translate(rx + 30, ry + 13, rz + 16));
    glows.push(new THREE.OctahedronGeometry(2.2).translate(rx + 28, ry + 34, rz + 16));
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI * 1.55 - 0.45;
      const x = Math.cos(a) * 22;
      sphere(rx + x * Math.cos(-0.5), ry + 9 + Math.sin(a) * 22, rz - x * Math.sin(-0.5), 3.2);
    }
    for (let y = 0; y <= 28; y += 4) sphere(rx + 30 - y * 0.1, ry + y, rz + 16, 2.4);
  }

  merge(disposer, scene, metals, metal);
  merge(disposer, scene, darks, darkMetal);
  merge(disposer, scene, glows, glow).castShadow = false;
  if (rocks.length) merge(disposer, scene, rocks, rockMaterial);

  const beacons = createBeacons(disposer, lights);
  scene.add(beacons.points);
  beacons.points.frustumCulled = false;

  return {
    update(time: number): void {
      beacons.uniforms.uTime.value = time;
    },
    collide(position: THREE.Vector3, radius: number, normal: THREE.Vector3): boolean {
      let hit = false;
      for (const s of spheres) {
        const min = s.radius + radius;
        const dx = position.x - s.center.x;
        const dy = position.y - s.center.y;
        const dz = position.z - s.center.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= min * min || d2 === 0) continue;
        normal.set(dx, dy, dz).divideScalar(Math.sqrt(d2));
        position.copy(s.center).addScaledVector(normal, min);
        hit = true;
      }
      for (const m of mesas) {
        const dx = position.x - m.x;
        const dz = position.z - m.z;
        const d = Math.hypot(dx, dz);
        const top = m.base + m.height;
        if (d > m.radius * 2.6 + radius || position.y >= top) continue;
        const angle = Math.atan2(dz, dx);
        const t = Math.max(0, (position.y - m.base + 14) / (m.height + 14));
        const r = mesaRadius(m, angle, t) + radius;
        if (d >= r) continue;
        // 윗면에서 가까우면 위로, 아니면 옆으로 밀어낸다
        if (top - position.y < Math.min(r - d, 8)) {
          position.y = top;
          normal.set(0, 1, 0);
        } else {
          normal.set(dx, 0, dz).normalize();
          position.x = m.x + normal.x * r;
          position.z = m.z + normal.z * r;
        }
        hit = true;
      }
      return hit;
    },
  };
}
