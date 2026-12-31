import type { Input } from '../core/input';
import type { HudData, MechState } from '../core/types';
import { h, setText } from './dom';

const STICK_RADIUS = 52;
const LOOK_SPEED = 0.006;

export const isTouchDevice = (): boolean =>
  matchMedia('(hover: none) and (pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');

/** 터치 조종: 왼쪽 스틱으로 이동, 빈 곳을 끌어 시점 회전, 두 손가락으로 확대·축소 */
export function createTouchControls(root: HTMLElement, input: Input) {
  root.classList.add('touch');
  const look = h('div', 'ui-touch-look');
  const knob = h('i');
  const stick = h('div', 'ui-stick', knob);

  // 스틱
  let stickId = -1;
  function moveStick(e: PointerEvent): void {
    const r = stick.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / STICK_RADIUS;
    let y = (e.clientY - r.top - r.height / 2) / STICK_RADIUS;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    knob.style.transform = `translate(${x * STICK_RADIUS}px, ${y * STICK_RADIUS}px)`;
    // 중앙의 작은 떨림은 무시한다
    if (len < 0.15) input.setStick(0, 0);
    else input.setStick(x, -y);
  }
  function releaseStick(e: PointerEvent): void {
    if (e.pointerId !== stickId) return;
    stickId = -1;
    knob.style.transform = '';
    input.setStick(0, 0);
  }
  stick.addEventListener('pointerdown', (e) => {
    stickId = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    moveStick(e);
  });
  stick.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) moveStick(e); });
  stick.addEventListener('pointerup', releaseStick);
  stick.addEventListener('pointercancel', releaseStick);

  // 시점과 확대·축소
  const points = new Map<number, { x: number; y: number }>();
  const spread = (): number => {
    const [a, b] = [...points.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  look.addEventListener('pointerdown', (e) => {
    look.setPointerCapture(e.pointerId);
    points.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  look.addEventListener('pointermove', (e) => {
    const p = points.get(e.pointerId);
    if (!p) return;
    const before = points.size === 2 ? spread() : 0;
    if (points.size === 1) input.addLook((e.clientX - p.x) * LOOK_SPEED, (e.clientY - p.y) * LOOK_SPEED);
    p.x = e.clientX;
    p.y = e.clientY;
    if (points.size === 2) input.addZoom((before - spread()) / 40);
  });
  for (const type of ['pointerup', 'pointercancel'] as const) look.addEventListener(type, (e) => points.delete(e.pointerId));

  /** 누르는 동안 키를 누른 것과 같은 버튼 */
  function holdButton(label: string, code: string): HTMLButtonElement {
    const b = h('button', 'ui-touch-button', label);
    b.type = 'button';
    b.addEventListener('pointerdown', (e) => {
      b.setPointerCapture(e.pointerId);
      b.classList.add('on');
      input.setKey(code, true);
    });
    for (const type of ['pointerup', 'pointercancel'] as const) {
      b.addEventListener(type, () => { b.classList.remove('on'); input.setKey(code, false); });
    }
    return b;
  }
  const up = holdButton('점프', 'Space');
  const down = holdButton('하강', 'KeyC');
  const fly = holdButton('비행', 'KeyV');
  const action = holdButton('', 'KeyF');
  action.classList.add('ui-touch-action');

  const board = holdButton('', 'KeyG');
  board.classList.add('ui-touch-action', 'ui-touch-board');

  // 스틱과 시점에 두 손을 쓰므로 부스트는 켜고 끄는 방식이다
  const boost = h('button', 'ui-touch-button', '부스트');
  boost.type = 'button';
  let boosting = false;
  boost.addEventListener('click', () => {
    boosting = !boosting;
    boost.classList.toggle('on', boosting);
    boost.setAttribute('aria-pressed', String(boosting));
    input.setKey('ShiftLeft', boosting);
  });

  const el = h('div', 'ui-touch', look, stick, h('div', 'ui-touch-buttons', fly, up, boost, down), action, board);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  root.prepend(el);

  return {
    update(mech: Readonly<MechState>, prompt: string | null, crew: Pick<HudData, 'actor' | 'board'>, cinematic: boolean): void {
      el.classList.toggle('cinematic', cinematic);
      const ground = mech.mode === 'ground';
      setText(up, ground ? '점프' : '상승');
      setText(boost, ground ? '달리기' : '부스트');
      down.hidden = ground;
      fly.hidden = !ground || crew.actor?.kind === 'pilot';
      // 키가 없는 문구는 알림이므로 버튼으로 만들지 않는다
      const boardLabel = crew.board?.match(/^G\s+—\s+(.+)$/)?.[1];
      board.hidden = !boardLabel;
      if (boardLabel) setText(board, boardLabel);
      action.hidden = !prompt;
      if (prompt) setText(action, prompt.replace(/^F\s+—\s+/, ''));
    },
  };
}
