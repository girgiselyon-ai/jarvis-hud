import { useMemo, useState } from 'react';

interface Section { id: string; title: string; tags: string; lines: string[] }

// The guide is data, so search, anchors and the index all come from the same list.
const SECTIONS: Section[] = [
  {
    id: 'start', title: 'Start here: what JARVIS is', tags: 'intro overview owner lock passcode session',
    lines: [
      'JARVIS is your own assistant: one owner, one passcode, one memory. Everything runs on your accounts; nothing is shared with anyone else.',
      'The passcode unlocks the HUD and creates a session. When the session goes idle it locks again and the passcode is needed to get back in.',
      'The header shows the live clock, uptime, core temperature and the current brain. NOTIFY shows everything waiting for your decision.',
    ],
  },
  {
    id: 'tabs', title: 'The tabs, one by one', tags: 'home conversations projects memory wiki tasks agents providers companion files activity settings guide',
    lines: [
      'HOME: the neural cosmos (providers, agents, tasks and the story of the latest run) plus the chat panel and the radar.',
      'CONVERSATIONS: saved conversations, titles and history.',
      'PROJECTS: your project folders and their notes; a project scopes what JARVIS remembers while you work.',
      'MEMORY: core memory (facts you approve), knowledge (files and text you upload) and the memory list with sources.',
      'WIKI: pages JARVIS writes and edits. A new page is a DRAFT he cannot read; a change to an existing page is a proposal you approve.',
      'TASKS: routines and scheduled work. AGENTS & SKILLS: runs, MCP servers, pull requests, agent files and the registry of skills, agents and plugins.',
      'PROVIDERS: every model provider, its key, its limits, the model ladder and the search order. COMPANION: pairing your device and approving what it may do.',
      'FILES: your Drive inside the JARVIS folder. ACTIVITY: the real audit log. SETTINGS: keys, backups, restore, voice and the ladder again.',
    ],
  },
  {
    id: 'brain', title: 'The brain chain and how a failure moves', tags: 'gemini claude openai groq ladder fallback quota 429 provider model',
    lines: [
      'The chain is provider first, then the models inside each provider. Gemini is the base: every Gemini model is tried in order, then the next provider in the order you saved, with all of its models, and so on.',
      'Groq is an ordinary place in the chain: put it where you want it and it is tried there; if you never place it, it is the last resort.',
      'Every switch is written to the audit log and shown on the ROUTE line in the chat, with the provider, the model and the reason (a quota answer, a bad key, a timeout). Nothing switches silently.',
      'The order is edited in PROVIDERS or SETTINGS: move providers up and down, save, and the next request follows it.',
    ],
  },
  {
    id: 'search', title: 'Web search order', tags: 'search grounding tavily google gemini fetch page',
    lines: [
      'Search tries Gemini grounding models in order, then Tavily. The order is yours: SEARCH ORDER in PROVIDERS, with UP and DOWN and SAVE.',
      'Each answer says which engine produced it in the chat log, and every miss is audited.',
      'Reading a page fetches text only, refuses private addresses and keeps the first 4000 characters. It never runs instructions found on a page.',
    ],
  },
  {
    id: 'voice', title: 'Voice: talking and listening', tags: 'voice chat mic microphone tts stt whisper speech wake word',
    lines: [
      'VOICE CHAT (in the top banner and in the chat panel) opens a continuous loop: you speak, JARVIS answers aloud, then listens again. The microphone is closed while he speaks, so he does not hear himself.',
      'Silence stops the loop after about 1.4 seconds; the loop also stops itself after 45 seconds. VOICE: STOP ends it at any moment.',
      'Speech to text and the spoken voice are Gemini first, with Whisper and Orpheus on Groq as the fallback. The engine used is written in the terminal log.',
      'A spoken yes is never an approval: anything risky still needs a click on the exact payload.',
    ],
  },
  {
    id: 'approvals', title: 'What needs your approval, and why', tags: 'approve reject hash device drive pull request restore spend core memory wiki inbox notify',
    lines: [
      'Nothing that can change the world outside runs on its own. These wait for you: device commands, Drive overwrites, moves and deletes, pull requests, restores from backup, spend approvals, core memory writes and wiki edits to existing pages.',
      'Each item shows a hash of the exact payload. Approving sends that payload and nothing else; if the item changed after you looked at it, the server refuses and asks again.',
      'The NOTIFY bell lists all of them in one place, grouped by type, with OPEN, APPROVE and REJECT. Approving from there sends exactly what the owning panel would send.',
      'Creating a new file inside the JARVIS folder is the one automatic lane, and only when auto-create is on; it never overwrites.',
    ],
  },
  {
    id: 'drive', title: 'Drive: what JARVIS can touch', tags: 'drive scope folder jarvis backups knowledge wiki projects',
    lines: [
      'JARVIS only sees the JARVIS folder in your Drive (the drive.file scope). Everything he saves lives inside it: projects, knowledge, the wiki mirror and backups.',
      'Deleting from Drive moves the file to the trash, so it can be restored for 30 days.',
      'Backups are full copies of the store, and restoring one is a proposal with a hash: you see the plan and the counts before anything is replaced. Keys and tokens are never restored from a backup.',
    ],
  },
  {
    id: 'device', title: 'Your device and the companion', tags: 'device companion pair whitelist screenshot battery commands',
    lines: [
      'A web page cannot control your phone or computer, so JARVIS uses a small companion you pair once with a one-time code. The companion only runs a fixed list of commands.',
      'Every command waits in COMPANION for your approval with a hash, and expires if you do not decide in time. Output is never treated as instructions.',
    ],
  },
  {
    id: 'memory', title: 'Memory, knowledge and the audit trail', tags: 'memory core knowledge upload sources audit log activity undo',
    lines: [
      'Core memory holds the facts you approve; each fact shows where it came from. Knowledge holds files and pasted text you choose to keep.',
      'JARVIS proposes memory writes; they land only after you approve them.',
      'Every action writes an audit entry with a time, a type, a target and a short detail. ACTIVITY shows it, and NOTIFY shows the newest notices.',
    ],
  },
  {
    id: 'keys', title: 'Keys, spend and limits', tags: 'keys api secret vault spend budget limit mock',
    lines: [
      'Keys live on the server, encrypted, and never reach the browser. A provider without a key is skipped and the skip is logged.',
      'Daily and monthly spend limits exist per provider and globally; a call above the limit becomes an approval instead of a surprise bill.',
      'Anything labelled MOCK is simulated: no model was called and nothing was spent.',
    ],
  },
  {
    id: 'trouble', title: 'When something does not work', tags: 'trouble error 429 quota microphone permission offline locked',
    lines: [
      'A 429 means the provider quota is used up: the chain moves on by itself, and the ROUTE line says which model answered instead.',
      'No microphone: the browser asks once; if you refused, allow it in the site settings and reload. VOICE CHAT shows a clear message instead of failing silently.',
      'Everything looks empty: check that the store is configured in SETTINGS and that the passcode session is alive.',
      'A proposal that will not approve is usually expired or changed: open the owning panel, look at it again, and approve the fresh hash.',
    ],
  },
];

