import { useEffect, useState } from 'react';
import { addRenderer, startFrameLoop } from './frameLoop';
import { motionMode } from './motion';

/**
 * The orbital clock. One number, driven by the one frame loop, so the planets, their moons and the
 * web all move together. It follows the in-app motion control: off holds still at zero, reduced turns
 * at a quarter of the speed, full turns at the real rate.
 */
export const ORBIT_SECONDS = 96; // one full turn of the system

export function useOrbitClock(): number {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    startFrameLoop();
    let raf = 0;
    const start = performance.now();
    const stop = addRenderer((now: number) => {
      const mode = motionMode();
      if (mode === 'off') return;
      const speed = mode === 'reduced' ? 0.25 : 1;
      const t = now > 0 ? now : performance.now();
      setPhase((((t - start) / 1000) * speed) / ORBIT_SECONDS);
    });
    return () => { stop(); cancelAnimationFrame(raf); };
  }, []);
  return phase;
}

/** A satellite's own angle: faster than the system, offset per body so they never line up. */
export const moonAngle = (phase: number, index: number, seed: number): number => (phase * 6 + index / 3 + seed) * 360;
