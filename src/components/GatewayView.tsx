import { useActivity } from '../lib/activity';
import { enableSimulationMode, speakBriefing, toggleMicrophone } from '../lib/jarvis';
import { listRegistry, useProjects } from '../lib/projects';
import { useHud } from '../lib/store';

const STATE_COLOR: Record<string, string> = { approved: '#7fe3c4', draft: '#f5c542', disabled: '#7d7a99' };
const STATE_LABEL: Record<string, string> = { approved: 'ready', draft: 'draft', disabled: 'disabled' };

export function GatewayView() {
  useProjects();
  const hud = useHud();
  const act = useActivity();
  const items = listRegistry();
  const agents = items.filter((i) => i.kind === 'agent').slice(0, 8);
  const skills = items.filter((i) => i.kind === 'skill').slice(0, 10);
  const cx = 450;
  const cy = 260;
  const micActive = hud.micState !== 'DISCONNECTED';
  const orbState = act.thinking ? 'THINKING' : hud.coreState === 'SPEAKING' ? 'SPEAKING' : hud.coreState === 'LISTENING' ? 'LISTENING' : 'READY';

  const agentPos = (i: number, n: number) => {
    const a = (i / Math.max(n, 1)) * Math.PI * 2 - Math.PI / 2;
    return { x: cx + 250 * Math.cos(a), y: cy + 140 * Math.sin(a), a };
  };
  const skillPos = (i: number, n: number) => {
    const a = (i / Math.max(n, 1)) * Math.PI * 2 + 0.4;
    return { x: cx + 400 * Math.cos(a), y: cy + 215 * Math.sin(a) };
  };

  return (
    <div className="hud-panel p-3.5 sm:p-4 flex flex-col gap-2 flex-1 min-h-[420px]">
      <div className="flex items-center justify-between font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">
        <span>THE GATEWAY</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)] tracking-wider">{agents.length} agents · {skills.length} skills</span>
      </div>
      <svg viewBox="0 0 900 520" className="w-full flex-1" role="img" aria-label="JARVIS gateway">
        <defs>
          <radialGradient id="orb"><stop offset="0" stopColor="#fff" /><stop offset=".35" stopColor="#b9a4ff" /><stop offset="1" stopColor="#6a3cff" stopOpacity="0" /></radialGradient>
        </defs>
        {[140, 215].map((r, i) => (
          <ellipse key={r} cx={cx} cy={cy} rx={r * (i ? 1.9 : 1.8)} ry={r} fill="none" stroke="#8a7cff" strokeOpacity=".25" strokeDasharray={i ? '4 8' : undefined} />
        ))}
        {agents.map((a, i) => {
          const p = agentPos(i, agents.length);
          const c = STATE_COLOR[a.status] ?? '#889';
          return (
            <g key={a.id}>
              <line x1={cx} y1={cy} x2={p.x} y2={p.y} stroke={c} strokeOpacity=".45" className={act.thinking && a.status === 'approved' ? 'flow-line' : undefined} />
              <circle cx={p.x} cy={p.y} r="22" fill="#0d0a26" stroke={c} strokeWidth="2" />
              <circle cx={p.x} cy={p.y} r="6" fill={c} />
              <text x={p.x} y={p.y + 40} fill="#e8e6ff" fontSize="13" textAnchor="middle">{a.name.slice(0, 18)}</text>
              <text x={p.x} y={p.y + 55} fill={c} fontSize="11" textAnchor="middle" fontFamily="monospace">{STATE_LABEL[a.status] ?? a.status}{a.authRef ? ` · ${a.authRef.replace('net:', '')}` : ''}</text>
            </g>
          );
        })}
        {skills.map((s, i) => {
          const p = skillPos(i, skills.length);
          const c = STATE_COLOR[s.status] ?? '#889';
          return (
            <g key={s.id}>
              <rect x={p.x - 50} y={p.y - 12} width="100" height="24" rx="12" fill="#150f3a" stroke={c} strokeOpacity=".7" />
              <text x={p.x} y={p.y + 4} fill="#cfc8ff" fontSize="11" textAnchor="middle">{s.name.slice(0, 14)}</text>
            </g>
          );
        })}
        {agents.length === 0 && (
          <g>
            <circle cx={cx + 250} cy={cy} r="22" fill="none" stroke="#7d7a99" strokeDasharray="4 4" />
            <text x={cx + 250} y={cy + 40} fill="#9a93d8" fontSize="12" textAnchor="middle">no agents yet</text>
            <text x={cx + 250} y={cy + 55} fill="#7d7a99" fontSize="10" textAnchor="middle">ask JARVIS to draft one</text>
          </g>
        )}
        {skills.length === 0 && <text x={cx} y={cy + 245} fill="#7d7a99" fontSize="11" textAnchor="middle">no skills yet (outer orbit)</text>}
        <g className={act.thinking ? 'orb-think' : 'orb-idle'}>
          <circle cx={cx} cy={cy} r="120" fill="url(#orb)" />
          <circle cx={cx} cy={cy} r="58" fill="#0b0720" stroke="#cdbfff" strokeWidth="2" />
        </g>
        <text x={cx} y={cy - 2} fill="#fff" fontSize="22" textAnchor="middle" letterSpacing="5" fontWeight="600">JARVIS</text>
        <text x={cx} y={cy + 20} fill="#b9a4ff" fontSize="11" textAnchor="middle" fontFamily="monospace">{orbState}</text>
      </svg>
      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
        <button type="button" onClick={() => void toggleMicrophone()} aria-pressed={micActive} className={`hud-btn px-3 py-1.5 font-mono-tech text-xs ${micActive ? 'active' : ''}`}>MIC: {hud.micState}</button>
        <button type="button" onClick={enableSimulationMode} className={`hud-btn px-3 py-1.5 font-mono-tech text-xs ${hud.audioMode === 'simulation' ? 'active' : ''}`}>VOICE SIMULATION</button>
        <button type="button" onClick={() => speakBriefing()} className="hud-btn px-3 py-1.5 font-mono-tech text-xs">SPEAK</button>
      </div>
    </div>
  );
}
