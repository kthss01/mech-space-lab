import * as THREE from 'three';
import { MECH_CLIPS, type MechClip } from '../core/types';

/** 클립이 빠진 모델을 위한 대체 순서 */
const SUBSTITUTE: Partial<Record<MechClip, MechClip>> = {
  Walk: 'Idle', Run: 'Walk', Jump: 'Idle', Fall: 'Jump', Land: 'Idle', Hover: 'Fall', Fly: 'Hover',
};

const FADE = 0.2;

export function createAnimator(root: THREE.Object3D, clips: THREE.AnimationClip[]) {
  const mixer = new THREE.AnimationMixer(root);
  const actions = new Map<MechClip, THREE.AnimationAction>();
  for (const name of MECH_CLIPS) {
    const clip = clips.find((c) => c.name === name || c.name.endsWith(`|${name}`));
    if (!clip) continue;
    const action = mixer.clipAction(clip);
    if (name === 'Jump' || name === 'Land') {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    actions.set(name, action);
  }
  const resolve = (name: MechClip): THREE.AnimationAction | null => {
    let n: MechClip | undefined = name;
    while (n && !actions.has(n)) n = SUBSTITUTE[n];
    return n ? actions.get(n)! : null;
  };

  let current: THREE.AnimationAction | null = null;
  return {
    play(name: MechClip, timeScale: number): void {
      const next = resolve(name);
      if (!next) return;
      if (next !== current) {
        next.reset().play();
        // 점프 입력 즉시 떠오르므로 클립 앞부분의 웅크림은 건너뛴다
        if (name === 'Jump') next.time = next.getClip().duration * 0.4;
        if (current) next.crossFadeFrom(current, FADE, false);
        current = next;
      }
      next.timeScale = timeScale;
    },
    update(dt: number): void {
      mixer.update(dt);
    },
  };
}
