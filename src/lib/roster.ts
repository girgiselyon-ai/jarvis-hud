/**
 * The specialist roster: named agent definitions each user approves one by one (they seed as DRAFTS).
 * The roster may be larger than the concurrency cap; the orchestrator (planCrew) picks who a job needs.
 * Every definition is honest about what it can do TODAY - an agent with no provider wired says so.
 * This default roster is generic and secret-free: it ships to every new user as the starting HELPERS set.
 * To add a specialist later: add one entry here. Nothing else changes.
 */

import type { CatalogEntry } from './projects';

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
  { id: 'qa-tester', name: 'QA and Test Reviewer', role: 'tests and acceptance checks', canToday: 'Review plans and files against the acceptance criteria, list missing tests and edge cases, and re-check fixes. Never trusts the builder\'s claim without evidence.', triggers: ['review', 'test', 'qa', 'check', 'acceptance', 'edge case'], maxSteps: 8 },
  { id: 'security-reviewer', name: 'Security Reviewer', role: 'defensive security review', canToday: 'Review permissions, secrets handling, injection and data-exposure risks, and run the defensive self-scan. Can stop a run and escalate to you. Defensive only.', triggers: ['security', 'vulnerability', 'audit', 'permission', 'secret', 'injection', 'privacy'], maxSteps: 8 },
  { id: 'memory-curator', name: 'Memory Curator', role: 'organizes memory and spots contradictions', canToday: 'Propose memory cleanups, merges and distilled facts from finished runs and documented decisions. Every change is a proposal you approve.', notYet: 'Never deletes or changes approved memory on its own.', triggers: ['memory', 'remember', 'forget', 'organize memory', 'contradiction'], maxSteps: 6 },
  { id: 'research-analyst', name: 'Research Analyst', role: 'web research with sources: markets, competitors, SEO', canToday: 'Research markets, competitors, keywords and sources with web search/fetch and write a sourced report.', triggers: ['research', 'market', 'competitor', 'pricing', 'audience', 'seo', 'keyword', 'search engine', 'ranking', 'sources', 'compare'], maxSteps: 8 },
  { id: 'data-analyst', name: 'Data Analyst', role: 'numbers, tables, comparisons', canToday: 'Analyze data the user pastes or files the user provides; build comparisons and summaries as text or CSV files.', triggers: ['data', 'numbers', 'table', 'csv', 'statistics', 'analyze data', 'metrics'], maxSteps: 8 },
  { id: 'copywriter', name: 'Copywriter', role: 'writing and tone', canToday: 'Write and edit copy: pages, posts, emails, product text, in English or Egyptian Arabic.', triggers: ['copy', 'write', 'post', 'email', 'landing', 'slogan', 'content'], maxSteps: 6 },
  { id: 'translator', name: 'Translator', role: 'Arabic and English translation', canToday: 'Translate between Arabic (including Egyptian dialect) and English, keeping tone and meaning.', triggers: ['translate', 'translation', 'arabic', 'english', 'عربي', 'ترجمة'], maxSteps: 6 },
  { id: 'graphic-designer', name: 'Graphic Designer', role: 'visual direction and vector markup', canToday: 'Design direction, layouts, palettes and hand-written SVG markup as files. Real image generation is available from chat: ask for an image and an approval card shows the free chain (Cloudflare first) and price before anything runs.', notYet: 'Inside runs it produces SVG and design files only; real image generation stays a chat flow because every generation waits for your approval.', triggers: ['design', 'logo', 'brand', 'layout', 'palette', 'ui', 'look'], maxSteps: 8 },
  { id: 'assistant-scheduler', name: 'Personal Assistant and Scheduler', role: 'plans, reminders and your Google Calendar', canToday: 'Draft schedules, plans and reminder lists, and read, create and edit events on your Google Calendar once it is connected (the owner approved calendar read+write for this agent on 2026-12-03; reads, creates and edits then run as standing actions).', notYet: 'No calendar action while Google is disconnected. Deleting an event, sending messages and anything beyond calendar read/write still need your explicit approval.', triggers: ['schedule', 'plan my', 'reminder', 'organize', 'calendar'], maxSteps: 6 },
  // The four business agents Elyon approved in text on 2026-12-03. They seed as DRAFTS like the rest.
  { id: 'business-strategist', name: 'Business Strategist', role: 'business models, plans and market entry', canToday: 'Draft business plans, pricing models and go-to-market outlines as researched reports through the runner.', notYet: 'Makes no real commitments and never contacts partners.', triggers: ['business plan', 'business model', 'strategy', 'pricing model', 'go to market', 'startup', 'revenue model'], maxSteps: 8 },
  { id: 'marketing-specialist', name: 'Marketing Specialist', role: 'marketing strategy, campaigns and SEO', canToday: 'Draft campaign plans, content calendars and sourced keyword research as reports and files.', notYet: 'Posts or publishes nothing anywhere and never spends on ads.', triggers: ['marketing', 'campaign', 'social media', 'seo', 'content calendar', 'brand awareness', 'ads plan', 'growth'], maxSteps: 8 },
  { id: 'finance-analyst', name: 'Finance Analyst', role: 'budgets, forecasts and unit economics', canToday: 'Build budgets, forecasts and cost comparisons from numbers the user provides or public sources, as tables or CSV files.', notYet: 'Never touches a bank account or a payment.', triggers: ['budget', 'forecast', 'finance', 'cost', 'expenses', 'profit', 'unit economics', 'cash flow'], maxSteps: 8 },
  { id: 'operations-manager', name: 'Operations Manager', role: 'processes, SOPs and workflows', canToday: 'Draft SOPs, process maps and operations checklists as documents.', notYet: 'Takes no action on external systems.', triggers: ['operations', 'process', 'sop', 'workflow', 'checklist', 'procedure', 'efficiency'], maxSteps: 8 },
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
  if (picked.some((a) => a.id === 'developer' || a.id === 'saas-engineer') && !picked.some((a) => a.id === 'qa-tester')) crew.push(ROSTER.find((a) => a.id === 'qa-tester')!);
  return crew;
}

