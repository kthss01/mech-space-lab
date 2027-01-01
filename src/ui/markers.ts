import type { HudMarker } from '../core/types';
import { h, setText } from './dom';
import { formatDistance } from './format';

interface MarkerView {
  el: HTMLElement;
  arrow: HTMLElement;
  label: HTMLElement;
  name: HTMLElement;
  distance: HTMLElement;
  transform: string;
  angle: number;
}

interface Rect { left: number; top: number; right: number; bottom: number }

/** 목적지 마커 층. 위치는 transform으로만 옮긴다 */
export function createMarkerLayer(avoid: HTMLElement[]) {
  const layer = h('div', 'ui-markers');
  const views = new Map<string, MarkerView>();
  let avoidRects: Rect[] | null = null;
  addEventListener('resize', () => (avoidRects = null));

  function create(m: HudMarker): MarkerView {
    const arrow = h('i', 'ui-marker-arrow');
    const name = h('span', 'ui-marker-name');
    const distance = h('span', 'ui-marker-distance');
    const label = h('div', 'ui-marker-label', name, distance);
    const el = h('div', 'ui-marker', h('i', 'ui-marker-icon'), arrow, label);
    el.dataset.kind = m.kind;
    el.style.setProperty('--marker', `#${m.color.toString(16).padStart(6, '0')}`);
    layer.append(el);
    return { el, arrow, label, name, distance, transform: '', angle: NaN };
  }

  function update(markers: HudMarker[]): void {
    for (const [id, view] of views) {
      if (!markers.some((m) => m.id === id)) {
        view.el.remove();
        views.delete(id);
      }
    }
    if (!markers.length) return;
    // 계기판 영역은 한 번 재 두고 화면 크기가 바뀔 때만 다시 잰다
    if (!avoidRects) {
      const rects = avoid.map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
      if (rects.length === avoid.length) avoidRects = rects;
    }

    const placed: Rect[] = [];
    // 가까운 목적지의 글자를 우선한다
    for (const m of [...markers].sort((a, b) => a.distance - b.distance)) {
      let view = views.get(m.id);
      if (!view) views.set(m.id, (view = create(m)));

      let { x, y } = m;
      let pushedUp = false;
      // 화면 밖 화살표가 계기판에 겹치면 위아래로 비켜 놓는다
      if (!m.onScreen) {
        for (const r of avoidRects ?? []) {
          if (x > r.left - 24 && x < r.right + 24 && y > r.top - 24 && y < r.bottom + 24) {
            pushedUp = r.top > innerHeight / 2;
            y = pushedUp ? r.top - 24 : r.bottom + 24;
          }
        }
      }
      const transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
      if (view.transform !== transform) view.el.style.transform = view.transform = transform;

      if (m.size !== undefined) view.el.style.setProperty('--size', `${m.size}px`);
      const offscreen = String(!m.onScreen);
      if (view.el.dataset.offscreen !== offscreen) view.el.dataset.offscreen = offscreen;
      if (!m.onScreen) {
        const angle = Math.round((Math.atan2(y - innerHeight / 2, x - innerWidth / 2) * 180) / Math.PI);
        if (view.angle !== angle) {
          view.angle = angle;
          view.arrow.style.transform = `rotate(${angle}deg)`;
        }
      }

      const side = x < 110 ? 'right' : x > innerWidth - 110 ? 'left' : 'center';
      if (view.el.dataset.side !== side) view.el.dataset.side = side;
      const above = String(pushedUp || y > innerHeight - 90);
      if (view.el.dataset.above !== above) view.el.dataset.above = above;

      const d = formatDistance(m.distance);
      setText(view.name, m.name);
      setText(view.distance, `${d.value} ${d.unit}`);

      // 글자끼리 겹치면 먼 쪽을 숨긴다 (크기는 근사값)
      const left = side === 'right' ? x : side === 'left' ? x - 100 : x - 50;
      const top = above === 'true' ? y - 52 : y + 14;
      const box = { left, top, right: left + 100, bottom: top + 36 };
      const hidden = placed.some((p) => box.left < p.right && box.right > p.left && box.top < p.bottom && box.bottom > p.top);
      if (!hidden) placed.push(box);
      const visibility = hidden ? 'hidden' : '';
      if (view.label.style.visibility !== visibility) view.label.style.visibility = visibility;
    }
  }

  return { layer, update };
}
