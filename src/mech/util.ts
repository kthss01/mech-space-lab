/** 프레임률에 무관한 지수 감쇠 보간 계수 */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
