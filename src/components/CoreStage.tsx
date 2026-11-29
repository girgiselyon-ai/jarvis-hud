import { useEffect, useRef } from 'react';
import { addRenderer } from '../lib/frameLoop';
import { renderArcCore } from '../lib/renderers';
import { runtime } from '../lib/runtime';
import { useHud, logTerminal } from '../lib/store';
import { enableSimulationMode, speakBriefing, toggleMicrophone } from '../lib/jarvis';

export function CoreStage() {
  const state = useHud();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dbRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let lastDbUpdate = 0;
    return addRenderer((now) => {
      const energy = renderArcCore(canvas, now);
      if (dbRef.current && now - lastDbUpdate > 180) {
        lastDbUpdate = now;
        dbRef.current.textContent = `OUTPUT: ${(-28 + energy * 26).toFixed(1)} dB`;
      }
    });
  }, []);

  const handleCoreClick = () => {
    runtime.manualPulse = 1;
    logTerminal('MANUAL ARC CORE RESONANCE PULSE TRIGGERED.', 'info');
  };

  const micLabel = state.micState;
  const micActive = state.micState !== 'DISCONNECTED';

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col justify-between items-center flex-1 min-h-[370px] sm:min-h-[430px]">
      <div className="w-full flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[rgba(var(--primary-rgb),0.2)]">
        <div className="flex items-center gap-2">
          <span
            id="corePulseDot"
            className="w-2.5 h-2.5 rounded-full bg-[var(--primary)] shadow-[0_0_8px_var(--primary)] animate-pulse"
          />
          <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">
            ARC REACTOR // NEURAL VOICE CORE
          </span>
        </div>
        <div className="font-mono-tech text-xs text-[var(--text-dim)]">
          AUDIO MODE:{' '}
          <span id="audioModeLabel" className="text-[var(--accent)] font-bold">
            {state.audioMode === 'live' ? 'LIVE MIC ARRAY' : 'VOICE SIMULATION'}
          </span>
        </div>
      </div>

      <div
        id="coreCanvasContainer"
        className="relative w-full flex-1 flex items-center justify-center my-2 min-h-[250px] sm:min-h-[300px]"
      >
        <canvas
          id="jarvisCoreCanvas"
          ref={canvasRef}
          onClick={handleCoreClick}
          className="w-full h-full block cursor-pointer"
          title="Click Core to Trigger Acoustic Pulse"
        />

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span
            id="coreStateTitle"
            className="font-orbitron text-xs sm:text-sm font-black tracking-[0.25em] text-white glow-text"
          >
            {state.coreState}
          </span>
          <span
            id="coreDbReadout"
            ref={dbRef}
            className="font-mono-tech text-[10px] text-[var(--primary)] mt-0.5 tracking-widest"
          >
            OUTPUT: -14.2 dB
          </span>
        </div>
      </div>

      <div className="w-full pt-2.5 border-t border-[rgba(var(--primary-rgb),0.2)] flex flex-wrap items-center justify-center gap-2.5">
        <button
          id="btnToggleMic"
          type="button"
          onClick={() => void toggleMicrophone()}
          title="ENGAGE MIC — open a two-way Gemini Live voice link"
          aria-pressed={micActive}
          className={`hud-btn px-3.5 py-2 font-orbitron text-xs font-semibold tracking-wider flex items-center gap-2 ${
            micActive ? 'active' : ''
          }`}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" />
          </svg>
          <span id="micBtnLabel">{micLabel}</span>
        </button>

        <button
          id="btnSimMode"
          type="button"
          onClick={enableSimulationMode}
          className={`hud-btn px-3.5 py-2 font-orbitron text-xs font-semibold tracking-wider flex items-center gap-2 ${
            state.audioMode === 'simulation' ? 'active' : ''
          }`}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2z"
            />
          </svg>
          <span>VOICE SIMULATION</span>
        </button>

        <button
          id="btnSpeakBriefing"
          type="button"
          onClick={() => speakBriefing()}
          className="hud-btn px-3.5 py-2 font-orbitron text-xs font-semibold tracking-wider flex items-center gap-2"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z"
            />
          </svg>
          <span>SPEAK BRIEFING</span>
        </button>
      </div>
    </div>
  );
}
