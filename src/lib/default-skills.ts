/**
 * The default skill set every new user starts with (catalog entries flagged "default": true).
 * Skills carry instructions only - no keys, no spend - so they seed APPROVED; the rest of the
 * 55-item base library stays one click away in HELPERS.
 * Lives apart from roster.ts: this module imports the JSON catalog, which the serverless API
 * bundle cannot load - api/_lib/runner.ts imports roster.ts, so roster must stay JSON-free.
 */
import catalog from '../data/catalog.json';
import type { CatalogEntry } from './projects';

export function defaultSkills(): CatalogEntry[] {
  return (catalog as CatalogEntry[]).filter((e) => (e as CatalogEntry & { default?: boolean }).default === true && e.kind === 'skill');
}

/** The full 55-item base library (skills and agents), for the boot-time sync that keeps it current. */
export function baseLibrary(): CatalogEntry[] {
  return catalog as CatalogEntry[];
}
