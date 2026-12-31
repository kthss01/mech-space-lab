import { controlList } from './controls';
import { h, setText } from './dom';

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

export function createStartScreen(onStart: () => void): HTMLElement {
  // 터치 전용 기기는 게임 조작이 불가능하므로 안내만 보여 준다
  const touchOnly = matchMedia('(hover: none) and (pointer: coarse)').matches;
  const intro = h('p', 'ui-intro', '아스트라 VX-01을 조종해 우주와 행성 지표를 탐험합니다.');
  const panel = h('div', 'ui-start-panel', h('h1', '', TITLE), intro);

  if (touchOnly) {
    panel.append(
      h('p', 'ui-notice', '게임을 하려면 키보드와 마우스가 필요합니다. PC에서 접속해 주세요. 이 기기에서는 모델 갤러리를 볼 수 있습니다.'),
      galleryLink(),
    );
  } else {
    const button = h('button', 'ui-button', '시작');
    button.type = 'button';
    button.addEventListener('click', () => {
      button.blur();
      onStart();
    });
    panel.append(h('div', 'ui-actions', button, galleryLink()), h('h2', '', '조작법'), controlList());
    requestAnimationFrame(() => button.focus());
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
