/** 무기 시스템: 조준, 발사, 탄환, 효과, 표적 드론, HUD를 묶는다 */
import * as THREE from 'three';
import { play, type SoundName } from '../audio';
import { MECH_HEIGHT, type Damageable, type InputState, type MechController, type Vehicle, type World } from '../core/types';
import { damp } from '../mech/util';
import { createBallistics, probe, raySphere } from './ballistics';
import { createDrones } from './drones';
import { createEffects } from './effects';
import { isTouchDevice } from '../ui/touch';
import { createWeaponHud, type SlotView } from './hud';
import { createMount } from './mount';
import { createSaber, type SaberFrame } from './saber';
import { GUNS, SABER_SLOT, WEAPONS, type GunId, type WeaponSpec } from './specs';

const SHOT_SOUND: Record<GunId, SoundName> = { rifle: 'beam', cannon: 'cannon', missile: 'missile' };

interface Deps {
  mech: MechController;
  camera: THREE.PerspectiveCamera;
  uiRoot: HTMLElement;
  /** 터치 발사 버튼을 끌 때 시점을 돌린다 */
  input: { addLook(x: number, y: number): void };
}

/** 조준선이 닿는 곳이 없을 때의 거리(m) */
const FAR = 900;
const LOCK_RANGE = 1200;
/** 조준 보정: 화면 중앙에서 이만큼(화면 높이의 절반이 1) 안에 있는 적은 앞질러 쏴 준다 */
const ASSIST = 0.085;
const ASSIST_TOUCH = 0.16;
const ASSIST_RANGE = 700;
/** 화면 중앙에서 이만큼 안에 있는 표적을 잠근다(화면 높이 절반 = 1) */
const LOCK_CONE = 0.36;

interface Magazine {
  heat: number;
  ammo: number;
  overheated: boolean;
  /** 남은 재장전 시간(초) */
  reload: number;
  /** 마지막 발사 뒤 지난 시간 */
  rest: number;
}

