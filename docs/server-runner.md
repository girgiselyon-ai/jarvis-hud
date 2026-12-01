# Server-side runner: design + test plan (design only — nothing wired)

Status: DESIGN ONLY. No GitHub secret, no workflow, no cron activation. Each of those needs Elyon's
own specific text approval before it happens (standing gate). No spend. No new OAuth scopes.

## Problem

Runs (multi-step agent jobs) only advance while a browser tab drives them: `RunsPanel.drive()`
loops `run_step` (max 40 iterations, then stops). Close the laptop and every running run freezes
mid-job. Tasks already have a server door (below); runs do not.

## What exists today

- `/api/tasks` cron door: a request carrying `x-cron-secret` (constant-time compare, secret must be
  24+ chars, door shut when `CRON_SECRET` is unset) runs `runDue()` (due routines) and
  `advanceTasks()` (live tasks, settings-driven caps). It never touches runs.
- `runStep(db, id)` (`api/_lib/runner.ts`): one brain call per invocation. Claims a run with a
  40s `lockUntil` lease, so a second driver gets `{busy, retryAfter}` instead of double-stepping.
  Honors provider `retryAfter` (shared free brain): on a 429 the run's lock is pushed out and the
  caller waits. Finishes/fails the run inside the same call.
- Concurrency cap is the user's setting (`net_policy.runner.maxActive`, 1-11, default 2) and never
  enables spend; gateway spend gates are untouched.

## Design

1. **One new lib function** `advanceRuns(db, { maxRuns, maxStepsPerRun })` in `api/_lib/runner.ts`:
   - lists `runs` with `status: 'running'`, oldest `updatedAt` first, up to `maxRuns` (default 2);
   - for each, calls `runStep` up to `maxStepsPerRun` (default 2), stopping early when the run
     leaves `running`, when `runStep` returns `busy` (browser is driving it — skip, do not wait),
     or when it returns `retryAfter` (shared brain busy — skip this round; the lock already
     encodes the wait);
   - returns a summary `{ advanced: [{id, steps, status}], skipped: [{id, why}] }` and writes one
     `brainAudit('runner_cron_tick', ...)` line with counts. Never starts new runs, never changes
     settings.
2. **Extend the existing cron door** in `/api/tasks`: after `advanceTasks`, also call
   `advanceRuns`. No new endpoint, no new secret, no new auth surface. One invocation advances
   both tasks and runs.
3. **Scheduler (needs approval before wiring)**: a GitHub Actions workflow on a `schedule:` cron
   (every 5 minutes is enough; runs are minute-scale, not second-scale) that POSTs
   `/api/tasks?cron=1` with the `x-cron-secret` header read from a GitHub secret `CRON_SECRET`.
   The same secret value must be set as a Vercel env var `CRON_SECRET` (Elyon sets both himself
   via the dashboards — secrets never pass through chat). Until the secret exists on both sides
   the door stays shut by design, so merging the workflow file alone activates nothing.
4. **Why this is safe to coexist with the browser**: the `lockUntil` claim makes `runStep`
   idempotent across drivers. Browser open = cron finds runs busy and skips. Browser closed =
   cron advances them. No double steps, no races.

## Test plan

Unit (node test runner, existing style):
- `advanceRuns` advances a running run by exactly `maxStepsPerRun` and stops.
- A run claimed by the browser (`lockUntil` in future, no retryAfter) is skipped as `busy`.
- A run whose brain returned `retryAfter` is skipped and its lock respected.
- Runs past their step limit transition to `done`/`failed` exactly as the browser path does
  (same `runStep`, same audits).
- Summary + `runner_cron_tick` audit are written even when everything was skipped.
- Cron door: wrong/absent/short secret → 401 and zero side effects; correct secret → tasks and
  runs both advance (mock db).
Manual (after approval + wiring):
- Start a research run, close every browser tab, watch the run finish from a fresh device and its
  story appear in the Cosmos; bell shows the completion notice.

## Explicit gates (nothing below is done)

- GitHub secret `CRON_SECRET` + Vercel env var — Elyon sets them himself; approval needed.
- Workflow file with `schedule:` — separate approval with the exact cron line and payload shown.
- Any change to caps, spend gates or providers — out of scope here entirely.
