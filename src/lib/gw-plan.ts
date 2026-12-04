/** Ordering rules for one SAVE in the Google settings checklist.
 *
 *  Two rules from Elyon (2026-12-04), both learned the hard way:
 *  1. A ticked row is never silently dropped, and one SAVE never opens two Google screens: Drive is
 *     part of the SAME authorization request as every other ticked row (Elyon, 2026-12-04).
 *  2. The summary line never claims a blanket "connected" or "disconnected" while rows disagree: it
 *     counts the real per-row state and names what is not connected.
 */

export type GwRow = { label: string; on: boolean };

/** One honest summary line built from every row's real state. */
export function gwSummary(rows: GwRow[]): string {
  const total = rows.length;
  if (total === 0) return 'No Google product is listed yet.';
  const off = rows.filter((r) => !r.on).map((r) => r.label);
  const live = total - off.length;
  const head = `${live} of ${total} Google products connected.`;
  if (off.length === 0) return head;
  return `${head} Not connected: ${off.join(', ')}.`;
}

export type GwPlanInput = {
  /** The Drive switch as the user left it, or null when untouched. */
  dDrive: boolean | null;
  driveConnected: boolean;
  products: { id: string; connected: boolean; level: 'read' | 'write' | null }[];
  /** Draft per-product switches, keyed by product id. */
  draft: Record<string, { on: boolean; level: 'read' | 'write' } | null | undefined>;
};

export type GwPlan = {
  driveDisconnect: boolean;
  driveConnect: boolean;
  productDisconnects: string[];
  productConnects: { product: string; level: 'read' | 'write' }[];
  /** Products whose draft already matches the stored state. */
  appliedProducts: string[];
  /** The ONE Google consent request: every ticked row, Drive included. */
  consent: { product: string; level: string }[];
};

/** Turn one SAVE into an ordered plan: switch-offs first, then the products consent, then Drive. */
export function planGwSave(input: GwPlanInput): GwPlan {
  const productDisconnects: string[] = [];
  const productConnects: { product: string; level: 'read' | 'write' }[] = [];
  const appliedProducts: string[] = [];
  for (const p of input.products) {
    const d = input.draft[p.id];
    if (!d) { appliedProducts.push(p.id); continue; }
    if (!d.on && p.connected) productDisconnects.push(p.id);
    else if (d.on && (!p.connected || (p.level ?? 'read') !== d.level)) productConnects.push({ product: p.id, level: d.level });
    else appliedProducts.push(p.id);
  }
  const driveConnect = input.dDrive === true && !input.driveConnected;
  return {
    driveDisconnect: input.dDrive === false && input.driveConnected,
    driveConnect,
    productDisconnects,
    productConnects,
    appliedProducts,
    // Drive's scope rides in the same authorization request: one SAVE, one Google screen.
    consent: driveConnect ? [...productConnects, { product: 'drive', level: 'write' }] : [...productConnects],
  };
}
