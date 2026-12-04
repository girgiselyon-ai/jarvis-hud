/** Paid provider tools behind priced approval cards. Same rules as the media job layer: the exact payload is
 *  hashed, the price is shown BEFORE anything runs, approval carries a cost ceiling, one job id = one execution
 *  (never a second charge), the cost is recorded after the run, and every state is honest. Nothing here runs
 *  without a saved approval that matches the exact payload.
 *  Prices from the official pages on 2026-12-02:
 *   - OpenAI web search tool: $10 per 1,000 search calls; gpt-6.2-astra tokens $8 in / $40 out per 1M
 *     (https://developers.openai.com/api/docs/pricing)
 *   - OpenRouter qwen/qwen-audio-3.1-tts-flash: $0.23 in / $1.87 out per 1M tokens (live models catalog)
 *  The estimate lists its components; speech APIs return no usage, so for voice the estimate is the recorded cost
 *  and the card says so. */
import { mediaResults } from './data/media.js';
import { createHash, randomUUID } from 'node:crypto';
import { dlp } from './gateway.js';
import { userSearchKey } from './web.js';

type Doc = Record<string, any>;
const audit = async (db: any, type: string, target: string, detail = ''): Promise<void> => {
  await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type, target: target.slice(0, 120), detail: detail.slice(0, 160) });
};

export type PaidToolKind = 'openai_web_search' | 'openrouter_tts' | 'openai_tts';
export interface PaidToolDef {
  kind: PaidToolKind; provider: 'openai' | 'openrouter'; label: string; source: string; note: string;
  estimate: (text: string) => { estUsd: number; parts: string };
}

const OA_SEARCH = { searchCallUsd: 0.01, modelInUsd: 8, modelOutUsd: 40, model: 'gpt-6.2-astra' };
const OR_TTS = { model: 'qwen/qwen-audio-3.1-tts-flash', inUsd: 0.23, outUsd: 1.87 };
const OA_TTS = { model: 'gpt-4o-mini-tts', inUsd: 0.6, outUsd: 12, voice: 'alloy' };

const ttsEstimate = (text: string, inUsd: number, outUsd: number, model: string): { estUsd: number; parts: string } => {
  const inTok = Math.max(1, Math.ceil(text.length / 4));
  const outTok = Math.max(1, Math.ceil(text.length / 2));
  const usd = +Math.max(0.0001, (inTok * inUsd + outTok * outUsd) / 1_000_000).toFixed(6);
  return { estUsd: usd, parts: `est. ${inTok} in / ${outTok} out tokens at $${inUsd}/$${outUsd} per 1M (${model}); speech returns no usage, so this estimate is the recorded cost` };
};

export const PAID_TOOLS: Record<PaidToolKind, PaidToolDef> = {
  openai_web_search: {
    kind: 'openai_web_search', provider: 'openai', label: `OpenAI web search (Responses API, web_search tool, ${OA_SEARCH.model})`,
    source: 'https://developers.openai.com/api/docs/pricing',
    note: '$10 per 1,000 search calls, plus content tokens at the model rate. The estimate assumes 1 search call and about 2,000 in / 1,000 out tokens; the real usage is recorded after the run.',
    estimate: () => {
      const tokUsd = (2000 * OA_SEARCH.modelInUsd + 1000 * OA_SEARCH.modelOutUsd) / 1_000_000;
      return { estUsd: +(OA_SEARCH.searchCallUsd + tokUsd).toFixed(4), parts: `1 search call $${OA_SEARCH.searchCallUsd} + est. tokens $${tokUsd.toFixed(4)} (model ${OA_SEARCH.model})` };
    },
  },
  openrouter_tts: {
    kind: 'openrouter_tts', provider: 'openrouter', label: `OpenRouter paid voice (${OR_TTS.model})`,
    source: 'https://openrouter.ai/qwen/qwen-audio-3.1-tts-flash',
    note: 'Bills per token ($0.23 in / $1.87 out per 1M, live catalog 2026-12-02). Output audio tokens are estimated at half the character count; the speech API returns no usage, so the estimate is the recorded cost. The free OpenRouter voices in the server chain are tried first; this card is only for the paid model.',
    estimate: (text) => ttsEstimate(text, OR_TTS.inUsd, OR_TTS.outUsd, OR_TTS.model),
  },
  openai_tts: {
    kind: 'openai_tts', provider: 'openai', label: `OpenAI voice (${OA_TTS.model})`,
    source: 'https://developers.openai.com/api/docs/pricing',
    note: 'gpt-4o-mini-tts: $0.60 per 1M text tokens in, $12 per 1M audio tokens out. Output tokens are estimated at half the character count; the speech API returns no usage, so the estimate is the recorded cost.',
    estimate: (text) => ttsEstimate(text, OA_TTS.inUsd, OA_TTS.outUsd, OA_TTS.model),
  },
};

