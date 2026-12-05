import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { RELATIONS, orbitSlot, type Planet } from '../lib/planets';
import { moonChildren, moonsOf } from '../lib/planetMoons';
import { useDestUsage } from '../lib/destUsage';
import { PlanetDrill } from './PlanetDrill';
import { setPlanetHidden, useHiddenPlanets } from '../lib/planetPrefs';
import { listRegistry } from '../lib/projects';
import { mostUsed, runItem, slug } from '../lib/launcher';
import { useApprovalFlash, noteApprovalCount } from '../lib/approvalFlash';
import { useInboxItems } from '../lib/inboxStore';
import { useLocalApprovals } from './LocalApprovals';
import { useActivity } from '../lib/activity';
import { moonForStep, planetForStep } from '../lib/trace';
import { motionMode, nextMotionMode, setMotionMode, useMotionMode } from '../lib/motion';
import { JarvisCore, useJarvisState } from './JarvisCore';
import { moonAngle, useOrbitClock } from '../lib/orbit';


/**
 * The cosmos: JARVIS at the centre, eight planets orbiting, and each planet's own orbit of moons
 * one zoom in. A moon is a real sub-entity of its planet - the same list the planet window titles
 * its sections with, so nothing on the orbit points at something that is not there.
 * Clicking a planet zooms onto it; the breadcrumb and ZOOM OUT bring the system back.
 * Past six moons the extras gather behind one MORE moon instead of a ring of unreadable dots.
 */
