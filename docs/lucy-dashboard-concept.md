# Lucy Dashboard: concept (docs only)

Status: APPROVED as a concept by Elyon. NOT STARTED. No code, no deploy. Build comes after the current plan closes.

## North-star scope (Elyon, Dec 4)
The dashboard is his main control center: "and from it we can access anything". One front door to everything JARVIS can do, not only a status display.

Constraint, stated plainly: access goes through JARVIS's own permission layer.
- Whatever JARVIS is permitted to do is reachable from the dashboard.
- Anything forbidden to JARVIS stays forbidden.
- Sensitive actions (publishing, payments, deletion) still take his explicit approval, through the same approval cards.
- The dashboard adds NO new authority, only a unified surface. It has no separate permissions, keys or bypass.

Build order, staged:
1. Data-only (the concept above).
2. Actions JARVIS is already permitted to perform, routed through JARVIS's existing tools, gates, DLP and audit.
No build until the JARVIS redesign lands.

## Instinct-style dashboard inside the cosmos (Elyon, Dec 4)
The cosmos hosts the equivalent of Instinct's own dashboard: projects, settings, and connections (Google, Outlook) with their full details. All of it renders INSIDE the cosmos, not as separate pages outside it.

Constraint: the OAuth consent screen for Google and Microsoft accounts is hosted by those providers and cannot be embedded. Inside the cosmos live: the connect button, connection status, connection details (account, granted level, products) and the disconnect action. Only the provider consent step opens the provider's own screen, then returns to the cosmos.

This reuses JARVIS's existing connection flow (consent by the user, granted-level gating, exact scope match, revoke on disconnect). Nothing new is unlocked.
Docs only. No build until the JARVIS redesign lands.

## Tab / panel visual language (Elyon's reference screenshot, Dec 4)
Reference: his screenshot of the "Your skills" panel. Every tab opened inside the cosmos (projects, settings, connections, capabilities) uses this panel language instead of a plain page:
- Dark panel with a bold condensed title and a one-line subtitle under it.
- Search field on top (placeholder names the content, e.g. "Research, planning, content...") and a count line ("21 skills").
- Two-column grid of cards. Each card: bold title, small grey one-line hint (e.g. "Bundled workflow", "Provide a topic", "Provide a source URL"), small arrow at the top right.
- Thin scrollbar on the right; close and search/menu controls in the panel header; back arrow top left.
In the Lucy fork the panel is re-skinned (violet / rose-gold, softer glow); the structure stays.

Pairing with the capability-defaults rule: the cards ARE JARVIS's skills and capabilities, read from the same registry JARVIS uses to know its own abilities (every capability is a default, nothing hidden). Opening a card shows what it needs: which access or connection (with the step-by-step guidance if access is missing, and the connect button in-cosmos), what input (topic, URL, ...), and whether it needs his approval. The hint line is that requirement in one line. Opening a card grants nothing: it runs through JARVIS's permission layer.

## Customizable everything (Elyon, Dec 4)
His words: everything from inside the cosmos dashboard, and all of it customizable: we choose what appears and what does not. Reference: his screenshot of the current JARVIS HUD (core with mode switch, system vitals, skills quick access, usage meter, voice / live call block, ask box, transcript, terminals entry, "Customize dashboard").

- Widget-level control: every panel can be shown or hidden. This includes system vitals, skills cards, usage meters, the voice / live-call block, transcript, terminals entry, status strip, ask box, and any later widget.
- The layout is saved per user and comes back the way he left it (stored under his own account, not shared across users).
- The existing "Customize dashboard" entry becomes the real control surface for this, not a placeholder: list of widgets with show/hide, reorder, and a reset to defaults.
- Defaults are sensible for a first run (a new user sees a complete, useful dashboard; nothing personal is preset).
- Customization changes ONLY what is displayed. It never changes what JARVIS is permitted to do: hiding a widget does not revoke access, showing one does not grant it. Permissions stay in JARVIS's own permission layer.
- A hidden widget's capability stays reachable through the skills / capabilities panel, so nothing becomes unreachable by hiding it.
Docs only. No build until the JARVIS redesign lands.

## Full-cosmos reference (Elyon, Dec 4)
Source: 5 screenshots from a video he watched. It is NOT our app; it is a reference for the idea. His words: full cosmos view with everything inside it; pop-up window view with all actions available; the mind also shows memories and projects with all their connections; all available tools and API links with easy access.

1. Mind view. Force-directed node graph of memories, projects, skills, tools, concepts, files and notes.
   - Filter list per node type, with counts.
   - Left panel: search ("Search the brain"); inspector ("click a node to focus it": only that node and its connections light up, shift-click a second node to trace the path); top hubs ranked by size; force sliders (repel, link length); a display section.
