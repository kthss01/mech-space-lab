import type { GameUi } from '../core/types';

// 임시 구현: UI 담당이 교체한다
export function createUi(root: HTMLElement): GameUi {
  const el = document.createElement('pre');
  el.style.cssText = 'position:fixed;left:16px;top:16px;margin:0;color:#cfe;font:13px monospace;pointer-events:none';
  root.append(el);
  return {
    setLoading(p, label) { el.textContent = `${label} ${Math.round(p * 100)}%`; },
    async waitForStart() {},
    update(d) { el.textContent = `${d.worldName} ${d.mech.mode} ${d.mech.speed.toFixed(0)}m/s\n${d.prompt ?? ''}`; },
    async fade() {},
    toggleHelp() {},
    showError(m) { el.textContent = `오류: ${m}`; },
  };
}
