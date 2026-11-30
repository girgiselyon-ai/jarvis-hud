import { useEffect, useState } from 'react';
import { setHudState, useHud } from './lib/store';
import { ActivityPanel } from './components/ActivityPanel';
import { Background } from './components/Background';
import { ConfirmBanner } from './components/ConfirmBanner';
import { CommandConsole } from './components/CommandConsole';
import { ConversationsPanel } from './components/ConversationsPanel';
import { HomeChat } from './components/HomeChat';
import { HomeActivity } from './components/HomeActivity';
import { HomeTasks } from './components/HomeTasks';
import { CosmosChart } from './components/CosmosChart';
import { ProvidersCard } from './components/ProvidersCard';
import { Header } from './components/Header';
import { LockGate } from './components/LockGate';
import { MemoryPanel } from './components/MemoryPanel';
import { CoreMemoryPanel } from './components/CoreMemoryPanel';
import { KnowledgePanel } from './components/KnowledgePanel';
import { WikiPanel } from './components/WikiPanel';
import { useView } from './lib/view';
import { HealthPanel } from './components/HealthPanel';
import { LadderPanel } from './components/LadderPanel';
import { GuidePanel } from './components/GuidePanel';
import { NetworkPanel } from './components/NetworkPanel';
import { ProjectsPanel } from './components/ProjectsPanel';
import { McpPanel } from './components/McpPanel';
import { PullRequestPanel } from './components/PullRequestPanel';
import { RunsPanel } from './components/RunsPanel';
import { RegistryPanel } from './components/RegistryPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { AccessCenter } from './components/AccessCenter';
import { UsagePanel } from './components/UsagePanel';
import { SonarPanel } from './components/SonarPanel';
import { startFrameLoop } from './lib/frameLoop';
import { bootSequence } from './lib/jarvis';
import { loadProjects, syncProjects } from './lib/projects';
import { syncThemeColors } from './lib/runtime';
import { AgentFilesPanel } from './components/AgentFilesPanel';
import { CompanionPanel } from './components/CompanionPanel';
import { FilesPanel } from './components/FilesPanel';
import { CaptureModeSelector } from './components/CaptureModeSelector';
import { Viewer } from './components/Viewer';
import { RoutinesPanel } from './components/RoutinesPanel';
import { TasksPanel } from './components/TasksPanel';
import { startTelemetry } from './lib/telemetry';
import { savedWake, setWake } from './lib/wake';
import { TabFrame, SubTabs } from './components/TabFrame';

type Dest = 'home' | 'chat' | 'work' | 'library' | 'settings';
interface Section { id: string; label: string; desc: string }
const DESTS: { id: Dest; label: string; sections: Section[] }[] = [
  { id: 'home', label: 'HOME', sections: [] },
  { id: 'work', label: 'WORK', sections: [
    { id: 'projects', label: 'PROJECTS', desc: 'Your projects and goals.' },
    { id: 'tasks', label: 'TASKS & ROUTINES', desc: 'One-off tasks and recurring jobs.' },
    { id: 'runs', label: 'RUNS', desc: 'Start an agent run and read its steps and result.' },
    { id: 'pr', label: 'PULL REQUESTS', desc: 'Proposals to change a repo. You approve the exact hash.' },
    { id: 'activity', label: 'ACTIVITY', desc: 'What JARVIS did, step by step.' },
  ] },
  { id: 'chat', label: 'CHAT', sections: [] },
  { id: 'library', label: 'LIBRARY', sections: [
    { id: 'files', label: 'FILES', desc: 'Files, folders and creating new files.' },
    { id: 'memory', label: 'MEMORY & KNOWLEDGE', desc: 'Approved facts and material you chose to keep.' },
    { id: 'wiki', label: 'WIKI', desc: 'Notes organised as pages.' },
    { id: 'helpers', label: 'HELPERS', desc: 'Agents, skills and plugins. Drafts stay inactive until approved.' },
    { id: 'tools', label: 'TOOLS (MCP)', desc: 'Servers JARVIS may call. Write tools need your approval.' },
  ] },
  { id: 'settings', label: 'SETTINGS', sections: [
    { id: 'providers', label: 'PROVIDERS', desc: 'Health, keys, limits and order.' },
    { id: 'access', label: 'ACCESS CENTER', desc: 'Accounts per provider, plans, permissions and spend caps.' },
    { id: 'usage', label: 'USAGE', desc: 'What JARVIS used, per provider and account, and what is left.' },
    { id: 'companion', label: 'DEVICES & ACCESS', desc: 'Connected devices and Google access.' },
    { id: 'prefs', label: 'PREFERENCES', desc: 'Security, voice, privacy and account.' },
    { id: 'guide', label: 'HELP', desc: 'How to use JARVIS.' },
  ] },
];
const LEGACY: Record<string, string> = { agents: 'runs' };
interface Loc { dest: Dest; section: string }
const readLoc = (): Loc => {
  const h = window.location.hash.replace('#', '');
  const [d0, s0] = h.split('/');
  const direct = d0 === 'settings' && !s0 ? undefined : DESTS.find((d) => d.id === d0);
  if (direct) return { dest: direct.id, section: direct.sections.some((x) => x.id === s0) ? s0 : '' };
  const id = d0 === 'settings' ? 'prefs' : (LEGACY[d0] ?? d0);
  for (const d of DESTS) if (d.sections.some((x) => x.id === id)) return { dest: d.id, section: id };
  return { dest: 'home', section: '' };
};

