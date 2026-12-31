/** 사출 연출의 기준 시간표(초). 목록에서 듣고 수치 검사하며, 기지 연출을 맞출 때 참고한다 */
import type { SoundName } from './sounds';

export const LAUNCH_TIMELINE: readonly (readonly [number, SoundName])[] = [
  [0, 'launchLock'],
  [0.9, 'launchAlarm'],
  [2.6, 'launchDoor'],
  [5.0, 'launchLights'],
  [6.3, 'launchIgnite'],
  // 8.6~9.1초는 정적
  [9.1, 'launchBlast'],
  [11.0, 'launchExit'],
];

/** 점화가 끝나고 급가속 직전에 이어지는 소리를 죽이는 때와 길이 */
export const LAUNCH_HUSH = { at: 8.5, seconds: 0.6 };
