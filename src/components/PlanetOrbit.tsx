import { useState, type ReactNode } from 'react';
import { orbitSlot, type Planet } from '../lib/planets';
import { moonsOf } from '../lib/planetMoons';
import { PlanetDrill } from './PlanetDrill';
import { setPlanetHidden, useHiddenPlanets } from '../lib/planetPrefs';
import { listRegistry } from '../lib/projects';
import { mostUsed, runItem, slug } from '../lib/launcher';

const TONE: Record<string, string> = { live: '#3dff9a', mock: '#a78bfa', off: '#5b5670', draft: '#8b86a8', wait: '#ffb020' };

/**
 * The cosmos: JARVIS at the centre, eight planets orbiting, and each planet's own orbit of moons
 * one zoom in. A moon is a real sub-entity of its planet - the same list the planet window titles
 * its sections with, so nothing on the orbit points at something that is not there.
 * Clicking a planet zooms onto it; the breadcrumb and ZOOM OUT bring the system back.
 * Past six moons the extras gather behind one MORE moon instead of a ring of unreadable dots.
 */
export function PlanetOrbit({ planets, nav, notified = [], approveNode, filesNode }: { planets: Planet[]; nav?: ReactNode; notified?: string[]; approveNode?: ReactNode; filesNode?: ReactNode }) {
  const [level, setLevel] = useState<string | null>(null);
  const [moon, setMoon] = useState<string | null>(null);
  const [customize, setCustomize] = useState(false);
  const hidden = useHiddenPlanets();
  const shown = planets.filter((p) => !hidden.includes(p.id));
  const focused = level ? planets.find((p) => p.id === level) ?? null : null;
  const ready = listRegistry().filter((i) => (i.kind === 'skill' || i.kind === 'agent') && i.status === 'approved' && !i.needs);
  const quick = mostUsed(ready).slice(0, 4);
  const moons = level ? moonsOf(level) : { shown: [], more: [] };

  return (
    <div className={`planet-layer ${level ? 'planet-zoomed' : ''}`} role="group" aria-label="The eight planets: providers, agents, tools, projects, files, devices, memory, governance">
      {nav && <div className="planet-nav">{nav}</div>}
      <div className="planet-tools">
        {level ? (
          <button type="button" className="cv-btn" onClick={() => { setLevel(null); setMoon(null); }}>Zoom out</button>
        ) : (
          <button type="button" className="cv-btn" aria-expanded={customize} onClick={() => setCustomize((v) => !v)}>Customize</button>
        )}
        {!level && quick.map((i) => (
          <button key={i.id} type="button" className="cv-btn" title={`Run ${i.name} - it still asks for approval before it sends anything`} onClick={() => void runItem(i, '')}>/{slug(i.name)}</button>
        ))}
      </div>
      {level && (
        <nav className="planet-crumb" aria-label="Where you are">
          <button type="button" className="cv-btn" onClick={() => { setLevel(null); setMoon(null); }}>Cosmos</button>
          <span aria-hidden="true">›</span>
          <span className="planet-crumb-here">{focused?.name}</span>
          {moon && <><span aria-hidden="true">›</span><span className="planet-crumb-here">{moon}</span></>}
        </nav>
      )}

      <div className="planet-system">
        <div className="planet-ring" aria-hidden="true" />
        <div className="planet-sun" aria-hidden="true">JARVIS</div>
        {shown.map((p, i) => {
          const s = orbitSlot(i, shown.length);
          const color = TONE[p.tone] ?? TONE.off;
          return (
            <button
              key={p.id}
              type="button"
              className={`planet ${level === p.id ? 'planet-open' : ''}`}
              style={{ left: `${s.x}%`, top: `${s.y}%`, borderColor: color, boxShadow: `0 0 14px ${color}55` }}
              title={`${p.name}: ${p.count} ${p.unit}${p.waiting ? `, ${p.waiting} waiting on you` : ''}`}
              aria-pressed={level === p.id}
              onClick={() => { setLevel(p.id); setMoon(null); }}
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
      </div>

      {focused && (
        <div className="planet-moons" role="group" aria-label={`${focused.name} moons`}>
          <div className="moon-host">
            <span className="moon-host-name">{focused.name}</span>
            <span className="moon-host-count">{focused.count} {focused.unit}</span>
          </div>
          <svg className="planet-web" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {moons.shown.map((m, i) => {
              const s = orbitSlot(i, moons.shown.length + (moons.more.length ? 1 : 0));
              return <line key={m} x1="50" y1="50" x2={s.x} y2={s.y} />;
            })}
            {moons.more.length > 0 && (() => { const s = orbitSlot(moons.shown.length, moons.shown.length + 1); return <line x1="50" y1="50" x2={s.x} y2={s.y} />; })()}
          </svg>
          {moons.shown.map((m, i) => {
            const s = orbitSlot(i, moons.shown.length + (moons.more.length ? 1 : 0));
            return (
              <button key={m} type="button" className="moon" style={{ left: `${s.x}%`, top: `${s.y}%` }} onClick={() => { setMoon(m); }} title={`${m} — open it inside the cosmos`}>
                <span className="moon-dot" aria-hidden="true" />
                <span className="moon-label">{m}</span>
              </button>
            );
          })}
          {moons.more.length > 0 && (
            <button
              type="button"
              className="moon moon-more"
              style={{ left: `${orbitSlot(moons.shown.length, moons.shown.length + 1).x}%`, top: `${orbitSlot(moons.shown.length, moons.shown.length + 1).y}%` }}
              onClick={() => setMoon(moons.more[0])}
              title={moons.more.join(', ')}
            >
              <span className="moon-dot" aria-hidden="true" />
              <span className="moon-label">+{moons.more.length} more</span>
            </button>
          )}
        </div>
      )}

      {customize && !level && (
        <div className="planet-customize" role="dialog" aria-label="Choose what the cosmos shows">
          <div className="cv-card-title">What the cosmos shows</div>
          <div className="cv-card-sub">Saved in this browser. Nothing is deleted; a hidden planet keeps its data and its orbit.</div>
          {planets.map((p) => (
            <label key={p.id} className="planet-customize-row">
              <input type="checkbox" checked={!hidden.includes(p.id)} onChange={(e) => setPlanetHidden(p.id, !e.target.checked)} />
              <span>{p.name}</span>
              <span className="cv-card-sub">{p.count} {p.unit}</span>
            </label>
          ))}
        </div>
      )}

      {moon && focused && <PlanetDrill planet={focused} focus={moon} onClose={() => setMoon(null)} extra={focused.id === 'governance' ? approveNode : focused.id === 'files' ? filesNode : undefined} />}
    </div>
  );
}
