import { setHudState } from './store';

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

function tick(now: number): void {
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
