export interface RadarContact {
  angle: number;
  dist: number;
  label: string;
}

export interface HudColors {
  primary: string;
  primaryRgb: string;
  secondary: string;
  accent: string;
}

export interface CoreParticle {
  angle: number;
  radiusOffset: number;
  speed: number;
  size: number;
  alpha: number;
}

/**
 * High-frequency animation state lives outside React: the 60fps canvas loops
 * read it directly, so audio energy and pulse decay never trigger re-renders.
 */
export const runtime = {
  manualPulse: 0,
  freqData: new Uint8Array(new ArrayBuffer(64)),
  isSpeaking: false,
  /** Analyser fed by J.A.R.V.I.S.'s own decoded 24kHz voice output. */
  analyser: null as AnalyserNode | null,
  audioMode: 'simulation' as 'simulation' | 'live',
  colors: {
    primary: '#00f0ff',
    primaryRgb: '0, 240, 255',
    secondary: '#0088ff',
    accent: '#ffaa00',
  } as HudColors,
  radarContacts: [
    { angle: 0.8, dist: 0.45, label: 'UAV-01' },
    { angle: 2.6, dist: 0.72, label: 'SAT-LINK' },
    { angle: 4.7, dist: 0.34, label: 'DRONE-X' },
  ] as RadarContact[],
  /** Extra sweep speed after a tactical scan, decays each frame. */
  sweepBoost: 0,
  particles: Array.from({ length: 44 }, (): CoreParticle => ({
    angle: Math.random() * Math.PI * 2,
    radiusOffset: 0.65 + Math.random() * 0.55,
    speed: (0.002 + Math.random() * 0.006) * (Math.random() > 0.5 ? 1 : -1),
    size: 1 + Math.random() * 2.2,
    alpha: 0.25 + Math.random() * 0.65,
  })),
};

/** Read live CSS theme variables into JS for Canvas rendering. */
export function syncThemeColors(): void {
  const styles = getComputedStyle(document.body);
  runtime.colors.primary = styles.getPropertyValue('--primary').trim() || runtime.colors.primary;
  runtime.colors.primaryRgb = styles.getPropertyValue('--primary-rgb').trim() || runtime.colors.primaryRgb;
  runtime.colors.secondary = styles.getPropertyValue('--secondary').trim() || runtime.colors.secondary;
  runtime.colors.accent = styles.getPropertyValue('--accent').trim() || runtime.colors.accent;
}

export function resizeCanvasToDisplaySize(canvas: HTMLCanvasElement): { width: number; height: number; dpr: number } {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(10, Math.floor(rect.width * dpr));
  const height = Math.max(10, Math.floor(rect.height * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return { width, height, dpr };
}
