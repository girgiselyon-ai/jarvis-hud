// In-place instructions for every tab after HOME. One source, used by TabFrame.
export interface TabHelp { title: string; what: string; steps: string[]; note?: string }

export const TAB_HELP: Record<string, TabHelp> = {
  chat: {
    title: 'CONVERSATIONS',
    what: 'Every chat you had with JARVIS, saved so you can come back to it.',
    steps: ['Left: the list. Search matches titles and message text.', 'Click one to read the whole thread on the right.', 'RENAME or DELETE sits under each row; delete asks twice.', '+ NEW starts an empty conversation.'],
  },

  projects: {
    title: 'PROJECTS',
    what: 'Folders of work. The open project is the one JARVIS uses while you chat.',
    steps: ['Left: type a name and + ADD, then click a project to open it.', 'Right, MEMORY: what JARVIS remembers for this project. Add or forget entries.', 'Right, DETAILS: status, description, context, stack and goals.', 'Memory proposals from JARVIS wait in the strip on top for your APPROVE.'],
    note: 'Your projects are yours; JARVIS only stores what you put here.',
  },

  memory: {
    title: 'MEMORY',
    what: 'What JARVIS knows about you. Nothing is stored unless you approve it.',
    steps: ['CORE: short facts you approve one by one, each with its source.', 'KNOWLEDGE: files and pasted text you choose to keep and search.', 'LIST: the full memory list with sources; delete anything here.'],
    note: 'A fact proposed by JARVIS waits for your click in NOTIFY before it is written.',
  },
  wiki: {
    title: 'WIKI',
    what: 'Pages JARVIS writes and keeps. A new page is a DRAFT he cannot read until you approve it.',
    steps: ['Left: search and the page list (drafts first). Click a page to read it.', 'A change JARVIS proposes to an existing page shows current and proposed side by side on top: APPROVE or REJECT.', '+ NEW PAGE or edit writes your own; links look like [[Page title]].', 'Pages are mirrored into the JARVIS folder in Drive.'],
  },

  tasks: {
    title: 'TASKS',
    what: 'Things to do and routines that run on a schedule.',
    steps: ['TASKS: add a one-off task and tick it when done.', 'ROUTINES: recurring jobs; each run is logged in ACTIVITY.', 'A routine that can change something outside waits for your approval.'],
  },
  agents: {
    title: 'AGENTS & SKILLS',
    what: 'What JARVIS can run: agent runs, tool servers, pull requests and the registry.',
    steps: ['RUNS: start an agent run and read its steps and result.', 'TOOLS: MCP servers JARVIS may call; write tools need your approval.', 'PULL REQUESTS: proposals to change a repo; you approve the exact hash.', 'AGENT FILES: guided creation for agents, skills, plugins, runners and tasks.', 'REGISTRY: skills, agents and plugins. Drafts stay inactive until you approve.'],
  },
  providers: {
    title: 'PROVIDERS',
    what: 'The model companies behind JARVIS, their keys, limits and the order they are tried.',
    steps: ['HEALTH: which provider answered last and which are failing.', 'KEYS & LIMITS: add or test a key (it stays on the server, never shown) and set limits.', 'ORDER: move providers up and down, then SAVE. The next request follows it.'],
    note: 'Gemini is the base. Every switch to another provider is logged and shown on the ROUTE line.',
  },
  companion: {
    title: 'COMPANION',
    what: 'Pair a phone or computer so JARVIS can run a fixed list of commands on it.',
    steps: ['1 DEVICES: PAIR NEW DEVICE gives a one-time code to enter in the companion app.', '2 NEW COMMAND: pick device and command, fill it in, REQUEST. Nothing runs yet.', '3 QUEUE: every command waits for your APPROVE on its exact payload and expires in 2 minutes. The number on the button is how many wait.'],
  },

  files: {
    title: 'FILES',
    what: 'Your Drive (limited to the JARVIS folder) and a small vault for small files.',
    steps: ['GOOGLE DRIVE: browse folders, the path is on top. Overwrite, move and delete are proposals; deleted files stay in the trash 30 days.', 'Without Drive connected the first section shows MOCK placeholders only.', 'VAULT: small files (up to about 500 KB): + ADD FILE, VIEW, DELETE.'],
  },

  activity: {
    title: 'ACTIVITY',
    what: 'The real record of what JARVIS did. Nothing here can be edited.',
    steps: ['AUDIT LOG: filter by type, search a word, pick dates, export JSON or CSV.', 'LAST REQUEST: the real steps of your latest request.', 'CONNECTIONS: each provider, last ok and failures in 24 hours.'],
  },

  settings: {
    title: 'SETTINGS',
    what: 'Five sections. Changes wait for SAVE (or DISCARD) in the bar on top, and a save is written to the audit log.',
    steps: ['GENERAL: brain provider, lock after idle, auto-title.', 'DRIVE AND BACKUP: connect Drive, back up, restore (a proposal you approve).', 'SEARCH AND VOICE: web search and the wake word.', 'EXPORT AND IMPORT: download or load your workspace with a preview.', 'SECURITY AND ABOUT: health check, sign out everywhere, about.'],
    note: 'Keys and tokens are never in backups or exports.',
  },

  guide: {
    title: 'GUIDE',
    what: 'The full manual. Each tab also has a short HOW TO USE on top.',
    steps: ['Type a word to filter the sections.', 'Use the buttons at the top to jump to a section.'],
  },
};
