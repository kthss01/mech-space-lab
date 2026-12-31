import * as THREE from 'three';

/** 클립이 빠진 모델을 위한 대체 순서 */
const SUBSTITUTE: Record<string, string> = {
  Walk: 'Idle', Run: 'Walk', Jump: 'Idle', Fall: 'Jump', Land: 'Idle', Hover: 'Fall', Fly: 'Hover', Sit: 'Idle', Hang: 'Idle',
};
/** 한 번만 재생하고 끝 자세로 멈추는 클립 */
const ONCE = new Set(['Jump', 'Land']);

const FADE = 0.2;

const find = (clips: THREE.AnimationClip[], name: string) => clips.find((c) => c.name === name || c.name.endsWith(`|${name}`));

/** 클립 안에서 값이 실제로 변하는 트랙인지 본다 */
function varies(track: THREE.KeyframeTrack): boolean {
  const size = track.getValueSize();
  const { values } = track;
  for (let i = size; i < values.length; i++) if (Math.abs(values[i] - values[i % size]) > 1e-4) return true;
  return false;
}

/**
 * 동작 클립을 서로 이어 가며 재생한다.
 * overlay는 해치처럼 다른 동작 위에 겹쳐 진행도(0..1)로만 조절하는 클립 이름이다.
 */
export function createAnimator<T extends string>(root: THREE.Object3D, clips: THREE.AnimationClip[], names: readonly T[], overlay?: string) {
  const mixer = new THREE.AnimationMixer(root);

  // 해치 클립에는 움직이는 부품만 남기고, 다른 클립에서는 그 부품을 빼서 서로 섞이지 않게 한다
  const source = overlay ? find(clips, overlay) : undefined;
  const moving = source ? source.tracks.filter(varies) : [];
  const owned = new Set(moving.map((t) => t.name));
  let cover: THREE.AnimationAction | null = null;
  if (moving.length) {
    cover = mixer.clipAction(new THREE.AnimationClip(overlay!, source!.duration, moving));
    cover.setLoop(THREE.LoopOnce, 1);
    cover.clampWhenFinished = true;
    cover.play();
    cover.paused = true;
  }

  const actions = new Map<string, THREE.AnimationAction>();
  for (const name of names) {
    const found = find(clips, name);
    if (!found) continue;
    const clip = owned.size
      ? new THREE.AnimationClip(found.name, found.duration, found.tracks.filter((t) => !owned.has(t.name) || varies(t)))
      : found;
    const action = mixer.clipAction(clip);
    if (ONCE.has(name)) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    actions.set(name, action);
  }
  const resolve = (name: string): THREE.AnimationAction | null => {
    let n: string | undefined = name;
    while (n && !actions.has(n)) n = SUBSTITUTE[n];
    return n ? actions.get(n)! : null;
  };

  let current: THREE.AnimationAction | null = null;
  return {
    play(name: T, timeScale: number): void {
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
    /** 진행도 0..1로 클립의 한 순간을 직접 고른다 */
    seek(name: T, t: number): void {
      this.play(name, 0);
      if (current) current.time = THREE.MathUtils.clamp(t, 0, 0.999) * current.getClip().duration;
    },
    /** 겹쳐 재생하는 클립의 진행도 */
    setOverlay(t: number): void {
      if (cover) cover.time = THREE.MathUtils.clamp(t, 0, 1) * cover.getClip().duration;
    },
    update(dt: number): void {
      mixer.update(dt);
    },
  };
}
