import { useEffect, useRef, type CSSProperties } from 'react';
import { runtime } from '../lib/runtime';
import { useHud } from '../lib/store';
import { useActivity } from '../lib/activity';
import { useMotionMode } from '../lib/motion';

/**
 * The one core, shared by the login screen and the cosmos: Sirius A, the star JARVIS comes from,
 * inside the seven elliptical orbits the login page already had. One electron per ring.
 *
 * Everything that moves here is driven by what the app is really doing:
 *   idle      - a quiet breath, so it reads alive
 *   listening - the rings pick up pace while the mic link is open
 *   working   - the star pulses while a real run is thinking
 *   speaking  - the corona follows the real output audio level (VoicePlayer's analyser)
 * With no analyser (browser speech), speaking shows a steady lit breath and never a claimed level.
 * Under reduced motion it stays a still, lit star.
 */
export type CoreState = 'idle' | 'listening' | 'working' | 'speaking';

/** The real state, read from the app: the voice link, the mic link, and a run that is actually thinking. */
export function useJarvisState(): CoreState {
  const hud = useHud();
  const activity = useActivity();
  if (hud.coreState === 'SPEAKING') return 'speaking';
  if (hud.coreState === 'LISTENING' || hud.micState === 'LIVE LINK ACTIVE') return 'listening';
  if (activity.thinking) return 'working';
  return 'idle';
}

const RINGS = Array.from({ length: 7 }, (_, i) => ({
  tilt: (i * 180) / 7,
  rx: 92 - (i % 3) * 6,
  ry: 20 + i * 5,
  dur: 9 + i * 3,
  dir: i % 2 ? -1 : 1,
}));

export function JarvisCore({ size = 220, state = 'idle', tone = 'primary' }: { size?: number; state?: CoreState; tone?: 'primary' | 'danger' }) {
  const color = tone === 'danger' ? 'var(--danger)' : 'var(--primary)';
  const glow = useRef<SVGGElement | null>(null);
  // Subscribed, not read once: flipping the in-app control has to stop the loop that is already running.
  const motion = useMotionMode();

  useEffect(() => {
    const node = glow.current;
    if (!node) return;
    // Motion is his setting, not the system's alone. Reduced damps the movement; off is a still, lit star.
    const damp = motion === 'reduced' ? 0.4 : 1;
    const speed = motion === 'reduced' ? 0.5 : 1;
    if (motion === 'off') {
      node.style.transform = 'scale(1)';
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const freq = new Uint8Array(64);
    const tick = (now: number) => {
      const t = ((now - t0) / 1000) * speed;
      let scale = 1;
      if (state === 'speaking') {
        const analyser = runtime.analyser;
        if (analyser) {
          analyser.getByteFrequencyData(freq);
          let sum = 0;
          for (let i = 0; i < freq.length; i++) sum += freq[i];
          const level = Math.min(1, sum / freq.length / 90);
          scale = 1 + level * 0.34 * damp;
        } else {
          scale = 1 + (0.06 + Math.sin(t * 2.2) * 0.05) * damp;
        }
      } else if (state === 'working') {
        scale = 1 + (0.05 + Math.sin(t * 6) * 0.04) * damp;
      } else if (state === 'listening') {
        scale = 1 + (0.02 + Math.sin(t * 1.6) * 0.03) * damp;
      } else {
        scale = 1 + Math.sin(t * 1.15) * 0.035 * damp;
      }
      node.style.transform = `scale(${scale.toFixed(3)})`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state, motion]);

  return (
    <svg
      viewBox="0 0 200 200"
      width={size}
      height={size}
      className={`jc jc-${state}`}
      style={{ ['--jc-ring' as string]: color } as CSSProperties}
      aria-hidden="true"
      role="presentation"
    >
      <defs>
        <radialGradient id="jc-star" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="42%" stopColor="#f4fcff" />
          <stop offset="72%" stopColor="#c3e7fb" />
          <stop offset="100%" stopColor="#4f8cb4" />
        </radialGradient>
        <radialGradient id="jc-corona" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="rgba(228, 247, 255, .55)" />
          <stop offset="38%" stopColor="rgba(150, 210, 255, .18)" />
          <stop offset="100%" stopColor="rgba(120, 180, 255, 0)" />
        </radialGradient>
        <filter id="jc-soft" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>

      {RINGS.map((r, i) => (
        <g key={i} transform={`rotate(${r.tilt} 100 100)`}>
          <g
            className="jc-orbit"
            style={{ animationDuration: `calc(${r.dur}s * var(--jc-speed, 1))`, animationDirection: r.dir > 0 ? 'normal' : 'reverse' }}
          >
            <ellipse cx="100" cy="100" rx={r.rx} ry={r.ry} fill="none" stroke="var(--jc-ring)" strokeWidth="1.2" opacity=".6" />
            <circle cx={100 + r.rx} cy="100" r="3.1" fill="#fff" />
            <circle cx={100 + r.rx} cy="100" r="6" fill="var(--jc-ring)" opacity=".32" />
          </g>
        </g>
      ))}

      <circle className="jc-listen" cx="100" cy="100" r="54" fill="none" stroke="var(--jc-ring)" strokeWidth=".8" opacity="0" />

      <g ref={glow} className="jc-glow">
        <circle cx="100" cy="100" r="52" fill="url(#jc-corona)" filter="url(#jc-soft)" />
        <circle cx="100" cy="100" r="20" fill="url(#jc-star)" />
        <circle cx="100" cy="100" r="6.5" fill="#fff" />
      </g>
    </svg>
  );
}
