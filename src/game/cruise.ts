/** 목적지를 향해 오래 부스트하면 순항 속도로 올리고, 가까워지면 자동으로 줄인다 */
import * as THREE from 'three';
import type { Destination, InputState, MechController, Vehicle } from '../core/types';

/** 순항을 켜기까지 부스트를 유지하는 시간(초) */
const CHARGE = 1.5;
const TOP = 1700;
const ACCEL = 750;
/** 이 거리 안에서는 순항하지 않는다(m) */
const STOP = 450;

export function createCruise() {
  let charge = 0;
  let speed = 0;
  let target: Destination | null = null;
  const dir = new THREE.Vector3();
  const to = new THREE.Vector3();

  const surface = (d: Destination, p: THREE.Vector3) => d.position.distanceTo(p) - d.radius;
  const angleTo = (d: Destination, p: THREE.Vector3) => dir.angleTo(to.subVectors(d.position, p).normalize());

  function reset(): void {
    charge = 0;
    speed = 0;
    target = null;
  }

  return {
    reset,
    get target(): Destination | null { return target; },
    /** 별 줄기의 세기(0..1)를 돌려준다. 조종 코드보다 먼저 부른다 */
    update(dt: number, input: InputState, actor: MechController, destinations: readonly Destination[]): number {
      const velocity = actor.velocity;
      const current = velocity.length();
      // 순항은 그 기체의 우주 부스트 속도 위에서만 동작한다
      const top = (actor as Partial<Vehicle>).spec?.space.boost ?? 450;
      const boosting = actor.state.boosting && !input.brake && current > top * 0.6;
      if (current > 1) dir.copy(velocity).divideScalar(current);

      if (!target) {
        // 진행 방향에 있는 먼 목적지를 고른다
        const aimed = boosting
          ? destinations.find((d) => surface(d, actor.position) > STOP + 600 && angleTo(d, actor.position) < 0.13)
          : undefined;
        charge = aimed ? charge + dt : Math.max(0, charge - dt * 2);
        if (aimed && charge >= CHARGE) {
          target = aimed;
          speed = current;
        }
      } else if (!boosting || angleTo(target, actor.position) > 0.45) {
        reset();
      }

      if (target) {
        // 남은 거리에 비례해 속도 상한을 낮춰 부드럽게 감속한다
        const allowed = Math.min(TOP, top + (surface(target, actor.position) - STOP) * 1.25);
        speed = Math.min(speed + ACCEL * dt, allowed);
        if (allowed <= top + 10) {
          velocity.copy(dir).multiplyScalar(top);
          reset();
        } else {
          to.subVectors(target.position, actor.position).normalize();
          dir.lerp(to, 1 - Math.exp(-0.9 * dt)).normalize();
          velocity.copy(dir).multiplyScalar(speed);
        }
      }
      return THREE.MathUtils.smoothstep(velocity.length(), top + 60, TOP * 0.85);
    },
  };
}
