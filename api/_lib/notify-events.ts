/**
 * Canonical notification policy for audit events. Every audit type in the codebase must be
 * classified here: 'notice' (shows in the notification centre) or 'skip' (deliberately quiet).
 * tests/notify-events.test.ts fails if an audit literal exists in the API sources that is not
 * classified here, so no event type can silently go without a notification decision.
 *
 * Skip rules: routine successful calls (mcp_call, web_search, web_fetch), per-step noise (run_step),
 * bulk/import chatter (knowledge_part), and types already covered by an inbox approval item
 * (the *_proposed / approval_requested family) so nothing notifies twice.
 */

export type NotifyClass = 'notice' | 'skip';

/** Exact types that show as notices. */
export const NOTICE_TYPES: ReadonlySet<string> = new Set([
  // runs and tasks
  'run_started', 'run_done', 'run_failed', 'run_stopped',
  'task_created', 'task_done', 'task_failed',
  // routines and digests
  'routine_created', 'routine_ran', 'routine_skipped', 'routine_paused', 'routine_resumed', 'routine_deleted',
  'digest_made',
  // brain
  'brain_fallback', 'brain_changed', 'task_route', 'smoke_test', 'usage_threshold',
  // registry (client-reported agent/skill/plugin lifecycle)
  'registry_draft_created', 'registry_approved', 'registry_disabled', 'registry_removed', 'registry_updated',
  // markdown agents
  'agent_saved', 'agent_deleted',
  // agent ceilings: a refusal must reach him, and so must a ceiling he changed
  'agent_refused', 'agent_ceiling_set',
  // github
  'gh_pr_opened', 'gh_pr_approved', 'gh_pr_rejected',
  // drive and google workspace connections and outcomes
  'drive_connected', 'drive_disconnected', 'drive_connect_failed',
  'drive_action_approved', 'drive_action_rejected', 'drive_action_auto',
  'drive_file_saved', 'drive_file_deleted', 'drive_auto_create', 'drive_user_trash',
  'gw_connected', 'gw_disconnected', 'gw_connect_failed',
  'gw_product_connected', 'gw_product_disconnected', 'gw_product_connect_failed',
  'sheets_auto_failed', 'docs_auto_failed', 'tasks_auto_failed', 'analytics_auto_failed', 'youtube_auto_failed',
  'gw_action_approved', 'gw_action_rejected', 'gw_auto_failed',
  // media
  'media_job_failed', 'media_provider_fallback', 'media_saved', 'media_save_failed',
  // security
  'kill_switch_activated', 'kill_switch_deactivated',
  'device_paired', 'device_revoked', 'device_pair_failed', 'device_command_expired', 'device_command_hash_mismatch', 'device_command_blocked',
  'mcp_call_failed', 'mcp_call_blocked', 'risk_write_tool', 'dispatch_denied', 'injection_blocked', 'dispatch_retry',
  'selfscan_report',
  // inbound hooks and incidents (phase 3): a delivery or an incident must reach him
  'hook_received', 'incident_opened', 'incident_closed',
  // telegram: a message from his chat must reach him, and a wrong secret or an unknown chat is a signal
  'tg_received', 'tg_send_failed', 'tg_rejected', 'tg_approved',
  // crm: a contact or a deal he recorded, and a stage he moved
  'crm_contact_added', 'crm_deal_added', 'crm_deal_stage',
  // goals: a recorded goal, a review he wrote, a status he set
  'goal_added', 'goal_reviewed', 'goal_status',
  // a due reminder must reach him
  'reminder_due',
  // memory and knowledge outcomes
  'core_added', 'core_edited', 'core_deleted', 'core_share', 'core_proposal_approved', 'core_proposal_rejected',
  'profile_proposal_approved', 'profile_proposal_rejected', 'profile_deleted',
  'promise_approved', 'promise_rejected', 'promise_closed', 'promise_due',
  // proactivity: things JARVIS noticed on its own
  'proactive_key_failing', 'proactive_promise_upcoming', 'proactive_task_failed',
  'wiki_draft_created', 'wiki_draft_approved', 'wiki_edit_approved', 'wiki_edit_rejected', 'wiki_deleted',
  // provider and ladder config
  'provider_enabled', 'provider_disabled', 'provider_mode_mock', 'provider_mode_real', 'credential_removed',
  'runner_settings_saved',
  'mcp_server_saved', 'mcp_server_removed', 'registry_added', 'registry_removed',
  'network_policy_updated', 'ladder_saved', 'search_ladder_saved', 'settings_saved',
  'gh_repos_saved', 'digest_saved', 'quiet_hours_saved', 'mcp_allowlist',
  // restore and artifacts
  'restore_applied', 'restore_rejected', 'artifact_saved', 'artifact_save_failed', 'artifact_deleted',
  // web policy events (success stays quiet)
  'web_search_failed', 'web_fetch_failed', 'web_search_blocked', 'web_fetch_blocked', 'web_search_refused', 'web_fetch_refused', 'maps_search_failed', 'maps_search_blocked', 'manus_task_failed', 'cf_search_failed', 'cf_search_blocked', 'paid_tool_failed', 'paid_tool_blocked',
]);

