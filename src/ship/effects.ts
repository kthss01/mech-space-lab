import * as THREE from 'three';
import { createThrusters } from '../mech/thrusters';
import type { ShipModel } from './model';

const PLUME_POWER = 0.4;

export interface ThrustLevels {
  /** 주 엔진 0..1 */
  main: number;
  /** 하방 노즐 0..1 */
  lift: number;
  boosting: boolean;
  /** 기체 좌표계의 각가속도와 가속도 요구. 자세 제어 노즐이 이에 맞춰 분사한다 */
  torque: THREE.Vector3;
  force: THREE.Vector3;
}

/**
 * 메카용 추진 효과는 크기가 정해져 있으므로 확대한 그룹에 담아 노즐 크기에 맞춘다.
 * 조명 수를 줄이려고 주 엔진과 하방 노즐의 빛만 남긴다.
 */
export function createShipEffects(holder: THREE.Object3D, model: ShipModel, center: THREE.Vector3) {
  const plume = (scale: number, names: string[], light: THREE.Vector3 | null) => {
    const group = new THREE.Group();
    group.scale.setScalar(scale);
    holder.add(group);
    const sockets = names.flatMap((n) => [`${n}_L`, `${n}_R`]).map((n) => model.thrusters.get(n)).filter((o) => !!o);
    const fx = createThrusters(group, sockets);
    const lamp = group.children.find((o) => o instanceof THREE.PointLight);
    if (light) lamp?.position.copy(light).divideScalar(scale);
    else lamp?.removeFromParent();
    return fx;
  };
  const main = plume(3.4, ['Main'], new THREE.Vector3(0, 5.3, -17));
  const aux = plume(1.3, ['Aux'], null);
  const lift = plume(1.5, ['LiftF', 'LiftB'], new THREE.Vector3(0, 1.2, 0));

  // 자세 제어 노즐: 짧은 원뿔 하나씩
  const cone = new THREE.CylinderGeometry(0.34, 0.07, 1, 10, 1, true).translate(0, -0.5, 0);
  const gas = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying float vT; void main() { vT = -position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying float vT; void main() { gl_FragColor = vec4(vec3(0.75, 0.9, 1.1), pow(1.0 - vT, 2.0) * 0.55); }',
  });
  holder.updateWorldMatrix(true, true);
  const inverse = holder.matrixWorld.clone().invert();
  const jets = [...model.thrusters].filter(([name]) => name.startsWith('RCS')).map(([, socket]) => {
    const mesh = new THREE.Mesh(cone, gas);
    mesh.visible = false;
    inverse.clone().multiply(socket.matrixWorld).decompose(mesh.position, mesh.quaternion, mesh.scale);
    holder.add(mesh);
    const push = new THREE.Vector3(0, 1, 0).applyQuaternion(mesh.quaternion);
    // 팔 길이 10m를 기준으로 정규화한 회전력
    const torque = mesh.position.clone().sub(center).cross(push).divideScalar(10);
    return { mesh, push, torque, level: 0 };
  });

  return {
    sparks: [main.sparks, aux.sparks, lift.sparks],
    reset(): void {
      for (const fx of [main, aux, lift]) fx.reset();
      for (const j of jets) { j.level = 0; j.mesh.visible = false; }
    },
    update(dt: number, levels: ThrustLevels, velocity: THREE.Vector3): void {
      // createThrusters는 자기 그룹 아래만 갱신한다. 소켓은 그 밖에 있으므로 먼저 맞추지 않으면 불꽃이 한 프레임 뒤처진다
      holder.updateWorldMatrix(true, true);
      // 확대한 불꽃은 겹치는 면적이 커서 메카와 같은 세기로는 하얗게 번진다
      main.update(dt, levels.main * PLUME_POWER, levels.boosting, velocity);
      aux.update(dt, levels.boosting ? PLUME_POWER : 0, levels.boosting, velocity);
      lift.update(dt, levels.lift, false, velocity);
      for (const j of jets) {
        const want = THREE.MathUtils.clamp(j.torque.dot(levels.torque) + j.push.dot(levels.force) - 0.12, 0, 1);
        j.level += (want - j.level) * Math.min(1, dt * 14);
        j.mesh.visible = j.level > 0.04;
        const flicker = 0.85 + Math.random() * 0.3;
        j.mesh.scale.set(1, (0.6 + 2.6 * j.level) * flicker, 1);
      }
    },
  };
}
