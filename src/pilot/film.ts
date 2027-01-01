import * as THREE from 'three';
import type { Vehicle, World } from '../core/types';
import type { Pilot } from './controller';
import type { BoardingPoints } from './sockets';

/**
 * ride: 옆에서 조종사를 따라간다, cockpit: 조종석 근접, rise: 일어서는 기체를 올려다본다.
 * stairs: 계단을 오르내리는 조종사, cabin: 비행선 조종실 안
 */
export type Shot = 'ride' | 'cockpit' | 'rise' | 'stairs' | 'cabin';

const UP = new THREE.Vector3(0, 1, 0);

/** 탑승·하차 연출의 카메라. 장면이 바뀌면 끊어서 전환하고, 장면 안에서는 천천히 움직인다 */
export function createFilm() {
  const eye = new THREE.Vector3();
  const look = new THREE.Vector3();
  const side = new THREE.Vector3();
  const front = new THREE.Vector3();
  const base = new THREE.Vector3();
  let current: Shot | null = null;
  let time = 0;
  /** 직전 카메라가 있던 쪽. 탑승 장면을 같은 쪽에서 이어 보여 준다 */
  let sign = 1;

  const axes = (v: Vehicle) => {
    front.set(0, 0, 1).applyQuaternion(v.object.quaternion).setY(0).normalize();
    side.crossVectors(UP, front);
  };

  return {
    begin(camera: THREE.Camera, v: Vehicle): void {
      axes(v);
      current = null;
      sign = base.subVectors(camera.position, v.position).dot(side) < 0 ? -1 : 1;
    },
    shoot(dt: number, camera: THREE.PerspectiveCamera, shot: Shot, v: Vehicle, pilot: Pilot, points: BoardingPoints, world: World): void {
      const cut = shot !== current;
      if (cut) {
        current = shot;
        time = 0;
      }
      time += dt;
      axes(v);
      const size = Math.max(v.spec.height, v.spec.radius * 1.2);
      // 세로 화면에서는 좌우가 잘리지 않게 물러난다
      const wide = Math.max(1, 1.15 / camera.aspect);
      let fov = 50;
      if (shot === 'ride') {
        // 기체 전신과 조종사가 함께 들어오는 옆 앞. 조종사 높이를 따라 오른다
        base.copy(points.board);
        look.copy(pilot.position).y += 1.1;
        eye.copy(base).addScaledVector(side, sign * (4 + size * 0.32) * wide).addScaledVector(front, (1.2 + size * 0.22) * wide);
        eye.y = base.y + 1 + (pilot.position.y - base.y) * 0.75;
        look.addScaledVector(front, -0.7);
      } else if (shot === 'stairs') {
        // 계단 앞쪽 낮은 곳에서 배 밑으로 걸어 올라가는 모습을 본다
        look.copy(pilot.position).y += 1.1;
        eye.copy(points.board).addScaledVector(points.facing, 3.2 * wide).addScaledVector(side, sign * 2.6 * wide);
        eye.y = points.board.y + 1.5;
        fov = 52;
      } else if (shot === 'cabin') {
        // 앞 유리 바로 안쪽에서 좌석을 돌아본다
        look.copy(points.seat).y += 0.35;
        eye.copy(points.seat).addScaledVector(points.facing, 1.25).addScaledVector(side, sign * 0.85);
        eye.y += 0.95;
        fov = 62;
      } else if (shot === 'cockpit') {
        const near = (3.5 - Math.min(time, 2) * 0.3) * wide;
        look.copy(points.seat).y += 0.2;
        eye.copy(points.seat).addScaledVector(points.facing, near).addScaledVector(side, sign * 0.55);
        eye.y += 0.55;
        fov = 48;
      } else {
        const k = Math.min(time / 1.8, 1);
        base.copy(v.position);
        // 함선은 앞뒤로 길어 기수 밖까지 물러나야 전체가 보인다
        const size = v.spec.kind === 'ship' ? v.spec.radius * 4.2 : Math.max(v.spec.height, v.spec.radius * 1.2);
        eye.copy(base).addScaledVector(front, size * (0.95 - 0.12 * k) * wide).addScaledVector(side, -sign * size * 0.38 * wide);
        eye.y = base.y + size * 0.1;
        look.copy(base).y += v.spec.height * (0.55 + 0.1 * k);
        fov = 58;
      }

      world.resolveCollision(eye, 0.3);
      const ground = world.groundHeight(eye.x, eye.z);
      if (ground !== null) eye.y = Math.max(eye.y, ground + 0.4);
      if (cut) camera.position.copy(eye);
      else camera.position.lerp(eye, 1 - Math.exp(-8 * dt));
      camera.up.copy(UP);
      camera.lookAt(look);
      if (camera.fov !== fov) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();
    },
  };
}
