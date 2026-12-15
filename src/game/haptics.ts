// 진동: navigator.vibrate가 있는 기기(주로 안드로이드)에서만. 없으면 조용히 건너뛴다.
let enabled = true;
export function setVibration(on: boolean) { enabled = on; }
export function buzz(ms: number | number[] = 15) {
  if (!enabled) return;
  try {
    const nav = navigator as Navigator & { vibrate?: (p: number) => boolean };
    if (typeof nav.vibrate === 'function') nav.vibrate(ms);
  } catch { /* 지원하지 않거나 막힌 환경 */ }
}
