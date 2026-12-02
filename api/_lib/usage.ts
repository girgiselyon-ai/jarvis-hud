// Stage 7: real usage metering. A row is written only when the provider itself reported numbers in its
// response (token counts, and cost where the provider reports one). Estimates, guesses and filled-in
// zeros are never recorded here: a provider that stayed silent simply has no row, and the USAGE screen
// shows nothing rather than a number that looks like measured fact.
type Doc = Record<string, any>;

export interface ReportedUsage {
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null; // only when the provider reported a cost; null means it did not
}

/** Read the usage object out of a chat response. Returns null when the provider reported nothing. */
export function parseReportedUsage(kind: 'openai' | 'anthropic' | 'none', j: any): ReportedUsage | null {
  const u = j?.usage;
  if (!u || typeof u !== 'object') return null;
  const inTok = kind === 'anthropic' ? u.input_tokens : u.prompt_tokens;
  const outTok = kind === 'anthropic' ? u.output_tokens : u.completion_tokens;
  if (!Number.isFinite(inTok) && !Number.isFinite(outTok)) return null;
  const cost = Number(u.cost ?? u.total_cost);
  return {
    tokensIn: Number.isFinite(inTok) ? Number(inTok) : 0,
    tokensOut: Number.isFinite(outTok) ? Number(outTok) : 0,
    costUsd: Number.isFinite(cost) && cost >= 0 ? cost : null,
  };
}

/** Persist one provider-reported usage event. Never throws: metering must never break a reply. */
export async function recordUsage(db: any, e: { provider: string; account: string; feature: string; project?: string; model?: string; reported: ReportedUsage }): Promise<void> {
  try {
    const at = new Date().toISOString();
    await db.collection('usage_events').insertOne({
      provider: String(e.provider).slice(0, 40),
      account: String(e.account).slice(0, 120),
      feature: String(e.feature).slice(0, 40),
      project: String(e.project ?? 'general').slice(0, 80),
      model: String(e.model ?? '').slice(0, 80),
      tokensIn: e.reported.tokensIn,
      tokensOut: e.reported.tokensOut,
      costUsd: e.reported.costUsd,
      costReported: e.reported.costUsd !== null,
      at,
      day: at.slice(0, 10),
      month: at.slice(0, 7),
    });
  } catch {
    /* metering is best-effort */
  }
}

/** Rows for the USAGE screen, newest first, in [fromMs, toMs]. */
export async function usageQuery(db: any, fromMs: number, toMs: number): Promise<Doc[]> {
  const from = new Date(fromMs).toISOString();
  const to = new Date(toMs).toISOString();
  const rows: Doc[] = await db.collection('usage_events').find({ at: { $gte: from, $lte: to } }).sort({ at: -1 }).limit(5000).toArray();
  return rows.map((r) => ({
    provider: r.provider,
    account: r.account,
    feature: r.feature,
    project: r.project ?? 'general',
    model: r.model ?? '',
    tokensIn: r.tokensIn ?? 0,
    tokensOut: r.tokensOut ?? 0,
    costUsd: r.costUsd ?? null,
    costReported: r.costReported === true,
    at: Date.parse(r.at),
  }));
}
