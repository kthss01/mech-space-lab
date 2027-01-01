import { h } from './dom';

// 실제 키 배치는 core/input.ts 기준
const CONTROLS: [string[], string][] = [
  [['W', 'A', 'S', 'D'], '이동'],
  [['마우스'], '시점'],
  [['휠'], '확대·축소'],
  [['같은 방향 두 번'], '회피 기동'],
  [['Space'], '점프·상승'],
  [['C'], '하강'],
  [['Shift'], '달리기·부스트'],
  [['V'], '비행 전환'],
  [['G'], '탑승·하차'],
  [['F'], '착륙·이탈'],
  [['마우스 왼쪽'], '발사·베기'],
  [['마우스 오른쪽'], '조준·막기'],
  [['R'], '무기 교체'],
  [['T'], '빔 검'],
  [['N'], '출격 작전(전함)'],
  [['M'], '음소거'],
  [['X'], '제동'],
  [['Q', 'E'], '롤'],
  [['H'], '도움말'],
];

export function controlList(): HTMLElement {
  const list = h('dl', 'ui-controls');
  for (const [keys, action] of CONTROLS) {
    list.append(h('div', '', h('dt', '', ...keys.map((k) => h('kbd', '', k))), h('dd', '', action)));
  }
  return list;
}
