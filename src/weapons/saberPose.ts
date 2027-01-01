/**
 * 검을 쓰는 동안 기체의 온몸을 덧돌린다. 애니메이션이 만든 자세 위에서 골반, 허리, 두 팔, 손목, 두 다리를 계산한다.
 * 팔과 칼의 방향은 모두 무대 좌표(+Z가 겨눈 쪽, +Y가 위, +X가 기체의 왼쪽)로 받는다.
 */
import * as THREE from 'three';

export interface Turn { yaw: number; pitch: number; roll: number }

export interface Pose {
  /** 오른쪽 어깨에서 손까지의 방향과, 팔을 편 정도 0..1 */
  arm: THREE.Vector3;
  reach: number;
  /** 칼끝과 날이 향하는 방향 */
  blade: THREE.Vector3;
  edge: THREE.Vector3;
  left: THREE.Vector3;
  leftReach: number;
  /** 골반(온몸)과 허리의 회전 */
  body: Turn;
  chest: Turn;
  /** 지상에서 앞으로 내디딘 발. 1이면 오른발, -1이면 왼발 */
  lead: number;
  /** 몸을 낮춘 정도 0..1 */
  crouch: number;
}

/** 부위마다 덧씌우는 세기 0..1 */
export interface PoseWeights {
  arm: number;
  left: number;
  /** 겨눈 방향으로 온몸을 돌리는 정도 */
  engage: number;
  legs: number;
  /** 꽂아 둔 검 쪽으로 손을 뻗는 정도 */
  toStow: number;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function makePose(p: Omit<Partial<Pose>, 'arm' | 'blade' | 'edge' | 'left' | 'body' | 'chest'> & {
  arm: number[]; blade: number[]; edge: number[]; left: number[]; body?: number[]; chest?: number[];
}): Pose {
  const dir = (a: number[]) => V(a[0], a[1], a[2]).normalize();
  const turn = (a: number[] = [0, 0, 0]): Turn => ({ yaw: a[0], pitch: a[1], roll: a[2] });
  return {
    arm: dir(p.arm), blade: dir(p.blade), edge: dir(p.edge), left: dir(p.left), body: turn(p.body), chest: turn(p.chest),
    reach: p.reach ?? 0.85, leftReach: p.leftReach ?? 0.85, lead: p.lead ?? 0, crouch: p.crouch ?? 0,
  };
}

const axis = new THREE.Vector3();
/** 단위 벡터 a에서 b로 구면을 따라 간다. out은 a나 b여도 된다 */
export function slerpDir(out: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, k: number): THREE.Vector3 {
  const angle = Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1));
  axis.crossVectors(a, b);
  out.copy(a);
  if (angle < 1e-4) return out;
  if (axis.lengthSq() < 1e-6) axis.set(0, 1, 0).cross(a);
  return out.applyAxisAngle(axis.normalize(), angle * k);
}

const mixTurn = (out: Turn, a: Turn, b: Turn, k: number) => {
  out.yaw = a.yaw + (b.yaw - a.yaw) * k;
  out.pitch = a.pitch + (b.pitch - a.pitch) * k;
  out.roll = a.roll + (b.roll - a.roll) * k;
};

export function blendPose(out: Pose, a: Pose, b: Pose, k: number): Pose {
  slerpDir(out.arm, a.arm, b.arm, k);
  slerpDir(out.blade, a.blade, b.blade, k);
  slerpDir(out.edge, a.edge, b.edge, k);
  slerpDir(out.left, a.left, b.left, k);
  mixTurn(out.body, a.body, b.body, k);
  mixTurn(out.chest, a.chest, b.chest, k);
  for (const key of ['reach', 'leftReach', 'lead', 'crouch'] as const) out[key] = a[key] + (b[key] - a[key]) * k;
  return out;
}

interface Limb {
  root: THREE.Object3D;
  mid: THREE.Object3D;
  end: THREE.Object3D;
  /** 바인드 자세의 (뼈 방향, 굽힘 축) 틀의 역. 뼈 로컬 좌표 */
  rootFrame: THREE.Quaternion;
  midFrame: THREE.Quaternion;
}

const m4 = new THREE.Matrix4();
const c1 = new THREE.Vector3();
const c2 = new THREE.Vector3();
/** y축이 dir, x축이 hinge에 가까운 회전 */
function frameOf(dir: THREE.Vector3, hinge: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  c1.copy(hinge).addScaledVector(dir, -hinge.dot(dir)).normalize();
  c2.crossVectors(c1, dir);
  return out.setFromRotationMatrix(m4.makeBasis(c1, dir, c2));
}

