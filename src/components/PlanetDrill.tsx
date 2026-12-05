import { ScrollBody } from './ScrollBody';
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
import { PLANET_MOONS } from '../lib/planetMoons';

/**
 * Stage B: what a planet opens. Each planet hosts the real components its tabs used, in place over
 * the cosmos, so nothing has to be navigated to and nothing is re-implemented for the cosmos.
 * The panels keep their own rules: approvals still wait for the user, keys are still never shown.
 */
export function planetPanel(id: string): Array<{ title: string; node: ReactNode }> {
  switch (id) {
    case 'providers':
      return [
        { title: PLANET_MOONS.providers[0], node: <HealthPanel /> },
        { title: PLANET_MOONS.providers[1], node: <NetworkPanel /> },
        { title: PLANET_MOONS.providers[2], node: <LadderPanel /> },
        { title: PLANET_MOONS.providers[3], node: <CustomProvidersPanel /> },
        { title: PLANET_MOONS.providers[4], node: <UsagePanel /> },
        { title: PLANET_MOONS.providers[5], node: <NetworkAuditPanel /> },
        { title: PLANET_MOONS.providers[6], node: <AccessCenter /> },
      ];
    case 'agents':
      return [
        { title: PLANET_MOONS.agents[0], node: <RegistryPanel /> },
        { title: PLANET_MOONS.agents[1], node: <AgentCeilingsPanel /> },
        { title: PLANET_MOONS.agents[2], node: <RunsPanel /> },
      ];
    case 'tools':
      return [
        { title: PLANET_MOONS.tools[0], node: <ToolArmory /> },
        { title: PLANET_MOONS.tools[1], node: <McpPanel /> },
        { title: PLANET_MOONS.tools[2], node: <RegistryPanel /> },
        { title: PLANET_MOONS.tools[3], node: <AgentFilesPanel /> },
      ];
    case 'projects':
      return [
        { title: PLANET_MOONS.projects[0], node: <ProjectsPanel /> },
        { title: PLANET_MOONS.projects[1], node: <GoalsPanel /> },
        { title: PLANET_MOONS.projects[2], node: <CrmPanel /> },
        { title: PLANET_MOONS.projects[3], node: <TasksPanel /> },
        { title: PLANET_MOONS.projects[4], node: <RoutinesPanel /> },
        { title: PLANET_MOONS.projects[5], node: <PullRequestPanel /> },
      ];
    case 'files':
      return [
        { title: PLANET_MOONS.files[0], node: <FilesPanel /> },
        { title: PLANET_MOONS.files[1], node: <AgentFilesPanel /> },
      ];
    case 'devices':
      return [
        { title: PLANET_MOONS.devices[0], node: <CompanionPanel /> },
        { title: PLANET_MOONS.devices[1], node: <TelegramPanel /> },
      ];
    case 'memory':
      return [
        { title: PLANET_MOONS.memory[0], node: <CoreMemoryPanel /> },
        { title: PLANET_MOONS.memory[1], node: <KnowledgePanel /> },
        { title: PLANET_MOONS.memory[2], node: <WikiPanel /> },
        { title: PLANET_MOONS.memory[3], node: <MemoryPanel /> },
        { title: PLANET_MOONS.memory[4], node: <ReplyDraftPanel /> },
      ];
    case 'governance':
      return [
        { title: PLANET_MOONS.governance[0], node: <LocalApprovals /> },
        { title: PLANET_MOONS.governance[2], node: <AuditLog /> },
        { title: PLANET_MOONS.governance[3], node: <PullRequestPanel /> },
      ];
    default:
      return [];
  }
}

export function PlanetDrill({ planet, onClose, extra, focus }: { planet: Planet; onClose: () => void; extra?: ReactNode; focus?: string }) {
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
          <ScrollBody className="cv-win-body">
            <div className="cv-grid">
              {planet.rows.map(([k, v]) => (
                <div key={k} className="cv-card">
                  <span className="cv-kpi-cap">{k}</span>
                  <span className={v.length > 14 ? 'cv-kpi cv-kpi-sm' : 'cv-kpi'}>{v}</span>
                </div>
              ))}
            </div>
            {extra}
            {(focus ? (planetPanel(planet.id).some((x) => x.title === focus) ? planetPanel(planet.id).filter((x) => x.title === focus) : planetPanel(planet.id)) : planetPanel(planet.id)).map((sec) => (
              <section key={sec.title} className="cv-section">
                <h3 className="cv-h">{sec.title}</h3>
                {sec.node}
              </section>
            ))}
          </ScrollBody>
        </div>
      </div>
    </>
  );
}