// Two views, switched by buttons next to Story Mode (src/lib/view.ts): full screen (default), centered. EXPAND is the browser-fullscreen button.

function BrainNotice() {
  const notice = useHud().brainNotice;
  if (!notice) return null;
  return (
    <div className="relative z-10 hud-panel px-3 py-1.5 flex items-center gap-3" role="status">
      <span className="font-mono-tech text-[11px] tracking-widest text-[var(--alert)] flex-1">{notice}</span>
      <button
        type="button"
        className="hud-btn px-2.5 py-0.5 font-mono-tech text-[10px] tracking-widest"
        onClick={() => setHudState({ brainNotice: '' })}
      >
        DISMISS
      </button>
    </div>
  );
}

function Shell() {
  const view = useView();
  const FULL = view === 'full';
  const [loc, setLoc] = useState<Loc>(readLoc);
  const [sides, setSides] = useState(() => { const wide = window.innerWidth >= 900; return { l: wide, r: wide }; });
  useEffect(() => {
    // The brain selector owns the theme; only set a default if it has not.
    if (!document.body.getAttribute('data-theme')) document.body.setAttribute('data-theme', 'astral');
    syncThemeColors();
    loadProjects();
    void syncProjects();
    startFrameLoop();
    const stopTelemetry = startTelemetry();
    bootSequence();
    if (savedWake()) setWake(true, false);
    const onHash = () => setLoc(readLoc());
    window.addEventListener('hashchange', onHash);
    return () => {
      stopTelemetry();
      window.removeEventListener('hashchange', onHash);
    };
  }, []);
  const go = (dest: Dest, section = '') => {
    window.location.hash = section ? `${dest}/${section}` : dest;
    setLoc({ dest, section });
  };
  const destDef = DESTS.find((d) => d.id === loc.dest) ?? DESTS[0];
  const secDef = destDef.sections.find((x) => x.id === loc.section);

  return (
    <>
      <Background />
      <Header />
      <CommandConsole />
      <BrainNotice />
      <nav className="relative z-10 hud-panel px-2 py-1.5 flex gap-1 overflow-x-auto" aria-label="Main destinations">
        {DESTS.map((d) => (
          <button key={d.id} type="button" onClick={() => go(d.id)} aria-current={loc.dest === d.id ? 'page' : undefined}
            className={`hud-btn flex-1 min-w-0 px-1 sm:px-3.5 py-2 font-orbitron text-[10px] sm:text-[11px] tracking-normal sm:tracking-widest whitespace-nowrap ${loc.dest === d.id ? 'active' : ''}`}>
            {d.label}
          </button>
        ))}
      </nav>
      <main className="relative z-10 flex-1 flex flex-col gap-3 sm:gap-4">
        {loc.dest !== 'chat' && loc.dest !== 'home' && (
          <div className="flex flex-wrap items-center gap-2 font-mono-tech text-[11px] tracking-widest text-[var(--text-dim)]" aria-label="Breadcrumb">
            {secDef && <button type="button" className="hud-btn px-2.5 py-1 text-[10px]" onClick={() => go(loc.dest)}>&lsaquo; BACK</button>}
            <span className="text-[var(--primary)]">{destDef.label}</span>
            {secDef && <><span aria-hidden="true">/</span><span className="text-[var(--text-main)]">{secDef.label}</span></>}
          </div>
        )}
        {loc.dest !== 'chat' && loc.dest !== 'home' && !secDef && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {destDef.sections.map((x) => (
              <button key={x.id} type="button" onClick={() => go(destDef.id, x.id)} className="hud-panel text-left px-4 py-3.5 flex flex-col gap-1 hover:border-[var(--primary)]">
                <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">{x.label}</span>
                <span className="font-mono-tech text-[11px] text-[var(--text-dim)]">{x.desc}</span>
              </button>
            ))}
          </div>
        )}
        {loc.dest === 'home' && (
          <>
        {(
          FULL ? (
            <div className="cosmos-stage">
              <CosmosChart full />
              <aside className={`cosmos-side left ${sides.l ? '' : 'closed'}`} aria-label="Left panels">
                <SonarPanel />
                <HomeActivity />
                <HomeTasks />
              </aside>
              <aside className={`cosmos-side right ${sides.r ? '' : 'closed'}`} aria-label="Right panels">
                <HomeChat />
                <ProvidersCard />
              </aside>
              <button type="button" className="hud-btn cosmos-toggle px-1.5 py-3 font-mono-tech text-[10px]" style={{ left: 4 }} onClick={() => setSides({ ...sides, l: !sides.l })} aria-label="Toggle left panels">{sides.l ? '‹' : '›'}</button>
              <button type="button" className="hud-btn cosmos-toggle px-1.5 py-3 font-mono-tech text-[10px]" style={{ right: 4 }} onClick={() => setSides({ ...sides, r: !sides.r })} aria-label="Toggle right panels">{sides.r ? '›' : '‹'}</button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-stretch">
              <section className="lg:col-span-3 flex flex-col gap-3 sm:gap-4">
                <SonarPanel />
                <HomeActivity />
                <HomeTasks />
              </section>
              <section className="lg:col-span-6 flex flex-col gap-3 sm:gap-4">
                <CosmosChart big />
              </section>
              <section className="lg:col-span-3 flex flex-col gap-3 sm:gap-4">
                <HomeChat />
                <ProvidersCard />
              </section>
            </div>
          )
        )}
          </>
        )}
        {loc.dest === 'chat' && (
          <>
            <TabFrame id="chat">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-start">
                <section className="lg:col-span-7 flex flex-col gap-3"><HomeChat /></section>
                <section className="lg:col-span-5 flex flex-col gap-3"><HomeTasks /><HomeActivity /></section>
              </div>
              <ConversationsPanel />
            </TabFrame>
          </>
        )}
        {loc.section === 'projects' && <TabFrame id="projects"><ProjectsPanel /></TabFrame>}
        {loc.section === 'tasks' && (
          <TabFrame id="tasks">
            <SubTabs name="tasks" items={[
              { id: 'tasks', label: 'TASKS', hint: 'One-off things to do.', node: <TasksPanel /> },
              { id: 'routines', label: 'ROUTINES', hint: 'Recurring jobs. Every run is logged in ACTIVITY.', node: <RoutinesPanel /> },
            ]} />
          </TabFrame>
        )}
        {loc.section === 'runs' && <TabFrame id="agents"><RunsPanel /></TabFrame>}
        {loc.section === 'pr' && <PullRequestPanel />}
        {loc.section === 'activity' && <TabFrame id="activity"><ActivityPanel /></TabFrame>}
        {loc.section === 'files' && <TabFrame id="files"><FilesPanel /></TabFrame>}
        {loc.section === 'memory' && (
          <>
          <CaptureModeSelector />
          <TabFrame id="memory">
            <SubTabs name="memory" items={[
              { id: 'core', label: 'CORE', hint: 'Facts you approved. Each shows where it came from.', node: <CoreMemoryPanel /> },
              { id: 'knowledge', label: 'KNOWLEDGE', hint: 'Files and text you chose to keep. Upload, then search.', node: <KnowledgePanel /> },
              { id: 'list', label: 'LIST', hint: 'The full memory list with sources.', node: <MemoryPanel /> },
            ]} />
          </TabFrame>
          </>
        )}
        {loc.section === 'wiki' && <TabFrame id="wiki"><WikiPanel /></TabFrame>}
        {loc.section === 'helpers' && (
          <SubTabs name="helpers" items={[
            { id: 'files', label: 'CREATE', hint: 'Choose Agent, Skill, Plugin, Runner or Task. Guided setup first; markdown is optional.', node: <AgentFilesPanel /> },
            { id: 'registry', label: 'REGISTRY', hint: 'Skills, agents and plugins. Drafts stay inactive until approved.', node: <RegistryPanel /> },
          ]} />
        )}
        {loc.section === 'tools' && <McpPanel />}
        {loc.section === 'providers' && (
          <TabFrame id="providers">
            <SubTabs name="providers" items={[
              { id: 'health', label: 'HEALTH', hint: 'Which provider answered last and which are failing.', node: <HealthPanel /> },
              { id: 'keys', label: 'KEYS & LIMITS', hint: 'Keys stay on the server and are never shown. Set limits and test.', node: <NetworkPanel /> },
              { id: 'order', label: 'ORDER', hint: 'Move up or down, then SAVE. The next request follows it.', node: <LadderPanel /> },
            ]} />
          </TabFrame>
        )}
        {loc.section === 'access' && <TabFrame id="access"><AccessCenter /></TabFrame>}
        {loc.section === 'usage' && <TabFrame id="usage"><UsagePanel /></TabFrame>}
        {loc.section === 'companion' && <TabFrame id="companion"><CompanionPanel /></TabFrame>}
        {loc.section === 'prefs' && <TabFrame id="settings"><SettingsPanel /></TabFrame>}
        {loc.section === 'guide' && <TabFrame id="guide"><GuidePanel /></TabFrame>}
      </main>
      <Viewer />
      <ConfirmBanner />
    </>
  );
}

export default function App() {
  return (
    <LockGate>
      <Shell />
    </LockGate>
  );
}
