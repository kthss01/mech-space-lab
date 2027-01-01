import type { ControlMode, HudData } from '../core/types';
import { h, setText } from './dom';
import { formatDistance } from './format';
import { createMarkerLayer } from './markers';

const MODE_LABELS: Record<ControlMode, string> = { ground: '지상', air: '대기권', space: '우주' };

function readout(label: string) {
  const name = h('span', 'ui-label', label);
  const value = h('span', 'ui-value', '0');
  const unit = h('span', 'ui-unit');
  const el = h('div', 'ui-readout', name, h('div', '', value, unit));
  return { el, name, value, unit };
}

/** "F — 착륙" 형태면 앞부분을 키 모양으로 분리해 보여 주는 안내 */
function createPrompt() {
  const key = h('kbd');
  const label = h('span');
  const el = h('div', 'ui-prompt', key, label);
  el.hidden = true;
  let last: string | null = null;
  return {
    el,
    set(text: string | null): void {
      if (text === last) return;
      last = text;
      el.hidden = !text;
      const match = text?.match(/^(\S+)\s+[—-]\s+(.+)$/);
      key.hidden = !match;
      key.textContent = match?.[1] ?? '';
      label.textContent = match?.[2] ?? text ?? '';
    },
  };
}

export function createHud() {
  const worldName = h('div', 'ui-world');
  const mode = h('div', 'ui-mode');
  const location = h('section', 'ui-panel ui-location', worldName, mode);

  const targetName = h('div', 'ui-target-name');
  const targetDescription = h('div', 'ui-target-desc');
  const targetDistance = h('span', 'ui-target-distance');
  const targetLand = h('span', 'ui-target-land', '착륙 가능');
  const target = h('section', 'ui-panel ui-target',
    h('span', 'ui-label', '가까운 목적지'),
    targetName, targetDescription,
    h('div', 'ui-target-row', targetDistance, targetLand),
  );
  target.hidden = true;

  const speed = readout('속도');
  speed.unit.textContent = 'm/s';
  const altitude = readout('고도');
  const altitudeSource = h('span', 'ui-source');
  altitude.el.append(altitudeSource);
  const flight = h('section', 'ui-panel ui-flight', speed.el, altitude.el);

  const fuelValue = h('span', 'ui-fuel-value');
  const fuelFill = h('i');
  const fuel = h('div', 'ui-fuel',
    h('div', 'ui-fuel-head', h('span', 'ui-label', '부스터'), fuelValue),
    h('div', 'ui-bar', fuelFill),
  );
  const fps = h('span', 'ui-fps');
  // 걸어 다닐 때는 부스터 대신 가까운 기체를 보여 준다
  const vehicleName = h('span', 'ui-near-name');
  const vehicleDistance = h('span');
  const nearVehicle = h('div', 'ui-near', h('span', 'ui-label', '가까운 기체'), h('div', 'ui-fuel-head', vehicleName, vehicleDistance));
  nearVehicle.hidden = true;
  const system = h('section', 'ui-panel ui-system', fuel, nearVehicle, h('div', 'ui-system-foot', h('span', '', h('kbd', '', 'H'), ' 도움말'), fps));

  const prompt = createPrompt();
  const board = createPrompt();
  const prompts = h('div', 'ui-prompts', board.el, prompt.el);

  const markers = createMarkerLayer([location, target, flight, system]);
  const el = h('div', 'ui-hud', markers.layer, location, target, flight, system, prompts);

  let fuelPercent = -1;
  let fpsAt = -Infinity;

  function update(data: HudData): void {
    const { mech } = data;
    setText(worldName, data.worldName);
    const actor = data.actor;
    const onFoot = actor?.kind === 'pilot';
    setText(mode, onFoot ? '조종사 · 도보' : `${actor ? `${actor.name} · ` : ''}${MODE_LABELS[mech.mode]}`);
    fuel.hidden = onFoot;
    nearVehicle.hidden = !onFoot;
    if (onFoot) {
      setText(vehicleName, data.nearVehicle?.name ?? '없음');
      setText(vehicleDistance, data.nearVehicle ? `${Math.round(data.nearVehicle.distance)} m` : '');
    }
    setText(speed.value, String(Math.round(mech.speed)));

    // 우주(고도 없음)에서는 가장 가까운 천체와의 거리를 보여 준다
    const inSpace = mech.altitude === null;
    const meters = inSpace ? data.target?.distance : mech.altitude!;
    const height = meters === undefined ? null : formatDistance(meters);
    setText(altitude.name, inSpace ? '표면 거리' : '고도');
    setText(altitude.value, height?.value ?? '—');
    setText(altitude.unit, height?.unit ?? '');
    setText(altitudeSource, inSpace ? (data.target?.name ?? '') : '');

    const percent = Math.round(Math.min(1, Math.max(0, mech.boostFuel)) * 100);
    if (percent !== fuelPercent) {
      fuelPercent = percent;
      fuelValue.textContent = `${percent}%`;
      fuelFill.style.transform = `scaleX(${percent / 100})`;
      fuel.classList.toggle('low', percent <= 25);
    }
    fuel.classList.toggle('active', mech.boosting);

    target.hidden = !data.target || !!data.hideTarget;
    if (data.target) {
      const d = formatDistance(data.target.distance);
      setText(targetName, data.target.name);
      setText(targetDescription, data.target.description);
      setText(targetDistance, `${d.value} ${d.unit}`);
      targetLand.hidden = !data.target.landable;
    }

    el.classList.toggle('cinematic', !!data.cinematic);
    prompt.set(data.prompt);
    board.set(data.board ?? null);

    const now = performance.now();
    if (now - fpsAt > 500) {
      fpsAt = now;
      setText(fps, `${Math.round(data.fps)} FPS`);
    }
    markers.update(data.markers);
  }

  return { el, update };
}
