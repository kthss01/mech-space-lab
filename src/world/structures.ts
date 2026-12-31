/** 지표 명소의 구조물. 배치와 이름은 sites.ts에 있다 */
import * as THREE from 'three';
import { createRockGeometry, type Sphere } from './asteroids';
import { createBeacons, createCrystalMaterial, Disposer } from './common';
import type { HeightFn } from './heightfield';
import { merge, rockTube } from './landmarks';
import { GLSL_NOISE, noise2, rng } from './noise';
import { createPlumes } from './plumes';
import { CANYON_PATH, CRATER, SITES, type Site } from './sites';
import type { Destination, SurfaceId } from '../core/types';

type Bucket = THREE.BufferGeometry[];

export function createStructures(disposer: Disposer, scene: THREE.Scene, id: SurfaceId, height: HeightFn, rockMaterial: THREE.Material) {
  const random = rng(id === 'rocky' ? 131 : 157);
  const spheres: Sphere[] = [];
  const lights: { position: THREE.Vector3; color: number; size: number; phase: number }[] = [];
  const updaters: ((time: number, camera: THREE.Camera) => void)[] = [];

  const std = (p: THREE.MeshStandardMaterialParameters) => disposer.add(new THREE.MeshStandardMaterial(p));
  const basic = (hex: number, k: number) => disposer.add(new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), side: THREE.DoubleSide }));
  const materials = {
    metal: std({ color: 0x939ca6, metalness: 0.65, roughness: 0.45, side: THREE.DoubleSide }),
    dark: std({ color: 0x2c313a, metalness: 0.65, roughness: 0.55, side: THREE.DoubleSide }),
    rust: std({ color: 0x8a5232, metalness: 0.45, roughness: 0.72 }),
    white: std({ color: 0xd8d4cc, metalness: 0.2, roughness: 0.6, side: THREE.DoubleSide }),
    stone: std({ color: 0xb4875a, metalness: 0.02, roughness: 0.93 }),
    panel: std({ color: 0x1c2c58, metalness: 0.8, roughness: 0.25, side: THREE.DoubleSide }),
    cyan: basic(0x40d8ff, 1.45),
    violet: basic(0xb060ff, 2.0),
    amber: basic(0xffa838, 2.2),
  };
  type Key = keyof typeof materials;
  const buckets = new Map<Key, Bucket>();
  const rocks: Bucket = [];
  const add = (key: Key, ...list: THREE.BufferGeometry[]) => {
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = []));
    b.push(...list);
  };

  const sphere = (x: number, y: number, z: number, radius: number) => spheres.push({ center: new THREE.Vector3(x, y, z), radius });
  const column = (x: number, y: number, z: number, h: number, radius: number) => {
    for (let k = radius; k < h; k += radius * 1.5) sphere(x, y + k, z, radius);
  };
  const beacon = (x: number, y: number, z: number, color: number, size: number, phase: number) =>
    lights.push({ position: new THREE.Vector3(x, y, z), color, size, phase });

  /** 지면을 따라가는 빛나는 띠 */
  function ribbon(key: Key, points: [number, number][], width: number): void {
    const vertices: number[] = [];
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1];
      const [bx, bz] = points[i];
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const nx = -(bz - az) / len;
      const nz = (bx - ax) / len;
      const steps = Math.ceil(len / 2);
      const corner = (t: number, side: number) => {
        const w = width * side * (0.4 + 0.6 * (1 - (i - 1 + t) / points.length));
        const x = ax + (bx - ax) * t + nx * w;
        const z = az + (bz - az) * t + nz * w;
        return [x, height(x, z) + 0.12, z];
      };
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        vertices.push(...corner(t0, -1), ...corner(t0, 1), ...corner(t1, 1), ...corner(t0, -1), ...corner(t1, 1), ...corner(t1, -1));
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((vertices.length / 3) * 2), 2));
    g.computeVertexNormals();
    add(key, g);
  }

  /** 가운데에서 사방으로 갈라지는 꺾인 선 */
  function cracks(key: Key, x: number, z: number, count: number, inner: number, outer: number, width: number): void {
    for (let i = 0; i < count; i++) {
      let a = (i / count) * Math.PI * 2 + random() * 0.5;
      const points: [number, number][] = [];
      for (let r = inner; r < outer * (0.55 + random() * 0.45); r += 8 + random() * 6) {
        a += (random() - 0.5) * 0.45;
        points.push([x + Math.cos(a) * r, z + Math.sin(a) * r]);
      }
      if (points.length > 1) ribbon(key, points, width);
    }
  }

  function crystalCluster(into: Bucket, x: number, y: number, z: number, count: number, spread: number, tall: number): void {
    for (let i = 0; i < count; i++) {
      const a = random() * Math.PI * 2;
      const r = i === 0 ? 0 : random() * spread;
      const h = tall * (i === 0 ? 1 : 0.3 + random() * 0.5);
      const g = new THREE.CylinderGeometry(0, h * 0.14, h, 6, 1).translate(0, h / 2, 0);
      g.rotateX(Math.sin(a) * 0.4 * (r / spread)).rotateZ(-Math.cos(a) * 0.4 * (r / spread));
      g.translate(x + Math.cos(a) * r, y - 0.4, z + Math.sin(a) * r);
      const flat = g.toNonIndexed();
      g.dispose();
      flat.computeVertexNormals();
      into.push(flat);
    }
  }

  function boulder(x: number, y: number, z: number, s: number, collide = true): void {
    const scratch = new Disposer();
    const g = createRockGeometry(scratch, 2, random() * 20).clone();
    scratch.dispose();
    g.scale(s, s * 0.7, s).rotateY(random() * 6.3).translate(x, y, z);
    rocks.push(g);
    if (collide && s > 2.5) sphere(x, y, z, s * 0.85);
  }

  /* ───────── 카르곤 ───────── */

  function cave(s: Site): void {
    const y = height(s.x, s.z);
    const toPad = Math.atan2(-s.z, -s.x);
    const ex = Math.cos(toPad);
    const ez = Math.sin(toPad);
    const rx = 36;
    const ry = 27;
    const shell = (scale: number, inward: boolean): THREE.BufferGeometry => {
      const source = new THREE.IcosahedronGeometry(1, 16);
      const p = source.attributes.position;
      const out: number[] = [];
      const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      const c = new THREE.Vector3();
      for (let i = 0; i < p.count; i += 3) {
        v.forEach((q, k) => q.fromBufferAttribute(p, i + k));
        c.copy(v[0]).add(v[1]).add(v[2]).divideScalar(3).normalize();
        if (c.y < -0.25) continue;
        // 입구
        if (c.x * ex + c.z * ez > 0.78 + noise2(c.y * 9, c.x * 9) * 0.06 && c.y < 0.62) continue;
        for (const q of inward ? [v[0], v[2], v[1]] : v) {
          const k = scale * (1 + noise2(q.x * 3.1 + 7, q.y * 3.1 + q.z * 2) * 0.24 + noise2(q.z * 8.2, q.x * 8.2 + q.y * 5) * 0.09);
          out.push(s.x + q.x * rx * k, y + q.y * ry * k, s.z + q.z * rx * k);
        }
      }
      source.dispose();
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((out.length / 3) * 2), 2));
      g.computeVertexNormals();
      return g;
    };
    rocks.push(shell(1, false), shell(0.88, true));
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      if (Math.cos(a - toPad) > 0.74) continue;
      for (const h of [2, 10]) sphere(s.x + Math.cos(a) * (rx - 2) * (h > 5 ? 0.93 : 1), y + h, s.z + Math.sin(a) * (rx - 2) * (h > 5 ? 0.93 : 1), 5.5);
      sphere(s.x + Math.cos(a) * 24, y + 19, s.z + Math.sin(a) * 24, 6);
    }
    sphere(s.x, y + 27, s.z, 9);
    // 입구 주변의 무너진 바위
    for (const side of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const a = toPad + side * (0.68 + k * 0.08);
        const r = rx + 1 + k * 3;
        boulder(s.x + Math.cos(a) * r, y + 1, s.z + Math.sin(a) * r, 6 - k);
      }
    }
    const crystals: Bucket = [];
    for (let i = 0; i < 13; i++) {
      const a = toPad + Math.PI + (i / 12 - 0.5) * 4.2;
      crystalCluster(crystals, s.x + Math.cos(a) * 24, y, s.z + Math.sin(a) * 24, 5, 4, 5 + random() * 8);
    }
    crystalCluster(crystals, s.x - ex * 12, y, s.z - ez * 12, 9, 6, 13);
    column(s.x - ex * 12, y, s.z - ez * 12, 10, 3.5);
    merge(disposer, scene, crystals, createCrystalMaterial(disposer, 0x30d8ff));
    // 입구 밖에서 안으로 이어지는 광맥
    for (const off of [-5, 0, 6]) {
      const points: [number, number][] = [];
      for (let d = 75; d >= -22; d -= 9) {
        const wob = off + noise2(d / 14, off) * 6;
        points.push([s.x + ex * d - ez * wob, s.z + ez * d + ex * wob]);
      }
      ribbon('cyan', points, 0.45);
    }
    for (let i = 0; i < 7; i++) {
      const a = toPad + Math.PI + (i - 3) * 0.55;
      beacon(s.x + Math.cos(a) * 20, y + 9 + random() * 8, s.z + Math.sin(a) * 20, 0x50e0ff, 1.4, random());
    }
  }

  function crater(s: Site): void {
    const y = height(s.x, s.z);
    boulder(s.x, y + 4, s.z, 13);
    boulder(s.x + 12, y + 1, s.z - 5, 6);
    const crystals: Bucket = [];
    crystalCluster(crystals, s.x, y + 9, s.z, 12, 8, 17);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.3;
      crystalCluster(crystals, s.x + Math.cos(a) * 26, height(s.x + Math.cos(a) * 26, s.z + Math.sin(a) * 26), s.z + Math.sin(a) * 26, 4, 3, 3 + random() * 4);
    }
    merge(disposer, scene, crystals, createCrystalMaterial(disposer, 0x9a50f0));
    cracks('violet', s.x, s.z, 9, 15, CRATER.radius * 0.95, 0.7);
    // 테두리의 분출물
    for (let i = 0; i < 46; i++) {
      const a = random() * Math.PI * 2;
      const r = CRATER.radius * (0.95 + random() * 0.45);
      const x = s.x + Math.cos(a) * r;
      const z = s.z + Math.sin(a) * r;
      boulder(x, height(x, z) + 0.3, z, 0.8 + random() ** 3 * 5);
    }
    const smoke = createPlumes(disposer, [{ x: s.x + 2, y: y + 12, z: s.z, period: 5, duty: 1 }], 46, {
      color: new THREE.Color(0.14, 0.1, 0.24), opacity: 0.3, height: 55, spread: 18, size: 11, wind: new THREE.Vector2(16, 7),
    });
    scene.add(smoke.points);
    updaters.push((t) => (smoke.uniforms.uTime.value = t));
  }

  function mine(s: Site): void {
    const y = height(s.x, s.z);
    const { x, z } = s;
    // 시추탑
    const top = 44;
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + (k * Math.PI) / 2;
      const leg = new THREE.CylinderGeometry(0.45, 0.65, top + 1, 6);
      const tilt = Math.atan2(8, top);
      leg.rotateX(-Math.sin(a) * tilt).rotateZ(Math.cos(a) * tilt).translate(x + Math.cos(a) * 6, y + top / 2, z + Math.sin(a) * 6);
      add('rust', leg);
      column(x + Math.cos(a) * 9, y, z + Math.sin(a) * 9, 9, 1.2);
    }
    for (let h = 7; h < top; h += 7) {
      const r = 10 - (8 * h) / top;
      add('dark', new THREE.TorusGeometry(r, 0.25, 4, 4).rotateZ(Math.PI / 4).rotateX(Math.PI / 2).rotateY(Math.PI / 4).translate(x, y + h, z));
    }
    add('rust', new THREE.BoxGeometry(6, 3, 6).translate(x, y + top, z));
    add('metal', new THREE.CylinderGeometry(0.7, 0.7, top, 8).translate(x, y + top / 2, z));
    add('dark', new THREE.ConeGeometry(1.8, 4, 8).rotateX(Math.PI).translate(x, y + 2, z));
    add('dark', new THREE.TorusGeometry(5.5, 1, 6, 24).rotateX(Math.PI / 2).translate(x, y + 0.4, z));
    column(x, y, z, 30, 2);
    beacon(x, y + top + 3, z, 0xff4030, 2.6, 0);
    // 저장고
    for (let i = 0; i < 3; i++) {
      const sx = x + 24 + i * 12;
      const sz = z - 14 + i * 3;
      add(i === 1 ? 'rust' : 'metal', new THREE.CylinderGeometry(5, 5, 17, 20).translate(sx, y + 8.5, sz),
        new THREE.SphereGeometry(5, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).translate(sx, y + 17, sz));
      for (const h of [2, 9, 15]) add('dark', new THREE.TorusGeometry(5.15, 0.25, 4, 24).rotateX(Math.PI / 2).translate(sx, y + h, sz));
      column(sx, y, sz, 22, 5);
    }
    // 정비동
    add('metal', new THREE.BoxGeometry(20, 9, 12).translate(x - 28, y + 4.5, z + 12));
    add('dark', new THREE.BoxGeometry(22, 1, 14).translate(x - 28, y + 9.5, z + 12));
    for (let i = 0; i < 6; i++) if (i !== 2 && i !== 3) add('amber', new THREE.BoxGeometry(1.8, 1.4, 0.2).translate(x - 36 + i * 3.2, y + 5, z + 5.9));
    for (const ox of [-34, -28, -22]) column(x + ox, y, z + 12, 12, 5);
    // 경사 운반대
    add('dark', new THREE.BoxGeometry(40, 1.2, 3.4).rotateZ(0.3).translate(x - 22, y + 9, z - 18));
    add('metal', new THREE.BoxGeometry(40, 0.3, 2.6).rotateZ(0.3).translate(x - 22, y + 9.8, z - 18));
    for (let i = 0; i < 4; i++) {
      const h = 3.6 + i * 3.4;
      add('rust', new THREE.BoxGeometry(0.8, h, 3).translate(x - 37 + i * 11, y + h / 2, z - 18));
    }
    // 컨테이너와 광석 더미
    for (let i = 0; i < 9; i++) {
      const cx = x + 6 + (i % 3) * 9 + random() * 2;
      const cz = z + 20 + Math.floor(i / 3) * 6;
      const stacked = i % 4 === 0 ? 3.8 : 0;
      add(i % 2 ? 'rust' : 'dark', new THREE.BoxGeometry(7, 3.6, 3.4).rotateY((random() - 0.5) * 0.4).translate(cx, y + 1.8 + stacked, cz));
      column(cx, y, cz, 5 + stacked, 2.6);
    }
    for (let i = 0; i < 14; i++) boulder(x - 44 + random() * 9, y + random() * 2.5, z - 22 + random() * 9, 1.2 + random() * 1.8, false);
    const ore: Bucket = [];
    crystalCluster(ore, x - 40, y + 1, z - 18, 9, 4, 4);
    merge(disposer, scene, ore, createCrystalMaterial(disposer, 0xe8a030));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const lx = x + Math.cos(a) * 52;
      const lz = z + Math.sin(a) * 52;
      const ly = height(lx, lz);
      add('dark', new THREE.CylinderGeometry(0.2, 0.3, 6, 5).translate(lx, ly + 3, lz));
      // 일부 등은 고장 나 있다
      if (i % 3) beacon(lx, ly + 6.4, lz, 0xffb040, 1, i % 2 ? -1 : i / 8);
    }
  }

  function geyser(s: Site): void {
    const sources = [];
    for (let i = 0; i < 8; i++) {
      const a = i * 2.4;
      const r = i === 0 ? 0 : 14 + random() * 28;
      const x = s.x + Math.cos(a) * r;
      const z = s.z + Math.sin(a) * r;
      const y = height(x, z);
      const size = i === 0 ? 1.9 : 0.8 + random() * 0.6;
      rocks.push(new THREE.CylinderGeometry(1.6 * size, 5 * size, 2.6 * size, 14, 1, true).translate(x, y + 1.1 * size, z));
      add('cyan', new THREE.CircleGeometry(1.25 * size, 16).rotateX(-Math.PI / 2).translate(x, y + 1.9 * size, z));
      add('dark', new THREE.TorusGeometry(1.6 * size, 0.3 * size, 5, 16).rotateX(Math.PI / 2).translate(x, y + 2.4 * size, z));
      sources.push({ x, y: y + 2 * size, z, period: i === 0 ? 11 : 7 + random() * 8, duty: i === 0 ? 0.55 : 0.4 });
    }
    cracks('cyan', s.x, s.z, 7, 8, 48, 0.35);
    const steam = createPlumes(disposer, sources, 90, {
      color: new THREE.Color(0.32, 0.46, 0.62), opacity: 0.34, height: 40, spread: 7, size: 4.5, wind: new THREE.Vector2(9, 4),
    });
    scene.add(steam.points);
    updaters.push((t) => (steam.uniforms.uTime.value = t));
  }

  /* ───────── 사하르 ───────── */

  function canyon(): void {
    // 협곡을 가로지르는 천연 다리와 바닥의 바위 기둥
    const [ax, az] = CANYON_PATH[2];
    const rim = Math.max(height(ax - 58, az), height(ax + 58, az));
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ax - 56, rim - 8, az - 6), new THREE.Vector3(ax - 24, rim + 4, az - 2),
      new THREE.Vector3(ax + 4, rim + 6, az + 2), new THREE.Vector3(ax + 30, rim + 3, az), new THREE.Vector3(ax + 56, rim - 8, az + 5),
    ]);
    rocks.push(rockTube(curve, 5, 46, 8.1));
    for (let i = 0; i <= 26; i++) {
      const p = curve.getPointAt(i / 26);
      sphere(p.x, p.y, p.z, 5);
    }
    for (let i = 1; i < CANYON_PATH.length - 1; i++) {
      if (i === 2) continue;
      const [x, z] = CANYON_PATH[i];
      const px = x + (i % 2 ? 11 : -12);
      const y = height(px, z);
      const h = 17 + random() * 14;
      for (let k = 0; k < h; k += 3.2) boulder(px + (random() - 0.5) * 1.4, y + k, z + (random() - 0.5) * 1.4, 4.6 - (k / h) * 2.4 + random(), false);
      boulder(px, y + h + 1, z, 4.5, false);
      column(px, y, z, h + 4, 3.5);
    }
    // 바닥의 결정 광맥
    const crystals: Bucket = [];
    for (let i = 1; i < CANYON_PATH.length; i++) {
      const [x0, z0] = CANYON_PATH[i - 1];
      const [x1, z1] = CANYON_PATH[i];
      for (const t of [0.3, 0.7]) {
        const x = x0 + (x1 - x0) * t + (random() - 0.5) * 24;
        const z = z0 + (z1 - z0) * t;
        crystalCluster(crystals, x, height(x, z), z, 6, 4, 4 + random() * 5);
        beacon(x, height(x, z) + 6, z, 0xff7040, 1, random());
      }
    }
    merge(disposer, scene, crystals, createCrystalMaterial(disposer, 0xf04818));
  }

  function wreck(s: Site): void {
    const y = height(s.x, s.z);
    const { x, z } = s;
    const hull = (length: number, radius: number, px: number, py: number, pz: number, yaw: number, pitch: number, arc = Math.PI * 2) => {
      const place = (g: THREE.BufferGeometry) => g.rotateX(pitch).rotateY(yaw).translate(px, py, pz);
      add('metal', place(new THREE.CylinderGeometry(radius, radius * 0.94, length, 24, 1, true, 0.4, arc).rotateX(Math.PI / 2)));
      for (let k = -length / 2; k <= length / 2; k += length / 5) add('dark', place(new THREE.TorusGeometry(radius * 0.98, 0.5, 5, 32).translate(0, 0, k)));
      add('rust', place(new THREE.BoxGeometry(radius * 1.5, 0.5, length * 0.9).translate(0, -radius * 0.35, 0)));
      for (let k = -length / 2 + 3; k < length / 2; k += 6) {
        const c = new THREE.Vector3(0, 0, k).applyEuler(new THREE.Euler(pitch, 0, 0)).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        // 옆면만 막아 안으로 걸어 들어갈 수 있게 한다
        for (const side of [-1, 1]) sphere(px + c.x + Math.cos(yaw) * radius * side, py + c.y, pz + c.z - Math.sin(yaw) * radius * side, 3.2);
        sphere(px + c.x, py + c.y + radius, pz + c.z, 3.2);
      }
    };
    hull(42, 12, x - 6, y + 6, z, 0.5, -0.09);
    hull(20, 10.5, x + 30, y + 4, z + 30, 1.6, 0.22, Math.PI * 1.55);
    // 뱃머리
    add('white', new THREE.ConeGeometry(10, 24, 20).rotateX(-Math.PI / 2 - 0.25).rotateY(0.5).translate(x - 26, y + 3, z - 34));
    column(x - 26, y - 4, z - 34, 14, 8);
    // 추진기
    for (const side of [-1, 1]) {
      const nx = x + 12 + side * 9;
      const nz = z + 29 - side * 5;
      add('dark', new THREE.CylinderGeometry(3.6, 5.4, 9, 20, 1, true).rotateX(-Math.PI / 2 + 0.3).rotateY(0.5).translate(nx, y + 6, nz));
      add('cyan', new THREE.TorusGeometry(2.8, 0.25, 4, 24).rotateY(0.5).translate(nx - 1.4, y + 5, nz - 2.6));
      sphere(nx, y + 6, nz, 4.5);
    }
    // 모래에 꽂힌 날개
    add('metal', new THREE.BoxGeometry(1.2, 30, 13).rotateZ(0.42).rotateY(-0.3).translate(x - 28, y + 9, z + 14));
    add('amber', new THREE.BoxGeometry(1.3, 24, 0.8).rotateZ(0.42).rotateY(-0.3).translate(x - 28.2, y + 9, z + 18));
    column(x - 30, y, z + 14, 18, 3);
    // 미끄러진 자국을 따라 흩어진 파편
    for (let i = 0; i < 60; i++) {
      const t = random();
      const px = x + 18 + t * 110 + (random() - 0.5) * 34 * (0.3 + t);
      const pz = z + 24 + t * 72 + (random() - 0.5) * 34 * (0.3 + t);
      const size = 0.6 + random() ** 3 * 5 * (1 - t * 0.6);
      add(random() < 0.5 ? 'metal' : random() < 0.5 ? 'dark' : 'rust',
        new THREE.BoxGeometry(size * 1.8, size * 0.18, size).rotateX(random() - 0.5).rotateY(random() * 3).rotateZ(random() - 0.5).translate(px, height(px, pz) + size * 0.2, pz));
    }
    for (let i = 0; i < 6; i++) beacon(x - 20 + i * 6, y + 17 - i * 0.7, z - 9 + i * 3.4, i % 2 ? 0xff4030 : 0x60d8ff, 1.2, i / 6);
    const smoke = createPlumes(disposer, [
      { x: x + 4, y: y + 14, z: z + 9, period: 6, duty: 1 },
      { x: x + 30, y: y + 12, z: z + 32, period: 7, duty: 0.8 },
    ], 60, { color: new THREE.Color(0.05, 0.035, 0.03), opacity: 0.45, height: 65, spread: 16, size: 9, wind: new THREE.Vector2(-30, 12) });
    scene.add(smoke.points);
    updaters.push((t) => (smoke.uniforms.uTime.value = t));
  }

  function temple(s: Site): void {
    const y = height(s.x, s.z);
    const { x, z } = s;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.26;
      const px = x + Math.cos(a) * 34;
      const pz = z + Math.sin(a) * 34;
      const broken = i % 4 === 1;
      const h = broken ? 6 + random() * 5 : 22;
      add('stone', new THREE.BoxGeometry(6.4, 1.6, 6.4).translate(px, y + 0.8, pz),
        new THREE.CylinderGeometry(2.1, 2.5, h, 10).translate(px, y + h / 2 + 1.4, pz));
      if (!broken) add('stone', new THREE.BoxGeometry(5.6, 1.8, 5.6).rotateY(-a).translate(px, y + h + 2.3, pz));
      else add('stone', new THREE.CylinderGeometry(2.1, 2.1, 9, 10).rotateZ(Math.PI / 2).rotateY(a * 2).translate(px + Math.cos(a) * 9, y + 1.6, pz + Math.sin(a) * 9));
      add('amber', new THREE.TorusGeometry(2.45, 0.16, 4, 20).rotateX(Math.PI / 2).translate(px, y + 4, pz));
      column(px, y, pz, h + 3, 2.6);
    }
    // 바닥 문양
    for (const r of [10, 16, 26]) add('amber', new THREE.RingGeometry(r - 0.25, r, 72).rotateX(-Math.PI / 2).translate(x, y + 0.15, z));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ribbon('amber', [[x + Math.cos(a) * 10, z + Math.sin(a) * 10], [x + Math.cos(a) * 26, z + Math.sin(a) * 26]], 0.3);
    }
    // 뒤편의 계단식 신전
    for (let i = 0; i < 6; i++) {
      const w = 64 - i * 10;
      add('stone', new THREE.BoxGeometry(w, 6.5, w * 0.62).translate(x, y + 3.2 + i * 6, z + 72));
      for (const ox of [-w / 2 + 6, 0, w / 2 - 6]) sphere(x + ox, y + 3 + i * 6, z + 72, Math.min(10, w * 0.24));
    }
    add('dark', new THREE.BoxGeometry(9, 13, 1).translate(x, y + 6.5, z + 72 - 19.9));
    add('amber', new THREE.TorusGeometry(5.4, 0.3, 4, 32, Math.PI).translate(x, y + 13, z + 72 - 20.6));
    beacon(x, y + 41, z + 72, 0xffd060, 4, -1);
    // 공중에 떠 도는 결정
    const shard = new THREE.Mesh(disposer.add(new THREE.OctahedronGeometry(3.4).scale(1, 2.1, 1)), createCrystalMaterial(disposer, 0xffb020));
    shard.position.set(x, y + 16, z);
    shard.geometry.computeVertexNormals();
    scene.add(shard);
    add('stone', new THREE.CylinderGeometry(4, 6, 3, 8).translate(x, y + 1.5, z));
    column(x, y, z, 7, 3.5);
    updaters.push((t) => {
      shard.rotation.y = t * 0.4;
      shard.position.y = y + 16 + Math.sin(t * 0.8) * 1.6;
    });
  }

  function outpost(s: Site): void {
    const y = height(s.x, s.z);
    const { x, z } = s;
    const domes: [number, number, number][] = [[0, 0, 13], [-27, 12, 9], [20, 22, 8]];
    for (const [ox, oz, r] of domes) {
      add('white', new THREE.SphereGeometry(r, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).translate(x + ox, y + 0.8, z + oz));
      add('dark', new THREE.CylinderGeometry(r + 0.6, r + 1.2, 1.8, 24).translate(x + ox, y + 0.9, z + oz));
      add('amber', new THREE.TorusGeometry(r * 0.93, 0.28, 4, 48).rotateX(Math.PI / 2).translate(x + ox, y + r * 0.36 + 0.8, z + oz));
      sphere(x + ox, y, z + oz, r + 0.5);
      beacon(x + ox, y + r + 2, z + oz, 0x60ff90, 1.4, random());
      if (ox === 0) continue;
      const len = Math.hypot(ox, oz);
      add('metal', new THREE.CylinderGeometry(2.4, 2.4, len, 12).rotateZ(Math.PI / 2).rotateY(-Math.atan2(oz, ox)).translate(x + ox / 2, y + 2.4, z + oz / 2));
    }
    add('metal', new THREE.BoxGeometry(6, 6, 5).translate(x + 3, y + 3, z - 14));
    add('cyan', new THREE.BoxGeometry(2.6, 3.6, 0.2).translate(x + 3, y + 2.4, z - 16.6));
    // 태양광 패널
    for (let i = 0; i < 4; i++) {
      for (let k = 0; k < 2; k++) {
        const px = x + 24 + i * 8;
        const pz = z - 22 + k * 10;
        add('dark', new THREE.CylinderGeometry(0.2, 0.3, 3, 5).translate(px, y + 1.5, pz));
        add('panel', new THREE.BoxGeometry(6.8, 0.2, 4.6).rotateX(-0.5).translate(px, y + 3.4, pz));
      }
    }
    // 안테나와 접시
    add('metal', new THREE.CylinderGeometry(0.3, 0.8, 32, 6).translate(x - 14, y + 16, z - 18));
    add('white', new THREE.SphereGeometry(6, 24, 8, 0, Math.PI * 2, 0, 0.85).scale(1, 0.6, 1).rotateX(Math.PI + 0.9).translate(x - 14, y + 26, z - 20));
    column(x - 14, y, z - 18, 28, 1.4);
    beacon(x - 14, y + 33, z - 18, 0xff3020, 2.4, 0);
    // 망루
    for (const [ox, oz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) add('rust', new THREE.BoxGeometry(0.6, 15, 0.6).translate(x - 34 + ox, y + 7.5, z - 14 + oz));
    add('metal', new THREE.BoxGeometry(9, 4, 9).translate(x - 34, y + 17, z - 14));
    add('cyan', new THREE.BoxGeometry(9.1, 1, 6).translate(x - 34, y + 17.5, z - 14));
    add('dark', new THREE.ConeGeometry(7, 3, 4).rotateY(Math.PI / 4).translate(x - 34, y + 20.5, z - 14));
    column(x - 34, y, z - 14, 20, 4);
    for (let i = 0; i < 7; i++) {
      const cx = x - 6 + random() * 18;
      const cz = z + 34 + random() * 10;
      add(i % 2 ? 'rust' : 'metal', new THREE.BoxGeometry(3, 2.6, 3).rotateY(random()).translate(cx, y + 1.3, cz));
      sphere(cx, y + 1.3, cz, 2);
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const px = x + Math.cos(a) * 50;
      const pz = z + Math.sin(a) * 50;
      const py = height(px, pz);
      add('dark', new THREE.CylinderGeometry(0.18, 0.24, 3, 5).translate(px, py + 1.5, pz));
      beacon(px, py + 3.3, pz, 0xffa030, 0.6, i / 16);
    }
  }

  /** 모래 폭풍: 겹친 소용돌이 막과 입자. 안에 들어가면 안개가 짙어진다 */
  function storm(s: Site): void {
    const group = new THREE.Group();
    group.position.set(s.x, height(s.x, s.z) - 10, s.z);
    const uTime = { value: 0 };
    const radius = 150;
    for (const [k, r] of [1, 0.74, 0.46].entries()) {
      const material = disposer.add(new THREE.ShaderMaterial({
        uniforms: { uTime, uSeed: { value: k * 3.7 } },
        vertexShader: /* glsl */ `
          varying vec3 vLocal;
          varying vec3 vWorld;
          varying vec3 vNormal2;
          void main() {
            vLocal = position;
            vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
            vNormal2 = normal;
            gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime, uSeed;
          varying vec3 vLocal;
          varying vec3 vWorld;
          varying vec3 vNormal2;
          ${GLSL_NOISE}
          void main() {
            float h = clamp(vLocal.y / 130.0, 0.0, 1.0);
            float a = atan(vLocal.z, vLocal.x) - uTime * (0.35 + uSeed * 0.03) - h * 2.6;
            vec3 q = vec3(cos(a) * 4.0, h * 5.0 - uTime * 0.12, sin(a) * 4.0) + uSeed;
            float n = fbm(q * 1.3, 4);
            float facing = abs(dot(normalize(vNormal2), normalize(cameraPosition - vWorld)));
            float alpha = smoothstep(0.22, 0.54, n) * (1.0 - smoothstep(0.55, 1.0, h)) * smoothstep(0.0, 0.08, h)
              * smoothstep(0.0, 0.55, facing) * smoothstep(4.0, 30.0, distance(cameraPosition, vWorld));
            gl_FragColor = vec4(mix(vec3(0.2, 0.075, 0.028), vec3(0.6, 0.32, 0.13), smoothstep(0.25, 0.7, n)), alpha * 0.96);
          }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      }));
      const shell = new THREE.Mesh(disposer.add(new THREE.CylinderGeometry(radius * r * 1.25, radius * r * 0.7, 130, 48, 1, true).translate(0, 65, 0)), material);
      shell.renderOrder = 2 + k;
      group.add(shell);
    }
    scene.add(group);
    const fog = scene.fog as THREE.FogExp2;
    const density = fog.density;
    updaters.push((t, camera) => {
      uTime.value = t;
      group.position.x = s.x + Math.sin(t * 0.03) * 45;
      group.position.z = s.z + Math.cos(t * 0.023) * 45;
      const d = Math.hypot(camera.position.x - group.position.x, camera.position.z - group.position.z);
      const inside = THREE.MathUtils.smoothstep(radius * 1.25 - d, 0, radius * 0.7)
        * THREE.MathUtils.smoothstep(150 - (camera.position.y - group.position.y), 0, 60);
      fog.density = density * (1 + inside * 13);
    });
  }

  const builders = { cave, crater, mine, geyser, canyon, wreck, temple, outpost, storm };
  const destinations: Destination[] = SITES[id].map((s) => ({
    id: `site-${s.type}`,
    name: s.name,
    description: s.description,
    kind: 'site',
    position: new THREE.Vector3(s.x, height(s.x, s.z) + 14, s.z),
    radius: s.type === 'storm' ? 140 : 30,
    color: s.color,
  }));

  return {
    destinations,
    /** 명소를 하나씩 만들며 yield하고 마지막에 병합한다 */
    *build(): Generator<void> {
      for (const s of SITES[id]) {
        builders[s.type](s);
        yield;
      }
      for (const [key, list] of buckets) {
        const mesh = merge(disposer, scene, list, materials[key]);
        if (key === 'cyan' || key === 'violet' || key === 'amber') mesh.castShadow = false;
        yield;
      }
      // 바위 지오메트리에는 uv가 없으므로 맞춰 준다
      for (const g of rocks) g.deleteAttribute('uv');
      if (rocks.length) merge(disposer, scene, rocks, rockMaterial);
      const beacons = createBeacons(disposer, lights);
      beacons.points.frustumCulled = false;
      scene.add(beacons.points);
      updaters.push((t) => (beacons.uniforms.uTime.value = t));
    },
    update(time: number, camera: THREE.Camera): void {
      for (const u of updaters) u(time, camera);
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
      return hit;
    },
  };
}
