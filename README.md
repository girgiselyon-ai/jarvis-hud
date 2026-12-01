# JARVIS HUD (Elyon Edition)

Personal AI operations HUD. Frontend: React + Vite. Server: Vercel functions + MongoDB. Production deploys from `main`; build work happens on `work`.

## Standing product rule: paid AND free (Elyon, 2026-12-01)

JARVIS is built for paid AND free tiers. Every change must honor both:

- Free keys stay fully functional and honest: shared-brain calls queue and wait (honoring retryAfter) instead of hammering 429s, and waiting work is shown as waiting, never hidden or faked.
- Paid/provisioned keys are never artificially capped: concurrency and model choices are user settings, not hardcoded free-tier assumptions.
- The concurrency cap (MAX PARALLEL in the runner panel, 1-11) is the user's setting. Raising it never enables spend.
- Spend gates (explicit approvals, dailySpendLimitUsd, paidExecutionRequiresApproval) stay exactly as they are unless Elyon approves a change in text.
- No paid provider is wired until Elyon approves the provider and the cost cap. No new OAuth scopes without an approved step.

## Standing product principle: the Cosmos is JARVIS's neural network (Elyon, 2026-12-01)

Elyon considers the Cosmos the neural network of JARVIS's mind: it must be a real visualization of everything the system actually does, down to the finest detail, from the instant a prompt is submitted (intake, routing/brain choice, memory lookup, context assembly, tool/skill/plugin/MCP calls, provider calls, approvals, reply, saves). Honesty stays absolute: anything not really instrumented is labeled simulated or mock, never drawn as if real. Gap analysis and instrumentation work follow this principle.

## Roadmap order (approved by Elyon, 2026-12-01)

1. Server-side runner (design + test plan first; any GitHub secret, workflow permission or cron activation needs its own specific text approval).
2. Long-term memory.
3. Scheduled reminders and tasks.
4. Browser.
5. Approvals and audit log.
6. Image/video generation once a provider exists (provider choice + cost cap approved first).
7. Paid tier last.

## Conventions

- Nothing claims a save/send/delete that no tool confirmed (HONESTY rule in the brain identity).
- Approvals always carry the exact payload + hash; the notification centre only repeats what the owning panel allows.
- The specialist roster (src/lib/roster.ts) seeds as DRAFTS; Elyon approves each agent. Add a specialist by adding one roster entry.
