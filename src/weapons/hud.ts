import { h, setText } from '../ui/dom';
import { isTouchDevice } from '../ui/touch';
import { WEAPONS, type WeaponId } from './specs';
import './weapons.css';

export interface SlotView {
  /** 남은 탄수 또는 열 */
  label: string;
  /** 막대 0..1 */
  fill: number;
  /** 과열이나 재장전 중 */
  blocked: boolean;
}

export interface HudView {
  weapon: WeaponId;
  slots: SlotView[];
  /** 조준점 벌어짐 0..1 */
  bloom: number;
  aiming: boolean;
  /** 빔 검으로 달려들 수 있는 적이 있다 */
  near: boolean;
  /** 잠금 또는 최근에 맞힌 표적의 화면 위치(px) */
  marker: { x: number; y: number; locked: string | null; health: number | null } | null;
}

interface Actions {
  select(index: number): void;
  cycle(): void;
  addLook(x: number, y: number): void;
}

export function createWeaponHud(root: HTMLElement, actions: Actions) {
  const cross = h('div', 'wp-cross', h('i'), h('i'), h('i'), h('i'), h('b'));
  const hit = h('div', 'wp-hit', h('i'), h('i'));
  const hp = h('i');
  const hpBar = h('div', 'wp-hp', hp);
  const lockLabel = h('span', '', '록온');
  const marker = h('div', 'wp-marker', lockLabel, hpBar);
  marker.hidden = true;

  const slots = WEAPONS.map((spec, i) => {
    const value = h('span', 'wp-value');
    const fill = h('i');
    const button = h('button', 'wp-slot', h('span', 'wp-name', spec.name), value, h('div', 'wp-bar', fill));
    button.type = 'button';
    button.tabIndex = -1;
    button.addEventListener('click', () => actions.select(i));
    return { button, value, fill };
  });
  const hint = h('div', 'wp-hint', h('kbd', '', 'R'), ' 교체  ', h('kbd', '', 'T'), ' 빔 검');
  const panel = h('div', 'wp-panel', ...slots.map((s) => s.button), hint);

  const el = h('div', 'wp-root', cross, hit, marker, panel);

  // 터치 기기용 버튼. 발사 버튼을 누른 채 끌면 시점도 돌아간다
  const touch = { fire: false, aim: false };
  /** 고른 무기에 맞춰 터치 버튼의 글자와 동작을 바꾼다 */
  let adapt = (_blade: boolean): void => {};
  if (isTouchDevice()) {
    const button = (className: string, label: string) => {
      const b = h('button', `wp-button ${className}`, label);
      b.type = 'button';
      return b;
    };
    const fire = button('wp-fire', '발사');
    const aim = button('wp-aim', '조준');
    const swap = button('wp-swap', '교체');
    let pointer = -1;
    let x = 0;
    let y = 0;
    fire.addEventListener('pointerdown', (e) => {
      fire.setPointerCapture(e.pointerId);
      pointer = e.pointerId;
      x = e.clientX;
      y = e.clientY;
      touch.fire = true;
      fire.classList.add('on');
    });
    fire.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pointer) return;
      actions.addLook((e.clientX - x) * 0.006, (e.clientY - y) * 0.006);
      x = e.clientX;
      y = e.clientY;
    });
    const release = () => {
      pointer = -1;
      touch.fire = false;
      fire.classList.remove('on');
    };
    fire.addEventListener('pointerup', release);
    fire.addEventListener('pointercancel', release);
    // 조준은 눌러서 켜고 끄지만, 막기는 누르고 있는 동안만 한다
    let blade = false;
    const setAim = (on: boolean) => {
      touch.aim = on;
      aim.classList.toggle('on', on);
    };
    aim.addEventListener('pointerdown', (e) => {
      if (!blade) return;
      aim.setPointerCapture(e.pointerId);
      setAim(true);
    });
    for (const type of ['pointerup', 'pointercancel'] as const) aim.addEventListener(type, () => { if (blade) setAim(false); });
    aim.addEventListener('click', () => { if (!blade) setAim(!touch.aim); });
    adapt = (next) => {
      if (next === blade) return;
      blade = next;
      setAim(false);
      setText(fire, blade ? '베기' : '발사');
      setText(aim, blade ? '막기' : '조준');
    };
    swap.addEventListener('click', () => actions.cycle());
    const buttons = h('div', 'wp-touch', aim, swap, fire);
    buttons.addEventListener('contextmenu', (e) => e.preventDefault());
    el.append(buttons);
  }

  el.hidden = true;
  root.append(el);
  let hitTimer = 0;

  return {
    touch,
    hit(): void {
      hitTimer = 0.14;
    },
    hide(): void {
      el.hidden = true;
      touch.fire = false;
    },
    update(dt: number, view: HudView): void {
      el.hidden = false;
      adapt(view.weapon === 'saber');
      cross.dataset.weapon = view.weapon;
      cross.classList.toggle('near', view.near);
      cross.classList.toggle('guard', view.weapon === 'saber' && view.aiming);
      cross.style.setProperty('--gap', `${(view.aiming ? 6 : 10) + view.bloom * 12}px`);
      hitTimer = Math.max(0, hitTimer - dt);
      hit.classList.toggle('on', hitTimer > 0);

      WEAPONS.forEach((spec, i) => {
        const s = slots[i];
        const v = view.slots[i];
        s.button.classList.toggle('active', spec.id === view.weapon);
        s.button.classList.toggle('blocked', v.blocked);
        setText(s.value, v.label);
        s.fill.style.transform = `scaleX(${v.fill.toFixed(3)})`;
      });

      const m = view.marker;
      marker.hidden = !m;
      if (m) {
        marker.style.transform = `translate(${m.x}px, ${m.y}px)`;
        marker.classList.toggle('locked', !!m.locked);
        lockLabel.hidden = !m.locked;
        if (m.locked) setText(lockLabel, m.locked);
        hpBar.hidden = m.health === null;
        if (m.health !== null) hp.style.transform = `scaleX(${m.health.toFixed(3)})`;
      }
    },
  };
}
