import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

/** 조종석에서 내려오는 승강 줄. 끝에 발판이 달려 있다 */
export function createCable() {
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2e33, metalness: 0.8, roughness: 0.4 });
  const grip = new THREE.MeshStandardMaterial({ color: 0xc9812c, metalness: 0.2, roughness: 0.5 });
  const line = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 6).translate(0, 0.5, 0), steel);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.014, 6, 16), grip);
  const step = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.12), grip);
  const object = new THREE.Group();
  object.add(line, handle, step);
  object.visible = false;
  for (const m of [line, handle, step]) m.castShadow = true;

  const dir = new THREE.Vector3();
  return {
    object,
    /** top에서 bottom(발판)까지 줄을 잇는다 */
    place(top: THREE.Vector3, bottom: THREE.Vector3, yaw: number): void {
      dir.subVectors(top, bottom);
      const length = Math.max(dir.length(), 0.01);
      dir.divideScalar(length);
      line.position.copy(bottom);
      line.scale.y = length;
      line.quaternion.setFromUnitVectors(UP, dir);
      // 손잡이는 Hang 클립의 오른손 높이에 둔다
      handle.position.copy(bottom).addScaledVector(dir, Math.min(length, 1.86));
      handle.rotation.y = yaw;
      step.position.copy(bottom);
      step.rotation.y = yaw;
    },
  };
}
