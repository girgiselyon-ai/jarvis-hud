/**
 * The specialist roster: named agent definitions Elyon approves one by one (they seed as DRAFTS).
 * The roster may be larger than the concurrency cap; the orchestrator (planCrew) picks who a job needs.
 * Every definition is honest about what it can do TODAY - an agent with no provider wired says so.
 * To add a specialist later: add one entry here. Nothing else changes.
 */

export interface RosterAgent {
  id: string;
  name: string;
  role: string;
  /** Honest current capability, written for the registry description. */
  canToday: string;
  /** What it cannot do yet, stated plainly. */
  notYet?: string;
  /** Keywords the orchestrator uses to decide this specialist joins a job. */
  triggers: string[];
  /** Suggested step budget for runs with this agent. */
  maxSteps: number;
}

export const ROSTER: RosterAgent[] = [
  { id: 'orchestrator', name: 'Project Orchestrator', role: 'plans the job, splits it, assigns specialists, merges results', canToday: 'Break a goal into a crew and a step plan, and coordinate the other agents through the runner.', triggers: [], maxSteps: 6 },
  { id: 'saas-engineer', name: 'Senior SaaS Engineer', role: 'architecture and system design', canToday: 'Design the system, write PLAN.md and source files through the runner (build mode).', triggers: ['saas', 'architecture', 'system', 'database', 'schema', 'api design', 'backend', 'build', 'app'], maxSteps: 14 },
  { id: 'developer', name: 'Developer', role: 'writes code and files', canToday: 'Write code files one at a time through the runner (build mode), with honest notes on what is untested.', triggers: ['code', 'implement', 'function', 'script', 'bug', 'fix', 'develop', 'html', 'css', 'javascript', 'typescript', 'react'], maxSteps: 14 },
  { id: 'qa-security', name: 'QA and Security Reviewer', role: 'review and defensive checks', canToday: 'Review plans and files, run the defensive self-scan, list risks and missing tests. Defensive only.', triggers: ['review', 'test', 'security', 'audit', 'qa', 'check', 'vulnerability'], maxSteps: 8 },
  { id: 'marketing-researcher', name: 'Marketing Researcher', role: 'market and competitor research', canToday: 'Research markets and competitors with web search/fetch and write a sourced report.', triggers: ['market', 'competitor', 'pricing', 'audience', 'research market'], maxSteps: 8 },
  { id: 'seo-analyst', name: 'SEO and Web Research Analyst', role: 'SEO and source analysis', canToday: 'Analyze sources and keywords with web search/fetch; produce a cited summary.', triggers: ['seo', 'keyword', 'search engine', 'ranking', 'sources', 'compare'], maxSteps: 8 },
  { id: 'paid-ads', name: 'Paid Ads Specialist', role: 'ad plans and copy (no platforms connected)', canToday: 'Draft campaign plans, audiences and ad copy as text.', notYet: 'No ad platform is connected and no spend is possible.', triggers: ['ads', 'campaign', 'advertising', 'cpc', 'promotion'], maxSteps: 6 },
  { id: 'copywriter', name: 'Copywriter', role: 'writing and tone', canToday: 'Write and edit copy: pages, posts, emails, product text, in English or Egyptian Arabic.', triggers: ['copy', 'write', 'post', 'email', 'landing', 'slogan', 'content'], maxSteps: 6 },
  { id: 'graphic-designer', name: 'Graphic Designer', role: 'visual direction and vector markup', canToday: 'Design direction, layouts, palettes and hand-written SVG markup as files.', notYet: 'Real image generation is not wired (no image provider approved yet).', triggers: ['design', 'logo', 'brand', 'layout', 'palette', 'ui', 'look'], maxSteps: 8 },
  { id: 'image-creator', name: 'Image Creator', role: 'image generation (awaiting provider)', canToday: 'Plan image prompts and asset lists as text.', notYet: 'No image provider is wired; generating real images waits for Elyon approving a provider and a cost cap.', triggers: ['image', 'picture', 'illustration', 'art', 'thumbnail'], maxSteps: 4 },
  { id: 'video-producer', name: 'Video Producer', role: 'video and audio (awaiting provider)', canToday: 'Write scripts, storyboards and shot lists as text.', notYet: 'No video or audio provider is wired; generation waits for Elyon approving a provider and a cost cap.', triggers: ['video', 'storyboard', 'animation', 'voiceover'], maxSteps: 4 },
  { id: 'data-analyst', name: 'Data Analyst', role: 'numbers, tables, comparisons', canToday: 'Analyze data the user pastes or files the user provides; build comparisons and summaries as text or CSV files.', triggers: ['data', 'numbers', 'table', 'csv', 'statistics', 'analyze data', 'metrics'], maxSteps: 8 },
  { id: 'translator', name: 'Translator', role: 'Arabic and English translation', canToday: 'Translate between Arabic (including Egyptian dialect) and English, keeping tone and meaning.', triggers: ['translate', 'translation', 'arabic', 'english', 'عربي', 'ترجمة'], maxSteps: 6 },
  { id: 'product-ux', name: 'Product and UX Researcher', role: 'user research and product thinking', canToday: 'Write user flows, personas, journey maps and UX critique as structured documents.', triggers: ['ux', 'user experience', 'persona', 'journey', 'usability', 'product'], maxSteps: 8 },
  { id: 'devops-reviewer', name: 'DevOps and Deployment Reviewer', role: 'review only, no deploy rights', canToday: 'Review configs, CI files and deploy plans and point out risks, in writing.', notYet: 'Review only: it cannot deploy, change infrastructure or hold secrets.', triggers: ['deploy', 'ci', 'pipeline', 'docker', 'server', 'infrastructure', 'vercel'], maxSteps: 6 },
  { id: 'support-responder', name: 'Customer Support Responder', role: 'drafts replies, never sends', canToday: 'Draft customer replies in the user\'s tone, ready for review.', notYet: 'It drafts only; nothing is ever sent without Elyon sending it himself.', triggers: ['support', 'customer', 'reply', 'complaint', 'ticket'], maxSteps: 6 },
  { id: 'assistant-scheduler', name: 'Personal Assistant and Scheduler', role: 'plans and reminders (approval-gated)', canToday: 'Draft schedules, plans and reminder lists as text.', notYet: 'Takes no real action (no calendar writes, no messages) without Elyon\'s explicit approval.', triggers: ['schedule', 'plan my', 'reminder', 'organize', 'calendar'], maxSteps: 6 },
];

