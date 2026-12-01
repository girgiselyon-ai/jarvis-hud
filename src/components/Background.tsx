import { useEffect, useRef } from 'react';
import { useHud } from '../lib/store';

export function Background() {
  const { scanToken, alertLevel } = useHud();
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!scanToken) return;
    const overlay = overlayRef.current;
    if (!overlay) return;
    overlay.classList.remove('trigger');
    void overlay.offsetWidth; // force reflow so the animation restarts
    overlay.classList.add('trigger');
  }, [scanToken]);

  return (
    <>
      <div className="holo-grid-bg" />
      <div className="holo-hex-bg" />
      <div className="scan-beam" />
      <div className="scanlines" />
      <div id="scanFlashOverlay" ref={overlayRef} className="scan-flash" />
      {alertLevel === 'critical' && (
        <div className="fixed inset-3 rounded-2xl border-2 border-[var(--danger)] shadow-[inset_0_0_60px_rgba(var(--danger-rgb),0.28)] pointer-events-none z-[46] animate-pulse" />
      )}
      {alertLevel === 'caution' && (
        <div className="fixed inset-3 rounded-2xl border-2 border-[var(--accent)] shadow-[inset_0_0_60px_rgba(255,170,0,0.22)] pointer-events-none z-[46]" />
      )}
    </>
  );
}