/** Estimate in USD with its components, so the approval card can show what it is made of. */
export function estimatePaidTool(kind: PaidToolKind, text = ''): { estUsd: number; parts: string } {
  return PAID_TOOLS[kind].estimate(text);
}

const jobHash = (kind: PaidToolKind, query: string): string => createHash('sha256').update(JSON.stringify([kind, query])).digest('hex');

/** Step 1: propose. Creates the WAITING_APPROVAL job the inbox shows; nothing runs, nothing is spent. */
export async function proposePaidTool(db: any, kind: PaidToolKind, query: unknown): Promise<{ ok: boolean; job?: Doc; error?: string }> {
  const q = typeof query === 'string' ? query.trim().slice(0, 500) : '';
  if (!q) return { ok: false, error: 'empty query' };
  const f = dlp(q);
  if (!f.clean) { await audit(db, 'paid_tool_blocked', 'dlp', `query withheld by DLP (${f.findings.join(', ')})`); return { ok: false, error: `query blocked by DLP (${f.findings.join(', ')})` }; }
  const def = PAID_TOOLS[kind];
  const saved = await userSearchKey(db, def.provider);
  if (saved === 'off') return { ok: false, error: `${def.provider === 'openai' ? 'OpenAI' : 'OpenRouter'} is switched off in KEYS & LIMITS` };
  if (!saved && !process.env[def.provider === 'openai' ? 'OPENAI_API_KEY' : 'OPENROUTER_API_KEY']) return { ok: false, error: `no ${def.provider === 'openai' ? 'OpenAI' : 'OpenRouter'} key - this tool needs one (KEYS & LIMITS)` };
  const dup: Doc | null = await db.collection('paid_jobs').findOne({ hash: jobHash(kind, q), state: 'WAITING_APPROVAL' });
  if (dup) return { ok: true, job: dup }; // same exact request is already waiting; never a second card
  const { estUsd, parts } = def.estimate(q);
  const job: Doc = {
    _id: randomUUID(), kind, query: q, hash: jobHash(kind, q), state: 'WAITING_APPROVAL',
    estimateUsd: estUsd, estimateParts: parts, ceilingUsd: null, approved: false, spentUsd: null,
    result: null, error: null, reported: false, createdAt: new Date().toISOString(),
  };
  await db.collection('paid_jobs').insertOne(job);
  await audit(db, 'paid_tool_proposed', q, `${def.label}: est $${estUsd} (${parts}), waiting approval`);
  return { ok: true, job };
}

