import { useState, type ReactNode } from 'react';
import { orbitSlot, type Planet } from '../lib/planets';
import { PlanetDrill } from './PlanetDrill';

const TONE: Record<string, string> = { live: '#3dff9a', mock: '#a78bfa', off: '#5b5670', draft: '#8b86a8', wait: '#ffb020' };

/**
 * The cosmos as eight planets. Each one shows its real count, turns amber when something
 * waits on the user and green when it holds something live. Click a planet: its numbers and
 * where it opens, without leaving the cosmos. ACTIONS opens the same quick actions the node
 * menu gives, so an orbit action has the same effect as the tab and is audited the same way.
 */
export function PlanetOrbit({ planets, onAction, nav, notified = [], approveNode, filesNode }: { planets: Planet[]; onAction?: (nodeId: string) => void; nav?: ReactNode; notified?: string[]; approveNode?: ReactNode; filesNode?: ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = planets.find((p) => p.id === openId) ?? null;
  return (
    <div className="planet-layer" role="group" aria-label="The eight planets: providers, agents, tools, projects, files, devices, memory, governance">
      <div className="planet-ring" aria-hidden="true" />
      <div className="planet-sun" aria-hidden="true">JARVIS</div>
      {nav && <div className="planet-nav">{nav}</div>}
      {planets.map((p, i) => {
        const s = orbitSlot(i, planets.length);
        const color = TONE[p.tone] ?? TONE.off;
        return (
          <button
            key={p.id}
            type="button"
            className={`planet ${openId === p.id ? 'planet-open' : ''}`}
            style={{ left: `${s.x}%`, top: `${s.y}%`, borderColor: color, boxShadow: `0 0 14px ${color}55` }}
            title={`${p.name}: ${p.count} ${p.unit}${p.waiting ? `, ${p.waiting} waiting on you` : ''}`}
            aria-pressed={openId === p.id}
            onClick={() => setOpenId(openId === p.id ? null : p.id)}
          >
            <span className="planet-dot" style={{ background: color }} aria-hidden="true" />
            <span className="planet-name">{p.name}</span>
            <span className="planet-count">{p.count}</span>
            <span className="planet-sub">{p.unit}</span>
            {notified.includes(p.id) && <span className="planet-news" title="Something just happened here" aria-label="new activity" />}
            {p.waiting > 0 && <span className="planet-wait" title={`${p.waiting} waiting on you`}>{p.waiting}</span>}
          </button>
        );
      })}
      {open && (
        <PlanetDrill
          planet={open}
          onClose={() => setOpenId(null)}
          extra={(
            <>
              {open.id === 'governance' && approveNode}
              {open.id === 'files' && filesNode}
            </>
          )}
        />
      )}
      {open && (
        <div className="planet-pop planet-pop-summary" role="dialog" aria-label={`${open.name} details`}>
          <div className="planet-pop-head">
            <span className="planet-pop-title">{open.name}</span>
            <button type="button" className="hud-btn px-2 py-0.5" onClick={() => setOpenId(null)} aria-label="Close">X</button>
          </div>
          <div className="planet-pop-sub">{open.sub}</div>
          <table className="planet-rows">
            <tbody>
              {open.rows.map(([k, v]) => (
                <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>
              ))}
            </tbody>
          </table>
          {open.id === 'governance' && approveNode && <div className="planet-approve">{approveNode}</div>}
          {open.id === 'files' && filesNode}
          <div className="planet-pop-actions">
            <a className="hud-btn px-2 py-0.5" href={`#${open.place}`} onClick={() => setOpenId(null)}>OPEN {open.place.toUpperCase()}</a>
            {open.nodeId && onAction && <button type="button" className="hud-btn px-2 py-0.5" onClick={() => { const id = open.nodeId as string; setOpenId(null); onAction(id); }}>ACTIONS</button>}
          </div>
        </div>
      )}
    </div>
  );
}
