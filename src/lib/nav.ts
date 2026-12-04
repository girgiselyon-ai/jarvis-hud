// Main destinations and their sub-menu sections. One source of truth for the top nav, the left sidebar and the tests.
export type Dest = 'home' | 'chat' | 'work' | 'library' | 'settings';
export interface Section { id: string; label: string; desc: string }
export const DESTS: { id: Dest; label: string; sections: Section[] }[] = [
  { id: 'home', label: 'HOME', sections: [] },
  { id: 'work', label: 'WORK', sections: [
    { id: 'projects', label: 'PROJECTS', desc: 'Your projects and goals.' },
    { id: 'goals', label: 'GOALS', desc: 'Long-term goals with their measure, review date, and the tasks and promises under them.' },
    { id: 'crm', label: 'CRM', desc: 'Contacts and deals as real records, with the stage of each deal.' },
    { id: 'tasks', label: 'TASKS & ROUTINES', desc: 'One-off tasks and recurring jobs.' },
    { id: 'runs', label: 'RUNS', desc: 'Start an agent run and read its steps and result.' },
    { id: 'pr', label: 'PULL REQUESTS', desc: 'Proposals to change a repo. You approve the exact hash.' },
    { id: 'activity', label: 'ACTIVITY', desc: 'What JARVIS did, step by step.' },
  ] },
  { id: 'chat', label: 'CHAT', sections: [] },
  { id: 'library', label: 'LIBRARY', sections: [
    { id: 'files', label: 'FILES', desc: 'Files, folders and creating new files.' },
    { id: 'memory', label: 'MEMORY & KNOWLEDGE', desc: 'Approved facts and material you chose to keep.' },
    { id: 'wiki', label: 'WIKI', desc: 'Notes organised as pages.' },
    { id: 'helpers', label: 'HELPERS', desc: 'Agents, skills and plugins. Drafts stay inactive until approved.' },
    { id: 'tools', label: 'TOOLS (MCP)', desc: 'Servers JARVIS may call. Write tools need your approval.' },
  ] },
  { id: 'settings', label: 'SETTINGS', sections: [
    { id: 'providers', label: 'PROVIDERS', desc: 'Health, keys, limits and order.' },
    { id: 'access', label: 'ACCESS CENTER', desc: 'Accounts per provider, plans, permissions and spend caps.' },
    { id: 'usage', label: 'USAGE', desc: 'What JARVIS used, per provider and account, and what is left.' },
    { id: 'companion', label: 'DEVICES & ACCESS', desc: 'Connected devices and Google access.' },
    { id: 'audit', label: 'SECURITY & AUDIT', desc: 'Self scan, defensive knowledge and a hardening checklist.' },
    { id: 'google', label: 'GOOGLE', desc: 'Your Google products: Gmail and Calendar, Sheets, Docs, Tasks, Analytics and YouTube. Each has its own switch, permission level and consent.' },
    { id: 'prefs', label: 'PREFERENCES', desc: 'Security, voice, privacy and account.' },
    { id: 'guide', label: 'HELP', desc: 'How to use JARVIS.' },
  ] },
];
