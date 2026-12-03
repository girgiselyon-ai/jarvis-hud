# Approved stage: ULTRACODE (multi-agent missions)

Status: APPROVED by Elyon on 2026-12-03 (23:08). NOT STARTED. Build begins only after the current plan phases close
and the live Google verification is done. It sits before the parked "new look" redesign.

## Decision
Full capability, not a read/analysis-only version, and it keeps evolving for JARVIS's best use.
Elyon: "بالكامل و نطور منها للحسن استخدام لجارفيز".

## Design target
- A heavy task becomes a MISSION: a planner writes a small plan (independent pieces, dependencies, an acceptance
  criterion per piece), branches run in parallel across the user's providers, then a different group verifies the
  results against each other before JARVIS answers.
- Branches CAN execute work, but every real-world action (publish, send, spend, overwrite, delete) still goes through the
  user's approval card with the exact payload. No branch holds a standing right to publish, send or spend.
- Every mission has an explicit budget (maximum calls, per-provider caps, paid providers only with his payload approval),
  shown before it starts and enforced by the gateway.
- Confidence labelling is mandatory on every claim in the final answer: VERIFIED, UNVERIFIED or CONFLICTING. Conflicts are
  shown, never hidden. Nothing is called verified unless a check actually ran and its result is recorded by code.
- Content from the web, mail or files stays UNTRUSTED inside every branch.
- Activation is explicit (a keyword or a button), never automatic.

## Reuse (already in the code)
crew mode and child runs (api/_lib/runner.ts), brain chains per task type (api/_lib/orchestrator.ts), independent critic that
excludes the author's brain (api/_lib/quality.ts), gateway budgets, DLP and kill switch (api/_lib/gateway.ts), agents and roster.

## New work (about 3 batches)
1. Planner and diverse-provider fan-out (new api/_lib/ultra.ts, called from runner.ts).
2. Cross-verification, conflict detection and synthesis with confidence labels.
3. Mission card in the UI (plan, budget, per-branch progress), help, audit classes, tests.

## Risks to manage
Free-tier quota burn, latency (short-step runner plus cron), reviewers agreeing on the same mistake, untrusted content moving
between branches, partial failures (finish with what exists and say what is missing).
