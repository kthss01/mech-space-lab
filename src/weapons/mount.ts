/**
 * 무기 모델을 메카에 붙이고, 조준할 때 허리와 오른팔을 덧돌린다.
 * 소켓(SOCKET_*)이 있으면 그 위치를, 없으면 손·어깨 뼈로 계산한 위치를 쓴다.
 * 방향은 소켓의 축에 기대지 않고 부모 뼈가 바인드 자세에서 돈 만큼을 따른다.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MUZZLE_PREFIX } from '../core/types';
import { damp } from '../mech/util';
import type { GunId } from './specs';

const UP = new THREE.Vector3(0, 1, 0);
/** 대기 중 무기를 살짝 내려 든다 */
const REST = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.5);
const PITCH_UP = new THREE.Vector3(1, 0, 0);
/** 바인드 자세에서 어깨 뼈 기준 포드 위치 */
const POD_OFFSET = new THREE.Vector3(0.36, 0.76, -0.12);
const FILES: Record<GunId, string> = { rifle: 'rifle', cannon: 'cannon', missile: 'pod' };

interface Model {
  root: THREE.Group;
  muzzles: THREE.Object3D[];
  spin: THREE.Object3D | null;
}

interface Anchor {
  node: THREE.Object3D;
  /** 회전을 따르는 뼈와 그 바인드 회전의 역 */
  bone: THREE.Object3D;
  unbind: THREE.Quaternion;
}

export interface AimState {
  /** 조준 지점(월드) */
  point: THREE.Vector3;
  /** 조준·발사 중이면 true */
  engaged: boolean;
  /** 고른 총. 빔 검을 들었으면 null */
  weapon: GunId | null;
  grounded: boolean;
  /** 반동 0..1 */
  kick: number;
  /** 무기를 꺼내는 중이면 1보다 작다 */
  drawn: number;
  /** 빔 검을 쓰는 동안 총을 왼손으로 옮긴 정도 0..1 */
  stow: number;
}

function loadModel(id: GunId, model: Model): void {
  const url = `${import.meta.env.BASE_URL}models/weapons/${FILES[id]}.glb`;
  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url).then((gltf) => {
    gltf.scene.traverse((o) => {
      if (o.name.startsWith(MUZZLE_PREFIX)) model.muzzles.push(o);
      if (o.name === 'Spin') model.spin = o;
      if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
    });
    model.muzzles.sort((a, b) => a.name.localeCompare(b.name));
    model.root.add(gltf.scene);
  }).catch((e: unknown) => console.warn(`무기 모델을 불러오지 못했다: ${url}`, e));
}

