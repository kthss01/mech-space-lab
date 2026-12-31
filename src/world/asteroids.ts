import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Disposer } from './common';
import { noise2, rng } from './noise';

/** 울퉁불퉁한 바위 지오메트리. flat이면 각진 면을 유지한다 */
export function createRockGeometry(disposer: Disposer, detail: number, seed: number): THREE.BufferGeometry {
  const source = new THREE.IcosahedronGeometry(1, detail);
  source.deleteAttribute('normal');
  source.deleteAttribute('uv');
  const merged = mergeVertices(source);
  source.dispose();
  const p = merged.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1
      + noise2(v.x * 1.7 + seed, v.y * 1.7 + v.z) * 0.55
      + noise2(v.z * 3.9 - seed, v.x * 3.9 + v.y * 2.1) * 0.3
      + noise2(v.y * 8.3 + v.x * 2.7, v.z * 8.3 + seed) * 0.16;
    v.multiplyScalar(k);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  const flat = merged.toNonIndexed();
  merged.dispose();
  flat.computeVertexNormals();
  return disposer.add(flat);
}

export interface Sphere {
  center: THREE.Vector3;
  radius: number;
}

/** 스폰과 행성 사이 항로 아래를 지나는 소행성대 */
export function createAsteroidBelt(disposer: Disposer, scene: THREE.Scene): Sphere[] {
  const random = rng(42);
  const colliders: Sphere[] = [];
  const material = disposer.add(new THREE.MeshStandardMaterial({ color: 0x6a6058, roughness: 0.95, metalness: 0.05 }));
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const geometries = [createRockGeometry(disposer, 2, 1.3), createRockGeometry(disposer, 1, 7.9)];
  geometries.forEach((geometry, g) => {
    const count = g === 0 ? 180 : 900;
    const mesh = disposer.add(new THREE.InstancedMesh(geometry, material, count));
    for (let i = 0; i < count; i++) {
      // 완만하게 휘어진 띠
      const t = random() * 2 - 1;
      const spread = random() - random();
      const x = t * 3800 + spread * 120;
      const z = 1500 + t * t * 900 + (random() - random()) * 420;
      const y = -520 - t * 160 + (random() - random()) * 170;
      const s = g === 0 ? 7 + Math.pow(random(), 3) * 46 : 1.5 + Math.pow(random(), 2) * 8;
      dummy.position.set(x, y, z);
      dummy.rotation.set(random() * 6.3, random() * 6.3, random() * 6.3);
      dummy.scale.set(s, s * (0.55 + random() * 0.5), s * (0.7 + random() * 0.5));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.setHSL(0.06 + random() * 0.06, 0.1 + random() * 0.15, 0.4 + random() * 0.35));
      if (s > 9) colliders.push({ center: dummy.position.clone(), radius: s * 0.8 });
    }
    mesh.computeBoundingSphere();
    scene.add(mesh);
  });
  return colliders;
}
