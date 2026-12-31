import type { GameUi, StartChoice } from '../core/types';
import { controlList } from './controls';
import { h, setText } from './dom';
import { createHud } from './hud';
import { createErrorScreen, createLoadingScreen, createStartScreen } from './screens';
import './ui.css';

const FADE_MS = 450;

export function createUi(root: HTMLElement): GameUi {
  root.classList.add('ui-root');
  const hud = createHud();
  hud.el.hidden = true;
  const loading = createLoadingScreen();
  const help = h('aside', 'ui-panel ui-help', h('h2', '', '조작법'), controlList(), h('p', '', 'H 키를 다시 누르면 닫힙니다.'));
  help.hidden = true;
  const fadeLabel = h('span');
  const cover = h('div', 'ui-fade', fadeLabel);
  // 섬광은 순식간에 덮고 천천히 걷힌다
  let flash = false;
  root.append(hud.el, help, cover, loading.el);

  let waiting = false;
  let failed = false;
  let playing = false;

  // 시작 화면 없이(autostart) 갱신이 오는 경우에도 HUD로 넘어간다
  function enterGame(): void {
    playing = true;
    loading.el.remove();
    hud.el.hidden = false;
  }

  return {
    setLoading(progress, label) {
      loading.set(progress, label);
    },
    waitForStart() {
      waiting = true;
      return new Promise<StartChoice>((resolve) => {
        const screen = createStartScreen((choice) => {
          waiting = false;
          screen.remove();
          enterGame();
          resolve(choice);
        });
        loading.el.remove();
        root.append(screen);
      });
    },
    update(data) {
      // 시작 화면 뒤에서도 게임 루프는 돌기 때문에 그동안은 HUD를 그리지 않는다
      if (waiting || failed) return;
      if (!playing) enterGame();
      hud.update(data);
    },
    fade(to, label) {
      if (label !== undefined) setText(fadeLabel, label);
      const ms = !flash ? FADE_MS : to === 'out' ? 120 : 900;
      cover.style.transitionDuration = `${ms}ms`;
      cover.classList.toggle('on', to === 'out');
      return new Promise((resolve) => setTimeout(resolve, ms));
    },
    setFadeStyle(style) {
      flash = style === 'flash';
      cover.classList.toggle('flash', flash);
    },
    toggleHelp() {
      if (playing && !failed) help.hidden = !help.hidden;
    },
    showError(message) {
      failed = true;
      root.replaceChildren(createErrorScreen(message));
    },
  };
}
