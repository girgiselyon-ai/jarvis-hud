/**
 * Chat trace: one record per user turn, so the Cosmos can draw what the system really did
 * from the instant a prompt is sent. METADATA ONLY by construction: step names, provider/model,
 * status, sizes, timings. No prompt text, no reply text, no user content - the whitelist below
 * drops anything else even if a caller tries.
 */
type Doc = Record<string, any>;
const now = () => new Date().toISOString();

/** Allowed metadata keys per step. Anything else is dropped before it reaches the store. */
const META_KEYS: Record<string, string[]> = {
  intake: ['chars', 'images', 'stream', 'round'],
  brain_selected: ['brain', 'kind', 'fallback'],
  context_assembled: ['coreChars', 'connChars', 'project'],
  vision_branch: ['images', 'model', 'ok'],
  candidate_attempt: ['provider', 'model', 'ok', 'status', 'ms'],
  tool: ['name', 'status', 'ms', 'round'],
  reply_sent: ['chars', 'ms', 'mock'],
  error: ['where', 'ms'],
};

export interface TraceEvent { t: string; step: string; [k: string]: string | number | boolean }

/** Coerce to a safe number/bool/short-string metadata value. */
const cleanVal = (v: unknown): string | number | boolean => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return Math.round(v);
  return String(v ?? '').slice(0, 120);
};

/** Build one whitelisted event. Unknown steps become 'error', unknown keys are dropped. */
export function traceEvent(step: string, meta: Record<string, unknown> = {}): TraceEvent {
  const s = META_KEYS[step] ? step : 'error';
  const e: TraceEvent = { t: now(), step: s };
  for (const k of META_KEYS[s]) if (meta[k] !== undefined) e[k] = cleanVal(meta[k]);
  if (s === 'error' && step !== 'error') e.where = `unknown step ${String(step).slice(0, 40)}`;
  return e;
}

const TURN_RE = /^[a-z0-9][a-z0-9-]{5,39}$/;
/** Client-generated turn id, sanitized. Empty when invalid - tracing is skipped, chat never breaks. */
export function sanitizeTurnId(v: unknown): string {
  const s = String(v ?? '').toLowerCase();
  return TURN_RE.test(s) ? s : '';
}

const KEEP = 50;

/** Append events to the turn's trace (creating it on first use). Never throws: tracing must never break a chat. */
export async function tracePush(db: any, turnId: string, events: TraceEvent[], done = false): Promise<void> {
  if (!db || !turnId || !events.length) return;
  try {
    const col = db.collection('chat_traces');
    await col.updateOne(
      { _id: turnId },
      {
        $push: { events: { $each: events } },
        $set: { updatedAt: now(), ...(done ? { done: true } : {}) },
        $setOnInsert: { startedAt: now() },
      },
      { upsert: true },
    );
    // Keep only the newest KEEP traces.
    const ids = await col.find({}, { projection: { _id: 1 } }).sort({ updatedAt: -1 }).skip(KEEP).limit(500).toArray().catch(() => []);
    if (ids.length) await col.deleteMany({ _id: { $in: ids.map((d: Doc) => d._id) } });
  } catch {
    /* tracing must never break a chat */
  }
}

/** One turn's tool events, metadata only: what a single reply actually ran, in order. */
export async function traceGet(db: any, turnId: string): Promise<Doc | null> {
  try {
    const r: Doc | null = await db.collection('chat_traces').findOne({ _id: turnId });
    if (!r) return null;
    const events: Doc[] = Array.isArray(r.events) ? r.events : [];
    return {
      id: r._id,
      startedAt: r.startedAt ?? null,
      updatedAt: r.updatedAt ?? null,
      done: r.done === true,
      tools: events.filter((e) => e.step === 'tool').slice(0, 40).map((e) => ({ name: String(e.name ?? ''), status: String(e.status ?? ''), ms: Number(e.ms ?? 0), round: Number(e.round ?? 0) })),
    };
  } catch {
    return null;
  }
}

/** Newest traces first, for the Cosmos. */
export async function traceList(db: any, limit = 10): Promise<Doc[]> {
  try {
    const rows: Doc[] = await db.collection('chat_traces').find({}).sort({ updatedAt: -1 }).limit(Math.min(20, Math.max(1, limit))).toArray();
    return rows.map((r) => ({ id: r._id, startedAt: r.startedAt, updatedAt: r.updatedAt, done: r.done === true, events: Array.isArray(r.events) ? r.events.slice(0, 40) : [] }));
  } catch {
    return [];
  }
}