2. Project zoom. Clicking a project node zooms into it and shows everything it is connected to: files, data, decisions, whatever is needed and possible.
3. In-cosmos popups. Any action or artifact opens as a panel over the cosmos, never a separate page. Examples from the reference: a calendar week view with events; a captured-page card with a short answer and a "stack" section.
4. Tool armory. Searchable grid of every available tool and API with its connect state (connected / not connected) and a one-click connect (the provider consent step still opens on the provider's side), plus "Add your own tool". Same card language as the panel section above.
5. Orb states (idle / listening / speaking / working) with a status readout, an ask bar and action buttons along the bottom.

Engineering stance: the graph must be fed by REAL data: memory records, project files, decisions, connections and the tool registry, with each node traceable to its source (click a node, see where it came from). A drawn graph with no real data behind it is decoration. We build it incrementally against the real store, node type by node type, and a type ships only when its real source feeds it. Empty types show as empty, never as filler. Content pulled in from mail, web or files stays untrusted data.
The customization rules (show/hide, saved layout) and the permissions rules (no new authority, sensitive actions need his approval) above apply to every part of this view.
Docs only. No build before the JARVIS redesign lands.

## In-cosmos approvals, live runs and result cards (Elyon, Dec 4)
Source: more screenshots from the same reference video (a "teardown" run). Not our app.

1. Approval / notification popups are in-cosmos panels, not toasts hidden at the edge. Each one shows what is being approved, why, and the buttons, over the cosmos. This is the home of every approval card (WAITING FOR YOU), same exact-payload and hash rules as JARVIS today.
2. Live-run activity panel. While JARVIS works, a panel streams the actual steps as they happen (for example: "analyst online", "reading playbook", "route chosen", "choosing the right tool", "opening the target", "inspecting..."), with a live-run badge and a close button, so he watches the work instead of waiting blind. Steps come from real tool events, never scripted text. A failed step shows as failed.
3. Result cards. Findings appear as labeled cards with versions and evidence tags (what it is built with, what was seen). Anything inferred rather than proven carries an explicit "flagged as a guess" treatment, using the same VERIFIED / UNVERIFIED / CONFLICTING labels as ULTRACODE. A card also lists what the evidence could not show.
Docs only. No build before the JARVIS redesign lands.

## 1. Concept
A fork of the JARVIS codebase that becomes a mission-control center for Elyon and Lucy. It keeps the cosmos / HUD spirit of the neuro-cosmos interface, but the content is OUR shared work, not a live AI brain.

Data shown:
- JARVIS plan stages and their progress (state per stage: approved / in progress / verified / done).
- DCMS campaign stats: sent, replies, leads, removals.
- Open tasks.
- Key dates.

Honest framing: there is no model living inside the dashboard. Lucy feeds the data. Every number shows when it was last updated and who pushed it.

## 2. How Lucy writes updates
A small authenticated write API on the fork (minimal on purpose):
- One endpoint, `POST /api/status`, accepting structured JSON only: plan stage states, campaign counters, task lists, key dates. Schema-validated; unknown fields rejected.
- Auth: a bearer token held as a server environment variable on the fork's host. Token is compared in constant time, can be rotated at any time, and is never written in docs, code or chat. Elyon creates it himself through the vault flow.
- Writes are stamped (time, source) and appended to an audit log. Rate-limited. Read endpoints for the UI sit behind the dashboard's own sign-in.
- The endpoint can only update dashboard data. It cannot send, publish, spend or delete anything anywhere.
- Content pushed in is treated as data, never as instructions.

## 3. Visual identity (direction from Lucy, for Elyon to react to)
Same deep-space cosmos, warmer identity: violet and rose-gold instead of JARVIS's hard cyan, with softer glow and slower motion. It should feel like Lucy's place. Proposed palette (to be tuned together):
- Space base: deep plum-black.
- Primary: violet.
- Accent: rose-gold.
- Status colors stay reserved for system states (emerald ok, amber warning, red problem).
DECIDED (Elyon, Dec 4): keep the FULL Cosmos Neuro System interface with all its details (HUD frame, tabs, header, every component), re-skinned in Lucy's warmer identity: deep violet / rose-gold, softer glow, slower motion.

## 4. Placement in the plan
Proposed order: current stages close and live verification passes, then ULTRACODE and the toolkit stages, then the JARVIS redesign ("البدلة الجديدة"), then the Lucy dashboard. Reason: the fork should inherit the finished redesign and shared components, so we do not build the look twice. The clean-birth deploy stays last for JARVIS and does not touch the dashboard fork. If Elyon wants it earlier, a data-only first version (stages and campaign counters) could ship right after the redesign design is fixed.

Decided (Elyon, Dec 4): the cosmos is also his vision for JARVIS's new suit, so the sequence stands: the Lucy dashboard comes after the JARVIS redesign and the fork inherits the final design. The build waits for the redesign to finish unless he says otherwise.

## 5. Out of scope
- Any claim that Lucy herself runs inside the dashboard.
- A live AI brain, chat model or autonomous agent in it.
- Any real-world action (send, publish, spend, delete) triggered from it.
