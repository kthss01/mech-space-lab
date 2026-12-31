/** 음소거(M)와 음량 조절. 게임 UI와 겹치지 않는 위쪽 가운데에 작게 둔다 */
import { onSettings, setVolume, settings } from './engine';
import './audio.css';

export function createVolumeControl(): void {
  const button = document.createElement('button');
  button.type = 'button';
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '100';
  slider.setAttribute('aria-label', '효과음 음량');
  const box = document.createElement('div');
  box.className = 'audio-control';
  box.append(button, slider);
  document.body.append(box);

  const render = (): void => {
    const off = settings.muted || settings.volume === 0;
    button.textContent = off ? '소리 꺼짐' : '소리';
    button.title = '음소거 (M)';
    button.setAttribute('aria-pressed', String(off));
    slider.value = String(Math.round(settings.volume * 100));
  };
  const toggle = (): void => setVolume(settings.volume || 0.7, !(settings.muted || settings.volume === 0));
  onSettings(render);
  render();

  // 포커스가 남으면 Space(점프)나 방향키가 이 조작에 먹히므로 바로 뗀다
  button.addEventListener('click', () => {
    toggle();
    button.blur();
  });
  slider.addEventListener('input', () => setVolume(Number(slider.value) / 100, false));
  for (const type of ['pointerup', 'change']) slider.addEventListener(type, () => slider.blur());
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) toggle();
  });
}
