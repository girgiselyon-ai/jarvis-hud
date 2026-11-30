// Usage: only what is actually metered. An entry exists only when a real call reported tokens or cost.
// Nothing is estimated, nothing is inferred, and no provider is called from here. Owner-scoped like everything else.
export type Actor = { ownerId: string };
export interface UsageEntry {
  ownerId: string; provider: string; accountId: string; feature: string;
  project: string | null; tokensIn: number; tokensOut: number; costUsd: number; at: number;
}
export type Ok<T> = { ok: true } & T;
export type Fail = { ok: false; error: string };
const store = new Map<string, UsageEntry[]>();
export function resetUsage(): void { store.clear(); }
const key = (a: Actor) => { const k = String(a?.ownerId ?? ''); if (!k) throw Error('no owner'); return k; };
const mine = (a: Actor) => store.get(key(a)) ?? [];
const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Records one metered call. Amounts must come from the provider's own report, never from an estimate. */
export function recordUsage(actor: Actor, input: any): Ok<{ entry: UsageEntry }> | Fail {
  const provider = String(input?.provider ?? '').trim().slice(0, 30);
  const accountId = String(input?.accountId ?? '').trim().slice(0, 80);
  const feature = String(input?.feature ?? '').trim().slice(0, 40);
  if (!provider || !accountId || !feature) return { ok: false, error: 'usage needs the provider, the account and the feature' };
  const tokensIn = Number(input?.tokensIn ?? 0); const tokensOut = Number(input?.tokensOut ?? 0); const costUsd = Number(input?.costUsd ?? 0);
  for (const n of [tokensIn, tokensOut, costUsd]) if (!Number.isFinite(n) || n < 0) return { ok: false, error: 'amounts must be zero or more' };
  const project = input?.project ? String(input.project).trim().slice(0, 60) : null;
  const at = Number(input?.at ?? Date.now());
  const entry: UsageEntry = { ownerId: key(actor), provider, accountId, feature, project, tokensIn, tokensOut, costUsd, at };
  store.set(key(actor), [...mine(actor), entry]);
  return { ok: true, entry };
}

export interface UsageRow { key: string; tokensIn: number; tokensOut: number; tokens: number; costUsd: number }
export interface UsageReport {
  ok: true; metered: boolean; from: number; to: number; entries: number;
  total: UsageRow; byAccount: UsageRow[]; byFeature: UsageRow[]; byProject: UsageRow[];
}
/** Totals for one period, only from entries inside it. Empty means nothing was metered, not zero usage everywhere. */
export function usageReport(actor: Actor, range: { from?: number; to?: number } = {}): UsageReport {
  const from = Number(range.from ?? 0); const to = Number(range.to ?? Date.now());
  const rows = mine(actor).filter((e) => e.at >= from && e.at <= to);
  const fold = (k: (e: UsageEntry) => string): UsageRow[] => {
    const m = new Map<string, UsageRow>();
    for (const e of rows) {
      const kk = k(e); const cur = m.get(kk) ?? { key: kk, tokensIn: 0, tokensOut: 0, tokens: 0, costUsd: 0 };
      cur.tokensIn += e.tokensIn; cur.tokensOut += e.tokensOut; cur.tokens += e.tokensIn + e.tokensOut; cur.costUsd = round(cur.costUsd + e.costUsd);
      m.set(kk, cur);
    }
    return [...m.values()].sort((a, b) => b.tokens - a.tokens);
  };
  const total = fold(() => 'all')[0] ?? { key: 'all', tokensIn: 0, tokensOut: 0, tokens: 0, costUsd: 0 };
  return { ok: true, metered: rows.length > 0, from, to, entries: rows.length, total, byAccount: fold((e) => e.accountId), byFeature: fold((e) => e.feature), byProject: fold((e) => e.project ?? 'general') };
}
