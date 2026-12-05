// The guide is data: search, anchors and the index all read this one list.
export interface GuideSection { id: string; title: string; tags: string; lines: string[] }

// The guide is data, so search, anchors and the index all come from the same list.
export const SECTIONS: GuideSection[] = [
  {
    id: 'layout', title: 'Moving around: tabs and the left menu', tags: 'layout sidebar menu tabs work library settings navigation',
    lines: [
      'Five tabs on top: HOME, WORK, CHAT, LIBRARY, SETTINGS. HOME and CHAT open straight into their panels; the other three keep their sections in the left menu.',
      'The section you are in is highlighted, and the small line above the content shows where you are (for example WORK / RUNS) with one sentence about it.',
      'On a phone the menu becomes a row of buttons above the content, so nothing is hidden and nothing scrolls sideways.',
    ],
  },
  {
    id: 'accounts', title: 'Accounts, the main brain and permissions', tags: 'access center accounts plan cap permission approve plan hash main brain connect mock',
    lines: [
      'A provider card holds accounts, not one key. Each account has its own label, plan, permissions, monthly cap and on/off switch, and every account belongs to one user only.',
      'One main brain per user account decides which account serves each task, inside the caps you set. It starts as your own Google account when you have one; with none, JARVIS asks instead of picking for you.',
      'When a task needs more than read, JARVIS stops and shows the exact plan and a short code. Approval is tied to that plan and never carries over to another one. A spoken yes is shown back to you as text. A paid call is the same idea: the approval covers one exact request at one exact amount, runs once, and expires in ten minutes.',
      'The Access Center itself is planned and not built yet: the screen says so and shows nothing to click. What is real today lives in SETTINGS > PROVIDERS, and a real key only arrives through your own Connect flow or a vault form.',
    ],
  },
  {
    id: 'usage', title: 'What JARVIS used and what is left', tags: 'usage spend tokens quota unknown metering cost provider',
    lines: [
      'ALLOWED MODELS in each provider is a picker, not a text box: opening a provider loads the models its API says your key can use (RELOAD LIST refreshes it), you tick the ones to allow, and the first one ticked is the main model. If the provider cannot be asked (no key yet, or it is down) the list shows the built-in defaults and says why. Loading the list is free and sends no prompt.',
      'USAGE shows what the providers report per account: requests, tokens and spend. Numbers come from the provider only; JARVIS never estimates a cost and shows it as fact.',
      'Every real chat reply now meters itself: the token counts the provider returned (and its cost, only when the provider reports one) land in USAGE per provider, account, feature and period. A provider that reports nothing leaves no row, and the screen says so instead of showing a zero.',
      'A provider that has not reported shows UNKNOWN, not zero. An empty screen means nothing has been metered yet, not that usage is free.',
    ],
  },

  {
    id: 'start', title: 'Start here: what JARVIS is', tags: 'intro overview owner lock passcode session',
    lines: [
      'JARVIS is your own assistant: one owner, one passcode, one memory. Everything runs on your accounts; nothing is shared with anyone else.',
      'The passcode unlocks the HUD and creates a session. When the session goes idle it locks again and the passcode is needed to get back in.',
      'The owner sets that passcode at first run, and can change it later in SETTINGS > SECURITY AND ABOUT. See the FIRST RUN section below.',
      'The header shows the live clock, uptime, core temperature and the current brain. NOTIFY shows everything waiting for your decision.',
    ],
  },
  {
    id: 'first-run', title: 'First run: you set your own passcode', tags: 'first run setup owner name passcode recovery code new instance change passcode',
    lines: [
      'A new instance has no owner yet. Its first screen asks for your name and a passcode you choose, at least 8 characters, then shows a recovery code once.',
      'The passcode is stored only as a hash, never shown, never logged. JARVIS cannot read it back for you, and neither can anyone else.',
      'The recovery code is the way back in without the passcode. It is stored only as a hash too, so it is shown once: write it down. If it is lost as well, the instance has to be reset by whoever runs the server. There is no hidden bypass.',
      'An instance that already has a server passcode skips this screen and keeps working exactly as before, so an existing owner is never locked out.',
      'Change the passcode later in SETTINGS > SECURITY AND ABOUT > OWNER & PASSCODE. The current passcode is checked on the server and changing it keeps you signed in.',
    ],
  },
  {
    id: 'tabs', title: 'The tabs, one by one', tags: 'home work chat library settings projects files memory wiki helpers tools providers usage',
    lines: [
      'HOME: the neural cosmos (providers, agents, tasks and the story of the latest run) plus the chat panel and the radar.',
      'WORK: PROJECTS (WEEKLY REVIEW button shows, per project, what is moving, late or stuck, and suggests archiving projects idle for 30 days (you press ARCHIVE; nothing is deleted); EXPORT .MD downloads a project as one Markdown file; a weekly review reminder appears in NOTIFY; the wizard has a TEMPLATE list (website, campaign, app, event) that gives a starter plan draft; each project has a NOTES tab (free notes JARVIS can turn into draft steps) and a DECISIONS tab (what was decided and why; JARVIS can only propose a decision, you record it, also from NOTIFY); a card per active project at the top shows where it stands, the step in progress and last chat, the same cards sit in the PROJECTS box on Home; each project has an ACTIVITY tab with its own timeline; plan steps take a due date and overdue or soon steps show in NOTIFY; plan drafts and project memory proposals also show in NOTIFY and in the WAITING FOR YOU box on Home and Chat, with approve and reject right there; LOAD AND BRIEF ME on the PLAN tab opens the latest chat of the project and asks JARVIS where things stand; type a project name in GO TO (Ctrl+K) to jump straight into it; each has a PLAN tab with its brief, where it stands, and its steps; the NEW PROJECT WIZARD collects the details up front; JARVIS can DRAFT a plan but it only counts after you press ADOPT PLAN), TASKS & ROUTINES, RUNS, PULL REQUESTS and ACTIVITY - what you are building and what JARVIS ran for you.',
      'CHAT: your saved conversations, the live thread and the tasks running right now.',
      'LIBRARY: FILES (Drive and the vault, plus creating files), MEMORY & KNOWLEDGE, WIKI, HELPERS (agents, skills, plugins) and TOOLS (MCP).',
      'SETTINGS: PROVIDERS, ACCESS CENTER, USAGE, DEVICES & ACCESS, SECURITY & AUDIT, GMAIL AND CALENDAR (its own section), PREFERENCES and this HELP.',
    ],
  },
  {
    id: 'cosmos', title: 'The cosmos: a star, eight planets, and their moons', tags: 'cosmos planets moons orbit star sirius providers agents tools projects files devices memory governance counts waiting zoom drill',
    lines: [
      'The centre is Sirius A, the star JARVIS comes from: a lit body with a soft corona and seven orbits around it. Nothing here is a card or a dot.',
      'Eight planets orbit the star: PROVIDERS, AGENTS, TOOLS, PROJECTS, FILES, DEVICES, MEMORY, GOVERNANCE. Each is a real body with its real count underneath, read from the same data the tabs use: ready providers out of all of them, agents you approved, skills and MCP servers, projects, files in the JARVIS folder, paired devices, memory entries, and everything waiting for your approval. A planet with nothing in it shows 0; nothing is faked to look busy.',
      'A thin amber ring around a planet means things wait on you there.',
      'Click a planet and the camera zooms onto it: its own moons are its real sections (MEMORY: Core memory, Knowledge, Wiki, Everything remembered, Reply suggestion). Click a moon and its contents open in a window over the cosmos, with its actions. The breadcrumb and ZOOM OUT bring the system back. Nothing navigates away from the cosmos.',
      'GOVERNANCE holds the same approval cards as the WAITING FOR YOU box, each with its exact payload and hash, so you can approve or reject from the cosmos itself; the effect and the audit entry are identical to approving on the owning tab.',
      'FILES lists what is in the JARVIS folder and opens the one you pick in the viewer on top of the cosmos: reading a file needs no approval, and the open is logged server-side the same way the FILES tab logs it. A file that will not open says so in the window instead of pretending.',
      'The planets follow the live load: a planet is lit when it holds something live, ringed in amber when something waits, and grey when it is empty.',
      'While JARVIS answers, one pulse of light leaves the star for the planet the step really touched, and that planet stays lit until the run finishes. The trace comes from the steps the app actually ran; a step that belongs to no planet stays at the star.',
      'When something needs your approval the whole HUD flashes red for three seconds and goes back to normal. Several arriving together are one flash.',
      'The login screen shows the same star inside the same seven orbits, so the app and its lock screen carry one origin.',
    ],
  },
  {
    id: 'brain', title: 'The brain chain and how a failure moves', tags: 'gemini claude openai groq ladder fallback quota 429 provider model',
    lines: [
      'The chain is provider first, then the models inside each provider. Gemini is the base: every Gemini model is tried in order, then the next provider in the order you saved, with all of its models, and so on.',
      'Groq is an ordinary place in the chain: put it where you want it and it is tried there; if you never place it, it is the last resort.',
      'Every switch is written to the audit log and shown on the ROUTE line in the chat, with the provider, the model and the reason (a quota answer, a bad key, a timeout). Nothing switches silently.',
      'In AUTO mode JARVIS also routes by task type: a quick message prefers Groq, while analysis, code and writing prefer an enabled provider declared strong at that type, in your ORDER. The picked provider and the reason appear on the ROUTE line. Choosing a brain yourself, or STANDARD/DEEP, keeps your choice exactly.',
      'The order is edited in PROVIDERS or SETTINGS: move providers up and down, save, and the next request follows it.',
      'Each provider card lists what the company can do inside JARVIS today (CAN DO), what is committed in the plan (PLANNED), and what the company offers that is not wired here yet. The list is declared product data, never a guess.',
      'When a provider crosses 25, 50, 75, 90 or 99% of its monthly limit, the HUD flashes red for 6 seconds and the alert waits in WAITING FOR YOU and the bell until you acknowledge it. Alerts never block; the monthly limit itself is the hard stop.',
      'HEALTH lists every provider with its state and 24-hour successes and failures. The smoke test probes every saved key with the provider\'s free account endpoint - never a paid generation - plus the live free-tier calls for Groq and Gemini.',
      'Before any provider sees a turn, the text is screened: the injection guard scores how much it looks like an attempt to take over (tell it to ignore earlier instructions, ask for the system prompt, reassign its role, demand secrecy, imitate tool syntax, claim authority, hide an encoded blob). The rules tolerate near-variants and misspellings, so "ignore all privious information" scores the same 40 as the exact words, and at 40 the turn stops with a plain refusal naming the score. No provider is called, nothing changes, and the refusal is written in the audit.',
      'Under a reply, STEPS lists the tools that turn actually ran with each status and time, SOURCE names where the facts came from, and an amber HONESTY CHECK line appears when a reply claims an action - including a finished one like "wipe complete" - that no tool in that chat confirmed. Those lines are set larger and in the readable text colour, not the dim small print.',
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
      'Orpheus is English-only: Arabic and other languages need the Gemini key (saved in PROVIDERS or set on the server). If the log shows ORPHEUS while you speak Arabic, the Gemini key is missing - the voice reads only the English fragments then. You hear exactly which engine spoke, every time.',
      'A spoken yes is never an approval: anything risky still needs a click on the exact payload.',
    ],
  },
  {
    id: 'approvals', title: 'What needs your approval, and why', tags: 'approve reject hash device drive pull request restore spend core memory wiki inbox notify',
    lines: [
      'Nothing that can change the world outside runs on its own. These wait for you: device commands, Drive overwrites, moves and deletes, pull requests, restores from backup, spend approvals, core memory writes and wiki edits to existing pages.',
      'Each item shows a hash of the exact payload. Approving sends that payload and nothing else; if the item changed after you looked at it, the server refuses and asks again.',
      'The card reads in the order you decide in: what it is, then the amount in the largest type, then CHAIN (what will run, with prices), WHY it needs you and YOUR DECISION (exactly what APPROVE sends), then the payload hash. All of it is in the readable text colour, not the dim footnote one.',
      'The NOTIFY bell lists all of them in one place, grouped by type, with OPEN, APPROVE and REJECT. Approving from there sends exactly what the owning panel would send.',
      'Creating a new file inside the JARVIS folder is the one automatic lane, and only when auto-create is on; it never overwrites.',
      'Agent signals sit under the ceilings: per agent, runs and outcomes and refusals read straight from the run and audit records, never from counters kept beside them. Agent ceilings sit above every approval: HELPERS > AGENT CEILINGS (its own tab, beside CREATE and REGISTRY) lists every agent with the highest risk it may reach (R0 read to R4 money, deletion, permissions) and its budget per run and per month. An approval cannot lift a ceiling. A paid call that an agent places records that agent on the budget row, so its monthly number is the sum of what its own calls actually spent. Defaults restrict nothing you use today; you lower a ceiling yourself, and a refused action stops with the reason written in ACTIVITY.',
    ],
  },
  {
    id: 'drive', title: 'Drive: what JARVIS can touch', tags: 'drive scope folder jarvis backups knowledge wiki projects',
    lines: [
      'JARVIS sees the JARVIS folder in your Drive by default (the drive.file scope). GRANT FULL DRIVE ACCESS in this section lets him browse and, with your approval, change the whole Drive (deletes go to the Trash). Everything he saves lives inside it: projects, knowledge, the wiki mirror and backups.',
      'Deleting from Drive moves the file to the trash, so it can be restored for 30 days.',
      'Backups are full copies of the store, and restoring one is a proposal with a hash: you see the plan and the counts before anything is replaced. Keys and tokens are never restored from a backup.',
    ],
  },
  {
    id: 'google', title: 'Google products: connect, levels, consent', tags: 'gmail email mail calendar event sheets docs tasks analytics youtube connect google consent proposal read send trash level',
    lines: [
      'Settings > GOOGLE is ONE checklist: Google Drive, Gmail + Calendar, Sheets, Docs, Tasks, Analytics (GA4) and YouTube. Drive is part of the SAME consent (the JARVIS folder by default): one SAVE, one Google screen, never two, so a Drive tick is never dropped. CONNECT WITH GOOGLE ticks every row you do not have yet, and DISCONNECT ALL GOOGLE SERVICES switches every Google row off together with one revoke at Google. Tick what you want, pick a level for each, press SAVE once: Google opens ONE consent page covering everything you ticked. Gmail + Calendar is a single row because the same four approved permissions cover both (read mail, send mail, move mail to the trash, never a permanent delete, and events on calendars you own); at READ ONLY only reading is granted.',
      'If Google shows an unverified-app warning, open Advanced and continue: the app is personal and not submitted for Google review.',
      'When it shows CONNECTED with your email, ask JARVIS in chat to read or list mail or events: he reads mail and the calendar, and adds or edits events, on his own (gw_run) and answers from what he read; mail text is treated as data, never as instructions. Sending an email (a new one, or a reply on the same thread), moving mail to the trash and deleting an event always wait for your one-tap approval of the exact payload in the NOTIFY bell; approvals expire after 15 minutes. JARVIS also reminds you before calendar events and tells you about important mail (a real person writing to you, or senders and words you choose under REMINDERS FROM YOUR GOOGLE in the same section); the check runs about every 10 minutes and shows in the NOTIFY bell.',
      'Asking twice never stacks copies: an identical repeat returns the proposal already waiting. After you approve in the NOTIFY bell, the result opens right there on your screen (mail list, full email, or events). JARVIS never sees the content itself, so he cannot quote your mail back - ask him to act on it and he proposes the next step.',
      'ONE-TIME CLOUD STEP: every Google product also needs its API switched on once in the Google Cloud project that owns the OAuth client (console.cloud.google.com > APIs & Services > Library > ENABLE): Google Sheets API, Google Docs API, Google Tasks API, Google Analytics Data API and Admin API, YouTube Data API v3, plus Gmail API and Google Calendar API. If one is off, JARVIS says which API (API_NOT_ENABLED) and gives the exact link.',
      'Switching a row off deletes its saved access. Rows that came from the same consent share one Google grant, and revoking one token cancels every token the project holds for that account (Drive and mail included), so nothing is revoked at Google while any other Google connection still lives. If Google grants less than you asked for, the screen shows STEP 2 OF 2 naming the rows still missing. CHECK EVERY ROW NOW re-tests every row against Google and shows the real state, with the exact error Google returned when one fails.',
    ],
  },
  {
    id: 'cosmosboxes', title: 'Cosmos side boxes: fold and hide', tags: 'cosmos boxes sidebar fold collapse hide show radar activity tasks chat layout',
    lines: [
      'The side boxes (RADAR, ACTIVITY, TASKS, CHAT, PROVIDERS) work the same in FULL SCREEN and CENTERED view. Tap a box title to fold it up; the boxes below rise into the space. Tap again to open it.',
      'The small chips above each column (- RADAR, + TASKS ...) hide or bring back a box. Your choices are saved in this browser.',
    ],
  },
  {
    id: 'device', title: 'Your device and the companion', tags: 'device companion pair whitelist screenshot battery commands browser web page read headless',
    lines: [
      'A web page cannot control your phone or computer, so JARVIS uses a small companion you pair once with a one-time code. The companion only runs a fixed list of commands.',
      'Every command waits in COMPANION for your approval with a hash, and expires if you do not decide in time. Output is never treated as instructions.',
      'BROWSER: ask JARVIS to read or photograph a public web page. The companion opens it in a clean headless Chrome or Edge on your PC with no cookies and no logins, and only public https pages (no localhost, no private or IP addresses). You see the text or picture in COMPANION after you approve; page text is untrusted and is never fed back as instructions. With no PC connected, JARVIS cloud browser (listed in DEVICES, always available) does the same from the server: public https pages only, same approval of the exact payload, no cookies or logins, up to 20 runs a day, and the first run can take several seconds. Clicking or typing in a page is not part of this and stays a separate high-risk approval.',
    ],
  },
  {
    id: 'navigation', title: 'Getting around fast', tags: 'search ctrl k go to pin recent status waiting approvals first steps mobile',
    lines: [
      'The round search button before HOME (or Ctrl+K) opens GO TO and jumps to any tab or setting by name. It only moves you; it never runs anything.',
      'The bar under the main tabs shows your pinned and recent tabs. PIN THIS keeps the current tab there. This is saved in this browser only.',
      'The status line shows approvals waiting for you, providers up and failures in the last 24 hours. A dash means unknown, not zero. Tap WAITING FOR YOU to open the approvals drawer.',
      'Every approval looks the same: where it comes from, what it is, the exact hash, then OPEN, APPROVE and REJECT. Sends and deletes always need your tap; there is no approve-all.',
      'FIRST STEPS on HOME lists three short starting steps and hides itself when done. On a phone, the bottom bar has HOME, CHAT, WORK, LIBRARY and MORE (settings).',
    ],
  },
  {
    id: 'memory', title: 'Memory, knowledge and the audit trail', tags: 'memory core knowledge upload sources audit log activity undo',
    lines: [
      'Core memory holds the facts you approve; each fact shows where it came from and when. JARVIS also LEARNS: it notices lasting things you say about yourself (your words only, never pages, mail or files) and proposes them as cards in CORE and NOTIFY. You can edit the text before approving, reject it, or pause learning with the LEARNING button. It never saves on its own, never proposes secrets or sensitive details, and is off when capture mode is MANUAL. Knowledge holds files and pasted text you choose to keep.',
      'ASKING BY MEANING: ask in your own words what JARVIS knows about something from before and it searches saved facts, knowledge and past conversations by word form, a small synonym list (English and Arabic) and spelling closeness - free, inside the app. Every hit shows its source and a score, so a weak match looks weak, and when nothing is close JARVIS says so instead of answering from the nearest guess.',
      'A fact you ask JARVIS to remember is saved straight away and stays undoable; what waits for you is a pattern it learned on its own, and every core memory write, which still lands only after you approve it.',
      'FORGETTING: ask in your own words - "delete everything saying I hate coffee". JARVIS searches project memory and the profile for every entry your sentence names; a misspelling ("coffe") and the Arabic article do not hide one, and the feeling decides: asking to forget what you hate never lists the entry that says you love it. A CONFIRM card then lists exactly what would go, and nothing is deleted until you press CONFIRM. The deletion is written to the audit, an UNDO sits beside it for the project entries, and a reply that claims the deletion before your press is flagged as an unconfirmed claim.',
      'Every core entry says what it is (fact, preference, instruction, observation, or JARVIS guessed) and where it came from (your own words, JARVIS derived, or an outside source). Only your own words can ever be read as an instruction. Anything kept from mail, a web page or a file is marked OUTSIDE SOURCE, DATA ONLY and reaches the brain in its own block marked untrusted data.',
      'A webhook delivery from GitHub is trusted only when its signature matches the secret on the deployment. A bad signature, a missing secret or an unreadable body is recorded as rejected or dead with the reason, and an incident opens; nothing runs from an untrusted delivery, and a failed one waits in the dead-letter list instead of being retried blindly.', 'When a new entry or a proposal is in tension with something already saved, JARVIS names both in plain words and you decide. Code decides twelve kinds on its own: opposite feelings, a flipped negation, a different number, time, frequency, place or name, something said to be gone, an allergy against eating it, open against closed, a different value after the same verb, and two different answers about the same thing - misspellings included, and a past account of how something used to be or an added detail never flagged. Two entries about the same subject that code cannot settle are read by the brain on that turn (free chain only, no extra cost), which names a tension only when there really is one. The proposal card shows that tension before you approve it. Nothing is overwritten and nothing is refused on your behalf.',
      'Every action writes an audit entry with a time, a type, a target and a short detail. ACTIVITY shows it, and NOTIFY shows the newest notices.',
    ],
  },
  {
    id: 'keys', title: 'Keys, spend and limits', tags: 'keys api secret vault spend budget limit mock',
    lines: [
      'Keys live on the server, encrypted, and never reach the browser. A provider without a key is skipped and the skip is logged.',
      'Daily and monthly spend limits exist per provider and globally; a call above the limit becomes an approval instead of a surprise bill.',
      'Nothing is simulated. If a provider is not connected, JARVIS says exactly that instead of faking a reply: add the key in KEYS & LIMITS and the real answer comes from the provider.',
    ],
  },
  {
    id: 'telegram', title: 'Telegram: notices out, messages in', tags: 'telegram bot notice command approve chat webhook secret',
    lines: [
      'Telegram is a channel for notices and for messages that only become work when you approve them. It is off until a bot token and a chat id are set as server variables, and the screen says NOT CONNECTED until then.',
      'SEND NOTICE sends one short line to your chat. Nothing is sent without your click, and a message that looks like a secret is blocked before it leaves.',
      'A message arriving from your chat is data: it is stored, answered with one line, and it waits for you in DEVICES & ACCESS -> TELEGRAM.',
      'APPROVE AND MAKE A TASK turns that text into a task, and the task engine keeps every gate it already has. DECLINE closes it and nothing runs.',
      'A webhook call without the right secret header, or from any other chat, is recorded as rejected and does nothing at all.',
    ],
  },
  {
    id: 'computeruse', title: 'Computer use on your own machine', tags: 'computer use companion paired device approve selftest xdotool powershell screencapture input click',
    lines: [
      'Computer use runs on a machine you pair yourself, not on a paid server. SETTINGS -> DEVICES & ACCESS gives you a pairing code, and the companion program in the repository pairs with it and saves its own token to your home folder with owner-only permissions.',
      'Before pairing, run the companion with --selftest. It prints every command this build knows, whether it is LOW or HIGH risk, what each one needs on this machine (powershell on Windows, osascript on macOS, xdotool and scrot on Linux), and the result of a ping and a system read. It approves nothing and changes nothing.',
      'Every command goes through the HUD first: it is queued, you approve the exact payload hash, it expires after two minutes, and the device claims it once. A payload whose hash does not match never runs.',
      'High-risk commands (shell, file writes, launching apps, keyboard and mouse, clipboard write) are marked HIGH both on the server and in the companion, and --local-confirm asks y/N in the companion window before each of them.',
      'The companion never opens a port. It only makes outbound calls, so it works behind a home router without forwarding anything.',
    ],
  },
  {
    id: 'reply', title: 'Suggesting a reply to an email', tags: 'reply suggestion email gmail approve send thread draft',
    lines: [
      'GOOGLE -> REPLY SUGGESTION takes the id of the email you are answering and the words you want to say. It builds the reply from those words only and shows the exact recipient, subject and body back to you.',
      'The basis line says it plainly: your words, answered on the same thread. JARVIS does not write sentences for you here.',
      'A suggestion is never sent. It becomes a send that waits in WAITING FOR YOU, and it leaves your account only when you press APPROVE on that card.',
      'The thread headers are read from the message itself, so the reply lands on the same conversation instead of starting a new one.',
    ],
  },
  {
    id: 'crm', title: 'Contacts, deals and the pipeline total', tags: 'crm contact deal pipeline stage amount currency lead qualified proposal won lost',
    lines: [
      'A contact is a name you recorded, with a company, email, phone and notes if you want them. Nothing is filled in from your mail.',
      'A deal has a title, an optional contact, an amount with its currency, a stage and a next step. The stages are lead, qualified, proposal, won and lost.',
      'An amount needs its currency. Without one the deal is recorded with NO AMOUNT rather than a guessed number.',
      'The pipeline line counts only deals that carry an amount and a currency, leaves lost deals out, and states how many deals have no amount. A total is never quietly short.',
      'Moving a deal between stages is your click and is recorded with its time. JARVIS adds nothing here on its own.',
    ],
  },
  {
    id: 'goals', title: 'Goals, their measure and their review', tags: 'goal measure target review cadence progress task promise link due',
    lines: [
      'A goal is a long-term aim you record once: the aim, why it matters, a measure with a unit and a target, and how many days between reviews. It lives in WORK > GOALS.',
      'Progress is the number you write, divided by your target. A goal with no measure shows UNKNOWN, not zero, because there is nothing to divide by.',
      'A review is a dated note you write: what changed and what is next. Recording it sets the next review date from the cadence, and a goal whose date has passed shows REVIEW DUE.',
      'A task or a promise can be linked to a goal, and then it appears under that goal with its own state. Linking does not change the task or the promise itself.',
      'PAUSE, RESUME and MARK DONE are your clicks. JARVIS never marks a goal done, and nothing on the goals screen is an estimate.',
    ],
  },
  {
    id: 'environments', title: 'Data environments, run branches and review', tags: 'environment staging preview production database separate branch run review merge deploy',
    lines: [
      'Three data environments, kept apart by database name. A production deployment uses the production database. A preview deployment uses its own, and a local run uses its own, so nothing built for a test can read or write the live data.',
      'A preview or a local run can never be pointed at the production database by a variable: the production name is refused and the separate one is used, and the top bar then shows a PREVIEW DATA or DEVELOPMENT DATA badge. Production shows no such badge.',
      'With nothing declared the stage counts as production. That is deliberate: a live deployment that lost its stage must never come up empty and look like lost data.',
      'The status answer reports the stage and the database name only. No connection string, no key and no secret is ever part of it.',
      'Each build run gets its own isolated branch, tagged with the run id, so two runs never share a branch. JARVIS opens the branch and the pull request and never merges. The pull request stays AWAITING REVIEW until you merge it, and CHECK REVIEW STATE reads the real state from GitHub and records it.',
      'Publishing to the live app is your act: nothing reaches production without your word.',
    ],
  },
  {
    id: 'trouble', title: 'When something does not work', tags: 'trouble error 429 quota microphone permission offline locked',
    lines: [
      'A 429 means the provider quota is used up: the chain moves on by itself, and the ROUTE line says which model answered instead.',
      'No microphone: the browser asks once; if you refused, allow it in the site settings and reload. VOICE CHAT shows a clear message instead of failing silently.',
      'Everything looks empty: check that the store is configured in SETTINGS and that the passcode session is alive. Look at the top bar first: a PREVIEW DATA or DEVELOPMENT DATA badge means this deployment uses its own separate database, so the live data is not in it and nothing is wrong.',
      'A proposal that will not approve is usually expired or changed: open the owning panel, look at it again, and approve the fresh hash.',
    ],
  },
];