export function createWeapons({ mech: first, camera, uiRoot, input }: Deps) {
  let mech = first;
  let centerY = MECH_HEIGHT / 2;
  const effects = createEffects();
  let trauma = 0;
  const shakeFrom = (at: THREE.Vector3) => {
    trauma = Math.min(1, trauma + 0.6 * Math.max(0, 1 - at.distanceTo(mech.position) / 90));
  };
  let lastHit: Damageable | null = null;
  let lastHitAge = 99;
  const ballistics = createBallistics(effects, (target) => {
    lastHit = target;
    lastHitAge = 0;
    hud.hit();
  }, shakeFrom);
  const drones = createDrones(effects, shakeFrom);
  const saber = createSaber({
    effects,
    shake: (amount) => { trauma = Math.min(1, trauma + amount); },
    hit(target) {
      lastHit = target;
      lastHitAge = 0;
      hud.hit();
    },
  });
  saber.setVehicle(mech, MECH_HEIGHT);
  // 메카마다 뼈와 소켓이 달라 장착 정보를 따로 둔다
  const mounts = new Map<MechController, ReturnType<typeof createMount>>();
  const mountFor = (m: MechController) => {
    let found = mounts.get(m);
    if (!found) mounts.set(m, (found = createMount(m.object)));
    return found;
  };
  let mount = mountFor(mech);
  const group = new THREE.Group();
  group.name = 'Weapons';
  // 메카에 붙는 무기만 메카를 따라 숨긴다
  group.add(mount.group, saber.object, effects.group, ballistics.missiles, drones.group);

  let current = 0;
  /** 빔 검을 넣으면 돌아갈 총 */
  let previous = 0;
  let drawn = 1;
  let cooldown = 0;
  let kick = 0;
  let engaged = 0; // 조준 자세를 유지할 남은 시간
  let zoom = 0;
  let tube = 0;
  let time = 0;
  let world: World | null = null;
  const magazines: Magazine[] = GUNS.map((w) => ({ heat: 0, ammo: w.mag?.size ?? 0, overheated: false, reload: 0, rest: 0 }));

  function select(index: number): void {
    if (index === current) return;
    if (current !== SABER_SLOT) previous = current;
    current = index;
    // 검은 꺼내고 넣는 소리가 따로 있다
    if (index !== SABER_SLOT) play('weaponSwitch');
    drawn = 0;
    cooldown = 0.22;
  }
  const cycle = () => select((current + 1) % WEAPONS.length);
  const toggleSaber = () => select(current === SABER_SLOT ? previous : SABER_SLOT);
  const hud = createWeaponHud(uiRoot, { select, cycle, addLook: (x, y) => input.addLook(x, y) });

  const aimPoint = new THREE.Vector3();
  const rayOrigin = new THREE.Vector3();
  const rayDir = new THREE.Vector3();
  const point = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const muzzle = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const spreadAxis = new THREE.Vector3();
  const lead = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const up = new THREE.Vector3();
  const targets: Damageable[] = [];
  let hostiles: readonly Damageable[] = [];
  let practice = true;
  const frame = { wanted: false, fire: false, aim: false, camera, targets } as unknown as SaberFrame;

  /** 화면 중앙이 가리키는 지점 */
  function findAimPoint(w: World): void {
    rayOrigin.copy(camera.position);
    camera.getWorldDirection(rayDir);
    // 카메라와 메카 사이는 건너뛴다
    const start = Math.max(0, point.copy(mech.position).setY(mech.position.y + centerY).sub(rayOrigin).dot(rayDir)) + 6;
    let best = FAR;
    for (const t of targets) {
      if (!t.alive) continue;
      const d = raySphere(rayOrigin, rayDir, t.position, t.radius, best);
      if (d >= start && d < best) best = d;
    }
    let previous = start;
    for (let d = start; d < best; d += Math.max(2.5, d * 0.035)) {
      if (probe(w, point.copy(rayOrigin).addScaledVector(rayDir, d), normal)) {
        best = previous;
        break;
      }
      previous = d;
    }
    aimPoint.copy(rayOrigin).addScaledVector(rayDir, best);
  }

  /** 화면 좌표(NDC, 가로는 비율 보정)를 projected에 넣는다. 카메라 앞이면 true */
  function project(position: THREE.Vector3): boolean {
    projected.copy(position).project(camera);
    return projected.z < 1;
  }

  function findLock(): Damageable | null {
    let best: Damageable | null = null;
    let bestOff = LOCK_CONE;
    for (const t of targets) {
      if (!t.alive || t.position.distanceTo(mech.position) > LOCK_RANGE || !project(t.position)) continue;
      const off = Math.hypot(projected.x * camera.aspect, projected.y);
      if (off < bestOff) {
        bestOff = off;
        best = t;
      }
    }
    return best;
  }

  /** 조준점 가까이의 움직이는 적을 골라, 탄이 닿을 때 있을 자리를 lead에 넣는다 */
  function assist(speed: number): boolean {
    let best: Damageable | null = null;
    let bestOff = (isTouchDevice() ? ASSIST_TOUCH : ASSIST) / camera.zoom;
    for (const t of hostiles) {
      if (!t.alive || t.position.distanceTo(mech.position) > ASSIST_RANGE || !project(t.position)) continue;
      const off = Math.hypot(projected.x * camera.aspect, projected.y) / camera.zoom;
      if (off < bestOff) {
        bestOff = off;
        best = t;
      }
    }
    if (!best) return false;
    const moving = (best as Partial<{ velocity: THREE.Vector3 }>).velocity;
    lead.copy(best.position);
    if (moving) lead.addScaledVector(moving, best.position.distanceTo(muzzle) / speed);
    return true;
  }

  function fire(spec: WeaponSpec, mag: Magazine, lock: Damageable | null): void {
    const missile = spec.id === 'missile';
    mount.muzzle(spec.id, missile ? tube++ : 0, muzzle);
    let speed: number;
    if (missile) {
      mount.forward(spec.id, dir).addScaledVector(up.copy(camera.up).applyQuaternion(camera.quaternion), 0.3);
      dir.x += (Math.random() - 0.5) * 0.25;
      dir.y += (Math.random() - 0.5) * 0.15;
      dir.z += (Math.random() - 0.5) * 0.25;
      dir.normalize();
      speed = Math.max(55, mech.velocity.dot(dir) + 40);
    } else {
      dir.subVectors(assist(spec.speed) ? lead : aimPoint, muzzle).normalize();
      if (spec.spread) {
        spreadAxis.randomDirection().cross(dir).normalize();
        dir.applyAxisAngle(spreadAxis, Math.random() * spec.spread);
      }
      // 고속 비행 중에도 탄이 기체에 따라잡히지 않게 앞 방향 속도를 더한다
      speed = spec.speed + Math.max(0, mech.velocity.dot(dir));
    }
    ballistics.fire({ spec, from: muzzle, dir, speed, goal: aimPoint, lock: missile ? lock : null });
    play(SHOT_SOUND[spec.id], { position: muzzle });
    effects.muzzle(muzzle, dir, mech.velocity, spec.id === 'rifle' ? 'beam' : missile ? 'rocket' : 'gun');

    mag.rest = 0;
    if (spec.heat) {
      mag.heat += spec.heat.perShot;
      if (mag.heat >= 1) {
        mag.heat = 1;
        mag.overheated = true;
        play('overheat');
      }
    } else if (spec.mag && --mag.ammo <= 0) {
      mag.reload = spec.mag.reload;
    }
    trauma = Math.min(1, trauma + spec.shake);
    kick = 1;
  }

  function cool(dt: number): void {
    GUNS.forEach((spec, i) => {
      const mag = magazines[i];
      mag.rest += dt;
      if (spec.heat) {
        mag.heat = Math.max(0, mag.heat - spec.heat.cooling * dt);
        if (mag.overheated && mag.heat < 0.3) mag.overheated = false;
      } else if (spec.mag) {
        // 비었거나 한동안 쏘지 않으면 재장전한다
        if (!mag.reload && mag.ammo < spec.mag.size && mag.rest > 6) mag.reload = spec.mag.reload;
        if (mag.reload) {
          mag.reload = Math.max(0, mag.reload - dt);
          if (!mag.reload) mag.ammo = spec.mag.size;
        }
      }
    });
  }

  function slots(): SlotView[] {
    const views = GUNS.map((spec, i): SlotView => {
      const mag = magazines[i];
      if (spec.heat) {
        return { label: mag.overheated ? '과열' : `열 ${Math.round(mag.heat * 100)}%`, fill: mag.heat, blocked: mag.overheated };
      }
      const { size, reload } = spec.mag!;
      return mag.reload
        ? { label: '재장전', fill: 1 - mag.reload / reload, blocked: true }
        : { label: `${mag.ammo} / ${size}`, fill: mag.ammo / size, blocked: false };
    });
    views.push({ label: saber.broken ? '막기 불가' : `막기 ${Math.round(saber.energy * 100)}%`, fill: saber.energy, blocked: saber.broken });
    return views;
  }

  function marker(lock: Damageable | null) {
    const target = lock ?? (lastHitAge < 1.5 && lastHit?.alive ? lastHit : null);
    if (!target || !project(target.position) || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1) return null;
    const { hp, maxHp = drones.maxHp } = target;
    return {
      x: (projected.x * 0.5 + 0.5) * innerWidth,
      y: (-projected.y * 0.5 + 0.5) * innerHeight,
      locked: lock ? (current === SABER_SLOT ? '돌진' : '록온') : null,
      health: hp === undefined ? null : Math.max(0, hp) / maxHp,
    };
  }

  function enter(next: World): void {
    world = next;
    next.scene.add(group);
    effects.reset();
    ballistics.reset();
    saber.reset();
    lastHit = null;
    trauma = 0;
    // 표적은 조종을 시작할 때 띄운다. 대기권 진입 중에는 기체가 상공에 있다
    drones.group.visible = false;
  }

  /** 콘솔·테스트용: true면 마우스를 누른 것처럼 동작한다 */
  const debug = { fire: false, aim: false };

  return {
    /** 무기와 탄, 표적이 들어 있는 묶음 */
    object: group,
    debug,
    select,
    drones: drones.list,
    /** 쏠 수 있는 적. 배열을 한 번 넘기면 매 프레임 그 내용을 읽는다 */
    setHostiles(list: readonly Damageable[]): void { hostiles = list; },
    /** false면 연습용 표적기를 치운다 */
    setPractice(on: boolean): void {
      practice = on;
      if (!on) drones.group.visible = false;
    },
    /** 빔 검으로 막고 있으면 받을 피해를 줄인다. 0이면 튕겨 냈다 */
    guard: saber.guard,
    /** 콘솔·테스트용: 빔 검의 상태를 읽는다 */
    saber,
    /** 조종하는 메카가 바뀌면 무기를 옮겨 단다 */
    setVehicle(vehicle: Vehicle): void {
      if (mech === vehicle) return;
      saber.setVehicle(vehicle, vehicle.spec.height);
      group.remove(mount.group);
      mech = vehicle;
      centerY = vehicle.spec.height / 2;
      mount = mountFor(vehicle);
      group.add(mount.group);
    },
    /**
     * 메카와 카메라를 갱신한 뒤, 그리기 전에 매 프레임 호출한다.
     * active가 false면(시작 화면, 이동 중, 하차) 쏘지 않고 HUD를 숨긴다.
     */
    update(dt: number, state: InputState, next: World, active: boolean): void {
      if (next !== world) enter(next);
      const w = world!;
      time += dt;
      lastHitAge += dt;
      const armed = active && !w.launch && mech.object.parent === w.scene && mech.object.visible;
      mount.group.visible = mech.object.parent === w.scene && mech.object.visible;

      if (armed && state.pressed.switchWeapon) cycle();
      if (armed && state.pressed.saber) toggleSaber();
      const blade = current === SABER_SLOT;
      const gun = blade ? null : GUNS[current];
      const trigger = armed && (state.fire || hud.touch.fire || debug.fire);
      const aiming = armed && (state.aim || hud.touch.aim || debug.aim);
      engaged = gun && (trigger || aiming) ? 0.9 : Math.max(0, engaged - dt);

      if (armed && practice && !drones.group.visible) {
        drones.group.visible = true;
        camera.getWorldDirection(rayDir);
        drones.spawn(w, mech.position, rayDir);
      }
      targets.length = 0;
      if (drones.group.visible) targets.push(...drones.list);
      if (w.targets) targets.push(...w.targets);
      targets.push(...hostiles);
      if (drones.group.visible) drones.update(dt, mech.position);

      zoom += ((aiming && gun ? 1 : 0) - zoom) * damp(10, dt);
      const magnify = 1 + zoom * 0.45;
      if (Math.abs(camera.zoom - magnify) > 0.001) {
        camera.zoom = magnify;
        camera.updateProjectionMatrix();
      }

      if (engaged > 0) findAimPoint(w);
      drawn = Math.min(1, drawn + dt * 5);
      kick *= Math.exp(-14 * dt);
      effects.streaks.begin();
      frame.wanted = armed && blade;
      frame.fire = trigger;
      frame.aim = aiming;
      frame.world = w;
      saber.object.visible = mount.group.visible;
      if (mount.group.visible) {
        saber.restore();
        saber.update(dt, frame);
        mount.update(dt, {
          point: aimPoint, engaged: engaged > 0, weapon: gun?.id ?? null,
          grounded: mech.state.mode === 'ground', kick, drawn, stow: saber.stowGun,
        }, () => saber.place(dt, frame));
      }

      const lock = !armed ? null : blade ? saber.lock(frame) : gun!.id === 'missile' ? findLock() : null;
      cool(dt);
      cooldown -= dt;
      // 팔이 어느 정도 올라온 뒤에 쏜다
      if (gun && trigger && mount.raised > 0.6 && cooldown <= 0) {
        const mag = magazines[current];
        if (!mag.overheated && !mag.reload) {
          fire(gun, mag, lock);
          cooldown = Math.max(cooldown + gun.interval, gun.interval * 0.5);
        }
      } else if (cooldown < 0) cooldown = 0;

      ballistics.update(dt, w, targets);
      effects.streaks.end();
      effects.update(dt, w.gravity);

      if (armed) {
        hud.update(dt, { weapon: WEAPONS[current].id, slots: slots(), bloom: kick, aiming, near: blade && !!lock, marker: marker(lock) });
      } else {
        hud.hide();
      }

      // 화면 흔들림은 조준 계산 뒤에 더한다. 카메라는 다음 프레임에 다시 놓인다
      trauma = Math.max(0, trauma - dt * 2.2);
      if (trauma > 0.01) {
        const k = trauma * trauma * 0.5;
        camera.position.x += Math.sin(time * 91) * k;
        camera.position.y += Math.sin(time * 77 + 2) * k;
        camera.position.z += Math.sin(time * 63 + 4) * k;
        camera.updateMatrixWorld();
      }
    },
  };
}
