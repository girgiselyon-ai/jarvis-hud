import { TabFrame, SubTabs } from './TabFrame';
import { HomeChat } from './HomeChat';
import { LocalApprovals } from './LocalApprovals';
import { HomeTasks } from './HomeTasks';
import { HomeActivity } from './HomeActivity';
import { ConversationsPanel } from './ConversationsPanel';
import { ProjectsPanel } from './ProjectsPanel';
import { GoalsPanel } from './GoalsPanel';
import { CrmPanel } from './CrmPanel';
import { TasksPanel } from './TasksPanel';
import { RoutinesPanel } from './RoutinesPanel';
import { RunsPanel } from './RunsPanel';
import { PullRequestPanel } from './PullRequestPanel';
import { ActivityPanel } from './ActivityPanel';
import { FilesPanel } from './FilesPanel';
import { CaptureModeSelector } from './CaptureModeSelector';
import { CoreMemoryPanel } from './CoreMemoryPanel';
import { KnowledgePanel } from './KnowledgePanel';
import { MemoryPanel } from './MemoryPanel';
import { WikiPanel } from './WikiPanel';
import { AgentFilesPanel } from './AgentFilesPanel';
import { RegistryPanel } from './RegistryPanel';
import { AgentCeilingsPanel } from './AgentCeilingsPanel';
import { McpPanel } from './McpPanel';
import { HealthPanel } from './HealthPanel';
import { NetworkPanel } from './NetworkPanel';
import { CustomProvidersPanel } from './CustomProvidersPanel';
import { LadderPanel } from './LadderPanel';
import { NetworkAuditPanel } from './NetworkAuditPanel';
import { AccessCenter } from './AccessCenter';
import { UsagePanel } from './UsagePanel';
import { CompanionPanel } from './CompanionPanel';
import { TelegramPanel } from './TelegramPanel';
import { SecurityPanel } from './SecurityPanel';
import { SettingsPanel } from './SettingsPanel';
import { ReplyDraftPanel } from './ReplyDraftPanel';
import { GuidePanel } from './GuidePanel';

/**
 * The one place a destination is rendered from.
 *
 * The hash route and the drawer both render this, so a place can never be a stub in one and real in
 * the other. Add a destination to the registry only if its view is handled here; the test file
 * checks that every registry view appears in this component.
 */
export function SectionView({ view }: { view: string }) {
  if (view === 'chat') {
    return (
      <TabFrame id="chat">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-start">
          <section className="lg:col-span-7 flex flex-col gap-3"><HomeChat /></section>
          <section className="lg:col-span-5 flex flex-col gap-3"><LocalApprovals bare /><HomeTasks /><HomeActivity /></section>
        </div>
        <ConversationsPanel />
      </TabFrame>
    );
  }
  if (view === 'projects') return <TabFrame id="projects"><ProjectsPanel /></TabFrame>;
  if (view === 'goals') return <TabFrame id="goals"><GoalsPanel /></TabFrame>;
  if (view === 'crm') return <TabFrame id="crm"><CrmPanel /></TabFrame>;
  if (view === 'tasks') {
    return (
      <TabFrame id="tasks">
        <SubTabs name="tasks" items={[
          { id: 'tasks', label: 'TASKS', hint: 'One-off things to do.', node: <TasksPanel /> },
          { id: 'routines', label: 'ROUTINES', hint: 'Recurring jobs. Every run is logged in ACTIVITY.', node: <RoutinesPanel /> },
        ]} />
      </TabFrame>
    );
  }
  if (view === 'runs') return <TabFrame id="runs"><RunsPanel /></TabFrame>;
  if (view === 'pr') return <TabFrame id="pr"><PullRequestPanel /></TabFrame>;
  if (view === 'activity') return <TabFrame id="activity"><ActivityPanel /></TabFrame>;
  if (view === 'files') return <TabFrame id="files"><FilesPanel /></TabFrame>;
  if (view === 'memory') {
    return (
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
    );
  }
  if (view === 'wiki') return <TabFrame id="wiki"><WikiPanel /></TabFrame>;
  if (view === 'helpers') {
    return (
      <TabFrame id="helpers">
        <SubTabs name="helpers" items={[
          { id: 'files', label: 'CREATE', hint: 'Choose Agent, Skill, Plugin, Runner or Task. Guided setup first; markdown is optional.', node: <AgentFilesPanel /> },
          { id: 'registry', label: 'REGISTRY', hint: 'Skills, agents and plugins. Drafts stay inactive until approved.', node: <RegistryPanel /> },
          { id: 'ceilings', label: 'AGENT CEILINGS', hint: 'The highest risk and the most spend each agent may reach, checked at every action.', node: <AgentCeilingsPanel /> },
        ]} />
      </TabFrame>
    );
  }
  if (view === 'tools') return <TabFrame id="tools"><McpPanel /></TabFrame>;
  if (view === 'providers') {
    return (
      <TabFrame id="providers">
        <SubTabs name="providers" items={[
          { id: 'health', label: 'HEALTH', hint: 'Which provider answered last and which are failing.', node: <HealthPanel /> },
          { id: 'keys', label: 'KEYS & LIMITS', hint: 'Keys stay on the server and are never shown. Set limits and test.', node: <NetworkPanel /> },
          { id: 'custom', label: 'CUSTOM PROVIDERS', hint: 'Add your own OpenAI-compatible services, then enable, test or remove them.', node: <CustomProvidersPanel /> },
          { id: 'order', label: 'ORDER', hint: 'Move up or down, then SAVE. The next request follows it.', node: <LadderPanel /> },
          { id: 'netaudit', label: 'AUDIT', hint: 'Every network decision JARVIS made, in order.', node: <NetworkAuditPanel /> },
        ]} />
      </TabFrame>
    );
  }
  if (view === 'access') return <TabFrame id="access"><AccessCenter /></TabFrame>;
  if (view === 'usage') return <TabFrame id="usage"><UsagePanel /></TabFrame>;
  if (view === 'companion') {
    return (
      <TabFrame id="companion">
        <SubTabs name="companion" items={[
          { id: 'devices', label: 'DEVICES', hint: 'Pair a device, whitelist its commands, revoke it.', node: <CompanionPanel /> },
          { id: 'telegram', label: 'TELEGRAM', hint: 'Notices out, and messages in that wait for your approval.', node: <TelegramPanel /> },
        ]} />
      </TabFrame>
    );
  }
  if (view === 'audit') return <TabFrame id="audit"><SecurityPanel /></TabFrame>;
  if (view === 'google') {
    return (
      <TabFrame id="google">
        <SubTabs name="google" items={[
          { id: 'google', label: 'PRODUCTS & ACCESS', hint: 'Connect each Google product with its own switch and permission level.', node: <SettingsPanel initial="google" /> },
          { id: 'reply', label: 'REPLY SUGGESTION', hint: 'Draft a reply from your own words. Nothing is sent before you approve it.', node: <ReplyDraftPanel /> },
        ]} />
      </TabFrame>
    );
  }
  if (view === 'prefs') return <TabFrame id="prefs"><SettingsPanel /></TabFrame>;
  if (view === 'guide') return <TabFrame id="guide"><GuidePanel /></TabFrame>;
  return null;
}
