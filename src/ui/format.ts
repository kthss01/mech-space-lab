/** 거리 표기: 1km 미만은 m, 이상은 km */
export function formatDistance(meters: number): { value: string; unit: 'm' | 'km' } {
  const m = Math.max(0, meters);
  if (m < 999.5) return { value: String(Math.round(m)), unit: 'm' };
  const km = m / 1000;
  return { value: km < 99.95 ? km.toFixed(1) : String(Math.round(km)), unit: 'km' };
}
