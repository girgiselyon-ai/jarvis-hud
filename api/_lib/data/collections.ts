/**
 * The one place that names every collection the app reads or writes, and what kind of thing it holds.
 * A guard test (tests/data-contracts.test.ts) scans api/ for collection names and fails when one is used that
 * is not declared here, so a typo or a new collection cannot slip in unnoticed.
 */
export type CollectionKind = 'config' | 'records' | 'audit' | 'queue' | 'secret' | 'ephemeral';

export interface CollectionSpec {
  kind: CollectionKind;
  /** Holds a sealed secret: never log a row, never send one to the browser. */
  secrets?: true;
}

export const COLLECTIONS = Object.freeze({
  agent_limits: { kind: 'config' },
  agents_md: { kind: 'records' },
  approvals: { kind: 'queue' },
  artifacts: { kind: 'queue' },
  chat_traces: { kind: 'audit' },
  crm_contacts: { kind: 'records' },
  crm_deals: { kind: 'records' },
  core_memory: { kind: 'records' },
  core_proposals: { kind: 'records' },
  conversations: { kind: 'records' },
  core_settings: { kind: 'config' },
  dev_commands: { kind: 'queue' },
  dev_devices: { kind: 'ephemeral' },
  dev_pairing: { kind: 'queue' },
  digests: { kind: 'audit' },
  drive_actions: { kind: 'queue' },
  drive_conn: { kind: 'secret' },
  drive_files: { kind: 'records' },
  drive_state: { kind: 'config' },
  gh_actions: { kind: 'queue' },
  gh_conf: { kind: 'config' },
  goals: { kind: 'records' },
  gw_actions: { kind: 'queue' },
  gw_conn: { kind: 'secret' },
  gw_last: { kind: 'config' },
  gw_products: { kind: 'secret' },
  gw_state: { kind: 'config' },
  gw_watch: { kind: 'config' },
  hook_events: { kind: 'audit' },
  incidents: { kind: 'records' },
  know_chunks: { kind: 'records' },
  know_docs: { kind: 'records' },
  limits: { kind: 'config' },
  manus_tasks: { kind: 'queue' },
  mcp_servers: { kind: 'config' },
  media_jobs: { kind: 'queue' },
  media_results: { kind: 'queue' },
  memories: { kind: 'records' },
  net_active: { kind: 'ephemeral' },
  net_approvals: { kind: 'queue' },
  net_audit: { kind: 'audit' },
  net_budget: { kind: 'ephemeral' },
  net_credentials: { kind: 'secret' },
  net_idem: { kind: 'audit' },
  net_locks: { kind: 'ephemeral' },
  net_policy: { kind: 'config' },
  net_registry: { kind: 'config' },
  owner_setup: { kind: 'config' },
  paid_jobs: { kind: 'queue' },
  proactive_notices: { kind: 'queue' },
  profile_events: { kind: 'audit' },
  profile_facts: { kind: 'records' },
  profile_proposals: { kind: 'records' },
  promises: { kind: 'queue' },
  registry: { kind: 'queue' },
  reminders: { kind: 'queue' },
  restore_actions: { kind: 'queue' },
  routines: { kind: 'queue' },
  runs: { kind: 'queue' },
  settings: { kind: 'config' },
  smoke: { kind: 'audit' },
  tg_inbox: { kind: 'queue' },
  tasks: { kind: 'queue' },
  usage_alerts: { kind: 'queue' },
  usage_events: { kind: 'audit' },
  v2_login_challenges: { kind: 'secret' },
  v2_oauth_attempts: { kind: 'secret' },
  web_conf: { kind: 'config' },
  wiki_pages: { kind: 'records' },
  wiki_proposals: { kind: 'records' },
  yt_quota: { kind: 'ephemeral' },
} as const satisfies Record<string, CollectionSpec>);

export type CollectionName = keyof typeof COLLECTIONS;

export const COLLECTION_NAMES: readonly string[] = Object.freeze(Object.keys(COLLECTIONS));

/** True when this collection may hold a sealed value, so a reader must treat every row as private. */
export const holdsSecrets = (name: string): boolean => COLLECTIONS[name as CollectionName]?.kind === 'secret';

/** A typed handle: the only way a module should reach a collection, so the name is checked once here. */
export function collection<T = Record<string, any>>(db: any, name: CollectionName): { name: CollectionName; raw: any; kind: CollectionKind } {
  if (!COLLECTIONS[name]) throw new Error(`unknown collection: ${name}`);
  return { name, raw: db.collection(name), kind: COLLECTIONS[name].kind };
}