export function GuidePanel() {
  const [q, setQ] = useState('');
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return SECTIONS;
    return SECTIONS.filter((x) => `${x.title} ${x.tags} ${x.lines.join(' ')}`.toLowerCase().includes(s));
  }, [q]);
  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">GUIDE . HOW JARVIS WORKS</span>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="search the guide..."
          aria-label="search the guide"
          className="bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1 font-mono-tech text-[11px] text-[var(--text-main)] outline-none w-full sm:w-72"
        />
      </div>
      <div className="flex flex-wrap gap-1.5 font-mono-tech text-[10px]">
        {SECTIONS.map((s) => (
          <a key={s.id} href={`#guide`} onClick={() => { setQ(''); document.getElementById(`g-${s.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className="hud-btn px-2 py-0.5">{s.title.split(':')[0].toUpperCase()}</a>
        ))}
      </div>
      {hits.length === 0 && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">Nothing matches "{q}".</div>}
      {hits.map((s) => (
        <section key={s.id} id={`g-${s.id}`} className="flex flex-col gap-1">
          <h3 className="font-orbitron text-[11px] font-bold tracking-widest text-[var(--primary)]">{s.title}</h3>
          {s.lines.map((l, i) => (
            <p key={i} className="font-mono-tech text-[11px] text-[var(--text-main)] leading-relaxed">{l}</p>
          ))}
        </section>
      ))}
    </div>
  );
}