/** Step 2: the user decides. Approval must match the exact payload hash and carry a ceiling >= the estimate. */
export async function decidePaidTool(db: any, id: unknown, approve: boolean, ceilingUsd?: unknown, hash?: unknown): Promise<{ ok: boolean; job?: Doc; error?: string }> {
  const job: Doc | null = await db.collection('paid_jobs').findOne({ _id: String(id ?? '') });
  if (!job) return { ok: false, error: 'job not found' };
  if (job.state !== 'WAITING_APPROVAL') return { ok: false, error: `job is ${job.state}` };
  const def = PAID_TOOLS[job.kind as PaidToolKind];
  if (!approve) {
    await db.collection('paid_jobs').updateOne({ _id: job._id }, { $set: { state: 'CANCELLED' } });
    await audit(db, 'paid_tool_rejected', job.query, `${def.label}: rejected by the user`);
    return { ok: true, job: { ...job, state: 'CANCELLED' } };
  }
  const ceiling = Number(ceilingUsd);
  if (!Number.isFinite(ceiling) || ceiling < job.estimateUsd) return { ok: false, error: `the ceiling ($${ceiling}) is below the estimate ($${job.estimateUsd})` };
  if (String(hash ?? '') !== job.hash) return { ok: false, error: 'approval does not match this exact request' };
  await db.collection('paid_jobs').updateOne({ _id: job._id }, { $set: { approved: true, ceilingUsd: ceiling, state: 'RUNNING' } });
  await audit(db, 'paid_tool_approved', job.query, `${def.label}: approved with ceiling $${ceiling}, running`);
  return executePaidTool(db, { ...job, approved: true, ceilingUsd: ceiling });
}

async function settle(db: any, job: Doc, patch: Doc): Promise<{ ok: boolean; job?: Doc; error?: string }> {
  await db.collection('paid_jobs').updateOne({ _id: job._id }, { $set: patch });
  return { ok: patch.state === 'SUCCEEDED', job: { ...job, ...patch }, error: patch.error ?? undefined };
}

async function executeOpenAiWebSearch(db: any, job: Doc, key: string): Promise<{ ok: boolean; job?: Doc; error?: string }> {
  try {
    const r = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: OA_SEARCH.model, tools: [{ type: 'web_search' }], input: job.query }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!r.ok) {
      await audit(db, 'paid_tool_failed', job.query, `OpenAI said ${r.status}; no result, search call may still bill`);
      return settle(db, job, { state: 'FAILED', error: `OpenAI said ${r.status}` });
    }
    const j: any = await r.json();
    const output = Array.isArray(j?.output) ? j.output : [];
    const searches = output.filter((o: any) => o?.type === 'web_search_call' && o?.action?.type === 'search').length || 1;
    const msg = output.find((o: any) => o?.type === 'message');
    const content = Array.isArray(msg?.content) ? msg.content : [];
    const text = content.map((c: any) => c?.text).filter(Boolean).join('\n').trim();
    const citations = content.flatMap((c: any) => (Array.isArray(c?.annotations) ? c.annotations : []))
      .filter((a: any) => a?.type === 'url_citation' && a?.url)
      .map((a: any) => ({ url: String(a.url).slice(0, 300), title: String(a.title ?? '').slice(0, 120) })).slice(0, 10);
    const inTok = Number(j?.usage?.input_tokens ?? 0);
    const outTok = Number(j?.usage?.output_tokens ?? 0);
    const spentUsd = +(searches * OA_SEARCH.searchCallUsd + (inTok * OA_SEARCH.modelInUsd + outTok * OA_SEARCH.modelOutUsd) / 1_000_000).toFixed(4);
    if (!text) {
      await audit(db, 'paid_tool_failed', job.query, 'OpenAI returned no answer text');
      return settle(db, job, { state: 'FAILED', error: 'OpenAI returned no answer text', spentUsd });
    }
    const over = spentUsd > Number(job.ceilingUsd);
    await audit(db, 'paid_tool_done', job.query, `${searches} search call(s), ${inTok}+${outTok} tokens, real cost $${spentUsd}${over ? ' (ABOVE the approved ceiling - reported honestly)' : ''}`);
    return settle(db, job, { state: 'SUCCEEDED', spentUsd, result: { kind: 'text', text: text.slice(0, 4000), citations }, error: over ? `real cost $${spentUsd} went above the approved ceiling $${job.ceilingUsd}` : null });
  } catch {
    await audit(db, 'paid_tool_failed', job.query, 'OpenAI unreachable');
    return settle(db, job, { state: 'FAILED', error: 'OpenAI unreachable' });
  }
}

