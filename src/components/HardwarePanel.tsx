import { useHud } from '../lib/store';
import { Sparkline } from './Sparkline';

export function HardwarePanel() {
  const state = useHud();

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3.5 flex-1">
      <div className="panel-header pb-2 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">
          01 // HARDWARE TELEMETRY
        </span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">LIVE-SYNC</span>
      </div>

      <div className="bg-black/30 p-2.5 rounded-lg border border-[rgba(var(--primary-rgb),0.15)]">
        <div className="flex justify-between items-baseline mb-1">
          <span className="font-mono-tech text-xs text-[var(--text-dim)]">OPTICAL FRAME RATE</span>
          <span className="font-orbitron text-base font-bold text-[var(--primary)] glow-text">
            <span id="fpsValue">{state.fps}</span> <span className="text-[10px] font-normal">FPS</span>
          </span>
        </div>
        <Sparkline id="fpsSparkline" data={state.fpsHistory} max={75} className="w-full h-9 rounded" />
      </div>

      <div className="bg-black/30 p-2.5 rounded-lg border border-[rgba(var(--primary-rgb),0.15)]">
        <div className="flex justify-between items-baseline mb-1">
          <span className="font-mono-tech text-xs text-[var(--text-dim)]">NEURAL HEAP ALLOCATION</span>
          <span id="memValue" className="font-mono-tech text-xs font-bold text-[var(--primary)]">
            {state.memValue}
          </span>
        </div>
        <div className="w-full h-2 bg-black/60 rounded-full overflow-hidden border border-[rgba(var(--primary-rgb),0.25)] mb-1.5">
          <div
            id="memBar"
            className="h-full bg-gradient-to-r from-[var(--secondary)] to-[var(--primary)] transition-all duration-500"
            style={{ width: `${state.memPct}%` }}
          />
        </div>
        <Sparkline id="memSparkline" data={state.memHistory} max={100} className="w-full h-8 rounded" />
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="bg-black/30 p-2.5 rounded-lg border border-[rgba(var(--primary-rgb),0.15)]">
          <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">LOGICAL CORES</div>
          <div id="cpuCores" className="font-orbitron text-lg font-bold text-[var(--primary)] mt-0.5">
            {state.cpuCores}
          </div>
          <div id="cpuLoadLabel" className="font-mono-tech text-[10px] text-[var(--accent)] mt-0.5">
            LOAD: {state.cpuLoad}%
          </div>
        </div>
        <div className="bg-black/30 p-2.5 rounded-lg border border-[rgba(var(--primary-rgb),0.15)]">
          <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">ARC POWER CELL</div>
          <div id="batteryLevel" className="font-orbitron text-lg font-bold text-[var(--primary)] mt-0.5">
            {state.batteryPct}
          </div>
          <div id="batteryStatus" className="font-mono-tech text-[10px] text-[var(--text-dim)] mt-0.5">
            {state.batteryStatus}
          </div>
        </div>
      </div>

      <div className="bg-black/30 p-2.5 rounded-lg border border-[rgba(var(--primary-rgb),0.15)] mt-auto">
        <div className="flex justify-between items-center mb-1.5">
          <span className="font-mono-tech text-xs text-[var(--text-dim)]">SATELLITE UPLINK</span>
          <span
            id="netType"
            className="font-mono-tech text-[10px] px-1.5 py-0.5 rounded bg-[rgba(var(--primary-rgb),0.15)] text-[var(--primary)]"
          >
            {state.netType}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 font-mono-tech text-xs">
          <div>
            <span className="text-[var(--text-dim)] text-[10px] block">DOWNLINK</span>
            <span id="netDownlink" className="text-[var(--primary)] font-bold">
              {state.netDownlink}
            </span>
          </div>
          <div>
            <span className="text-[var(--text-dim)] text-[10px] block">PING LATENCY</span>
            <span id="netLatency" className="text-[var(--accent)] font-bold">
              {state.netLatency}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
