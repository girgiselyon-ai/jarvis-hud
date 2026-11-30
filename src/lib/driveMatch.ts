/**
 * Pure helpers for the Drive "show / open" path.
 *
 * They live apart from driveShow.ts so the matching and listing rules can be
 * tested without a browser, React or the network. driveShow.ts keeps the
 * fetching; this file only decides what a query means and how a listing reads.
 *
 * Rules (from the pilot plan, "truthful action/UI contract"):
 *  - an empty folder says so, it never looks like a broken listing;
 *  - a missing file says so, it never opens a near miss;
 *  - more than one match refuses and shows every candidate;
 *  - a single partial match is reported as partial, so the caller can say the
 *    name was not exact.
 */

export interface DriveItem {
  id: string;
  name: string;
  mime: string;
  folder: boolean;
  size: number;
  link: string;
}

export type Pick =
  | { kind: 'id'; item: DriveItem; partial: false }
  | { kind: 'exact'; item: DriveItem; partial: false }
  | { kind: 'partial'; item: DriveItem; partial: true }
  | { kind: 'none' }
  | { kind: 'ambiguous'; candidates: DriveItem[] };

export function humanSize(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 KB';
  return n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** Terminal lines for a folder listing, plus an explicit empty flag. */
export function listingLines(folder: string, items: DriveItem[]): { lines: string[]; empty: boolean } {
  const name = folder || 'JARVIS';
  if (!items.length) return { lines: [`DRIVE FOLDER ${name}: empty`], empty: true };
  const lines = [`DRIVE FOLDER ${name}:`];
  for (const i of items) {
    lines.push(`  ${i.folder ? '[folder]' : '[file]  '} ${i.name}${i.folder ? '' : ` (${humanSize(i.size)})`}`);
  }
  return { lines, empty: false };
}

/**
 * Decide what a query refers to among the files already found.
 * An exact id or exact name always wins over a partial one.
 */
export function pickFile(items: DriveItem[], query: string): Pick {
  const q = query.trim();
  const ql = q.toLowerCase();
  if (!q) return { kind: 'none' };

  const byId = items.find((i) => i.id === q);
  if (byId) return { kind: 'id', item: byId, partial: false };

  const exact = items.filter((i) => !i.folder && i.name.toLowerCase() === ql);
  if (exact.length === 1) return { kind: 'exact', item: exact[0], partial: false };
  if (exact.length > 1) return { kind: 'ambiguous', candidates: exact };

  const partial = items.filter((i) => !i.folder && i.name.toLowerCase().includes(ql));
  if (partial.length === 1) return { kind: 'partial', item: partial[0], partial: true };
  if (partial.length > 1) return { kind: 'ambiguous', candidates: partial };
  return { kind: 'none' };
}
