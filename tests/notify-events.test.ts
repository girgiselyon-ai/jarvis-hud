import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { classifyAudit, dedupeNotices } from '../api/_lib/notify-events.ts';

test('meaningful events are notices', () => {
  for (const t of ['run_started', 'run_done', 'run_failed', 'task_created', 'task_done', 'task_failed', 'routine_ran', 'digest_made', 'registry_draft_created', 'registry_approved', 'registry_removed', 'kill_switch_activated', 'mcp_call_blocked', 'selfscan_report', 'agent_saved', 'gh_pr_opened', 'brain_fallback', 'drive_connected', 'gw_connected', 'web_fetch_blocked']) {
    assert.equal(classifyAudit(t), 'notice', `${t} must notify`);
  }
});

test('noise and already-covered events stay quiet', () => {
  for (const t of ['mcp_call', 'web_search', 'web_fetch', 'run_step', 'drive_action_proposed', 'gw_action_proposed', 'gh_pr_proposed', 'approval_requested', 'device_command_queued', 'knowledge_part', 'orchestrator_pick', 'orchestrator_skip', 'quality_review']) {
    assert.equal(classifyAudit(t), 'skip', `${t} must stay quiet (covered elsewhere or noise)`);
  }
});

test('every audit literal in the API sources has a notification decision', () => {
  const files = [...readdirSync('api/_lib').filter((f) => f.endsWith('.ts')).map((f) => `api/_lib/${f}`), ...readdirSync('api').filter((f) => f.endsWith('.ts')).map((f) => `api/${f}`)];
  const found = new Set<string>();
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/(?:brainAudit|audit)\(\s*db\s*,\s*'([a-z_]+)'/g)) found.add(m[1]);
    // dynamic forms: `task_${action}` / `routine_${action}` - enumerate their action sets below
    if (/\btask_\$\{action\}/.test(src)) for (const a of ['pause', 'resume', 'stop', 'steer']) found.add(`task_${a}`);
    if (/\broutine_\$\{action\}/.test(src)) for (const a of ['paused', 'resumed', 'deleted', 'ran', 'created', 'skipped']) found.add(`routine_${a}`);
  }
  assert.ok(found.size > 30, 'sanity: the scan must find the audit calls');
  const missing = [...found].filter((t) => classifyAudit(t) === 'unclassified');
  assert.deepEqual(missing, [], `audit types with no notification decision: ${missing.join(', ')}`);
});

test('notices are de-duplicated and capped', () => {
  const rows = [
    { at: '3', type: 'run_done', detail: 'a' },
    { at: '2', type: 'run_done', detail: 'a' },
    { at: '1', type: 'run_done', detail: 'b' },
  ];
  const out = dedupeNotices(rows);
  assert.equal(out.length, 2, 'identical type+detail collapses to one');
  assert.equal(out[0].at, '3', 'newest copy wins');
});
