/** 작전 중 화면에 나오는 무전 */
export interface Line { who: string; text: string }

const CONTROL = '해태 관제';
const CAPTAIN = '함장';
const line = (who: string, text: string): Line => ({ who, text });

export const RADIO = {
  alert: line(CONTROL, '미확인 편대 접근. 전 조종사는 기체에 탑승하라.'),
  boarded: line(CONTROL, '기체 연결 확인. 사출 준비가 끝났다.'),
  launched: line(CONTROL, '사출 확인. 적은 뱃머리 방향에서 온다.'),
  wave1: line(CONTROL, '적기 셋, 사거리 진입. 교전을 허가한다.'),
  firstKill: line(CONTROL, '한 기 격추. 좋은 사격이다.'),
  clear1: line(CONTROL, '1차 편대 전멸. 레이더에 새로운 반응이 있다.'),
  wave2: line(CONTROL, '돌격기가 섞여 있다. 가까이 붙으면 옆으로 피해라.'),
  clear2: line(CAPTAIN, '큰 반응이 하나 온다. 저쪽 대장기다.'),
  wave3: line(CAPTAIN, '전 포문 개방. 대장기를 전함에 접근시키지 마라.'),
  wardenDown: line(CONTROL, '대장기 격추 확인!'),
  armorLow: line(CONTROL, '장갑이 위험하다. 거리를 벌리고 실드를 회복해라.'),
  carrierLow: line(CAPTAIN, '선체 피해가 크다. 전함 쪽 적부터 막아 다오.'),
  home: line(CONTROL, '적 반응 없음. 수고했다, 해태로 귀환하라.'),
  success: line(CAPTAIN, '모두 무사히 돌아왔군. 잘해 주었다.'),
  playerDown: line(CONTROL, '응답하라! 구조정을 보낸다, 버텨라.'),
  carrierDown: line(CAPTAIN, '더는 버티지 못한다. 전원 퇴함하라.'),
  abort: line(CONTROL, '작전 구역을 벗어났다. 작전을 중단한다.'),
} as const;
