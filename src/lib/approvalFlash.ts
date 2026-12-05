import { useEffect, useState } from 'react';

/**
 * A new approval gets one calm red flash over the cosmos for three seconds, then the HUD returns to
 * normal. Several arriving together are one flash; one arriving during a flash extends it to three
 * seconds from that moment instead of stacking a second animation. Nothing persists, nothing alarms.
 */
const FLASH_MS = 3000;
let until = 0;
let last: number | null = null;

export function flashUntil(): number {
  return until;
}

export function noteApprovalCount(n: number): void {
  if (last === null) { last = n; return; }
  if (n > last) until = Date.now() + FLASH_MS;
  last = n;
}

export function useApprovalFlash(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const left = until - Date.now();
      setOn(left > 0);
      if (timer) clearTimeout(timer);
      if (left > 0) timer = setTimeout(tick, left + 20);
    };
    const iv = setInterval(tick, 250);
    tick();
    return () => { clearInterval(iv); if (timer) clearTimeout(timer); };
  }, []);
  return on;
}
