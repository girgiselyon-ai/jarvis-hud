import { captureFromBrain, createProject, updateProject, getActiveProject, type ProjectStatus, draftItem, listProjects, searchMemory, switchProject, updateFromBrain, type MemoryCategory } from './projects';
import { logTerminal } from './store';

export interface ServerStatus {
  configured: boolean;
  provider?: string;
  model?: string;
}

/** The key lives only in the server environment; this reports whether it is bound. */
export async function fetchServerStatus(): Promise<ServerStatus> {
  try {
    const response = await fetch('/api/status');
    if (!response.ok) return { configured: false };
    const data = (await response.json()) as ServerStatus;
    return { configured: Boolean(data.configured), provider: data.provider, model: data.model };
  } catch {
    return { configured: false };
  }
}

export interface ToolResult {
  status: 'executed' | 'failed';
  detail?: string;
  draft?: string;
  contacts?: string;
  protocol?: string;
  subsystem?: string;
  active?: boolean;
  level?: string;
  reason?: string;
  project?: string;
  projects?: string;
  fact?: string;
}


/** Executes a HUD or project tool call requested by the brain. */
export function executeToolCall(name: string, args: Record<string, unknown>): ToolResult {
  switch (name) {
    case 'create_project': {
      const project = createProject(String(args.name ?? ''), String(args.note ?? ''), {
        contextSummary: args.context ? String(args.context) : undefined,
        techStack: Array.isArray(args.tech_stack) ? (args.tech_stack as string[]) : undefined,
        goals: Array.isArray(args.goals) ? (args.goals as string[]) : undefined,
      });
      logTerminal(`PROJECT CREATED: ${project.name.toUpperCase()}`, 'info');
      return { status: 'executed', project: project.name };
    }
    case 'update_project': {
      const ref = args.name ? String(args.name) : (getActiveProject()?.id ?? '');
      const project = ref ? updateProject(ref, {
        note: args.note !== undefined ? String(args.note) : undefined,
        status: args.status as ProjectStatus | undefined,
        contextSummary: args.context !== undefined ? String(args.context) : undefined,
        techStack: Array.isArray(args.tech_stack) ? (args.tech_stack as string[]) : undefined,
        goals: Array.isArray(args.goals) ? (args.goals as string[]) : undefined,
      }, 'jarvis') : null;
      if (!project) return { status: 'failed', detail: 'no matching project' };
      logTerminal(`PROJECT UPDATED: ${project.name.toUpperCase()}`, 'info');
      return { status: 'executed', project: project.name };
    }
    case 'switch_project': {
      const project = switchProject(String(args.name ?? ''));
      if (!project) return { status: 'failed', detail: `no project matching "${args.name ?? ''}"` };
      logTerminal(`PROJECT LINK: ${project.name.toUpperCase()}`, 'info');
      return { status: 'executed', project: project.name, fact: `${project.facts.length} memory entries` };
    }
    case 'remember_fact': {
      const meta = {
        category: args.category as MemoryCategory | undefined,
        importance: args.importance as number | undefined,
        tags: Array.isArray(args.tags) ? (args.tags as string[]) : undefined,
      };
      const r = captureFromBrain(String(args.text ?? ''), args.project ? String(args.project) : undefined, meta);
      if (r.outcome === 'refused') return { status: 'failed', detail: 'memory capture is manual-only; tell the user to add it in the Memory panel' };
      if (r.outcome === 'failed') return { status: 'failed', detail: 'no project selected or empty fact' };
      logTerminal(r.outcome === 'saved' ? `MEMORY SAVED: ${r.text}` : `MEMORY PROPOSED (AWAITING YOUR APPROVAL): ${r.text}`, 'info');
      return { status: 'executed', fact: r.text, detail: r.outcome === 'saved' ? 'saved and undoable' : 'proposed only; saved after the user approves it' };
    }
    case 'search_memory': {
      const results = searchMemory(String(args.query ?? ''));
      return { status: 'executed', detail: `${results.length} found: ` + (results.map((x) => `[${x.id}] (${x.project}${x.category ? `/${x.category}` : ''}) ${x.text}`).join(' | ') || 'nothing') };
    }
    case 'update_memory': {
      const r = updateFromBrain(String(args.match ?? ''), {
        text: args.text ? String(args.text) : undefined,
        category: args.category as MemoryCategory | undefined,
        importance: args.importance as number | undefined,
        tags: Array.isArray(args.tags) ? (args.tags as string[]) : undefined,
      });
      if (r.outcome === 'refused') return { status: 'failed', detail: 'memory capture is manual-only; tell the user to edit it in the Memory panel' };
      if (r.outcome === 'failed') return { status: 'failed', detail: 'no memory entry matched' };
      logTerminal(r.outcome === 'saved' ? `MEMORY UPDATED: ${r.text}` : `MEMORY EDIT PROPOSED: ${r.text}`, 'info');
      return { status: 'executed', detail: r.outcome === 'saved' ? 'updated and undoable' : 'edit proposed; applied after the user approves it' };
    }
    case 'list_projects': {
      const names = listProjects().map((project) => `${project.name} (${project.facts.length})`);
      return { status: 'executed', projects: names.join('; ') || 'no projects yet' };
    }
    case 'draft_skill':
    case 'draft_agent':
    case 'draft_plugin': {
      const kind = name === 'draft_skill' ? 'skill' : name === 'draft_agent' ? 'agent' : 'plugin';
      const item = draftItem({
        kind,
        name: String(args.name ?? ''),
        description: String(args.description ?? ''),
        provider: args.provider ? String(args.provider) : undefined,
        model: args.model ? String(args.model) : undefined,
        endpoint: args.endpoint ? String(args.endpoint) : undefined,
        authRef: args.authRef ? String(args.authRef) : undefined,
      });
      logTerminal(`${kind.toUpperCase()} DRAFTED: ${item.name.toUpperCase()} (AWAITING APPROVAL)`, 'info');
      return { status: 'executed', draft: item.name, detail: 'saved as DRAFT; the user must approve it in the panel' };
    }
    default:
      return { status: 'failed', detail: `unregistered tool "${name}"` };
  }
}
