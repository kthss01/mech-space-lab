import * as THREE from 'three';
import { MECH_HEIGHT, type CameraRig, type MechController, type Vehicle } from '../core/types';
import { damp } from './util';

const FOV = 60;
const BOOST_FOV = 76;
const DEFAULT_PITCH = 0.15;
const ROLL_RATE = 1.6;

export function createCameraRig(): CameraRig {
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 60000);
  let yaw = 0;
  let pitch = DEFAULT_PITCH; // 양수면 내려다본다
  // 실제 거리 = 대상의 기본 거리 × 사용자가 휠로 정한 배율
  let base = 24;
  let zoom = 1;
  let targetZoom = 1;
  let distance = base;
  let height = MECH_HEIGHT;
  let time = 0;
  let shake = 0;

  const orientation = new THREE.Quaternion();
  const q = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const anchor = new THREE.Vector3();
  const focus = new THREE.Vector3();
  const target = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const AXIS_X = new THREE.Vector3(1, 0, 0);
  const AXIS_Y = new THREE.Vector3(0, 1, 0);
  const AXIS_Z = new THREE.Vector3(0, 0, 1);

  const fromAngles = () => orientation.setFromEuler(euler.set(-pitch, yaw + Math.PI, 0));
  const heightOf = (a: MechController) => a.height ?? (a as Partial<Vehicle>).spec?.height ?? MECH_HEIGHT;
  const distanceOf = (a: MechController) => {
    const spec = (a as Partial<Vehicle>).spec;
    // 함선은 높이보다 길이가 훨씬 길어 더 멀리서 본다
    return a.viewDistance ?? (spec?.kind === 'ship' ? THREE.MathUtils.clamp(spec.radius * 6.5, 45, 60) : Math.max(heightOf(a) * 3, (spec?.radius ?? 0) * 3.5));
  };
  const getFocus = (a: MechController) => focus.copy(a.position).setY(a.position.y + height / 2);
  /** 대상의 윗몸이 화면 중앙보다 약간 아래에 오도록 시점을 위로 올리는 높이 */
  const lift = () => height * 0.25 + distance * 0.09;

  function place(): void {
    offset.set(0, lift(), distance).applyQuaternion(orientation);
    camera.position.copy(anchor).add(offset);
    camera.quaternion.copy(orientation);
  }

  return {
    camera,
    snap(mech, y) {
      yaw = y;
      // 우주에서는 수평으로 시작해야 전진이 곧게 나간다
      pitch = mech.state.mode === 'space' ? 0 : DEFAULT_PITCH;
      height = heightOf(mech);
      base = distanceOf(mech);
      zoom = targetZoom;
      distance = base * zoom;
      shake = 0;
      fromAngles();
      anchor.copy(getFocus(mech));
      place();
      camera.fov = FOV;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    },
    update(dt, input, mech, world) {
      time += dt;
      targetZoom = THREE.MathUtils.clamp(targetZoom * Math.exp(input.zoom * 0.12), 0.34, 2.5);
      zoom += (targetZoom - zoom) * damp(10, dt);
      // 타고 내릴 때 대상의 크기가 바뀌어도 화면이 튀지 않게 따라간다
      base += (distanceOf(mech) - base) * damp(3, dt);
      height += (heightOf(mech) - height) * damp(3, dt);
      distance = base * zoom;

      if (world.kind === 'space') {
        // 로컬 축 누적 회전: 롤과 전방향 피치가 가능하다
        orientation
          .multiply(q.setFromAxisAngle(AXIS_Y, -input.look.x))
          .multiply(q.setFromAxisAngle(AXIS_X, -input.look.y))
          .multiply(q.setFromAxisAngle(AXIS_Z, -input.roll * ROLL_RATE * dt))
          .normalize();
      } else {
        yaw -= input.look.x;
        pitch = THREE.MathUtils.clamp(pitch + input.look.y, -0.9, 1.35);
        fromAngles();
      }

      // 부드럽게 따라가되 지연 거리를 제한해 고속에서도 화면을 벗어나지 않게 한다
      getFocus(mech);
      anchor.lerp(focus, damp(14, dt));
      offset.subVectors(anchor, focus).clampLength(0, distance * 0.15);
      anchor.copy(focus).add(offset);
      place();

      // 지형과 충돌체 속으로 들어가지 않게 밀어낸다
      let pushed = false;
      const clearance = Math.min(1.5, height * 0.2);
      const ground = world.groundHeight(camera.position.x, camera.position.z);
      if (ground !== null && camera.position.y < ground + clearance) {
        camera.position.y = ground + clearance;
        pushed = true;
      }
      if (world.resolveCollision(camera.position, Math.min(1, height * 0.2))) pushed = true;
      if (pushed) {
        camera.up.set(0, 1, 0).applyQuaternion(orientation);
        target.set(0, lift(), 0).applyQuaternion(orientation).add(anchor);
        camera.lookAt(target);
      }

      const boosting = mech.state.boosting;
      shake += ((boosting ? 1 : 0) - shake) * damp(5, dt);
      if (shake > 0.01) {
        camera.position.x += Math.sin(time * 53) * 0.07 * shake;
        camera.position.y += Math.sin(time * 67 + 1.3) * 0.07 * shake;
        camera.position.z += Math.sin(time * 41 + 2.1) * 0.05 * shake;
      }
      const fov = camera.fov + ((boosting ? BOOST_FOV : FOV) - camera.fov) * damp(5, dt);
      if (Math.abs(fov - camera.fov) > 0.001) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();
    },
  };
}

const NEAR = 0.5;
const forward = new THREE.Vector3();
const toward = new THREE.Vector3();

/**
 * 격납고처럼 좁은 곳에서 기체와 카메라 사이를 가리는 구조물을 근평면으로 잘라 낸다.
 * 바닥과 천장이 화면 안에서 잘려 보이지 않는 거리까지만 자른다.
 */
export function cutAway(camera: THREE.PerspectiveCamera, vehicle: Vehicle | null, ceiling = Infinity): void {
  let near = NEAR;
  if (vehicle) {
    camera.getWorldDirection(forward);
    const depth = toward.copy(vehicle.position).setY(vehicle.position.y + vehicle.spec.height / 2).sub(camera.position).dot(forward);
    const half = THREE.MathUtils.degToRad(camera.fov / 2);
    const down = Math.asin(THREE.MathUtils.clamp(-forward.y, -1, 1));
    /** 화면 가장자리(angle)에서 gap만큼 떨어진 면이 보이기 시작하는 깊이 */
    const reach = (gap: number, angle: number) => (angle > 0.02 ? (gap / Math.sin(Math.min(angle, Math.PI / 2))) * Math.cos(half) : Infinity);
    const limit = Math.min(reach(camera.position.y, half + down), reach(ceiling - camera.position.y, half - down));
    near = Math.max(NEAR, Math.min(depth - vehicle.spec.radius, limit * 0.96));
  }
  if (Math.abs(camera.near - near) < 0.01) return;
  camera.near = near;
  camera.updateProjectionMatrix();
}