export function createMount(mech: THREE.Object3D) {
  const group = new THREE.Group();
  const models = Object.fromEntries((Object.keys(FILES) as GunId[]).map((id) => {
    const model: Model = { root: new THREE.Group(), muzzles: [], spin: null };
    group.add(model.root);
    loadModel(id, model);
    return [id, model];
  })) as Record<GunId, Model>;

  const find = (name: string) => mech.getObjectByName(name) ?? null;
  let skeleton: THREE.Skeleton | null = null;
  mech.traverse((o) => { if (!skeleton && o instanceof THREE.SkinnedMesh) skeleton = o.skeleton; });

  /** 뼈의 바인드 회전의 역. 스키닝 정보가 없으면 단위 회전 */
  function unbindOf(bone: THREE.Object3D): THREE.Quaternion {
    const q = new THREE.Quaternion();
    const s = skeleton as THREE.Skeleton | null;
    const i = s ? s.bones.indexOf(bone as THREE.Bone) : -1;
    if (i < 0) return q;
    const p = new THREE.Vector3();
    const scale = new THREE.Vector3();
    s!.boneInverses[i].clone().invert().decompose(p, q, scale);
    return q.invert();
  }

  function anchor(socket: string, bone: string): Anchor | null {
    const s = find(socket);
    const b = find(bone) ?? s?.parent ?? null;
    return b ? { node: s ?? b, bone: b, unbind: unbindOf(b) } : null;
  }
  const hand = anchor('SOCKET_HandR', 'hand_R');
  const leftHand = anchor('SOCKET_HandL', 'hand_L');
  const finger = find('SOCKET_HandR') ? null : find('fing1_R');
  const shoulder = anchor('SOCKET_ShoulderL', 'pauldron_L');
  const hasShoulderSocket = !!find('SOCKET_ShoulderL');

  const hips = find('hips');
  const spine = find('spine');
  const upper = find('upper_R');
  const fore = find('fore_R');
  const palm = find('hand_R');
  const hipsUnbind = hips ? unbindOf(hips) : new THREE.Quaternion();

  /** 애니메이션 값 위에 덧씌운 뼈 회전. 믹서가 값을 다시 쓰지 않는 프레임에는 원래 값으로 되돌린다 */
  const layers = [spine, upper, fore].filter((b): b is THREE.Object3D => !!b)
    .map((bone) => ({ bone, base: bone.quaternion.clone(), written: new THREE.Quaternion(NaN) }));

  let twist = 0;
  let weight = 0;
  let spinSpeed = 0;
  let held: GunId = 'rifle';

  const body = new THREE.Quaternion();
  const q = new THREE.Quaternion();
  const delta = new THREE.Quaternion();
  const parentQ = new THREE.Quaternion();
  const look = new THREE.Matrix4();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const axis = new THREE.Vector3();

  /** bone의 월드 회전을 rotation만큼 더 돌린다(amount 0..1) */
  function rotateWorld(bone: THREE.Object3D, rotation: THREE.Quaternion, amount: number): void {
    bone.parent!.getWorldQuaternion(parentQ);
    bone.getWorldQuaternion(q).premultiply(rotation).premultiply(parentQ.invert());
    bone.quaternion.slerp(q, amount);
    bone.updateWorldMatrix(false, true);
  }

  /** bone에서 child를 향하는 방향이 want가 되도록 돌린다 */
  function point(bone: THREE.Object3D, child: THREE.Object3D, want: THREE.Vector3, amount: number): void {
    bone.getWorldPosition(a);
    child.getWorldPosition(b).sub(a).normalize();
    rotateWorld(bone, delta.setFromUnitVectors(b, want), amount);
  }

  function aimArm(aim: AimState): void {
    for (const l of layers) {
      if (l.bone.quaternion.equals(l.written)) l.bone.quaternion.copy(l.base);
      else l.base.copy(l.bone.quaternion);
    }
    mech.updateWorldMatrix(true, true);
    if (hips) hips.getWorldQuaternion(body).multiply(hipsUnbind);
    else mech.getWorldQuaternion(body);

    // 허리를 목표 쪽으로 돌린다. 지상에서는 한 바퀴, 비행 중에는 추진기가 어긋나지 않게 조금만
    let want = 0;
    if (aim.engaged && spine) {
      spine.getWorldPosition(a);
      dir.subVectors(aim.point, a).applyQuaternion(delta.copy(body).invert());
      want = Math.atan2(dir.x, dir.z);
      if (!aim.grounded) want = THREE.MathUtils.clamp(want, -0.8, 0.8);
    }
    const diff = want - twist;
    twist += Math.atan2(Math.sin(diff), Math.cos(diff)) * damp(12, frameDt);
    twist = Math.atan2(Math.sin(twist), Math.cos(twist));
    if (spine && Math.abs(twist) > 1e-3) {
      axis.copy(UP).applyQuaternion(body);
      rotateWorld(spine, delta.setFromAxisAngle(axis, twist), 1);
    }

    if (weight > 0.001 && upper && fore && palm) {
      upper.getWorldPosition(a);
      dir.subVectors(aim.point, a).normalize();
      // 팔꿈치를 아래 바깥으로 살짝 굽혀 겨눈다
      const elbow = axis.set(-0.2, -0.65, 0).applyQuaternion(body).addScaledVector(dir, 0.75).normalize();
      point(upper, fore, elbow, weight);
      point(fore, palm, dir, weight);
    }
    for (const l of layers) l.written.copy(l.bone.quaternion);
  }

  /** 조준 지점을 향하는 월드 회전 */
  function lookAt(from: THREE.Vector3, to: THREE.Vector3, up: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
    // Object3D.lookAt과 같이 +Z가 목표를 향한다
    return out.setFromRotationMatrix(look.lookAt(to, from, up));
  }

  function place(model: Model, at: Anchor | null, offset: THREE.Vector3 | null, aim: AimState, aiming: number, fallback: THREE.Vector3): void {
    const root = model.root;
    if (at) {
      at.node.getWorldPosition(root.position);
      at.bone.getWorldQuaternion(delta).multiply(at.unbind);
      if (offset) root.position.add(a.copy(offset).applyQuaternion(delta));
    } else {
      mech.getWorldQuaternion(delta);
      root.position.copy(fallback).applyQuaternion(delta).add(a.setFromMatrixPosition(mech.matrixWorld));
    }
    root.quaternion.copy(delta).multiply(offset || model === models.missile ? q.identity() : REST);
    if (aiming > 0.001) root.quaternion.slerp(lookAt(root.position, aim.point, b.copy(UP).applyQuaternion(body), q), aiming);
  }

  let frameDt = 0;
  const keepAt = new THREE.Vector3();
  const keepQ = new THREE.Quaternion();
  const fallbackHand = new THREE.Vector3(-1.6, 3.6, 0.3);
  const fallbackShoulder = new THREE.Vector3(1.7, 7.3, -0.1);

  return {
    group,
    /** 애니메이션이 적용된 뒤에 호출한다. overlay는 총을 놓기 전에 몸에 덧씌울 동작이다 */
    update(dt: number, aim: AimState, overlay?: () => void): void {
      frameDt = dt;
      weight += ((aim.engaged ? 1 : 0) - weight) * damp(14, dt);
      if (aim.weapon && aim.weapon !== 'missile') held = aim.weapon;
      aimArm(aim);
      overlay?.();

      const firingMissile = aim.weapon === 'missile';
      for (const id of ['rifle', 'cannon'] as const) {
        const model = models[id];
        model.root.visible = id === held;
        if (!model.root.visible) continue;
        place(model, hand, null, aim, weight, fallbackHand);
        // 손 뼈만 있으면 손바닥 쪽으로 옮긴다
        if (finger && hand) model.root.position.lerp(finger.getWorldPosition(a), 0.6);
        if (aim.stow > 0.001 && leftHand) {
          keepAt.copy(model.root.position);
          keepQ.copy(model.root.quaternion);
          place(model, leftHand, null, aim, 0, fallbackHand);
          model.root.position.lerp(keepAt, 1 - aim.stow);
          model.root.quaternion.slerp(keepQ, 1 - aim.stow);
        }
        const active = id === aim.weapon;
        model.root.scale.setScalar(active ? 0.5 + 0.5 * aim.drawn : 1);
        if (active && aim.kick > 0.001) {
          model.root.position.addScaledVector(a.set(0, 0, 1).applyQuaternion(model.root.quaternion), -aim.kick * 0.3);
          model.root.quaternion.multiply(q.setFromAxisAngle(PITCH_UP, -aim.kick * 0.07));
        }
      }
      place(models.missile, shoulder, hasShoulderSocket ? null : POD_OFFSET, aim, firingMissile ? weight : 0, fallbackShoulder);

      const cannon = models.cannon;
      spinSpeed += ((aim.weapon === 'cannon' && aim.kick > 0.05 ? 28 : 0) - spinSpeed) * damp(4, dt);
      if (cannon.spin) cannon.spin.rotation.z += spinSpeed * dt;
      group.updateMatrixWorld(true);
    },
    /** 총구의 월드 위치. 포드는 index로 발사관을 고른다 */
    muzzle(id: GunId, index: number, out: THREE.Vector3): THREE.Vector3 {
      const model = models[id];
      const node = model.muzzles[index % Math.max(1, model.muzzles.length)];
      return out.setFromMatrixPosition((node ?? model.root).matrixWorld);
    },
    /** 무기가 바라보는 방향 */
    forward(id: GunId, out: THREE.Vector3): THREE.Vector3 {
      return out.set(0, 0, 1).applyQuaternion(models[id].root.quaternion);
    },
    /** 조준 자세가 얼마나 올라왔는지 0..1 */
    get raised(): number {
      return weight;
    },
  };
}