export function PlanetOrbit({ planets, nav, notified = [], approveNode, filesNode, space = true }: { planets: Planet[]; nav?: ReactNode; notified?: string[]; approveNode?: ReactNode; filesNode?: ReactNode; space?: boolean }) {
  const [level, setLevel] = useState<string | null>(null);
  const [moon, setMoon] = useState<string | null>(null);
  const [customize, setCustomize] = useState(false);
  const hidden = useHiddenPlanets();
  const shown = planets.filter((p) => !hidden.includes(p.id));
  const focused = level ? planets.find((p) => p.id === level) ?? null : null;
  const ready = listRegistry().filter((i) => (i.kind === 'skill' || i.kind === 'agent') && i.status === 'approved' && !i.needs);
  const quick = mostUsed(ready).slice(0, 4);
  const usage = useDestUsage();
  const moons = level ? moonsOf(level, usage) : { shown: [], more: [] };
  const inbox = useInboxItems();
  const local = useLocalApprovals();
  useEffect(() => { noteApprovalCount(inbox.length + local.count); }, [inbox.length, local.count]);
  const flash = useApprovalFlash();
  const spaceEl = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const node = spaceEl.current;
    if (!node) return;
    if (motionMode() === 'off') return;
    const move = (e: PointerEvent) => {
      const x = (e.clientX / window.innerWidth - 0.5) * 2;
      const y = (e.clientY / window.innerHeight - 0.5) * 2;
      node.style.setProperty('--px', x.toFixed(3));
      node.style.setProperty('--py', y.toFixed(3));
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => window.removeEventListener('pointermove', move);
  }, []);
  const activity = useActivity();
  const coreState = useJarvisState();
  const motion = useMotionMode();
  const phase = useOrbitClock();
  const lastStep = useRef(0);
  const [pulses, setPulses] = useState<{ id: number; index: number; total: number }[]>([]);
  const [moonPulses, setMoonPulses] = useState<{ id: number; x: number; y: number }[]>([]);
  const [touched, setTouched] = useState<string | null>(null);
  const [touchedMoon, setTouchedMoon] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  // One pulse per real step, from the star to the node that step belongs to. Nothing is invented:
  // the trace only carries steps the app actually ran.
  useEffect(() => {
    const step = activity.steps[activity.steps.length - 1];
    if (!step || step.id === lastStep.current) return;
    lastStep.current = step.id;
    // A real failure stays marked on GOVERNANCE until the next run starts, so a red trace is never missed.
    setFailed(step.label === 'Error');
    const target = planetForStep(step.label);
    if (!target) return;
    setTouched(target);
    // Zoomed onto that planet: the pulse has to land on the moon that is working, not on the parent body.
    if (level) {
      if (target !== level) return;
      const wanted = moonForStep(target, step.label);
      const total = moons.shown.length + (moons.more.length ? 1 : 0);
      const idx = wanted ? moons.shown.indexOf(wanted) : -1;
      if (idx < 0) return;
      setTouchedMoon(wanted);
      const pos = orbitSlot(idx, total);
      setMoonPulses((p) => [...p, { id: step.id, x: pos.x, y: pos.y }]);
      window.setTimeout(() => setMoonPulses((p) => p.filter((q) => q.id !== step.id)), 1100);
      return;
    }
    const idx = shown.findIndex((p) => p.id === target);
    if (idx < 0) return;
    setPulses((p) => [...p, { id: step.id, index: idx, total: shown.length }]);
    window.setTimeout(() => setPulses((p) => p.filter((q) => q.id !== step.id)), 1100);
  }, [activity.steps, shown, level, moons]);
  const working = activity.thinking ? touched : null;
  const waiting = inbox.length + local.count;
  // Something waits on him and nothing is running: the trace is parked at the approval node, so the
  // link from the star to GOVERNANCE is drawn and stays drawn until he decides.
  const parked = !activity.thinking && waiting > 0;
  const govIndex = shown.findIndex((p) => p.id === 'governance');
  const govSlot = govIndex >= 0 ? orbitSlot(govIndex, shown.length, phase) : null;

  return (
    <div className={`planet-layer ${level ? 'planet-zoomed' : ''}`} data-lod={level ? 'close' : 'far'} role="group" aria-label="The eight planets: providers, agents, tools, projects, files, devices, memory, governance">
      {space && (
        <div className="cosmos-space" ref={spaceEl} aria-hidden="true">
          <div className="space-nebula" />
          <div className="space-stars space-stars-far" />
          <div className="space-stars space-stars-near" />
        </div>
      )}
      {flash && <div className="cosmos-flash" aria-hidden="true" />}
      {nav && <div className="planet-nav">{nav}</div>}
      <div className="planet-tools">
        <button
          type="button"
          className="cv-btn"
          title="Motion: FULL, REDUCED or OFF. It starts from your system setting and this always overrides it, so the cosmos can never be stuck still because of a setting you cannot see."
          onClick={() => setMotionMode(nextMotionMode())}
        >MOTION {motion.toUpperCase()}</button>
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
        <svg className="planet-web planet-web-root" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {RELATIONS.filter(([a, b]) => shown.some((p) => p.id === a) && shown.some((p) => p.id === b)).map(([a, b]) => {
            const ia = shown.findIndex((p) => p.id === a);
            const ib = shown.findIndex((p) => p.id === b);
            const sa = orbitSlot(ia, shown.length, phase);
            const sb = orbitSlot(ib, shown.length, phase);
            const cx = (sa.x + sb.x) / 2 + (50 - (sa.x + sb.x) / 2) * 0.28;
            const cy = (sa.y + sb.y) / 2 + (50 - (sa.y + sb.y) / 2) * 0.28;
            return <path key={`${a}-${b}`} className="web-link" d={`M ${sa.x} ${sa.y} Q ${cx} ${cy} ${sb.x} ${sb.y}`} />;
          })}
          {shown.map((p, i) => { const s = orbitSlot(i, shown.length, phase); return <line key={p.id} className="web-spoke" x1="50" y1="50" x2={s.x} y2={s.y} />; })}
          {parked && govSlot && <line className="web-parked" x1="50" y1="50" x2={govSlot.x} y2={govSlot.y} />}
        </svg>
        <div className="planet-sun" aria-hidden="true">
          <div className="sun-stack">
            <JarvisCore size={214} state={coreState} />
            <span className="sun-label">JARVIS</span>
          </div>
        </div>
        {shown.map((p, i) => {
          const s = orbitSlot(i, shown.length, phase);
          return (
            <button
              key={p.id}
              type="button"
              className={`planet tone-${p.tone} ${p.known === false ? 'planet-reading' : ''} ${p.waiting > 0 ? 'has-wait' : ''} ${working === p.id ? 'planet-working' : ''} ${failed && p.id === 'governance' ? 'planet-failed' : ''} ${level === p.id ? 'planet-open' : ''}`}
              style={{ left: `${s.x}%`, top: `${s.y}%` }}
              title={`${p.name}: ${p.known === false ? 'reading its numbers' : `${p.count} ${p.unit}`}${p.waiting ? `, ${p.waiting} waiting on you` : ''}${notified.includes(p.id) ? ', new activity' : ''}`}
              aria-pressed={level === p.id}
              onClick={() => { setLevel(p.id); setMoon(null); }}
            >
              <span className="planet-body-wrap">
                {notified.includes(p.id) && <span className="planet-news" aria-hidden="true" />}
                <span className="planet-body" aria-hidden="true" />
                <span className="planet-sat" aria-hidden="true">
                  {Array.from({ length: Math.min(3, moonsOf(p.id, usage).shown.length) }, (_, k) => (
                    <span key={k} className="planet-sat-dot" style={{ transform: `rotate(${moonAngle(phase, k, i * 0.17)}deg) translateX(${20 + k * 7}px)` }} />
                  ))}
                </span>
              </span>
              <span className="planet-name">{p.name}</span>
              {/* Until the source answers, the body says it is reading rather than showing a 0 that looks like a fact. */}
              <span className="planet-count">{p.known === false ? '·' : p.count}</span>
              <span className="planet-sub">{p.known === false ? 'reading' : p.unit}</span>
              {p.waiting > 0 && !p.unit.includes('waiting') && <span className="planet-wait-note">{p.waiting} waiting</span>}
            </button>
          );
        })}
        {pulses.map((q) => {
          const s = orbitSlot(q.index, q.total, phase);
          return <span key={q.id} className="planet-pulse" style={{ ['--px' as string]: `${s.x}%`, ['--py' as string]: `${s.y}%` } as CSSProperties} aria-hidden="true" />;
        })}
      </div>

      {focused && (
        <div className="planet-moons" role="group" aria-label={`${focused.name} moons`}>
          <div className="moon-orbit">
            <svg className="planet-web" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <circle cx="50" cy="50" r="38" />
              {moons.shown.map((m, i) => {
                const s = orbitSlot(i, moons.shown.length + (moons.more.length ? 1 : 0));
                return <line key={m} x1="50" y1="50" x2={s.x} y2={s.y} />;
              })}
            {moons.more.length > 0 && (() => { const s = orbitSlot(moons.shown.length, moons.shown.length + 1); return <line x1="50" y1="50" x2={s.x} y2={s.y} />; })()}
            </svg>
            <div className="moon-host">
              <span className="moon-host-orb" aria-hidden="true" />
              <span className="moon-host-name">{focused.name}</span>
            </div>
            {moons.shown.map((m, i) => {
              const s = orbitSlot(i, moons.shown.length + (moons.more.length ? 1 : 0));
              const kids = focused ? moonChildren(focused.id, m) : [];
              return (
                <button key={m} type="button" className={`moon ${touchedMoon === m && activity.thinking ? 'moon-working' : ''}`} style={{ left: `${s.x}%`, top: `${s.y}%` }} onClick={() => setMoon(m)} title={`${m} — open it inside the cosmos${kids.length ? `. It holds: ${kids.join(', ')}` : ''}`}>
                  <span className="moon-body-wrap">
                    {/* Third level: the moon's own sections orbit it, visible without opening anything. */}
                    <span className="moon-sat" aria-hidden="true">
                      {kids.slice(0, 3).map((c, k) => (
                        <span key={c} className="moon-sat-dot" style={{ transform: `rotate(${moonAngle(phase, k, 0.4)}deg) translateX(${12 + k * 5}px)` }} />
                      ))}
                    </span>
                    <span className="moon-orb" aria-hidden="true" />
                  </span>
                  <span className="moon-label">{m}</span>
                </button>
              );
            })}
            {moonPulses.map((q) => (
              <span key={q.id} className="planet-pulse" style={{ ['--px' as string]: `${q.x}%`, ['--py' as string]: `${q.y}%` } as CSSProperties} aria-hidden="true" />
            ))}
            {moons.more.length > 0 && (() => {
              const s = orbitSlot(moons.shown.length, moons.shown.length + 1);
              return (
                <button type="button" className="moon moon-more" style={{ left: `${s.x}%`, top: `${s.y}%` }} onClick={() => setMoon(moons.more[0])} title={moons.more.join(', ')}>
                  <span className="moon-orb" aria-hidden="true" />
                  <span className="moon-label">+{moons.more.length} more</span>
                </button>
              );
            })()}
          </div>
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
