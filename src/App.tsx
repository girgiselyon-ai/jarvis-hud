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
import { TabFrame, SubTabs } from './components/TabFrame';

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
  { id: 'guide', label: 'GUIDE' },
] as const;
type TabId = (typeof TABS)[number]['id'];

// Five groups keep the top row short; the second row shows only the tabs of the current group.
const GROUPS: { id: string; label: string; tabs: TabId[] }[] = [
  { id: 'home', label: 'HOME', tabs: ['home'] },
  { id: 'work', label: 'WORK', tabs: ['chat', 'projects', 'tasks'] },
  { id: 'mem', label: 'MEMORY', tabs: ['memory', 'wiki', 'files'] },
  { id: 'ai', label: 'AI', tabs: ['agents', 'providers', 'companion'] },
  { id: 'sys', label: 'SYSTEM', tabs: ['activity', 'settings', 'guide'] },
];
const groupOf = (t: TabId) => GROUPS.find((g) => g.tabs.includes(t)) ?? GROUPS[0];

const readTab = (): TabId => {
  const h = window.location.hash.replace('#', '');
  return (TABS.find((t) => t.id === h)?.id ?? 'home') as TabId;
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
      <CommandConsole />
      <BrainNotice />
      <nav className="relative z-10 hud-panel px-2 py-1.5 flex flex-col gap-1" aria-label="Sections">
        <div className="flex gap-1 overflow-x-auto">
          {GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => go(g.tabs.includes(tab) ? tab : g.tabs[0])}
              aria-current={groupOf(tab).id === g.id}
              className={`hud-btn px-3.5 py-1.5 font-orbitron text-[10px] tracking-widest whitespace-nowrap ${groupOf(tab).id === g.id ? 'active' : ''}`}
            >
              {g.label}
            </button>
          ))}
        </div>
        {groupOf(tab).tabs.length > 1 && (
          <div className="flex gap-1 overflow-x-auto border-t border-[rgba(var(--primary-rgb),0.2)] pt-1" aria-label="Tabs in this group">
            {groupOf(tab).tabs.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => go(id)}
                aria-current={tab === id}
                className={`hud-btn px-3 py-1 font-orbitron text-[10px] tracking-widest whitespace-nowrap ${tab === id ? 'active' : ''}`}
              >
                {TABS.find((t) => t.id === id)?.label}
              </button>
            ))}
          </div>
        )}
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
        {tab === 'chat' && <TabFrame id="chat"><ConversationsPanel /></TabFrame>}
        {tab === 'projects' && <TabFrame id="projects"><ProjectsPanel /></TabFrame>}
        {tab === 'memory' && (
          <TabFrame id="memory">
            <SubTabs name="memory" items={[
              { id: 'core', label: 'CORE', hint: 'Facts you approved. Each shows where it came from.', node: <CoreMemoryPanel /> },
              { id: 'knowledge', label: 'KNOWLEDGE', hint: 'Files and text you chose to keep. Upload, then search.', node: <KnowledgePanel /> },
              { id: 'list', label: 'LIST', hint: 'The full memory list with sources.', node: <MemoryPanel /> },
            ]} />
          </TabFrame>
        )}
        {tab === 'wiki' && <TabFrame id="wiki"><WikiPanel /></TabFrame>}
        {tab === 'tasks' && (
          <TabFrame id="tasks">
            <SubTabs name="tasks" items={[
              { id: 'tasks', label: 'TASKS', hint: 'One-off things to do.', node: <TasksPanel /> },
              { id: 'routines', label: 'ROUTINES', hint: 'Recurring jobs. Every run is logged in ACTIVITY.', node: <RoutinesPanel /> },
            ]} />
          </TabFrame>
        )}
        {tab === 'agents' && (
          <TabFrame id="agents">
            <SubTabs name="agents" items={[
              { id: 'runs', label: 'RUNS', hint: 'Start an agent run and read its steps and result.', node: <RunsPanel /> },
              { id: 'tools', label: 'TOOLS', hint: 'MCP servers JARVIS may call. Write tools need your approval.', node: <McpPanel /> },
              { id: 'pr', label: 'PULL REQUESTS', hint: 'Proposals to change a repo. You approve the exact hash.', node: <PullRequestPanel /> },
              { id: 'files', label: 'AGENT FILES', hint: 'Choose Agent, Skill, Plugin, Runner or Task. Guided setup first; markdown is optional.', node: <AgentFilesPanel /> },
              { id: 'registry', label: 'REGISTRY', hint: 'Skills, agents and plugins. Drafts stay inactive until approved.', node: <RegistryPanel /> },
            ]} />
          </TabFrame>
        )}
        {tab === 'providers' && (
          <TabFrame id="providers">
            <SubTabs name="providers" items={[
              { id: 'health', label: 'HEALTH', hint: 'Which provider answered last and which are failing.', node: <HealthPanel /> },
              { id: 'keys', label: 'KEYS & LIMITS', hint: 'Keys stay on the server and are never shown. Set limits and test.', node: <NetworkPanel /> },
              { id: 'order', label: 'ORDER', hint: 'Move up or down, then SAVE. The next request follows it.', node: <LadderPanel /> },
            ]} />
          </TabFrame>
        )}
        {tab === 'companion' && <TabFrame id="companion"><CompanionPanel /></TabFrame>}
        {tab === 'files' && <TabFrame id="files"><FilesPanel /></TabFrame>}
        {tab === 'activity' && <TabFrame id="activity"><ActivityPanel /></TabFrame>}
        {tab === 'guide' && <TabFrame id="guide"><GuidePanel /></TabFrame>}
        {tab === 'settings' && (
          <TabFrame id="settings">
            <SettingsPanel />
          </TabFrame>
        )}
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
