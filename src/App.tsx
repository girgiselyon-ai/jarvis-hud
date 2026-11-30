import { useEffect, useState } from 'react';
import { ActivityPanel } from './components/ActivityPanel';
import { Background } from './components/Background';
import { ConfirmBanner } from './components/ConfirmBanner';
import { CommandConsole } from './components/CommandConsole';
import { ConversationsPanel } from './components/ConversationsPanel';
import { CoreStage } from './components/CoreStage';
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
import { HealthPanel } from './components/HealthPanel';
import { LadderPanel } from './components/LadderPanel';
import { NetworkPanel } from './components/NetworkPanel';
import { ProjectsPanel } from './components/ProjectsPanel';
import { McpPanel } from './components/McpPanel';
import { PullRequestPanel } from './components/PullRequestPanel';
import { RunsPanel } from './components/RunsPanel';
import { RegistryPanel } from './components/RegistryPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { SonarPanel } from './components/SonarPanel';
import { startFrameLoop } from './lib/frameLoop';
import { bootSequence } from './lib/jarvis';
import { loadProjects, syncProjects } from './lib/projects';
import { syncThemeColors } from './lib/runtime';
import { AgentFilesPanel } from './components/AgentFilesPanel';
import { CompanionPanel } from './components/CompanionPanel';
import { FilesPanel } from './components/FilesPanel';
import { Viewer } from './components/Viewer';
import { RoutinesPanel } from './components/RoutinesPanel';
import { TasksPanel } from './components/TasksPanel';
import { startTelemetry } from './lib/telemetry';
import { savedWake, setWake } from './lib/wake';

const TABS = [
  { id: 'home', label: 'HOME' },
  { id: 'chat', label: 'CONVERSATIONS' },
  { id: 'projects', label: 'PROJECTS' },
  { id: 'memory', label: 'MEMORY' },
  { id: 'wiki', label: 'WIKI' },
  { id: 'tasks', label: 'TASKS' },
  { id: 'agents', label: 'AGENTS & SKILLS' },
  { id: 'providers', label: 'PROVIDERS' },
  { id: 'companion', label: 'COMPANION' },
  { id: 'files', label: 'FILES' },
  { id: 'activity', label: 'ACTIVITY' },
  { id: 'settings', label: 'SETTINGS' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const readTab = (): TabId => {
  const h = window.location.hash.replace('#', '');
  return (TABS.find((t) => t.id === h)?.id ?? 'home') as TabId;
};

// Cosmos in the centre is the default; ?layout=classic restores the old arc-reactor panel layout.
const LAYOUT = new URLSearchParams(window.location.search).get('layout');
// Default: full-page cosmos with glass panels. ?layout=center is the framed cosmos, ?layout=classic the old arc-reactor layout.
const FULL = LAYOUT !== 'classic' && LAYOUT !== 'center';
const CENTER = LAYOUT !== 'classic';

function Shell() {
  const [tab, setTab] = useState<TabId>(readTab);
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
    const onHash = () => setTab(readTab());
    window.addEventListener('hashchange', onHash);
    return () => {
      stopTelemetry();
      window.removeEventListener('hashchange', onHash);
    };
  }, []);
  const go = (id: TabId) => {
    window.location.hash = id;
    setTab(id);
  };

  return (
    <>
      <Background />
      <Header />
      <nav className="relative z-10 hud-panel px-2 py-1.5 flex gap-1 overflow-x-auto" aria-label="Sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => go(t.id)}
            aria-current={tab === t.id}
            className={`hud-btn px-3 py-1.5 font-orbitron text-[10px] tracking-widest whitespace-nowrap ${tab === t.id ? 'active' : ''}`}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <main className="relative z-10 flex-1 flex flex-col gap-3 sm:gap-4">
        {tab === 'home' && (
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
              <a href="?layout=center" className="hud-btn absolute top-3 right-4 z-10 px-2 py-1 font-mono-tech text-[10px] tracking-widest">FRAMED VIEW</a>
            </div>
          ) : CENTER ? (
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
          ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-stretch">
            <section className="lg:col-span-3 flex flex-col gap-3 sm:gap-4">
              <SonarPanel />
              <CosmosChart />
              <HomeActivity />
              <HomeTasks />
            </section>
            <section className="lg:col-span-6 flex flex-col gap-3 sm:gap-4">
              <CoreStage />
            </section>
            <section className="lg:col-span-3 flex flex-col gap-3 sm:gap-4">
              <HomeChat />
              <ProvidersCard />
            </section>
          </div>
          )
        )}
        {tab === 'chat' && <ConversationsPanel />}
        {tab === 'projects' && <ProjectsPanel />}
        {tab === 'memory' && (
          <div className="flex flex-col gap-4">
            <CoreMemoryPanel />
            <KnowledgePanel />
            <MemoryPanel />
          </div>
        )}
        {tab === 'wiki' && <WikiPanel />}
        {tab === 'tasks' && (
          <div className="flex flex-col gap-4">
            <TasksPanel />
            <RoutinesPanel />
          </div>
        )}
        {tab === 'agents' && (
          <div className="flex flex-col gap-4">
            <RunsPanel />
            <McpPanel />
            <PullRequestPanel />
            <AgentFilesPanel />
            <RegistryPanel />
          </div>
        )}
        {tab === 'providers' && (
          <>
            <HealthPanel />
            <NetworkPanel />
            <LadderPanel />
          </>
        )}
        {tab === 'companion' && <CompanionPanel />}
        {tab === 'files' && <FilesPanel />}
        {tab === 'activity' && <ActivityPanel />}
        {tab === 'settings' && <SettingsPanel />}
      </main>
      <Viewer />
      <ConfirmBanner />
      {tab !== 'home' && <CommandConsole />}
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
