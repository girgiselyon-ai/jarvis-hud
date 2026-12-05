import type { ReactNode } from 'react';
import { AccessCenter } from './AccessCenter';
import { AgentCeilingsPanel } from './AgentCeilingsPanel';
import { AgentFilesPanel } from './AgentFilesPanel';
import { AuditLog } from './AuditLog';
import { CompanionPanel } from './CompanionPanel';
import { CoreMemoryPanel } from './CoreMemoryPanel';
import { CrmPanel } from './CrmPanel';
import { CustomProvidersPanel } from './CustomProvidersPanel';
import { FilesPanel } from './FilesPanel';
import { GoalsPanel } from './GoalsPanel';
import { HealthPanel } from './HealthPanel';
import { KnowledgePanel } from './KnowledgePanel';
import { LadderPanel } from './LadderPanel';
import { LocalApprovals } from './LocalApprovals';
import { McpPanel } from './McpPanel';
import { MemoryPanel } from './MemoryPanel';
import { NetworkAuditPanel } from './NetworkAuditPanel';
import { NetworkPanel } from './NetworkPanel';
import { ProjectsPanel } from './ProjectsPanel';
import { PullRequestPanel } from './PullRequestPanel';
import { RegistryPanel } from './RegistryPanel';
import { ReplyDraftPanel } from './ReplyDraftPanel';
import { RoutinesPanel } from './RoutinesPanel';
import { RunsPanel } from './RunsPanel';
import { TasksPanel } from './TasksPanel';
import { TelegramPanel } from './TelegramPanel';
import { UsagePanel } from './UsagePanel';
import { WikiPanel } from './WikiPanel';
import type { Planet } from '../lib/planets';
import { ToolArmory } from './ToolArmory';

/**
 * Stage B: what a planet opens. Each planet hosts the real components its tabs used, in place over
 * the cosmos, so nothing has to be navigated to and nothing is re-implemented for the cosmos.
 * The panels keep their own rules: approvals still wait for the user, keys are still never shown.
 */
export function planetPanel(id: string): ReactNode {
  switch (id) {
    case 'providers':
      return (<><HealthPanel /><NetworkPanel /><LadderPanel /><CustomProvidersPanel /><UsagePanel /><NetworkAuditPanel /><AccessCenter /></>);
    case 'agents':
      return (<><RegistryPanel /><AgentCeilingsPanel /><RunsPanel /></>);
    case 'tools':
      return (<><ToolArmory /><McpPanel /><RegistryPanel /><AgentFilesPanel /></>);
    case 'projects':
      return (<><ProjectsPanel /><GoalsPanel /><CrmPanel /><TasksPanel /><RoutinesPanel /><PullRequestPanel /></>);
    case 'files':
      return (<><FilesPanel /><AgentFilesPanel /></>);
    case 'devices':
      return (<><CompanionPanel /><TelegramPanel /></>);
    case 'memory':
      return (<><CoreMemoryPanel /><KnowledgePanel /><WikiPanel /><MemoryPanel /><ReplyDraftPanel /></>);
    case 'governance':
      return (<><LocalApprovals /><AccessCenter /><AuditLog /><PullRequestPanel /></>);
    default:
      return null;
  }
}

export function PlanetDrill({ planet, onClose, extra }: { planet: Planet; onClose: () => void; extra?: ReactNode }) {
  return (
    <>
      <div className="cv-scrim" onClick={onClose} />
      <div className="cv-window">
        <div className="cv-win">
          <div className="cv-win-head">
            <span className="cv-win-title">{planet.name}</span>
            <span className="cv-win-sub">{planet.sub}</span>
            <span className="cv-spacer" />
            <button type="button" className="cv-btn" onClick={onClose}>Close</button>
          </div>
          <div className="cv-win-body">
            <div className="cv-grid">
              {planet.rows.map(([k, v]) => (
                <div key={k} className="cv-card">
                  <span className="cv-kpi-cap">{k}</span>
                  <span className={v.length > 14 ? 'cv-kpi cv-kpi-sm' : 'cv-kpi'}>{v}</span>
                </div>
              ))}
            </div>
            {extra}
            {planetPanel(planet.id)}
          </div>
        </div>
      </div>
    </>
  );
}
