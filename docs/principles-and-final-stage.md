# Plan-wide principles and the final stage (approved 2026-12-04)

## Principle 1: new capabilities are defaults, and JARVIS knows them
Every capability we build is part of JARVIS's defaults. JARVIS's own self-knowledge (src/lib/help.ts, src/lib/guide.ts and
the capability notes in api/chat.ts) must always cover everything it can currently do. A feature is not done until its
help, guide and capability note entries ship with it, and tests pin them.
Elyon: "جارفيز لازم يعرف كل قدراته الجديده وكل حاجه هتكون فال defult".

## Principle 2: access guidance
When a user asks for something JARVIS can do but lacks access for (a missing scope, a connection not made, an API not
enabled), JARVIS proactively guides that user, step by step and with full details, through the easiest path to grant the
access. The API_NOT_ENABLED message (exact API, project, direct link) is the first instance; this is now a general rule in
the model's guidance. JARVIS never asks for secrets in chat and never grants itself access: the user presses Connect and
completes consent themselves.

## Capability list addition: reverse engineering (Elyon, Dec 4)
Reverse engineering with evidence is a required JARVIS capability (web/JS targets without REA; native, binary, firmware and Android targets via runner-class tooling; REA is one deferred engine). Full text, scope rules and the untrusted-content rule: docs/stage-rea-optional.md. As a default capability it ships with help, guide and capability-note text.

## Public / beta access rule (Elyon, Dec 4)
Context: his JARVIS birth announcement drew attention and a stranger asked for "a copy". Decision: not now; wait for the new suit.

Rule:
- Public or beta access means a CLEAN-BIRTH instance per user: no trace of his data, keys, Drive, mail or channels. Invite-based onboarding. Separate deployments (one per user), each with its own storage, secrets and Google/Microsoft consent.
- The current build is single-user. It must never be handed out as a "copy": no repo access, no deployment access, no exported data or env, no shared accounts.
- The clean-birth stage below is therefore the GATE for anyone else using JARVIS. Its place near the end of the plan has a real purpose: nobody else gets JARVIS before it passes (including its pre-wipe inventory and check that nothing of his remains).
- Each new user presses Connect and consents themselves; nothing is pre-seeded for them (existing principle).
No implementation yet.

## Final stage: CLEAN-BIRTH DEPLOY
Status: APPROVED, triggered ONLY by Elyon's explicit instruction at that time. Never started on inference.
At the end of the plan, when he gives the word, we wipe all JARVIS user data and redeploy as if he were a brand-new user,
with everything built so far as core defaults (agents as drafts, base skills approved, empty memory, no connections).
Because this deletes data it needs his exact go-ahead on the day, a pre-wipe check of what exactly will be removed (and what
stays, such as the repository and deployment settings), and an export or backup offer first. Nothing is wiped before that.
