import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { play } from '../audio';
import type { Damageable, World } from '../core/types';
import { damp } from '../mech/util';
import type { Effects } from './effects';

const MAX_HP = 100;
const RESPAWN = 6;

/** [좌우, 전방 거리, 높이]. 지상의 높이는 지면 기준, 우주는 기체 기준 */
const SURFACE_LAYOUT = [[-14, 48, 11], [13, 58, 16], [-2, 85, 9], [-34, 95, 22], [30, 108, 14]];
const SPACE_LAYOUT = [[-24, 75, 7], [30, 95, -10], [6, 135, 24], [-58, 165, -18], [54, 205, 12]];

export interface Drone extends Damageable {
  readonly position: THREE.Vector3;
  hp: number;
  alive: boolean;
  /** 마지막으로 맞은 뒤 지난 시간(초) */
  sinceHit: number;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
  for (const g of parts) g.dispose();
  return merged;
}

/** 육각 링을 두른 납작한 결정형 표적기 */
function buildGeometry(): { body: THREE.BufferGeometry; glow: THREE.BufferGeometry } {
  const body: THREE.BufferGeometry[] = [
    new THREE.OctahedronGeometry(1.35, 0).scale(1, 0.62, 1),
    new THREE.TorusGeometry(1.85, 0.2, 4, 6).rotateX(Math.PI / 2),
  ];
  const glow: THREE.BufferGeometry[] = [
    new THREE.SphereGeometry(0.42, 12, 8).translate(0, 0, 1.12),
    new THREE.TorusGeometry(0.58, 0.07, 6, 16).translate(0, 0, 1.08),
  ];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI;
    body.push(new THREE.BoxGeometry(0.2, 0.55, 1.3).translate(0, 0, 2.15).rotateY(a));
    glow.push(new THREE.BoxGeometry(0.24, 0.12, 0.5).translate(0, 0.32, 2.5).rotateY(a));
  }
  return { body: merge(body), glow: merge(glow) };
}

/** 맞으면 번쩍이도록 인스턴스별 flash 값을 발광에 더한다 */
function flashing(params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial(params);
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float flash;\nvarying float vFlash;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlash = flash;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFlash;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(2.6, 1.9, 1.3) * vFlash;');
  };
  material.customProgramCacheKey = () => 'drone-flash';
  return material;
}

export function createDrones(effects: Effects, onExplode: (at: THREE.Vector3) => void) {
  const count = SURFACE_LAYOUT.length;
  const geometry = buildGeometry();
  const flash = new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage);
  geometry.body.setAttribute('flash', flash);
  geometry.glow.setAttribute('flash', flash);
  const body = new THREE.InstancedMesh(geometry.body, flashing({ color: 0x66707e, metalness: 0.55, roughness: 0.45, flatShading: true }), count);
  const glow = new THREE.InstancedMesh(geometry.glow, flashing({ color: 0x1a0c04, emissive: 0xff6a18, emissiveIntensity: 3.2 }), count);
  const group = new THREE.Group();
  group.add(body, glow);
  for (const mesh of [body, glow]) {
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
  }
  body.castShadow = true;

  const dummy = new THREE.Object3D();
  let time = 0;

  const list = Array.from({ length: count }, (_, i) => {
    const home = new THREE.Vector3();
    const drone = {
      position: new THREE.Vector3(),
      radius: 2.6,
      alive: false,
      hp: 0,
      sinceHit: 99,
      respawn: 0,
      grow: 0,
      yaw: 0,
      home,
      phase: i * 2.4,
      hit(damage: number): void {
        if (!drone.alive) return;
        drone.hp -= damage;
        drone.sinceHit = 0;
        if (drone.hp > 0) return;
        drone.alive = false;
        drone.respawn = RESPAWN;
        effects.explosion(drone.position, 1.2);
        play('explosion', { position: drone.position, refDistance: 100 });
        onExplode(drone.position);
      },
    };
    return drone;
  });

  function revive(d: (typeof list)[number]): void {
    d.alive = true;
    d.hp = MAX_HP;
    d.sinceHit = 99;
    d.grow = 0;
    d.position.copy(d.home);
  }

  return {
    group,
    list: list as readonly Drone[],
    maxHp: MAX_HP,
    /** 월드에 들어올 때 origin 앞쪽(forward)에 배치한다 */
    spawn(world: World, origin: THREE.Vector3, forward: THREE.Vector3): void {
      const fwd = forward.clone().setY(0).normalize();
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const layout = world.kind === 'space' ? SPACE_LAYOUT : SURFACE_LAYOUT;
      list.forEach((d, i) => {
        const [x, z, y] = layout[i];
        d.home.copy(origin).addScaledVector(fwd, z).addScaledVector(right, x);
        const ground = world.groundHeight(d.home.x, d.home.z);
        d.home.y = ground === null ? origin.y + y : ground + y;
        d.yaw = Math.atan2(-fwd.x, -fwd.z);
        revive(d);
        d.grow = 1;
      });
      body.count = glow.count = list.length;
    },
    update(dt: number, watch: THREE.Vector3): void {
      time += dt;
      list.forEach((d, i) => {
        d.sinceHit += dt;
        if (!d.alive) {
          d.respawn -= dt;
          if (d.respawn <= 0) revive(d);
        }
        if (d.alive) {
          const t = time + d.phase;
          d.position.set(d.home.x + Math.sin(t * 0.55) * 5, d.home.y + Math.sin(t * 1.3) * 1.2, d.home.z + Math.cos(t * 0.43) * 4);
          d.grow = Math.min(1, d.grow + dt * 2.5);
          const want = Math.atan2(watch.x - d.position.x, watch.z - d.position.z);
          d.yaw += Math.atan2(Math.sin(want - d.yaw), Math.cos(want - d.yaw)) * damp(2.5, dt);
        }
        dummy.position.copy(d.position);
        dummy.rotation.set(Math.sin(time * 0.9 + d.phase) * 0.1, d.yaw, Math.cos(time * 0.7 + d.phase) * 0.12);
        const hit = Math.max(0, 1 - d.sinceHit / 0.18);
        dummy.scale.setScalar(d.alive ? d.grow * (1 + hit * 0.08) : 0);
        dummy.updateMatrix();
        body.setMatrixAt(i, dummy.matrix);
        glow.setMatrixAt(i, dummy.matrix);
        flash.array[i] = hit;
      });
      body.instanceMatrix.needsUpdate = glow.instanceMatrix.needsUpdate = flash.needsUpdate = true;
    },
  };
}