export function createSaberPose(mech: THREE.Object3D) {
  const find = (name: string) => mech.getObjectByName(name) ?? null;
  let skeleton: THREE.Skeleton | null = null;
  mech.traverse((o) => { if (!skeleton && o instanceof THREE.SkinnedMesh) skeleton = o.skeleton; });
  /** 뼈의 바인드 회전. 기체 좌표(+Z 정면) 기준이다 */
  function bindOf(bone: THREE.Object3D): THREE.Quaternion {
    const q = new THREE.Quaternion();
    const s = skeleton as THREE.Skeleton | null;
    const i = s ? s.bones.indexOf(bone as THREE.Bone) : -1;
    if (i >= 0) s!.boneInverses[i].clone().invert().decompose(new THREE.Vector3(), q, new THREE.Vector3());
    return q;
  }

  function limb(names: [string, string, string], hinge: THREE.Vector3): Limb | null {
    const [root, mid, end] = names.map(find);
    if (!root || !mid || !end) return null;
    const frame = (bone: THREE.Object3D, child: THREE.Object3D) =>
      frameOf(child.position.clone().normalize(), hinge.clone().applyQuaternion(bindOf(bone).invert()), new THREE.Quaternion()).invert();
    return { root, mid, end, rootFrame: frame(root, mid), midFrame: frame(mid, end) };
  }
  const armR = limb(['upper_R', 'fore_R', 'hand_R'], V(-1, 0, 0));
  const armL = limb(['upper_L', 'fore_L', 'hand_L'], V(-1, 0, 0));
  const legR = limb(['thigh_R', 'shin_R', 'foot_R'], V(1, 0, 0));
  const legL = limb(['thigh_L', 'shin_L', 'foot_L'], V(1, 0, 0));
  const hips = find('hips');
  const spine = find('spine');
  const chest = find('chest') ?? spine;
  const palm = find('SOCKET_HandR') ?? find('hand_R');
  const hipsBind = hips ? bindOf(hips).invert() : new THREE.Quaternion();
  const footBind = [legR, legL].map((l) => (l ? bindOf(l.end) : new THREE.Quaternion()));
  // 손가락은 손잡이를 감싸도록 조금 더 오므린다
  const fingers = ['fing1_R', 'fing2_R'].map(find).filter((f): f is THREE.Object3D => !!f);
  /** 손의 크기. 아스트라가 1이다 */
  const handScale = THREE.MathUtils.clamp((find('SOCKET_HandR')?.position.length() ?? 0.69) / 0.69, 0.82, 1.15);

  // 믹서가 값을 다시 쓰지 않는 프레임에는 덧씌우기 전 값으로 되돌린다
  const layers = [hips, spine, armR?.root, armR?.mid, armR?.end, armL?.root, armL?.mid, legR?.root, legR?.mid, legR?.end, legL?.root, legL?.mid, legL?.end, ...fingers]
    .filter((b): b is THREE.Object3D => !!b)
    .map((bone) => ({ bone, base: new THREE.Quaternion(), written: new THREE.Quaternion(NaN), at: new THREE.Vector3(), wroteAt: new THREE.Vector3(NaN) }));

  const q = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const parentQ = new THREE.Quaternion();
  const body = new THREE.Quaternion();
  const stage = new THREE.Quaternion();
  const level = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const pole = new THREE.Vector3();
  const hinge = new THREE.Vector3();
  const goal = new THREE.Vector3();
  const x = new THREE.Vector3();
  const y = new THREE.Vector3();
  const z = new THREE.Vector3();
  const grip = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const stow = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  /** 꽂아 두는 자리(골반 기준, 기체 좌표) */
  const stowAt = new THREE.Vector3(0, 0.1, -0.95);
  const lastLead = { value: 0, lift: 0 };

  const turnQuat = (t: Turn, k = 1) => q2.setFromEuler(euler.set(t.pitch * k, t.yaw * k, t.roll * k));

  /** bone의 월드 회전을 want 쪽으로 amount만큼 옮긴다 */
  function setWorld(bone: THREE.Object3D, want: THREE.Quaternion, amount: number): void {
    bone.parent!.getWorldQuaternion(parentQ).invert();
    bone.quaternion.slerp(parentQ.multiply(want), amount);
    bone.updateWorldMatrix(false, true);
  }

  /** 끝 뼈가 target에 닿도록 두 마디를 굽힌다. bend는 팔꿈치나 무릎이 나오는 쪽 */
  function solve(l: Limb, target: THREE.Vector3, bend: THREE.Vector3, amount: number): void {
    l.root.getWorldPosition(a);
    const upper = l.mid.position.length();
    const lower = l.end.position.length();
    dir.subVectors(target, a);
    const d = THREE.MathUtils.clamp(dir.length(), Math.abs(upper - lower) + 0.05, (upper + lower) * 0.995);
    dir.normalize();
    pole.copy(bend).addScaledVector(dir, -bend.dot(dir));
    if (pole.lengthSq() < 1e-4) pole.set(dir.y, -dir.x, 0.01);
    pole.normalize();
    hinge.crossVectors(pole, dir);
    const cos = THREE.MathUtils.clamp((upper * upper + d * d - lower * lower) / (2 * upper * d), -1, 1);
    const sin = Math.sqrt(1 - cos * cos);
    b.copy(dir).multiplyScalar(cos).addScaledVector(pole, sin);
    setWorld(l.root, frameOf(b, hinge, q).multiply(l.rootFrame), amount);
    // 윗마디를 놓은 뒤의 실제 위치에서 아랫마디를 겨눈다
    b.multiplyScalar(-upper).addScaledVector(dir, d).normalize();
    setWorld(l.mid, frameOf(b, hinge, q).multiply(l.midFrame), amount);
  }

  function basis(forward: THREE.Vector3, up: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
    x.crossVectors(up, forward);
    if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
    x.normalize();
    y.crossVectors(forward, x);
    return out.setFromRotationMatrix(m4.makeBasis(x, y, z.copy(forward)));
  }

  return {
    handScale,
    /** 쥔 검과 꽂아 둔 검의 자리. apply 뒤에 읽는다 */
    grip,
    stow,
    /** 몸통 중심. 겨누고 거리를 재는 기준이다 */
    center(out: THREE.Vector3): THREE.Vector3 {
      return chest ? chest.getWorldPosition(out) : out.copy(mech.position);
    },
    /** 오른쪽 어깨의 월드 위치와 팔 전체 길이 */
    shoulder: (out: THREE.Vector3): THREE.Vector3 => (armR ? armR.root.getWorldPosition(out) : out.copy(mech.position)),
    armLength: armR ? armR.mid.position.length() + armR.end.position.length() : 2.5,
    /** 무대 좌표를 월드로 돌리는 회전 */
    stage,
    /** 덧씌운 자세를 걷어 낸다. 다른 덧씌우기(총 조준)보다 먼저 부른다 */
    restore(): void {
      for (const l of layers) {
        if (l.bone.quaternion.equals(l.written)) l.bone.quaternion.copy(l.base);
        if (l.bone.position.equals(l.wroteAt)) l.bone.position.copy(l.at);
      }
    },
    /** aim은 겨눈 방향, up은 화면의 위쪽(둘 다 월드 단위 벡터) */
    apply(dt: number, pose: Pose, w: PoseWeights, aim: THREE.Vector3, up: THREE.Vector3, grounded: boolean): void {
      for (const l of layers) {
        l.base.copy(l.bone.quaternion);
        l.at.copy(l.bone.position);
      }
      mech.updateWorldMatrix(true, true);
      if (hips) hips.getWorldQuaternion(body).multiply(hipsBind);
      else mech.getWorldQuaternion(body);
      basis(aim, up, stage);
      // 지상에서는 몸을 세운 채 좌우로만 돌린다
      if (grounded) basis(dir.copy(aim).setY(0).normalize(), up, level);
      else level.copy(stage);

      if (hips && w.engage > 0.001) {
        q.copy(level).multiply(turnQuat(grounded ? { yaw: pose.body.yaw, pitch: 0, roll: 0 } : pose.body)).multiply(q2.copy(hipsBind).invert());
        const drop = grounded ? pose.crouch * w.legs * (legR ? legR.mid.position.length() : 1) * 0.42 : 0;
        if (drop > 0.001) {
          hips.parent!.worldToLocal(hips.getWorldPosition(a).addScaledVector(up, -drop));
          hips.position.copy(a);
        }
        setWorld(hips, q, w.engage);
        hips.getWorldQuaternion(body).multiply(hipsBind);
      }
      // 검을 들고만 있을 때는 몸을 따라가고, 벨 때는 겨눈 쪽을 기준으로 삼는다
      stage.slerp(body, 1 - w.engage);

      if (spine && w.engage > 0.001) {
        const t = pose.chest;
        // 지상에서는 골반이 눕지 않는 만큼 허리가 더 굽힌다
        const extra = grounded ? pose.body.pitch * 0.6 : 0;
        q.copy(body).multiply(turnQuat({ yaw: t.yaw, pitch: t.pitch + extra, roll: t.roll }, w.engage)).multiply(q2.copy(body).invert());
        setWorld(spine, q.multiply(spine.getWorldQuaternion(q2)), 1);
      }

      if (w.legs > 0.001 && legR && legL && grounded) {
        // 내디딘 발을 바꾸는 동안에는 움직이는 발을 든다
        const moved = dt > 0 ? Math.abs(pose.lead - lastLead.value) / dt : 0;
        const rising = Math.sign(pose.lead - lastLead.value);
        lastLead.value = pose.lead;
        lastLead.lift += (Math.min(1, moved / 7) - lastLead.lift) * Math.min(1, dt * 22);
        [legR, legL].forEach((l, i) => {
          const side = i === 0 ? -1 : 1;
          const stride = (i === 0 ? pose.lead : -pose.lead) * (l.mid.position.length() + l.end.position.length());
          const ankle = l.end.getWorldPosition(b).y - mech.position.y;
          goal.set(side * (Math.abs(l.root.position.x) * 1.35 + 0.15), 0, stride * (stride > 0 ? 0.42 : 0.5)).applyQuaternion(level).add(mech.position);
          const swings = (i === 0 ? rising : -rising) > 0;
          // 뒷발은 뒤꿈치가 들린다
          const heel = Math.max(0, -stride) * 0.1;
          goal.y += Math.max(0.35, Math.min(ankle, l.mid.position.length() * 0.75)) + heel + (swings ? lastLead.lift * 0.7 : 0);
          pole.set(side * 0.25, 0.1, 1).applyQuaternion(level);
          solve(l, goal, c3.copy(pole), w.legs);
          q.copy(level).multiply(q2.setFromAxisAngle(x.set(1, 0, 0), heel * 0.9)).multiply(footBind[i]);
          setWorld(l.end, q, w.legs);
        });
      }

      if (armL && w.left > 0.001) {
        armL.root.getWorldPosition(a);
        goal.copy(pose.left).applyQuaternion(stage).multiplyScalar(pose.leftReach * (armL.mid.position.length() + armL.end.position.length())).add(a);
        solve(armL, goal, c3.set(0.55, -0.7, -0.35).applyQuaternion(stage), w.left);
      }

      // 꽂아 두는 자리는 골반 뒤쪽, 가로 방향
      if (hips) {
        hips.getWorldPosition(stow.position);
        hips.getWorldQuaternion(q).multiply(hipsBind);
      } else {
        stow.position.copy(mech.position);
        q.copy(body);
      }
      stow.position.add(a.copy(stowAt).applyQuaternion(q));
      stow.quaternion.copy(q).multiply(STOW_TURN);

      if (armR && palm) {
        armR.root.getWorldPosition(a);
        const length = armR.mid.position.length() + armR.end.position.length();
        goal.copy(pose.arm).applyQuaternion(stage).multiplyScalar(pose.reach * length).add(a);
        if (w.toStow > 0.001) goal.lerp(b.copy(stow.position).addScaledVector(c3.set(-0.55, 0, -0.1).applyQuaternion(body), 1), w.toStow);
        if (w.arm > 0.001) solve(armR, goal, c3.set(-0.6, -0.65, -0.35).applyQuaternion(stage), w.arm);

        // 손: 로컬 +Y(엄지)가 칼끝, +Z(주먹)가 날을 향한다. 손목이 꺾이는 한도를 넘으면 검만 더 돌아간다
        y.copy(pose.blade).applyQuaternion(stage);
        z.copy(pose.edge).applyQuaternion(stage);
        z.addScaledVector(y, -z.dot(y)).normalize();
        x.crossVectors(y, z);
        const want = q.setFromRotationMatrix(m4.makeBasis(x, y, z));
        grip.quaternion.copy(want).multiply(BLADE_TURN);
        if (w.arm > 0.001) {
          if (palm !== armR.end) want.multiply(q2.copy(palm.quaternion).invert());
          armR.end.getWorldQuaternion(q2);
          const bend = q2.angleTo(want);
          const limit = 1.35;
          if (bend > limit) want.copy(q2.slerp(want, limit / bend));
          setWorld(armR.end, want, w.arm * (1 - w.toStow));
          for (const f of fingers) {
            f.quaternion.multiply(q2.setFromAxisAngle(x.set(1, 0, 0), CURL * w.arm));
            f.updateWorldMatrix(false, true);
          }
        }
        palm.getWorldPosition(grip.position);
      }
      for (const l of layers) {
        l.written.copy(l.bone.quaternion);
        l.wroteAt.copy(l.bone.position);
      }
    },
    /** 꽂아 둘 자리(골반 기준, 기체 좌표) */
    setStow(at: THREE.Vector3): void {
      stowAt.copy(at);
    },
  };
}

const c3 = new THREE.Vector3();
/** 오므리는 각도(라디안) */
const CURL = 0;
/** 손 좌표(+Y 칼끝, +Z 날)를 검 좌표(+Z 칼끝, -Y 날)로 바꾼다 */
const BLADE_TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
/** 가로로 눕히고 손잡이를 오른손 쪽(-X)으로 둔다 */
const STOW_TURN = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.15, Math.PI / 2, 0));

export type SaberPose = ReturnType<typeof createSaberPose>;