/**
 * Retired roster-era agents Elyon ordered deleted on 2026-12-03 (his words: delete them completely).
 * They come from the 17-agent roster of 2026-12-01, seeded by name (no catalogId), so the match is
 * kind=agent + exact name, case-insensitive. Never add a name that exists in the live ROSTER above.
 */
export const RETIRED_AGENTS: ReadonlyArray<{ id: string; name: string }> = [
  { id: 'qa-security', name: 'QA and Security Reviewer' },
  { id: 'marketing-researcher', name: 'Marketing Researcher' },
  { id: 'seo-analyst', name: 'SEO and Web Research Analyst' },
  { id: 'paid-ads', name: 'Paid Ads Specialist' },
  { id: 'image-creator', name: 'Image Creator' },
  { id: 'video-producer', name: 'Video Producer' },
  { id: 'product-ux', name: 'Product and UX Researcher' },
  { id: 'devops-reviewer', name: 'DevOps and Deployment Reviewer' },
  { id: 'support-responder', name: 'Customer Support Responder' },
];

export const isRetiredAgent = (kind: string, name: string): boolean =>
  kind === 'agent' && RETIRED_AGENTS.some((a) => a.name.toLowerCase() === String(name).toLowerCase());

/** One plain line for the UI: what the orchestrator decided and why. */
export function crewSummary(goal: string): string {
  const crew = planCrew(goal);
  if (!crew.length) return 'one agent is enough for this';
  return `${crew.length} agents: ${crew.map((a) => a.name).join(' . ')}`;
}

/** Seed the roster as DRAFTS in the registry (idempotent by name; approval stays with the user). */

/**
 * Base-library form of the roster. Seeded as DRAFTS through seedRegistryDrafts:
 * no agent runs until the user approves it themselves. Their stated limits are
 * unchanged: drafts only for outgoing messages, no deploy rights, no actions or
 * spend without approval, honest image/video placeholders.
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
