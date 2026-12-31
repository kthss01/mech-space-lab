import { controlList } from './controls';
import { h, setText } from './dom';
import { isTouchDevice } from './touch';
import type { WorldId } from '../core/types';

const TITLE = 'Mech Space Lab';

function galleryLink(): HTMLAnchorElement {
  const a = h('a', 'ui-link', '3D 모델 갤러리');
  a.href = `${import.meta.env.BASE_URL}gallery.html`;
  return a;
}

export function createLoadingScreen() {
  const label = h('span', '', '불러오는 중');
  const percent = h('span', 'ui-percent', '0%');
  const fill = h('i');
  const bar = h('div', 'ui-bar', fill);
  bar.setAttribute('role', 'progressbar');
  const el = h('div', 'ui-screen ui-loading',
    h('div', 'ui-loading-box', h('h1', '', TITLE), bar, h('div', 'ui-loading-row', label, percent)),
  );
  return {
    el,
    set(progress: number, text: string): void {
      const p = Math.round(Math.min(1, Math.max(0, progress)) * 100);
      setText(label, text);
      setText(percent, `${p}%`);
      fill.style.transform = `scaleX(${p / 100})`;
      bar.setAttribute('aria-valuenow', String(p));
    },
  };
}

const PLACES: [WorldId, string][] = [
  ['space', '우주 비행'],
  ['rocky', '카르곤 지상'],
  ['desert', '사하르 지상'],
];

export function createStartScreen(onStart: (place: WorldId) => void): HTMLElement {
  const buttons = PLACES.map(([place, label], i) => {
    const button = h('button', i === 0 ? 'ui-button' : 'ui-button ui-button-alt', label);
    button.type = 'button';
    button.addEventListener('click', () => {
      button.blur();
      onStart(place);
    });
    return button;
  });
  const panel = h('div', 'ui-start-panel',
    h('h1', '', TITLE),
    h('p', 'ui-intro', '아스트라 VX-01을 직접 조종합니다. 출발할 곳을 고르세요. 어디서든 다른 행성으로 날아갈 수 있습니다.'),
    h('div', 'ui-actions ui-places', ...buttons),
    galleryLink(),
  );
  if (isTouchDevice()) {
    panel.append(h('p', 'ui-notice', '왼쪽 스틱으로 이동하고, 빈 곳을 끌어 시점을 돌립니다. 두 손가락으로 확대·축소합니다.'));
  } else {
    panel.append(h('h2', '', '조작법'), controlList());
    requestAnimationFrame(() => buttons[0].focus());
  }
  return h('div', 'ui-screen ui-start', panel);
}

export function createErrorScreen(message: string): HTMLElement {
  const reload = h('button', 'ui-button', '다시 시도');
  reload.type = 'button';
  reload.addEventListener('click', () => window.location.reload());
  const el = h('div', 'ui-screen ui-error',
    h('div', 'ui-error-box',
      h('h1', '', '게임을 실행할 수 없습니다'),
      h('p', '', '브라우저의 WebGL 지원과 네트워크 연결을 확인한 뒤 다시 시도해 주세요.'),
      h('pre', '', message),
      h('div', 'ui-actions', reload, galleryLink()),
    ),
  );
  el.setAttribute('role', 'alert');
  return el;
}
