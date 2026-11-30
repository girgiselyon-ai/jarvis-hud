// In-place instructions for every tab after HOME. One source, used by TabFrame.
export interface TabHelp { title: string; what: string; steps: string[]; note?: string }

export const TAB_HELP: Record<string, TabHelp> = {
  chat: {
    title: 'CONVERSATIONS',
    what: 'Every chat you had with JARVIS, saved so you can come back to it.',
    steps: ['Pick a conversation from the list to read it.', 'Use the search box to find a word across titles.', 'Rename or delete from the row; deleting asks first.'],
  },
  projects: {
    title: 'PROJECTS',
    what: 'Folders of work. A project scopes what JARVIS remembers while you work on it.',
    steps: ['Create a project with a name, then open it.', 'Add notes and files inside the project.', 'Pick the project in the chat so answers use its notes.'],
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
    steps: ['Open a page to read it.', 'A change to an existing page is a proposal: compare and approve or reject.', 'Pages are mirrored into the JARVIS folder in Drive.'],
  },
  tasks: {
    title: 'TASKS',
    what: 'Things to do and routines that run on a schedule.',
    steps: ['TASKS: add a one-off task and tick it when done.', 'ROUTINES: recurring jobs; each run is logged in ACTIVITY.', 'A routine that can change something outside waits for your approval.'],
  },
  agents: {
    title: 'AGENTS & SKILLS',
    what: 'What JARVIS can run: agent runs, tool servers, pull requests and the registry.',
    steps: ['RUNS: start an agent run and read its steps and result.', 'TOOLS: MCP servers JARVIS may call; write tools need your approval.', 'PULL REQUESTS: proposals to change a repo; you approve the exact hash.', 'AGENT FILES: files agents keep between runs.', 'REGISTRY: skills, agents and plugins. Drafts stay inactive until you approve.'],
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
    steps: ['PAIR: generate a one-time code and enter it in the companion app.', 'QUEUE: every command waits here for your approval with a hash.', 'Commands expire if you do not decide in time.'],
  },
  files: {
    title: 'FILES',
    what: 'Your Drive, limited to the JARVIS folder.',
    steps: ['Open folders to browse; the path is shown on top.', 'Upload or create files inside the folder.', 'Overwrite, move and delete are proposals; deleted files go to the trash for 30 days.'],
  },
  activity: {
    title: 'ACTIVITY',
    what: 'The real audit log: every action with a time, a type and a target.',
    steps: ['Filter by type or search a word.', 'Switches between providers, approvals and Drive actions all appear here.', 'Nothing here can be edited.'],
  },
  settings: {
    title: 'SETTINGS',
    what: 'Keys, backups, restore, voice and the model order.',
    steps: ['Every setting has SAVE and DISCARD; a save is written to the audit log.', 'BACKUP copies the store to Drive; RESTORE is a proposal you approve.', 'Keys and tokens are never restored from a backup.'],
  },
  guide: {
    title: 'GUIDE',
    what: 'The full manual. Each tab also has a short HOW TO USE on top.',
    steps: ['Type a word to filter the sections.', 'Use the buttons at the top to jump to a section.'],
  },
};
