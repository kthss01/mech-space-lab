import { play } from '../audio';
import type { Health } from '../combat';
import { h, setText } from '../ui/dom';
import type { Report } from './index';
import type { Line } from './radio';

interface View {
  /** 작전을 시작할 수 있는 곳이면 시작 버튼을 보여 준다 */
  offer: boolean;
  objective: { title: string; text: string; warn: boolean } | null;
  player: Health | null;
  carrier: Health | null;
  /** 나를 겨누는 적의 방향각 */
  aims: readonly number[];
}

interface Actions { begin(): void; retry(): void; leave(): void }

const LINE_TIME = 4.6;
const HIT_TIME = 1.1;
const MAX_AIMS = 4;
const HITS = 4;
/**
 * 처음 이 시간(초) 동안 경고와 피격 표시를 거의 투명하게 그려 둔다.
 * 브라우저가 모양을 처음 그릴 때 0.2초쯤 멈추므로, 교전 중에 처음 나타나지 않게 한다
 */
const PRIME = 0.5;

function gauge(className: string, label: string) {
  const value = h('span');
  const fill = h('i');
  const el = h('div', `ms-gauge ${className}`, h('div', 'ms-gauge-head', h('span', '', label), value), h('div', 'ms-bar', fill));
  let last = -1;
  return {
    el,
    set(now: number, max: number): void {
      const p = max > 0 ? Math.ceil((Math.max(0, now) / max) * 100) : 0;
      if (p === last) return;
      last = p;
      value.textContent = `${p}%`;
      fill.style.transform = `scaleX(${p / 100})`;
      el.classList.toggle('low', p <= 35);
    },
  };
}

const TITLES: Record<Report['outcome'], [string, string]> = {
  clear: ['작전 성공', '전함 해태를 지켜 냈습니다.'],
  playerDown: ['작전 실패', '기체가 파괴되어 구조되었습니다.'],
  carrierDown: ['작전 실패', '전함 해태를 잃었습니다.'],
};

