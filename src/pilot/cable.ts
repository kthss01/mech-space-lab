import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
/** Hang 클립에서 오른손이 줄을 잡는 높이(m) */
const GRIP = 1.86;

/** 조종석에서 뻗어 나오는 승강 팔과 줄. 줄 끝에 발판이 달려 있다 */
export function createCable() {
  const steel = new THREE.MeshStandardMaterial({ color: 0x3a3f46, metalness: 0.8, roughness: 0.4 });
  const grip = new THREE.MeshStandardMaterial({ color: 0xc9812c, metalness: 0.2, roughness: 0.5 });
  const line = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 6).translate(0, 0.5, 0), steel);
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 1, 8).translate(0, 0.5, 0), steel);
  const pulley = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.16), grip);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.014, 6, 16), grip);
  const step = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.12), grip);
  const object = new THREE.Group();
  object.add(line, boom, pulley, handle, step);
  object.visible = false;
  for (const m of [line, boom, pulley, handle, step]) m.castShadow = true;

  const top = new THREE.Vector3();
  const dir = new THREE.Vector3();
  return {
    object,
    /** anchor에서 발판 바로 위까지 팔을 뻗고, 거기서 bottom(발판)까지 줄을 곧게 내린다 */
    place(anchor: THREE.Vector3, bottom: THREE.Vector3, yaw: number): void {
      top.set(bottom.x, Math.max(anchor.y, bottom.y + GRIP + 0.15), bottom.z);
      dir.subVectors(top, anchor);
      const reach = Math.max(dir.length(), 0.01);
      boom.position.copy(anchor);
      boom.scale.y = reach;
      boom.quaternion.setFromUnitVectors(UP, dir.divideScalar(reach));
      line.position.copy(bottom);
      line.scale.y = top.y - bottom.y;
      handle.position.copy(bottom).y += GRIP;
      pulley.position.copy(top);
      step.position.copy(bottom);
      pulley.rotation.y = handle.rotation.y = step.rotation.y = yaw;
    },
  };
}
