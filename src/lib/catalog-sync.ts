/**
 * Base-library sync: Elyon's standing directive (2026-12-03) - the library always updates to the
 * latest version with every app update, REPLACING outdated entries instead of only adding. Each
 * imported item carries catalogRev (a content hash of the catalog entry at import time). On boot,
 * planCatalogSync decides per item: update in place (content changed upstream) or remove (the entry
 * left the catalog). Elyon relaxed edit protection on 2026-12-03 (his words: his hand edits were
 * experiments and may be overwritten to complete developments or tests without his approval), so a
 * hand-edited copy follows the sync like any other entry. Only items with NO catalogId (created in
 * the app, not imported) are outside the library and never touched.
 * Pure module: no storage, no fetch, no JSON imports - the API bundle must stay JSON-free.
 */
import type { CatalogEntry } from './projects';

/** Small stable string hash (FNV-1a) - identity only, not security. */
export function contentHash(parts: Array<string | undefined>): string {
  let h = 0x811c9dc5;
  const s = parts.map((p) => p ?? '').join('');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

export const entryHash = (e: { kind: string; name: string; summary?: string; description: string; source?: string; license?: string; needs?: string }): string =>
  contentHash([e.kind, e.name, e.summary, e.description, e.source, e.license, e.needs]);

export interface SyncItem {
  id: string; kind: string; name: string; catalogId?: string; catalogRev?: string;
  summary?: string; description: string; source?: string; license?: string; needs?: string;
}

export interface CatalogSyncPlan {
  /** Existing items whose catalog entry changed: replace content in place, keep id/status/history. */
  update: Array<{ id: string; entry: CatalogEntry; rev: string }>;
  /** Items whose catalog entry no longer exists and whose copy is uncustomized. */
  remove: SyncItem[];
  /** Item ids left alone (already current). */
  keep: string[];
}

/**
 * Plans the sync. canRemove gates deletion by catalogId: roster agents (roster-*) are updated in
 * place when their description changes but never auto-removed - removing an agent is an explicit
 * owner decision each time (the retired list in roster.ts), not a side effect of a sync.
 */
export function planCatalogSync(items: SyncItem[], entries: CatalogEntry[], canRemove: (catalogId: string) => boolean = (id) => !id.startsWith('roster-')): CatalogSyncPlan {
  const byId = new Map(entries.map((e) => [e.catalogId, e] as const));
  const update: CatalogSyncPlan['update'] = [];
  const remove: SyncItem[] = [];
  const keep: string[] = [];
  for (const it of items) {
    if (!it.catalogId) continue; // created in the app, not a library copy: never touched
    const e = byId.get(it.catalogId);
    if (!e) {
      if (canRemove(it.catalogId)) remove.push(it);
      else keep.push(it.id);
      continue;
    }
    const rev = entryHash(e);
    // Current only when the stored rev matches AND the live content matches it (a hand edit with a
    // current rev still normalizes back to the catalog text, per his 2026-12-03 relaxation).
    if (it.catalogRev === rev && entryHash(it) === rev) { keep.push(it.id); continue; }
    update.push({ id: it.id, entry: e, rev });
  }
  return { update, remove, keep };
}