/** Orchestrator: the size and shape of the job decide the crew. A simple question needs nobody; a build pulls several. */
export function planCrew(goal: string): RosterAgent[] {
  const g = goal.toLowerCase();
  const words = g.split(/\s+/).filter(Boolean).length;
  const picked = ROSTER.filter((a) => a.triggers.some((t) => g.includes(t)));
  // A simple question or short ask runs with a single agent (the orchestrator alone does not count as a crew).
  if (words <= 8 && picked.length <= 1) return picked;
  const crew = [...picked];
  // Bigger jobs always get the orchestrator first, then QA when something is being built.
  if (picked.length >= 2) crew.unshift(ROSTER[0]);
  if (picked.some((a) => a.id === 'developer' || a.id === 'saas-engineer') && !picked.some((a) => a.id === 'qa-security')) crew.push(ROSTER.find((a) => a.id === 'qa-security')!);
  return crew;
}

/** One plain line for the UI: what the orchestrator decided and why. */
export function crewSummary(goal: string): string {
  const crew = planCrew(goal);
  if (!crew.length) return 'one agent is enough for this';
  return `${crew.length} agents: ${crew.map((a) => a.name).join(' . ')}`;
}

/** Seed the roster as DRAFTS in the registry (idempotent by name; approval stays with Elyon). */
import type { CatalogEntry } from './projects';

/**
 * Base-library form of the roster. Elyon approved all 17 agents in text (2026-12-01),
 * so they import APPROVED through the same mechanism as the base library - no per-item
 * click needed. Their stated limits are unchanged: drafts only for outgoing messages,
 * no deploy rights, no actions or spend without approval, honest image/video placeholders.
 */
export function rosterCatalog(): CatalogEntry[] {
  return ROSTER.map((a) => ({
    catalogId: `roster-${a.id}`,
    kind: 'agent',
    name: a.name,
    summary: a.role,
    description: `${a.role}. CAN TODAY: ${a.canToday}${a.notYet ? ` NOT YET: ${a.notYet}` : ''}`,
    source: 'JARVIS base roster',
    license: 'internal',
    needs: 'runner',
  }));
}

/**
 * Pure reconciliation for adoptCatalog: entries already imported (same catalogId) are skipped;
 * an entry matching an existing item by kind+name ADOPTS it (upgrade in place, id kept);
 * anything else is ADDED fresh. Idempotent.
 */
export function planAdoption(
  existing: Array<{ kind: string; name: string; catalogId?: string | null }>,
  entries: CatalogEntry[],
): { adopt: CatalogEntry[]; add: CatalogEntry[] } {
  const haveCatalog = new Set(existing.map((e) => e.catalogId).filter(Boolean));
  const haveName = new Set(existing.map((e) => `${e.kind}:${e.name.toLowerCase()}`));
  const adopt: CatalogEntry[] = [];
  const add: CatalogEntry[] = [];
  for (const e of entries) {
    if (haveCatalog.has(e.catalogId)) continue;
    if (haveName.has(`${e.kind}:${e.name.toLowerCase()}`)) adopt.push(e);
    else add.push(e);
  }
  return { adopt, add };
}