export function createMissionHud(root: HTMLElement, actions: Actions) {
  const offer = h('button', 'ui-panel ms-offer', h('kbd', '', 'N'), h('span', '', '출격 작전 시작'));
  offer.type = 'button';
  offer.addEventListener('click', () => { offer.blur(); actions.begin(); });

  const title = h('div', 'ms-title');
  const text = h('div', 'ms-text');
  const carrier = gauge('ms-carrier', '전함 장갑');
  const objective = h('section', 'ui-panel ms-objective', h('span', 'ui-label', '작전 목표'), title, text, carrier.el);

  const shield = gauge('ms-shield', '실드');
  const armor = gauge('ms-armor', '장갑');
  const vitals = h('section', 'ui-panel ms-vitals', shield.el, armor.el);

  const who = h('span', 'ms-who');
  const words = h('span');
  const radio = h('div', 'ms-radio', who, words);
  radio.setAttribute('role', 'status');

  const warning = h('div', 'ms-warning', '조준당함');
  const aims = Array.from({ length: MAX_AIMS }, () => h('i', 'ms-aim'));
  const wounds = Array.from({ length: HITS }, () => ({ el: h('i', 'ms-wound'), time: 0 }));
  const ring = h('div', 'ms-ring', ...aims, ...wounds.map((w) => w.el));
  const pain = h('div', 'ms-pain');

  const el = h('div', 'ms-root', pain, ring, warning, offer, objective, vitals, radio);
  // 첫 갱신 전에는 로딩 화면 위로 비치지 않게 한다
  for (const part of [warning, offer, objective, vitals, ...aims]) part.hidden = true;
  root.append(el);
  let report: HTMLElement | null = null;

  const queue: Line[] = [];
  let lineTime = 0;
  let painLevel = 0;
  let cursor = 0;
  let warned = false;
  let prime = PRIME;

  return {
    say(line: Line): void {
      // 밀린 무전은 가장 새로운 것만 남긴다
      queue.splice(0, Math.max(0, queue.length - 1));
      queue.push(line);
    },
    /** 맞은 방향을 화면 가운데 둘레에 표시한다 */
    hit(angle: number, blocked: boolean): void {
      const w = wounds[cursor++ % HITS];
      w.time = HIT_TIME;
      w.el.style.transform = `rotate(${angle}rad)`;
      w.el.classList.toggle('blocked', blocked);
      if (!blocked) painLevel = 1;
    },
    update(dt: number, view: View): void {
      offer.hidden = !view.offer;
      objective.hidden = !view.objective;
      if (view.objective) {
        setText(title, view.objective.title);
        setText(text, view.objective.text);
        objective.classList.toggle('warn', view.objective.warn);
      }
      carrier.el.hidden = !view.carrier;
      if (view.carrier) carrier.set(view.carrier.armor, view.carrier.maxArmor);
      vitals.hidden = !view.player;
      if (view.player) {
        shield.set(view.player.shield, view.player.maxShield);
        armor.set(view.player.armor, view.player.maxArmor);
      }

      warning.hidden = view.aims.length === 0;
      if (!warning.hidden && !warned) play('uiSelect', { volume: 1.6, rate: 1.5 });
      warned = !warning.hidden;
      aims.forEach((a, i) => {
        a.hidden = i >= view.aims.length;
        if (!a.hidden) a.style.transform = `rotate(${view.aims[i]}rad)`;
      });
      for (const w of wounds) {
        w.time = Math.max(0, w.time - dt);
        w.el.style.opacity = String(Math.min(1, w.time / (HIT_TIME * 0.6)));
      }
      painLevel = Math.max(0, painLevel - dt * 2.2);
      pain.style.opacity = painLevel.toFixed(2);
      if (prime > 0) {
        prime -= dt;
        el.classList.toggle('prime', prime > 0);
        if (prime > 0) {
          warning.hidden = false;
          for (const part of aims) part.hidden = false;
          for (const w of wounds) w.el.style.opacity = '1';
          pain.style.opacity = '0.01';
        }
      }

      lineTime -= dt;
      if (lineTime <= 0 || (queue.length && lineTime < LINE_TIME - 1.6)) {
        const next = queue.shift();
        if (next) {
          setText(who, next.who);
          setText(words, next.text);
          lineTime = LINE_TIME;
          play('uiSelect', { volume: 0.8, rate: 0.7 });
        }
      }
      radio.classList.toggle('on', lineTime > 0);
    },
    showReport(r: Report): void {
      report?.remove();
      const [name, detail] = TITLES[r.outcome];
      const time = `${Math.floor(r.seconds / 60)}분 ${String(Math.floor(r.seconds % 60)).padStart(2, '0')}초`;
      const rows: [string, string][] = [
        ['격추', `${r.kills}기`], ['교전 시간', time], ['맞은 횟수', `${r.hits}회`],
        ['기체 장갑', `${Math.round(r.armor * 100)}%`], ['전함 장갑', `${Math.round(r.carrier * 100)}%`],
      ];
      const button = (label: string, className: string, act: () => void) => {
        const b = h('button', className, label);
        b.type = 'button';
        b.addEventListener('click', act);
        return b;
      };
      const again = button('다시 출격', 'ui-button', actions.retry);
      const box = h('div', 'ms-report-box',
        h('h1', '', name), h('p', '', detail),
        h('div', 'ms-report-body',
          h('div', 'ms-rank', h('span', 'ui-label', '평가'), h('b', '', r.rank)),
          h('dl', '', ...rows.map(([k, val]) => h('div', '', h('dt', '', k), h('dd', '', val))))),
        h('div', 'ui-actions', again, button('격납고로', 'ui-button ui-button-alt', actions.leave)));
      report = h('div', `ui-screen ms-report ${r.outcome === 'clear' ? 'clear' : 'failed'}`, box);
      report.setAttribute('role', 'dialog');
      report.setAttribute('aria-label', '작전 결과');
      root.append(report);
      again.focus();
    },
    hideReport(): void {
      report?.remove();
      report = null;
    },
  };
}
