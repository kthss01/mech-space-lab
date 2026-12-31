/** 개발 서버 전용 효과음 목록(?sounds=1). 모든 소리를 눌러 듣고 수치를 검사한다 */
import type { WorldId } from '../core/types';
import { h } from '../ui/dom';
import type { Motion } from './beds';
import { audioState, history, hush, play, type SoundHandle } from './engine';
import { LAUNCH_HUSH, LAUNCH_TIMELINE } from './sequence';
import { SOUNDS, SOUND_NAMES } from './sounds';
import { verifyAll } from './verify';

export interface Preview extends Motion {
  place: WorldId;
}

export function createSoundBoard(setPreview: (p: Preview | null) => void): void {
  const board = h('div', 'sound-board');
  const loops = new Map<string, SoundHandle>();

  const button = (label: string, onClick: (b: HTMLButtonElement) => void): HTMLButtonElement => {
    const b = h('button', '', label);
    b.type = 'button';
    b.addEventListener('click', () => {
      b.blur();
      onClick(b);
    });
    return b;
  };

  let pending: number[] = [];
  let playing: SoundHandle[] = [];
  function stopAll(): void {
    pending.forEach(clearTimeout);
    pending = [];
    for (const s of [...playing, ...loops.values()]) s.stop();
    playing = [];
    loops.clear();
    board.querySelectorAll('button.on').forEach((b) => b.classList.remove('on'));
  }

  board.append(
    button('닫기', () => {
      stopAll();
      setPreview(null);
      board.remove();
    }),
    button('모두 멈춤', stopAll),
    button('사출 전체 순서', () => {
      stopAll();
      for (const [at, name] of LAUNCH_TIMELINE) {
        const sound = play(name, { delay: at });
        if (sound) playing.push(sound);
      }
      pending.push(window.setTimeout(() => hush(LAUNCH_HUSH.seconds), LAUNCH_HUSH.at * 1000));
    }),
  );

  let group = '';
  let row = h('div');
  for (const name of SOUND_NAMES) {
    const def = SOUNDS[name];
    if (def.group !== group) {
      group = def.group;
      row = h('div');
      board.append(h('h2', '', group), row);
    }
    row.append(button(`${def.label} (${name})`, () => {
      const sound = play(name);
      if (sound) playing.push(sound);
    }));
    if (def.loop) {
      row.append(button('↻ 반복', (b) => {
        const current = loops.get(name);
        if (current) {
          current.stop(0.4);
          loops.delete(name);
        } else {
          const sound = play(name, { loop: true });
          if (sound) loops.set(name, sound);
        }
        b.classList.toggle('on', loops.has(name));
      }));
    }
  }

  // 좌우와 거리: 카메라 주변에서 소리 내 본다
  board.append(h('h2', '', '위치 소리 (카메라 기준)'), h('div', '',
    ...([['왼쪽 40m', -40], ['오른쪽 40m', 40], ['오른쪽 300m', 300]] as const).map(([label, x]) =>
      button(label, () => play('explosion', { position: cameraOffset(x) }))),
  ));

  // 이어지는 소리
  const place = h('select');
  for (const [value, label] of [['', '게임 상태 그대로'], ['space', '우주'], ['rocky', '카르곤'], ['desert', '사하르'], ['base', '기지']]) {
    const option = h('option', '', label);
    option.value = value;
    place.append(option);
  }
  const range = (max: number): HTMLInputElement => {
    const input = h('input');
    input.type = 'range';
    input.max = String(max);
    input.value = '0';
    return input;
  };
  const throttle = range(100);
  const speed = range(450);
  const boost = h('input');
  boost.type = 'checkbox';
  const apply = (): void => {
    setPreview(place.value
      ? { place: place.value as WorldId, throttle: Number(throttle.value) / 100, speed: Number(speed.value), boosting: boost.checked }
      : null);
  };
  for (const el of [place, throttle, speed, boost]) {
    el.addEventListener('input', apply);
    el.addEventListener('change', () => el.blur());
  }
  board.append(
    h('h2', '', '이어지는 소리'),
    h('label', '', '장소', place),
    h('label', '', '추력', throttle),
    h('label', '', '속도', speed),
    h('label', '', '부스트', boost),
  );

  const status = h('p');
  setInterval(() => {
    const s = audioState();
    status.textContent = `상태 ${s.context} · 재생 중 ${s.voices} · 최근 ${history.slice(-4).join(', ')}`;
  }, 250);

  const results = h('table');
  board.append(h('h2', '', '검사'), status, button('수치 검사 실행', async (b) => {
    b.disabled = true;
    const reports = await verifyAll();
    results.replaceChildren(
      h('tr', '', ...['이름', '길이', '원본', '최대', '평균', '크기', '문제'].map((t) => h('th', '', t))),
      ...reports.map((r) => h('tr', '', ...[r.name, r.duration.toFixed(2), r.raw.toFixed(2), r.peak.toFixed(2), r.rms.toFixed(3), r.loud.toFixed(3), r.problem || '-']
        .map((t) => h('td', '', t)))),
    );
    b.disabled = false;
  }), results);

  // 게임의 시점 끌기·확대가 함께 움직이지 않게 막는다
  for (const type of ['pointerdown', 'wheel']) board.addEventListener(type, (e) => e.stopPropagation());
  document.body.append(board);

  function cameraOffset(x: number) {
    const g = (window as unknown as { __game?: { rig: { camera: { matrixWorld: { elements: number[] } } } } }).__game;
    const e = g?.rig.camera.matrixWorld.elements ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    return { x: e[12] + e[0] * x - e[8] * 10, y: e[13] + e[1] * x - e[9] * 10, z: e[14] + e[2] * x - e[10] * 10 };
  }
}
