import { useEffect, useState } from 'react';
import { setHudState, useHud } from './lib/store';
import { CosmosBoxes } from './components/CosmosBox';
import { ActivityPanel } from './components/ActivityPanel';
import { Background } from './components/Background';
import { ResultToasts } from './components/ResultToasts';
import { ConfirmBanner } from './components/ConfirmBanner';
import { CommandConsole } from './components/CommandConsole';
import { ConversationsPanel } from './components/ConversationsPanel';
import { HomeChat } from './components/HomeChat';
import { ProjectSwitcher } from './components/ProjectSwitcher';
import { ProjectsDashboard } from './components/ProjectsDashboard';
import { LocalApprovals } from './components/LocalApprovals';
import { HomeActivity } from './components/HomeActivity';
import { HomeTasks } from './components/HomeTasks';
import { CosmosChart } from './components/CosmosChart';
import { ProvidersCard } from './components/ProvidersCard';
import { Header } from './components/Header';
import { useCosmosOnly } from './lib/cosmosMode';
import { LockGate } from './components/LockGate';
import { MemoryPanel } from './components/MemoryPanel';
import { CoreMemoryPanel } from './components/CoreMemoryPanel';
import { KnowledgePanel } from './components/KnowledgePanel';
import { WikiPanel } from './components/WikiPanel';
import { useView } from './lib/view';
import { HealthPanel } from './components/HealthPanel';
import { LadderPanel } from './components/LadderPanel';
import { NetworkAuditPanel } from './components/NetworkAuditPanel';
import { CustomProvidersPanel } from './components/CustomProvidersPanel';
import { GuidePanel } from './components/GuidePanel';
import { NetworkPanel } from './components/NetworkPanel';
import { ProjectsPanel } from './components/ProjectsPanel';
import { McpPanel } from './components/McpPanel';
import { PullRequestPanel } from './components/PullRequestPanel';
import { RunsPanel } from './components/RunsPanel';
import { RegistryPanel } from './components/RegistryPanel';
import { AgentCeilingsPanel } from './components/AgentCeilingsPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { AccessCenter } from './components/AccessCenter';
import { UsagePanel } from './components/UsagePanel';
import { SecurityPanel } from './components/SecurityPanel';
import { SonarPanel } from './components/SonarPanel';
import { startFrameLoop } from './lib/frameLoop';
import { bootSequence } from './lib/jarvis';
import { adoptCatalog, loadProjects, removeRetiredAgents, seedRegistryDrafts, syncBaseLibrary, syncProjects } from './lib/projects';
import { rosterCatalog } from './lib/roster';
import { baseLibrary, defaultSkills } from './lib/default-skills';
import { syncThemeColors } from './lib/runtime';
import { AgentFilesPanel } from './components/AgentFilesPanel';
import { CompanionPanel } from './components/CompanionPanel';
import { FilesPanel } from './components/FilesPanel';
import { CaptureModeSelector } from './components/CaptureModeSelector';
import { Viewer } from './components/Viewer';
import { RoutinesPanel } from './components/RoutinesPanel';
import { TasksPanel } from './components/TasksPanel';
import { GoalsPanel } from './components/GoalsPanel';
import { CrmPanel } from './components/CrmPanel';
import { ReplyDraftPanel } from './components/ReplyDraftPanel';
import { TelegramPanel } from './components/TelegramPanel';
import { startTelemetry } from './lib/telemetry';
import { savedWake, setWake } from './lib/wake';
import { TabFrame, SubTabs } from './components/TabFrame';
import { DESTS, type Dest } from './lib/nav';
import { groupedSections } from './lib/navTools';
import { QuickNav } from './components/QuickNav';
import { QuickBar } from './components/QuickBar';
import { StatusStrip } from './components/StatusStrip';
import { StartChecklist } from './components/StartChecklist';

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
    // The saved manual colour owns the theme; only set a default if it has not.
    if (!document.body.getAttribute('data-theme')) document.body.setAttribute('data-theme', 'base');
    syncThemeColors();
    loadProjects();
    // Seed AFTER the remote pull settles: syncProjects overwrites the local registry with the
    //  server copy, so seeding before it can lose the drafts to the pull (they never reach the server).
    void syncProjects().finally(() => {
      seedRegistryDrafts(rosterCatalog());
      adoptCatalog(defaultSkills());
      removeRetiredAgents();
      syncBaseLibrary([...baseLibrary(), ...rosterCatalog()]);
    });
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
  const activeSection = secDef ?? destDef.sections[0] ?? null;
  const secId = activeSection?.id ?? '';
  const hasSections = destDef.sections.length > 0;

  const cosmosOnly = useCosmosOnly();
  const panels = (
    <>
        {loc.dest === 'home' && (
          <>
        <StartChecklist />
        {(
          FULL ? (
            <div className="cosmos-stage" onScroll={(e) => { const t = e.currentTarget; if (t.scrollLeft || t.scrollTop) { t.scrollLeft = 0; t.scrollTop = 0; } }}>
              <CosmosChart full />
              <div className="absolute z-20 left-1/2 -translate-x-1/2 top-2"><ProjectSwitcher /></div>
              <aside className={`cosmos-side left ${sides.l ? '' : 'closed'}`} aria-label="Left panels">
                <CosmosBoxes label="Left boxes" boxes={[{ id: 'waiting', title: 'WAITING FOR YOU', node: <LocalApprovals /> }, { id: 'projects', title: 'PROJECTS', node: <ProjectsDashboard compact /> }, { id: 'radar', title: 'RADAR', node: <SonarPanel /> }, { id: 'activity', title: 'ACTIVITY', node: <HomeActivity /> }, { id: 'tasks', title: 'TASKS', node: <HomeTasks /> }]} />
              </aside>
              <aside className={`cosmos-side right ${sides.r ? '' : 'closed'}`} aria-label="Right panels">
                <CosmosBoxes label="Right boxes" boxes={[{ id: 'chat', title: 'CHAT', node: <HomeChat /> }]} />
              </aside>
              <button type="button" className="hud-btn cosmos-toggle px-1.5 py-3 font-mono-tech text-[10px]" style={{ left: 4 }} onClick={() => setSides({ ...sides, l: !sides.l })} aria-label="Toggle left panels">{sides.l ? '‹' : '›'}</button>
              <button type="button" className="hud-btn cosmos-toggle px-1.5 py-3 font-mono-tech text-[10px]" style={{ right: 4 }} onClick={() => setSides({ ...sides, r: !sides.r })} aria-label="Toggle right panels">{sides.r ? '›' : '‹'}</button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-stretch">
              <section className="lg:col-span-3 flex flex-col gap-3 sm:gap-4">
                <CosmosBoxes label="Left boxes" boxes={[{ id: 'waiting', title: 'WAITING FOR YOU', node: <LocalApprovals /> }, { id: 'projects', title: 'PROJECTS', node: <ProjectsDashboard compact /> }, { id: 'radar', title: 'RADAR', node: <SonarPanel /> }, { id: 'activity', title: 'ACTIVITY', node: <HomeActivity /> }, { id: 'tasks', title: 'TASKS', node: <HomeTasks /> }]} />
              </section>
              <section className="lg:col-span-6 flex flex-col gap-3 sm:gap-4">
                <ProjectSwitcher className="self-end" />
                <CosmosChart big />
              </section>
              <section className="lg:col-span-3 flex flex-col gap-3 sm:gap-4">
                <CosmosBoxes label="Right boxes" boxes={[{ id: 'chat', title: 'CHAT', node: <HomeChat /> }, { id: 'providers', title: 'PROVIDERS', node: <ProvidersCard /> }]} />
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
                <section className="lg:col-span-5 flex flex-col gap-3"><LocalApprovals bare /><HomeTasks /><HomeActivity /></section>
              </div>
              <ConversationsPanel />
            </TabFrame>
          </>
        )}
        {secId === 'projects' && <TabFrame id="projects"><ProjectsPanel /></TabFrame>}
        {secId === 'goals' && <TabFrame id="goals"><GoalsPanel /></TabFrame>}
        {secId === 'crm' && <TabFrame id="crm"><CrmPanel /></TabFrame>}
        {secId === 'tasks' && (
          <TabFrame id="tasks">
            <SubTabs name="tasks" items={[
              { id: 'tasks', label: 'TASKS', hint: 'One-off things to do.', node: <TasksPanel /> },
              { id: 'routines', label: 'ROUTINES', hint: 'Recurring jobs. Every run is logged in ACTIVITY.', node: <RoutinesPanel /> },
            ]} />
          </TabFrame>
        )}
        {secId === 'runs' && <TabFrame id="runs"><RunsPanel /></TabFrame>}
        {secId === 'pr' && <TabFrame id="pr"><PullRequestPanel /></TabFrame>}
        {secId === 'activity' && <TabFrame id="activity"><ActivityPanel /></TabFrame>}
        {secId === 'files' && <TabFrame id="files"><FilesPanel /></TabFrame>}
        {secId === 'memory' && (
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
        {secId === 'wiki' && <TabFrame id="wiki"><WikiPanel /></TabFrame>}
        {secId === 'helpers' && (
          <TabFrame id="helpers">
            <SubTabs name="helpers" items={[
              { id: 'files', label: 'CREATE', hint: 'Choose Agent, Skill, Plugin, Runner or Task. Guided setup first; markdown is optional.', node: <AgentFilesPanel /> },
              { id: 'registry', label: 'REGISTRY', hint: 'Skills, agents and plugins. Drafts stay inactive until approved.', node: <RegistryPanel /> },
              { id: 'ceilings', label: 'AGENT CEILINGS', hint: 'The highest risk and the most spend each agent may reach, checked at every action.', node: <AgentCeilingsPanel /> },
            ]} />
          </TabFrame>
        )}
        {secId === 'tools' && <TabFrame id="tools"><McpPanel /></TabFrame>}
        {secId === 'providers' && (
          <TabFrame id="providers">
            <SubTabs name="providers" items={[
              { id: 'health', label: 'HEALTH', hint: 'Which provider answered last and which are failing.', node: <HealthPanel /> },
              { id: 'keys', label: 'KEYS & LIMITS', hint: 'Keys stay on the server and are never shown. Set limits and test.', node: <NetworkPanel /> },
              { id: 'custom', label: 'CUSTOM PROVIDERS', hint: 'Add your own OpenAI-compatible services, then enable, test or remove them.', node: <CustomProvidersPanel /> },
              { id: 'order', label: 'ORDER', hint: 'Move up or down, then SAVE. The next request follows it.', node: <LadderPanel /> },
              { id: 'netaudit', label: 'AUDIT', hint: 'Every network decision JARVIS made, in order.', node: <NetworkAuditPanel /> },
            ]} />
          </TabFrame>
        )}
        {secId === 'access' && <TabFrame id="access"><AccessCenter /></TabFrame>}
        {secId === 'usage' && <TabFrame id="usage"><UsagePanel /></TabFrame>}
        {secId === 'companion' && (
          <TabFrame id="companion">
            <SubTabs name="companion" items={[
              { id: 'devices', label: 'DEVICES', hint: 'Pair a device, whitelist its commands, revoke it.', node: <CompanionPanel /> },
              { id: 'telegram', label: 'TELEGRAM', hint: 'Notices out, and messages in that wait for your approval.', node: <TelegramPanel /> },
            ]} />
          </TabFrame>
        )}
        {secId === 'audit' && <TabFrame id="audit"><SecurityPanel /></TabFrame>}
        {secId === 'google' && (
          <TabFrame id="google">
            <SubTabs name="google" items={[
              { id: 'google', label: 'PRODUCTS & ACCESS', hint: 'Connect each Google product with its own switch and permission level.', node: <SettingsPanel initial="google" /> },
              { id: 'reply', label: 'REPLY SUGGESTION', hint: 'Draft a reply from your own words. Nothing is sent before you approve it.', node: <ReplyDraftPanel /> },
            ]} />
          </TabFrame>
        )}
        {secId === 'prefs' && <TabFrame id="prefs"><SettingsPanel /></TabFrame>}
        {secId === 'guide' && <TabFrame id="guide"><GuidePanel /></TabFrame>}
    </>
  );


  return (
    <>
      <Background />
      <Header />
      <BrainNotice />
      <nav className="relative z-10 hud-panel px-2 py-1.5 flex flex-wrap items-center gap-1.5" aria-label="Main destinations">
        <span className="relative group shrink-0">
          <button type="button" aria-label="Go to any tab or setting (Ctrl+K)" onClick={() => window.dispatchEvent(new Event('jarvis:quicknav'))}
            style={{ borderRadius: '50%' }} className="hud-btn w-8 h-8 flex items-center justify-center p-0">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.8-3.8" /></svg>
          </button>
          <span role="tooltip" className="pointer-events-none absolute left-0 top-full mt-1 z-40 whitespace-nowrap rounded border border-[rgba(var(--primary-rgb),0.4)] bg-[#05070d] px-2 py-1 font-mono-tech text-[10px] tracking-widest text-[var(--text-main)] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">GO TO... CTRL+K</span>
        </span>
        {!cosmosOnly && DESTS.map((d) => (
          <button key={d.id} type="button" onClick={() => go(d.id)} aria-current={loc.dest === d.id ? 'page' : undefined}
            className={`hud-btn px-3 py-1 font-orbitron text-[10px] font-bold tracking-widest whitespace-nowrap ${loc.dest === d.id ? 'active' : ''}`}>
            {d.label}
          </button>
        ))}
      </nav>
      {!cosmosOnly && <QuickBar cur={loc.section ? `${loc.dest}/${loc.section}` : loc.dest} />}
      <CommandConsole />
      {!cosmosOnly && <StatusStrip />}
      <main className="relative z-10 flex-1 flex flex-col gap-3 sm:gap-4">
        {hasSections ? (
          <div className="flex flex-col lg:flex-row gap-3 sm:gap-4 items-start w-full">
            <aside aria-label={`${destDef.label} sections`} className="w-full lg:w-[220px] xl:w-[240px] shrink-0 hud-panel corner-brackets p-2 flex flex-row flex-wrap lg:flex-col gap-1.5 lg:sticky lg:top-2">
              <span className="hidden lg:block px-2 py-1 font-orbitron text-[10px] tracking-widest text-[var(--primary)]">{destDef.label}</span>
              {groupedSections(destDef.id).map((g) => (
                <div key={g.title || 'all'} className="contents lg:flex lg:flex-col lg:gap-1.5">
                  {g.title && <span className="hidden lg:block px-2 pt-1 font-mono-tech text-[9px] tracking-widest text-[var(--text-dim)]">{g.title}</span>}
                  {g.ids.map((id) => destDef.sections.find((x) => x.id === id)!).map((x) => (
                    <button key={x.id} type="button" onClick={() => go(destDef.id, x.id)} aria-current={secId === x.id ? 'page' : undefined}
                      className={`hud-btn text-left px-2 py-1.5 lg:px-2.5 lg:py-2 font-orbitron text-[9px] sm:text-[10px] tracking-widest ${secId === x.id ? 'active' : ''}`}>
                      {x.label}
                    </button>
                  ))}
                </div>
              ))}
            </aside>
            <div className="flex-1 min-w-0 flex flex-col gap-3 sm:gap-4">
              <div className="flex flex-wrap items-center gap-2 font-mono-tech text-[11px] tracking-widest text-[var(--text-dim)]" aria-label="Breadcrumb">
                <span className="text-[var(--primary)]">{destDef.label}</span>
                <span aria-hidden="true">/</span>
                <span className="text-[var(--text-main)]">{activeSection?.label}</span>
                <span className="hidden sm:inline text-[10px]">. {activeSection?.desc}</span>
              </div>
              {panels}
            </div>
          </div>
        ) : panels}
      </main>
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 flex gap-1 px-2 py-1.5 bg-[#05070d] border-t border-[rgba(var(--primary-rgb),0.35)]" aria-label="Quick tabs">
        {([['home', 'HOME'], ['chat', 'CHAT'], ['work', 'WORK'], ['library', 'LIBRARY'], ['settings', 'MORE']] as Array<[Dest, string]>).map(([id, label]) => (
          <button key={id} type="button" onClick={() => go(id)} aria-current={loc.dest === id ? 'page' : undefined}
            className={`hud-btn flex-1 px-1 py-2 font-orbitron text-[10px] tracking-wide ${loc.dest === id ? 'active' : ''}`}>{label}</button>
        ))}
      </nav>
      <div className="lg:hidden h-14" aria-hidden="true" />
      <QuickNav />
      <Viewer />
      <ConfirmBanner />
      <ResultToasts />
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
