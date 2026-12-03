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