async function executeTts(db: any, job: Doc, key: string, cfg: { url: string; model: string; voice?: string; name: string }): Promise<{ ok: boolean; job?: Doc; error?: string }> {
  try {
    const r = await fetch(cfg.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: cfg.model, input: job.query.slice(0, 1000), response_format: 'mp3', ...(cfg.voice ? { voice: cfg.voice } : {}) }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!r.ok) {
      await audit(db, 'paid_tool_failed', job.query, `${cfg.name} speech said ${r.status}`);
      return settle(db, job, { state: 'FAILED', error: `${cfg.name} speech said ${r.status}` });
    }
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes.length < 100) {
      await audit(db, 'paid_tool_failed', job.query, `${cfg.name} speech returned no audio`);
      return settle(db, job, { state: 'FAILED', error: `${cfg.name} speech returned no audio` });
    }
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    await mediaResults(db).insertOne({ _id: job._id, mime: 'audio/mpeg', size: bytes.length, sha256, base64: Buffer.from(bytes).toString('base64') });
    // Saving what JARVIS made needs no approval (Drive MEDIA); deleting stays an approval. The estimate is the
    // recorded cost: the speech API returns no usage, and the card said so.
    let saved: Doc = { where: 'jarvis', note: 'kept in JARVIS storage' };
    try {
      const { driveEnsureFolder, driveCreateBinary } = await import('./drive.js');
      const folder = await driveEnsureFolder(db, 'MEDIA');
      if (folder.ok) {
        const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
        const up = await driveCreateBinary(db, folder.id, `jarvis-voice-${stamp}-${String(job._id).slice(0, 8)}.mp3`, 'audio/mpeg', bytes);
        if (up.ok) saved = { where: 'drive', id: up.id, path: `MEDIA/${up.name}` };
      }
    } catch { /* save failure never hides the result */ }
    await audit(db, 'paid_tool_done', job.query, `voice ${bytes.length} bytes on ${cfg.model}, recorded cost $${job.estimateUsd} (estimate - speech returns no usage)${saved.where === 'drive' ? `, saved to Drive ${saved.path}` : ''}`);
    return settle(db, job, { state: 'SUCCEEDED', spentUsd: job.estimateUsd, spentNote: 'estimate - the speech API returns no usage', result: { kind: 'audio', mime: 'audio/mpeg', size: bytes.length, sha256, saved } });
  } catch {
    await audit(db, 'paid_tool_failed', job.query, `${cfg.name} speech unreachable`);
    return settle(db, job, { state: 'FAILED', error: `${cfg.name} speech unreachable` });
  }
}

async function executePaidTool(db: any, job: Doc): Promise<{ ok: boolean; job?: Doc; error?: string }> {
  const def = PAID_TOOLS[job.kind as PaidToolKind];
  const saved = await userSearchKey(db, def.provider);
  const key = saved && saved !== 'off' ? saved : process.env[def.provider === 'openai' ? 'OPENAI_API_KEY' : 'OPENROUTER_API_KEY'] ?? null;
  if (!key) return settle(db, job, { state: 'FAILED', error: `no ${def.provider} key at execution time` });
  if (job.kind === 'openai_web_search') return executeOpenAiWebSearch(db, job, key);
  if (job.kind === 'openai_tts') return executeTts(db, job, key, { url: 'https://api.openai.com/v1/audio/speech', model: OA_TTS.model, voice: OA_TTS.voice, name: 'OpenAI' });
  return executeTts(db, job, key, { url: 'https://openrouter.ai/api/v1/audio/speech', model: OR_TTS.model, name: 'OpenRouter' });
}

/** Finished jobs not yet reported to the chat; the next turn surfaces them (same pattern as Manus tasks). */
export async function paidToolSweep(db: any): Promise<Doc[]> {
  const done: Doc[] = await db.collection('paid_jobs').find({ state: { $in: ['SUCCEEDED', 'FAILED'] }, reported: false }).sort({ createdAt: 1 }).limit(5).toArray();
  if (done.length) await db.collection('paid_jobs').updateMany({ _id: { $in: done.map((j) => j._id) } }, { $set: { reported: true } });
  return done;
}
