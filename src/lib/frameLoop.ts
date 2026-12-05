import { setHudState } from './store';
import { motionMode, onMotionChange } from './motion';

type Renderer = (timeMs: number) => void;

const renderers = new Set<Renderer>();
let frameCount = 0;
let lastFpsCheck = performance.now();
let started = false;

export function addRenderer(renderer: Renderer): () => void {
  renderers.add(renderer);
  return () => {
    renderers.delete(renderer);
  };
}

/** Motion comes from one place. Off draws a single still frame and stops; reduced runs at ~20fps. */
let lastDraw = 0;

function tick(now: number): void {
  const mode = motionMode();
  if (mode === 'off') {
    renderers.forEach((renderer) => renderer(0));
    started = false;
    return;
  }
  if (mode === 'reduced' && now - lastDraw < 50) {
    requestAnimationFrame(tick);
    return;
  }
  lastDraw = now;
  frameCount++;
  if (now - lastFpsCheck >= 500) {
    const currentFps = Math.min(144, Math.round((frameCount * 1000) / (now - lastFpsCheck)));
    setHudState((prev) => ({ fps: currentFps, fpsHistory: [...prev.fpsHistory.slice(1), currentFps] }));
    frameCount = 0;
    lastFpsCheck = now;
  }
  renderers.forEach((renderer) => renderer(now));
  requestAnimationFrame(tick);
}

export function startFrameLoop(): void {
  if (started) return;
  started = true;
  requestAnimationFrame(tick);
}

/** Waking the loop when he switches motion back on, so the screen is never left frozen. */
onMotionChange(() => startFrameLoop());
