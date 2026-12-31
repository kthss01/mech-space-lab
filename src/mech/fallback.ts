import * as THREE from 'three';
import { MECH_CLIPS, THRUSTER_PREFIX, type MechClip } from '../core/types';

// mech.glb가 없을 때 쓰는 높이 8m 임시 인간형 메카. 클립도 코드로 만들어 실제 모델과 같은 경로를 탄다.

const HIP_Y = 4;
const THIGH = 1.85;
const SHIN = 1.75;

/** 한 시점의 자세. 각도는 라디안, 팔다리의 음수 X 회전은 앞으로 */
interface Pose {
  drop: number; lean: number;
  legL: number; legR: number; kneeL: number; kneeR: number;
  armL: number; armR: number; elbow: number; spread: number;
}

const BASE: Pose = { drop: 0, lean: 0, legL: 0, legR: 0, kneeL: 0, kneeR: 0, armL: 0, armR: 0, elbow: -0.2, spread: 0.08 };

/** 양 다리를 같은 각도로 굽힌 자세 */
const crouch = (a: number): Pose => ({ ...BASE, drop: (THIGH + SHIN) * (1 - Math.cos(a)), legL: -a, legR: -a, kneeL: 2 * a, kneeR: 2 * a });

function stride(t: number, swing: number, knee: number, arm: number, lean: number, bob: number, elbow: number): Pose {
  const s = Math.sin(t * Math.PI * 2);
  const c = Math.cos(t * Math.PI * 2);
  return {
    drop: bob * Math.abs(s), lean,
    legL: -swing * s, legR: swing * s,
    kneeL: knee * Math.max(0, c) + 0.1, kneeR: knee * Math.max(0, -c) + 0.1,
    armL: arm * s, armR: -arm * s, elbow, spread: 0.1,
  };
}

/** [길이(초), 정규화 시간 t의 자세] */
const POSES: Record<MechClip, [number, (t: number) => Pose]> = {
  Idle: [3, (t) => ({ ...BASE, drop: 0.05 * (1 - Math.cos(t * Math.PI * 2)) })],
  Walk: [1, (t) => stride(t, 0.5, 0.8, 0.35, 0.06, 0.15, -0.3)],
  Run: [0.7, (t) => stride(t, 0.9, 1.5, 0.8, 0.28, 0.35, -1.3)],
  Jump: [0.4, (t) => ({
    ...BASE, legL: -0.5 * t, legR: -0.15 * t, kneeL: 0.9 * t, kneeR: 0.4 * t,
    armL: 0.5 * t, armR: 0.5 * t, spread: 0.08 + 0.2 * t,
  })],
  Fall: [1.2, (t) => ({
    ...BASE, legL: -0.35, legR: -0.1, kneeL: 0.6, kneeR: 0.4,
    armL: -0.2, armR: -0.2, elbow: -0.5, spread: 0.55 + 0.05 * Math.sin(t * Math.PI * 2),
  })],
  Land: [0.5, (t) => crouch(0.75 * Math.sin(Math.PI * Math.min(1, t * 0.7 + 0.3)) * (1 - t * t * t))],
  Hover: [2, (t) => ({
    ...BASE, drop: 0.12 * Math.sin(t * Math.PI * 2), legL: -0.25, legR: 0.05, kneeL: 0.55, kneeR: 0.3,
    armL: 0.1, armR: 0.1, elbow: -0.5, spread: 0.3,
  })],
  Fly: [1, (t) => ({
    ...BASE, legL: 0.12, legR: 0.22 + 0.03 * Math.sin(t * Math.PI * 2), kneeL: 0.12, kneeR: 0.3,
    armL: 0.45, armR: 0.45, elbow: -0.15, spread: 0.25,
  })],
};

