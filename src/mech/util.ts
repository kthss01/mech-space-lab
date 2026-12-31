import { MECH_HEIGHT } from '../core/types';

/** 메카 원점(발)에서 몸 중심까지의 높이 */
export const CENTER_Y = MECH_HEIGHT / 2;

/** 프레임률에 무관한 지수 감쇠 보간 계수 */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