/** Exact types deliberately kept quiet. */
export const SKIP_TYPES: ReadonlySet<string> = new Set([
  'hook_ignored',
  'tg_sent', 'tg_mock', 'tg_declined',
  'goal_progress', 'goal_link',
  // a review-state check is the owner pressing a button; the state itself shows on the proposal row
  'gh_pr_review',
  // routine success noise
  'mcp_call', 'web_search', 'web_fetch', 'maps_search', 'cf_search', 'paid_tool_proposed', 'paid_tool_approved', 'paid_tool_rejected', 'paid_tool_done', 'manus_task_started', 'manus_task_done', 'run_step', 'wiki_search', 'drive_model_read', 'drive_file_viewed', 'runner_cron_tick', 'dispatch_ok', 'dispatch_mock', 'mock_reply',
  // user-initiated confirmations (the click itself is the feedback)
  'task_pause', 'task_resume', 'task_stop', 'task_steer', 'task_deleted', 'tasks_cleared', 'device_pair_code', 'device_allow_updated', 'drive_upload_started',
  'learning_switch', 'drive_auto_mkdir', 'learn_project_routed', 'drive_project_folder', 'drive_mock_file', 'drive_auto_create_setting', 'web_setting',
  'drive_connect_started', 'gw_connect_started', 'gw_product_connect_started', 'local_check', 'gw_probe', 'gw_auto_done', 'sheets_auto_done', 'docs_auto_done', 'tasks_auto_done', 'analytics_auto_done', 'youtube_auto_done', 'gw_watch_saved', 'gw_watch_queued',
  // reminder management clicks are their own feedback
  'reminder_added', 'reminder_dismissed', 'reminder_edited', 'reminder_cancelled', 'promise_edited', 'promise_cancelled',
  // orchestrator: the pick is covered by run_started; a skipped paid provider already leaves a pending approval in WAITING FOR YOU
  'orchestrator_pick', 'orchestrator_skip',
  'profile_distilled',
  // Memory Curator: systematic background pass; its proposals surface in WAITING FOR YOU instead
  'run_curated',
  'promise_added', 'promise_proposed',
  // quality layer: the review verdict is a visible step on the run itself
  'quality_review',
  // bulk chatter
  'knowledge_part', 'chat_attach_shared', 'chat_attach_stored', 'chat_attach_withheld',
  // already covered by an inbox approval item (would double-notify)
  'drive_action_proposed', 'gw_action_proposed', 'gh_pr_proposed', 'core_proposed', 'core_learned', 'wiki_edit_proposed',
  'restore_proposed', 'approval_requested', 'device_command_queued',
  'media_job_proposed', 'media_job_done', 'media_job_rejected', 'media_option_changed', 'media_save_device_queued', 'media_chain_saved',
]);

/** Dynamic prefixes: audits built as `task_${action}` / `routine_${action}` land here. */
const NOTICE_PREFIXES = ['registry_'];
const SKIP_PREFIXES: string[] = [];

export function classifyAudit(type: string): NotifyClass | 'unclassified' {
  if (NOTICE_TYPES.has(type)) return 'notice';
  if (SKIP_TYPES.has(type)) return 'skip';
  for (const p of SKIP_PREFIXES) if (type.startsWith(p)) return 'skip';
  for (const p of NOTICE_PREFIXES) if (type.startsWith(p)) return 'notice';
  return 'unclassified';
}

/** Collapse repeated identical notices inside one fetch window; newest first, capped. */
export function dedupeNotices<T extends { at: string; type: string; detail: string }>(rows: T[], cap = 12): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of rows) {
    const k = `${r.type}|${r.detail}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
    if (out.length >= cap) break;
  }
  return out;
}