export function createFallbackModel(): { root: THREE.Object3D; clips: THREE.AnimationClip[] } {
  const armor = new THREE.MeshStandardMaterial({ color: 0x8d9db0, metalness: 0.7, roughness: 0.38 });
  const accent = new THREE.MeshStandardMaterial({ color: 0xd8742a, metalness: 0.5, roughness: 0.45 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x262b33, metalness: 0.8, roughness: 0.5 });
  const visor = new THREE.MeshStandardMaterial({ color: 0x113344, emissive: 0x44ddff, emissiveIntensity: 2.5 });

  const box = (parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    parent.add(m);
  };
  const ball = new THREE.SphereGeometry(1, 16, 12);
  const joint = (parent: THREE.Object3D, name: string, x: number, y: number, z: number, r: number) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.set(x, y, z);
    if (r > 0) {
      const m = new THREE.Mesh(ball, dark);
      m.scale.setScalar(r);
      g.add(m);
    }
    parent.add(g);
    return g;
  };
  let thrusterCount = 0;
  const thruster = (parent: THREE.Object3D, x: number, y: number, z: number, tilt: number) => {
    const g = joint(parent, `${THRUSTER_PREFIX}_${thrusterCount++}`, x, y, z, 0);
    g.rotation.x = tilt;
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 0.3, 12), dark);
    nozzle.position.y = 0.15;
    g.add(nozzle);
  };

  const root = new THREE.Group();
  const hips = joint(root, 'hips', 0, HIP_Y, 0, 0);
  box(hips, dark, 1.7, 0.7, 1.1, 0, 0.1, 0);

  const torso = joint(hips, 'torso', 0, 0.45, 0, 0.45);
  box(torso, armor, 1.5, 0.9, 1.1, 0, 0.55, 0);
  box(torso, armor, 2.7, 1.5, 1.6, 0, 1.75, 0);
  box(torso, accent, 1.2, 0.8, 0.2, 0, 1.75, 0.86);
  box(torso, dark, 1.9, 1.5, 0.7, 0, 1.8, -1.1);
  thruster(torso, -0.6, 1.0, -1.25, 0.35);
  thruster(torso, 0.6, 1.0, -1.25, 0.35);
  const head = joint(torso, 'head', 0, 2.65, 0, 0.3);
  box(head, armor, 0.9, 0.75, 0.95, 0, 0.5, 0);
  box(head, visor, 0.7, 0.18, 0.08, 0, 0.55, 0.5);
  box(head, accent, 0.12, 0.3, 0.7, 0, 0.95, 0);

  for (const [side, s] of [['L', 1], ['R', -1]] as const) {
    const arm = joint(torso, `arm${side}`, s * 1.75, 2.15, 0, 0.45);
    box(arm, accent, 0.95, 0.75, 1.15, s * 0.15, 0.25, 0);
    box(arm, armor, 0.6, 1.3, 0.65, s * 0.1, -0.85, 0);
    const fore = joint(arm, `fore${side}`, s * 0.1, -1.65, 0, 0.34);
    box(fore, armor, 0.75, 1.4, 0.8, 0, -0.8, 0);
    box(fore, dark, 0.5, 0.45, 0.55, 0, -1.72, 0);

    const leg = joint(hips, `leg${side}`, s * 0.75, -0.1, 0, 0.45);
    box(leg, armor, 0.85, 1.45, 0.95, 0, -0.9, 0);
    const shin = joint(leg, `shin${side}`, 0, -THIGH, 0, 0.4);
    box(shin, armor, 1.0, 1.45, 1.1, 0, -0.85, 0);
    box(shin, accent, 0.6, 0.7, 0.2, 0, -0.5, 0.62);
    thruster(shin, 0, -0.9, -0.75, 0.3);
    const foot = joint(shin, `foot${side}`, 0, -SHIN, 0, 0.3);
    box(foot, dark, 1.15, 0.4, 1.8, 0, -0.1, 0.25);
    thruster(foot, 0, -0.28, -0.35, 0);
  }

  return { root, clips: MECH_CLIPS.map(buildClip) };
}

function buildClip(name: MechClip): THREE.AnimationClip {
  const [duration, pose] = POSES[name];
  const steps = 16;
  const times: number[] = [];
  const hipPos: number[] = [];
  const rotations = new Map<string, number[]>();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const rot = (node: string, x: number, z = 0) => {
    let values = rotations.get(node);
    if (!values) rotations.set(node, (values = []));
    q.setFromEuler(e.set(x, 0, z));
    values.push(q.x, q.y, q.z, q.w);
  };

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = pose(t);
    times.push(t * duration);
    hipPos.push(0, HIP_Y - p.drop, 0);
    rot('torso', p.lean);
    rot('head', -p.lean * 0.6);
    rot('armL', p.armL, p.spread);
    rot('armR', p.armR, -p.spread);
    rot('foreL', p.elbow);
    rot('foreR', p.elbow);
    rot('legL', p.legL);
    rot('legR', p.legR);
    rot('shinL', p.kneeL);
    rot('shinR', p.kneeR);
    // 발바닥은 지면과 평행하게 유지
    rot('footL', -p.legL - p.kneeL);
    rot('footR', -p.legR - p.kneeR);
  }

  const tracks: THREE.KeyframeTrack[] = [new THREE.VectorKeyframeTrack('hips.position', times, hipPos)];
  for (const [node, values] of rotations) tracks.push(new THREE.QuaternionKeyframeTrack(`${node}.quaternion`, times, values));
  return new THREE.AnimationClip(name, duration, tracks);
}
