// Stage 5: monthly usage threshold alerts. When a provider's month spend (brain budget + media) crosses
// 25/50/75/90/99% of its monthly limit, an alert doc and one audit notice are recorded exactly once per
// threshold per month. The alert stays open (WAITING FOR YOU, NOTIFY, the 6s red flash) until the user
// acknowledges it. The monthly limit itself stays the hard stop enforced elsewhere; these alerts never block.
import { mediaJobs } from './data/media.js';
import { PROVIDERS_META } from './providers-meta.js';
import { countedFilter } from './budget.js';

type Doc = Record<string, any>;
export const USAGE_THRESHOLDS = [25, 50, 75, 90, 99];
const NON_PROVIDERS = new Set(['global', 'ladder', 'search_ladder', 'brain', 'media_opts']);

export async function usageAlertsScan(db: any): Promise<void> {
  const month = new Date().toISOString().slice(0, 7);
  const [pols, budget, media] = await Promise.all([
    db.collection('net_policy').find({ monthlySpendLimitUsd: { $gt: 0 } }).toArray(),
    db.collection('net_budget').find({ ...countedFilter(), month }).toArray(),
    mediaJobs(db).find({ createdAt: { $gte: `${month}-01T00:00:00.000Z` } }).toArray(),
  ]);
  const spent = new Map<string, number>();
  for (const r of budget as Doc[]) spent.set(String(r.provider), (spent.get(String(r.provider)) ?? 0) + (Number(r.usd) || 0));
  for (const r of media as Doc[]) if (r.provider && Number(r.spentUsd) > 0) spent.set(String(r.provider), (spent.get(String(r.provider)) ?? 0) + Number(r.spentUsd));
  const nameOf = (id: string) => PROVIDERS_META.find((p) => p.id === id)?.name ?? id;
  for (const p of pols as Doc[]) {
    const id = String(p._id);
    if (NON_PROVIDERS.has(id)) continue;
    const limit = Number(p.monthlySpendLimitUsd) || 0;
    if (limit <= 0) continue;
    const usd = +(spent.get(id) ?? 0).toFixed(4);
    const pct = (usd / limit) * 100;
    for (const t of USAGE_THRESHOLDS) {
      if (pct < t) continue;
      const aid = `${id}:${month}:${t}`;
      if (await db.collection('usage_alerts').findOne({ _id: aid })) continue;
      const at = new Date().toISOString();
      await db.collection('usage_alerts').insertOne({ _id: aid, provider: id, name: nameOf(id), month, pct: t, spendUsd: usd, limitUsd: limit, at, ack: null });
      await db.collection('net_audit').insertOne({ at, type: 'usage_threshold', target: id, detail: `${t}% of the $${limit} monthly limit crossed ($${usd} so far)` });
    }
  }
}

/** Open (unacknowledged) alerts, newest first. */
export async function usageAlertsOpen(db: any): Promise<Doc[]> {
  return db.collection('usage_alerts').find({ ack: null }).sort({ at: -1 }).limit(20).toArray();
}

/** Acknowledge = the user saw it. Never deletes anything; the alert just leaves the open list. */
export async function usageAlertAck(db: any, id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const d: Doc | null = await db.collection('usage_alerts').findOne({ _id: String(id ?? '') });
  if (!d) return { ok: false, error: 'Unknown alert.' };
  if (d.ack == null) {
    await db.collection('usage_alerts').updateOne({ _id: d._id }, { $set: { ack: new Date().toISOString() } });
    await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type: 'usage_alert_acked', target: String(d.provider), detail: `${d.pct}% alert acknowledged` });
  }
  return { ok: true };
}
