/** Tells the HUD whether the server holds a Gemini key, and keeps the sealed vault moving forward.
 *  This is the one page-load path with no session, so the key rotation runs here once per key version. */
import { resolveDataEnv } from './_lib/env.js';
export default async function handler(_req: unknown, res: any): Promise<void> {
  const env = resolveDataEnv();
  // Which environment and which database this deployment talks to. Names only, never a connection string or a key.
  const data = { stage: env.stage, dbName: env.dbName, isolated: env.isolated, forced: env.forced, label: env.label };
  let vault: { ok: boolean; onNew: number; total: number; byKind?: Record<string, number> } | null = null;
  try {
    const { getDb } = await import('./_lib/db.js');
    const { rotateOnce } = await import('./_lib/rotate.js');
    const db = await getDb();
    if (db) {
      const run = await rotateOnce(db);
      const rows: Array<{ open?: boolean; strictNewest?: boolean }> = Array.isArray(run.flag?.records) ? run.flag!.records : Array.isArray(run.report?.records) ? run.report!.records : [];
      // Counts only, never a record name or a secret: enough to tell whether the vault is fully on the newest key.
      const byKind: Record<string, number> = {};
      for (const r of rows as Array<{ collection?: string }>) {
        const k = String(r.collection ?? 'unknown');
        byKind[k] = (byKind[k] ?? 0) + 1;
      }
      // Counts per collection only - never a record id and never a secret.
      vault = { ok: rows.length > 0 && rows.every((r) => r.open === true && r.strictNewest === true), onNew: rows.filter((r) => r.strictNewest === true).length, total: rows.length, byKind };
    }
  } catch {
    /* the status answer must never depend on the vault */
  }
  res.status(200).json({
    configured: Boolean(process.env.GROQ_API_KEY ?? process.env.API_KEY),
    provider: 'groq',
    model: process.env.GROQ_MODEL ?? 'llama-3.3-70b-versatile',
    data,
    vault,
  });
}
