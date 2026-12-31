import * as THREE from 'three';
import type { Destination, World, WorldId } from '../core/types';

// 임시 구현: 우주/행성 환경 담당이 교체한다
export function createWorld(id: WorldId, _renderer: THREE.WebGLRenderer): World {
  const scene = new THREE.Scene();
  const space = id === 'space';
  scene.background = new THREE.Color(space ? 0x05070c : id === 'rocky' ? 0x6d7f95 : 0xd9a066);
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.position.set(1, 1, 0.5);
  scene.add(sun, new THREE.HemisphereLight(0xaaccff, 0x443322, 0.6));
  const destinations: Destination[] = space
    ? [
        { id: 'rocky', name: '카르곤', description: '암석 행성', kind: 'planet', position: new THREE.Vector3(1500, 100, 3500), radius: 600, surface: 'rocky', landingRange: 250, color: 0x9fb0c4 },
        { id: 'desert', name: '사하르', description: '사막 행성', kind: 'planet', position: new THREE.Vector3(-4500, -300, 5500), radius: 700, surface: 'desert', landingRange: 250, color: 0xe0a060 },
      ]
    : [];
  for (const d of destinations) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(d.radius, 48, 32), new THREE.MeshStandardMaterial({ color: d.color }));
    m.position.copy(d.position);
    scene.add(m);
  }
  if (!space) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: id === 'rocky' ? 0x667077 : 0xc98f55 }));
    g.receiveShadow = true;
    scene.add(g);
  }
  const n = new THREE.Vector3();
  return {
    id, name: space ? '심우주' : id === 'rocky' ? '카르곤 지표' : '사하르 지표', kind: space ? 'space' : 'surface', scene,
    gravity: space ? 0 : 12, exitAltitude: 600, destinations,
    spawn: { position: new THREE.Vector3(0, space ? 0 : 60, 0), yaw: 0 },
    groundHeight: () => (space ? null : 0),
    resolveCollision(p, r) {
      for (const d of destinations) {
        n.subVectors(p, d.position);
        const min = d.radius + r;
        if (n.lengthSq() < min * min) { n.normalize(); p.copy(d.position).addScaledVector(n, min); return n; }
      }
      return null;
    },
    update() {},
    dispose() {},
  };
}
