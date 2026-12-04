// In-place instructions for every tab after HOME. One source, used by TabFrame.
export interface TabHelp { title: string; what: string; steps: string[]; note?: string }

export const TAB_HELP: Record<string, TabHelp> = {
  chat: {
    title: 'CONVERSATIONS',
    what: 'Every chat you had with JARVIS, saved so you can come back to it.',
    steps: ['Left: the list. Search matches titles and message text.', 'Click one to read the whole thread on the right.', 'RENAME or DELETE sits under each row; delete asks twice.', 'Each chat belongs to a project, so a project only sees its own chats and memory. The buttons above the list switch between this project, GENERAL (no project, its memory goes to Core) and ALL. Older chats stay in GENERAL until you decide otherwise.', '+ NEW starts an empty conversation.', 'HONESTY: JARVIS answers what it knows and says "not sure" when it does not. Under each reply a SOURCE line names where the facts came from (a tool, a web page, your words, or general knowledge, which is labeled unverified). If JARVIS claims something was saved, sent or deleted without a tool confirming it, an amber HONESTY CHECK line says so.', 'CAPABILITIES: JARVIS reads a live list of what it can do right now, built from what is actually connected (Drive, Gmail, media providers...). Connect or remove one and its known abilities change on the next turn. Ask for an image in any language ("make me an image of...") and it queues an approval card in MEDIA and WAITING FOR YOU - the image is made only after you approve. Ask it to build or finish a project and it starts a real background build run: progress in WORK, and the outcome (with the real file list) is announced in chat as soon as the run finishes - on its own within about 20 seconds, even if you write nothing - JARVIS says a build started, never that it finished before it did.', 'CLARIFICATION: when a key detail is missing (who, when, how much, which one), JARVIS asks exactly one question, a green JARVIS ASKS line, instead of guessing. Answer it and it continues. Small gaps it fills itself and tells you what it assumed.', 'VOICE: VOICE CHAT opens a continuous talk link (Whisper/Gemini ears; voice chain: Orpheus, then Gemini, then free OpenRouter voices - paid voices never run on their own). If every free voice is unavailable, a priced card for the paid OpenRouter voice waits in WAITING FOR YOU and only runs on APPROVE. JARVIS answers aloud; the mic stays closed while it speaks. If it asks a question or flags an unconfirmed claim, it says that out loud too, never only on screen.'],
  },

  projects: {
    title: 'PROJECTS',
    what: 'Folders of work. The open project is the one JARVIS uses while you chat.',
    steps: ['Left: type a name and + ADD, then click a project to open it.', 'Right, MEMORY: what JARVIS remembers for this project. Add or forget entries.', 'Right, DETAILS: status, description, context, stack and goals.', 'Memory proposals from JARVIS wait in the strip on top for your APPROVE.', 'FILES tab: CREATE FOLDER makes JARVIS/<project> on your Drive, CHOOSE FILE then UPLOAD (you confirm each upload, any size), INDEX proposes a memory entry you approve.'],
    note: 'Your projects are yours; JARVIS only stores what you put here.',
  },

  memory: {
    title: 'MEMORY',
    what: 'What JARVIS knows about you. Nothing is stored unless you approve it.',
    steps: ['CORE: short facts you approve one by one, each with its source.', 'PROFILE: patterns JARVIS learns from HOW you decide (approvals, edits, rejections). DISTILL proposes them; each one waits for your approval, nothing is ever saved on its own.', 'KNOWLEDGE: files and pasted text you choose to keep and search.', 'LIST: the full memory list with sources; delete anything here.'],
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
    steps: ['TASKS: add a one-off task and tick it when done.', 'ROUTINES: recurring jobs; each run is logged in ACTIVITY.', 'OPEN PROMISES: anything agreed but not done stays open until you close it (KEPT or DROP); a due promise rings the NOTIFY bell. JARVIS only proposes promises, you approve.', 'A routine that can change something outside waits for your approval.', 'PROACTIVE: JARVIS notices on its own and rings the NOTIFY bell - a provider key failing repeatedly, a promise coming up within 24h, or a task that failed. Each notice fires once, never in a loop.'],
  },
  runs: {
    title: 'RUNS',
    what: 'Start an agent run and read its steps and result.',
    steps: ['Pick the agent, write the task, then START. Nothing runs until you start it.', 'CREW mode: the orchestrator picks the matching specialists for the goal, starts one run per specialist in parallel (up to MAX PARALLEL), and merges their reports into one when they finish. Each child run names its specialist and its share; a specialist that failed says so in the merged report instead of being hidden.', 'The orchestrator classifies the goal once (code, writing, analysis) and walks your brain ORDER, brains strong at that type first; for analysis and code it prefers the brain with the higher declared quality score among the strong ones, and says so (quality x/5, cloud/local) on the routing line. Every step line shows which brain answered it [provider . model].', 'On its first reply a run may declare up to 5 acceptance criteria (a visible CRITERIA step). The independent reviewer then judges each one, and every final report ends with a server-written Acceptance criteria block: [met] / [NOT MET] judged by the reviewer, or an honest [unchecked] label when no independent review ran.', 'The steps appear as they happen; a failed step says so and is not hidden. A paid provider that would need an approval is skipped with a note, the run never pauses, and the approval waits in WAITING FOR YOU.', 'Before a result is accepted, a SECOND brain reviews it against the goal when one is available: pass, or back once with concrete issues. The step line names the reviewer; when no second brain exists it says self-review, not theater.', 'A build run creates its Drive project folder at START; if the folder cannot be created it refuses to run instead of finishing folderless. And if the answering brain replies outside the step protocol 3 times in a row, the run fails loudly right away - the retry step names which brain and model failed, with a snippet - instead of burning the whole step budget.', 'The result stays on this run. A run that would change something outside asks first.'],
    note: 'A run without a real provider key is refused, not faked.',
  },
  pr: {
    title: 'PULL REQUESTS',
    what: 'Proposals to change a repo. You approve the exact change, not a summary of it.',
    steps: ['A proposal shows the repo, the branch and the diff hash.', 'APPROVE binds to that hash; any change to the content invalidates it.', 'Without an allow-listed repo nothing can be proposed.'],
    note: 'No token yet: the panel says NOT CONNECTED and approving sends nothing, instead of pretending.',
  },
  helpers: {
    title: 'HELPERS',
    what: 'Agents, skills and plugins JARVIS can use. A draft does nothing until you approve it.',
    steps: ['CREATE: guided setup for an agent, skill, plugin, runner or task. Markdown is optional.', 'REGISTRY: search, filter and inspect every skill, agent and plugin with its English summary.', 'Every new user starts with the same default set: the 16 base agents as DRAFTS you approve one by one, plus the 20 default skills APPROVED (instructions only, no keys, no spend).', 'IMPORT BASE LIBRARY loads the rest of the 55-item library as APPROVED; anything you create yourself stays DRAFT until you approve it. The library keeps itself current on every start: updated entries replace their old text in place, and entries that left the library are removed. Only items you create yourself in the app are outside the library.'],
    note: 'Drafts are inactive. Renaming a skill or agent changes its label only, not its instructions.',
  },
  tools: {
    title: 'TOOLS (MCP)',
    what: 'Servers JARVIS may call for tools outside itself.',
    steps: ['Add a server address and the tool names JARVIS may use.', 'Read tools run directly; a write tool waits for your approval of the exact call.', 'A server that does not answer shows its error here; it is never reported as working.'],
  },
  providers: {
    title: 'PROVIDERS',
    what: 'The model companies behind JARVIS, their keys, limits and the order they are tried.',
    steps: ['WHY A PROVIDER CANNOT RUN: each provider card now carries one written line saying what stops it - the kill switch, the network being off, no key, a failed key, the provider switched off, the privacy policy not reviewed, a $0 monthly limit, or a monthly limit already used up - instead of only a tag like NO KEY. A provider that can run shows no such line.', 'APPROVALS ARE BOUND TO ONE EXACT REQUEST: the fingerprint covers the provider, the model, the sensitivity, the full prompt and the estimated amount, so any change in any of them voids the approval and asks again. An approval is used once (a replay says already used), it expires after ten minutes, and only your own decision counts as approval - the gateway that runs the call can never approve it.', 'HEALTH: which provider answered last and which are failing.', 'KEYS & LIMITS: add or test a key (it stays on the server, never shown) and set limits. This is where every key lives: brains, image providers and search providers. Each row says how to get its key and links straight to the page that creates it. Limits are per provider: MONTHLY is the hard stop, DAILY only flashes the HUD red when crossed (never blocks). Each brain row also has a PRICING KNOWN switch: ON means JARVIS knows what the provider charges (free tier or published prices) and only a call estimated above ASK ABOVE USD asks first; OFF means every call waits for your approval. Free-tier providers (Groq, Gemini, OpenRouter, Tavily, Cloudflare, Hugging Face, Pollinations) come switched ON by default on a fresh setup; a provider you already set up keeps your choice until you flip it.', 'ORDER: move providers up and down, then SAVE. The next request follows it.', 'CUSTOM PROVIDERS: add your own OpenAI-compatible services here, then their keys live in KEYS & LIMITS and their place in the fallback order in ORDER.', 'AUDIT: every network decision JARVIS made - brain switches, ladder skips, blocked calls - newest first.', 'HEALTH also shows a limits card for every enabled provider, not only the ones with known free-tier numbers. A provider with no chat capability (images or search only) is never offered as the main brain, and SETTINGS says why.', 'Page reads (the web_fetch tool) go through provider-native readers first: Gemini URL context, then Claude web_fetch, in your ORDER, each step written to the audit; JARVIS direct fetch is the final fallback.', 'Place questions (the maps_search tool) use Gemini Grounding with Google Maps: real places with source links, 4,500 requests a month free (the published 5,000 minus a safety margin, one question can spend several), then a hard stop - paid maps would need its own priced approval.', 'Manus as a brain runs as a TASK (it is an agent service, not a chat model): JARVIS waits up to about 40 seconds, and if the task is still running the reply says so honestly with its link, and the answer is reported on your next message. Credits used are the provider\'s own count.', 'Source search (the source_search tool) answers from YOUR OWN indexed sources in a Cloudflare AI Search instance - files or sites you indexed on your Cloudflare account, never open-web search: 950 free queries a month, then a hard stop. Creating the instance and indexing content happens in the Cloudflare dashboard; JARVIS finds the instance automatically.', 'OpenAI paid tools (the openai_web_search and openai_voice tools): OpenAI web search with citations and the gpt-4o-mini-tts voice are PAID. Every use first proposes a priced approval card in WAITING FOR YOU with the estimated cost; the call runs only on APPROVE and the real cost is recorded after. They never join the free search ladder or free voice chain on their own. OpenAI browser use (computer-use-preview) is PLANNED: it needs a stateful execution host, and no mock is shown.'],
    note: 'Gemini is the base. Every switch to another provider is logged and shown on the ROUTE line.',
  },
  access: {
    title: 'ACCESS CENTER',
    what: 'Accounts per provider, with plan, permissions, spend cap and an on/off switch, and which account each feature uses.',
    steps: ['PLANNED, NOT BUILT YET: the screen explains the design and shows nothing to click, so nothing can pretend.', 'What works today: provider keys, spend limits and the provider order live in SETTINGS > PROVIDERS.', 'MAIN BRAIN: one per user account, defaulting to your own Google account. It never borrows another account.', 'ASKING FOR A PERMISSION: a task that needs more stops and shows the exact plan and a short code.'],
    note: 'PLANNED: the Access Center is not built yet. What is real today is in SETTINGS > PROVIDERS, and a real key only goes in through your own Connect flow or a vault form, never in chat.',
  },

  usage: {
    title: 'USAGE',
    what: 'What JARVIS used, per provider and account, and what is left.',
    steps: ['Each row is one account: requests, tokens and spend as the provider reports them.', 'A provider that has not reported shows UNKNOWN, not zero.', 'An empty screen means nothing has been metered yet, not that usage is free.'],
    note: 'Numbers come from the provider only. JARVIS never estimates a cost and shows it as fact.',
  },

  companion: {
    title: 'COMPANION',
    what: 'Pair a phone or computer so JARVIS can run a fixed list of commands on it.',
    steps: ['1 DEVICES: PAIR NEW DEVICE gives a one-time code to enter in the companion app. COMMANDS on a paired device picks which command types it accepts (all on by default); a switched-off command is refused before the queue and the refusal is audited.', '2 NEW COMMAND: pick device and command, fill it in, REQUEST. Nothing runs yet.', '3 QUEUE: every command waits for your APPROVE on its exact payload and expires in 2 minutes. The number on the button is how many wait.'],
  },

  files: {
    title: 'FILES',
    what: 'Your Google Drive (the JARVIS folder by default, the whole Drive once you grant full access in Settings) and a small vault for small files.',
    steps: ['GOOGLE DRIVE: browse folders, the path is on top. Overwrite, move and delete are proposals; deleted files stay in the trash 30 days.', 'Without Drive connected the BIG FILES section stores nothing and says so; older MOCK placeholders from an earlier build stay listed and deletable.', 'VAULT: small files (up to about 500 KB): + ADD FILE, VIEW, DELETE.', 'MEDIA: make images. The providers and their order live in SETTINGS > PROVIDERS > ORDER, in the IMAGES section: one chain you arrange with UP/DOWN, and each provider is used only while its IN CHAIN switch is on. Keys and daily limits for image providers live in SETTINGS > PROVIDERS > KEYS & LIMITS (they stay on the server, never shown again). The request walks your chain: the first provider that answers makes the image, any failure moves to the next, and every step is shown on the result. Free steps cost $0; a paid step runs only because your approval card listed the whole chain with prices, and it must still fit its daily limit. Pollinations is free with no key, but one image per 45 s per IP, a logo, and the prompt becomes a public link. Hugging Face lists no free credits for free accounts. OpenRouter runs only models it lists with a :free variant and records the real cost from the response. OpenAI bills by tokens and shows the real tokens and cost after. REQUEST IMAGE creates an approval for exactly that prompt (also in WAITING FOR YOU); nothing is sent until you approve. A finished image is saved to Drive (folder MEDIA) automatically and you are told; deleting always needs your approval. SAVE TO DEVICE copies a finished image to a paired PC: you type the absolute path, it waits in WAITING FOR YOU, and the write runs only after you approve the exact path (a file already there is replaced). Video is planned, not available.'],
  },

  activity: {
    title: 'ACTIVITY',
    what: 'The real record of what JARVIS did. Nothing here can be edited.',
    steps: ['AUDIT LOG: filter by type, search a word, pick dates, export JSON or CSV.', 'LAST REQUEST: the real steps of your latest request.', 'CONNECTIONS: each provider, last ok and failures in 24 hours.'],
  },

  google: {
    title: 'GOOGLE',
    what: 'Your Google products in one place. Gmail and Calendar, Sheets, Docs, Tasks, Analytics (GA4) and YouTube each have their own switch and permission level; tick several, press SAVE once, and ONE Google consent screen covers them all.',
    steps: ['ONE CHECKLIST, ONE SAVE: Google Drive, Gmail + Calendar, Sheets, Docs, Tasks, Analytics and YouTube sit in the same list (Drive rides in the same consent: tick Drive with any other row and ONE Google screen covers all of it, so a Drive tick is never dropped and you are never asked twice); tick what you want, pick a level for each, press SAVE once and Google opens ONE consent covering everything you ticked, Drive included. CONNECT WITH GOOGLE ticks everything you do not have yet in one press, and DISCONNECT ALL GOOGLE SERVICES switches every Google row off together with one revoke at Google. Gmail + Calendar is one row with two levels: READ ONLY reads mail and events, READ + WRITE + EDIT adds send mail and move mail to trash (the four approved permissions). If Google asks for the sensitive mail permissions on a separate screen, the row shows STEP 2 OF 2 with the rows still missing and one button to ask for them, so nothing is ever left silently unconnected. CHECK EVERY ROW NOW tests each row against Google and shows its real answer and, when a row fails, the exact error Google returned. Reads, creates and edits then run on their own; sending mail, trashing mail and deleting events still ask for your one-tap approval of the exact content.', 'SHEETS, DOCS, TASKS: switch the product on, pick READ ONLY or READ + WRITE + EDIT, press SAVE, and Google asks ONE consent for everything you ticked, each at the level you chose.', 'ANALYTICS is read only: switch on, SAVE, consent. YOUTUBE has READ ONLY and READ + WRITE + EDIT (upload and edit title, description and tags; never delete, never comments).', 'The consent you give covers that product at that level: JARVIS never asks again for a permission a connection already granted. Raising a level opens a fresh consent. Switching a row off deletes its saved access here; rows that came from the same consent share one Google grant, and Google cancels every token the project holds for that account when one is revoked, so nothing is revoked while any other Google connection (Drive included) still lives.'],
    note: 'ANALYTICS in chat: read only (GA4 properties and reports). YOUTUBE in chat: reads your channel, videos and stats; at READ + WRITE + EDIT it can also upload a video from your JARVIS Drive folder (always PRIVATE or UNLISTED) and edit title, description and tags. Making a video PUBLIC always waits for your APPROVE in the NOTIFY bell, one video at a time. No delete, no comments. A connection is bound to ONE channel: for a brand channel, reconnect and pick it at the Google account chooser. Uploads cost 1600 of 10000 daily quota units. ONE-TIME GOOGLE CLOUD STEP: each product also needs its API switched on once in the Google Cloud project that owns the OAuth client (APIs & Services > Library, press ENABLE): Google Sheets API, Google Docs API, Google Tasks API, Google Analytics Data API and Admin API, YouTube Data API v3 (Gmail API and Google Calendar API for mail and calendar). If one is off, JARVIS tells you exactly which API and gives the link. TASKS in chat: once Tasks is connected JARVIS can list your task lists and tasks; at READ + WRITE + EDIT he can also add a task and mark one complete. No delete. DOCS in chat: once Docs is connected JARVIS can read a document; at READ + WRITE + EDIT he can also create one and add text at its end. No delete, replace or share. Give him the document link. SHEETS in chat: once Sheets is connected JARVIS can read cells; at READ + WRITE + EDIT he can also write, append rows and create a spreadsheet, with no extra approval card (your consent covers it). There is no delete, clear or share action. Ask with the sheet link, e.g. "read A1:C10 from this sheet". If Google shows an unverified-app warning, open Advanced and continue: the app is personal and not yet submitted for Google review.',
  },
  prefs: {
    title: 'PREFERENCES',
    what: 'Six sections. Changes wait for SAVE (or DISCARD) in the bar on top, and a save is written to the audit log.',
    steps: ['GENERAL: brain provider, lock after idle, auto-title.', 'DRIVE AND BACKUP: connect Drive, back up, restore (a proposal you approve).', 'GOOGLE: the same products as their own sidebar section.', 'SEARCH AND VOICE: web search and the wake word.', 'EXPORT AND IMPORT: download or load your workspace with a preview.', 'SECURITY AND ABOUT: health check, sign out everywhere, about.'],
    note: 'Keys and tokens are never in backups or exports.',
  },

  audit: {
    title: 'SECURITY & AUDIT',
    what: 'A read-only self check of this app, plus plain-words defensive notes. It is not a penetration test and cannot prove the app is safe.',
    steps: ['SELF SCAN runs the checks and lists each one with what was checked, what was found and how.', 'NOT CHECKED means the check could not run. It is never a pass.', 'KNOWLEDGE explains how attacks unfold and what to check.', 'CHECKLIST is your own tick-list with the scan result beside it.', 'THE SESSION COOKIE IS SIGNED: the value carries a signature made with a key kept in your own store, so a cookie anyone makes up is refused before the app looks anything up. Only a hash of the session token is stored, never the token itself. A write coming from another origin is refused, and the CSRF token is still required on every write. Signing this in cut every older session once, so everyone signs in again once and then stays signed in.'],
    note: 'Free. It calls only this app and changes nothing.',
  },
  guide: {
    title: 'GUIDE',
    what: 'The full manual. Each tab also has a short HOW TO USE on top.',
    steps: ['Type a word to filter the sections.', 'Use the buttons at the top to jump to a section.'],
  },
};
