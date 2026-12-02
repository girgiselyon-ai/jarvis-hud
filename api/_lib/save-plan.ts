// Step 3: saving a generated file to the destination the user chose.
// Rules in code: the user approves the exact plan (destination, folder or path, final file name, no second copy);
// no silent overwrite (a taken name becomes "name (2).ext"); no fallback to another destination; SAVED is only reported
// after the bytes are read back from the destination and the sha256 matches. A failure leaves SAVE_PENDING or FAILED with the reason.
// No real Drive or device adapter is wired in yet, so the request actions below refuse honestly and save nothing.
// The in-memory mock adapters are test fixtures for the plan/execute functions, never used by request wiring.
// This module deliberately takes plain owner/workspace ids, so it carries no dependency on the identity layer.
import crypto from 'node:crypto';

export type ArtifactState = 'generated' | 'save_pending' | 'saved' | 'failed';
export type SaveTarget = { kind: 'drive'; connectionId: string; folderId: string } | { kind: 'device'; deviceId: string; directory: string };
export interface Actor { ownerId: string; workspaceId: string }
export interface ArtifactJob { id: string; ownerId: string; workspaceId: string; name: string; mime: string; bytes: number; sha256: string; state: ArtifactState; target: SaveTarget | null; providerReceipt: string | null; error: string | null }

const ALLOWED_MIME: Record<string, string> = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', txt: 'text/plain', md: 'text/markdown', json: 'application/json', csv: 'text/csv', png: 'image/png', wav: 'audio/wav' };
const SAFE = /^[A-Za-z0-9][A-Za-z0-9 _.()-]{0,99}$/;
export const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');

/** The generated file, before any destination is chosen. Id is derived from the bytes so plan and save agree without server state. */
export function generatedArtifact(actor: Actor, name: string, bytes: Uint8Array): ArtifactJob {
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  if (!SAFE.test(name) || name.includes('..') || dot < 1 || !ALLOWED_MIME[ext]) throw Error('invalid filename');
  if (!bytes.length || bytes.length > 25_000_000) throw Error('invalid size');
  const digest = sha(bytes);
  return { id: `gen-${digest.slice(0, 16)}`, ownerId: actor.ownerId, workspaceId: actor.workspaceId, name, mime: ALLOWED_MIME[ext], bytes: bytes.length, sha256: digest, state: 'generated', target: null, providerReceipt: null, error: null };
}

export interface Adapter {
  kind: 'drive' | 'device';
  /** null when usable, otherwise the honest reason it is not */
  unavailable(target: SaveTarget): string | null;
  exists(target: SaveTarget, name: string): Promise<boolean>;
  write(target: SaveTarget, name: string, bytes: Uint8Array): Promise<{ receipt: string }>;
  read(target: SaveTarget, name: string): Promise<Uint8Array | null>;
}
export interface SavePlan { jobId: string; destination: 'Google Drive' | 'Connected device'; where: string; finalName: string; renamedBecauseTaken: boolean; otherCopies: 'none'; target: SaveTarget; planHash: string }

const whereOf = (t: SaveTarget) => (t.kind === 'drive' ? `Drive folder ${t.folderId}` : `${t.deviceId}:${t.directory}`);
const owns = (actor: Actor, job: ArtifactJob) => job.ownerId === actor.ownerId && job.workspaceId === actor.workspaceId;

/** Builds exactly what the user will approve: destination, path, final name, and that no other copy is made. */
export async function planSave(actor: Actor, job: ArtifactJob, target: SaveTarget, adapter: Adapter): Promise<SavePlan | { error: string }> {
  if (!owns(actor, job)) return { error: 'access denied' };
  if (adapter.kind !== target.kind) return { error: 'The adapter does not match the chosen destination.' };
  const why = adapter.unavailable(target); if (why) return { error: why };
  const dot = job.name.lastIndexOf('.'); const base = dot > 0 ? job.name.slice(0, dot) : job.name; const ext = dot > 0 ? job.name.slice(dot) : '';
  let finalName = job.name, n = 1;
  while (await adapter.exists(target, finalName)) { n++; finalName = `${base} (${n})${ext}`; if (n > 50) return { error: 'Too many files with this name.' }; }
  const plan = { jobId: job.id, destination: target.kind === 'drive' ? 'Google Drive' as const : 'Connected device' as const, where: whereOf(target), finalName, renamedBecauseTaken: finalName !== job.name, otherCopies: 'none' as const, target };
  return { ...plan, planHash: sha(new TextEncoder().encode(JSON.stringify([plan.jobId, plan.destination, plan.where, plan.finalName, job.sha256]))) };
}

export type SaveOutcome = { state: 'SAVED' | 'SAVE_PENDING' | 'FAILED'; job: ArtifactJob; message: string };
/** Writes only when approvedHash equals the plan the user saw. Re-checks the name right before writing, then reads the bytes back. */
export async function executeSave(actor: Actor, job: ArtifactJob, bytes: Uint8Array, plan: SavePlan, approvedHash: string, adapter: Adapter): Promise<SaveOutcome> {
  if (!owns(actor, job)) return { state: 'FAILED', job, message: 'access denied' };
  if (approvedHash !== plan.planHash) return { state: 'FAILED', job, message: 'The approval does not match this exact destination and file name anymore (something changed after you approved). Nothing was written. Plan the save again.' };
  if (plan.jobId !== job.id || sha(bytes) !== job.sha256) return { state: 'FAILED', job, message: 'The file changed after it was generated. Nothing was written.' };
  const pending: ArtifactJob = { ...job, state: 'save_pending', target: plan.target, error: null };
  const why = adapter.unavailable(plan.target);
  if (why) return { state: 'SAVE_PENDING', job: { ...pending, error: why }, message: `${why} The file is generated but NOT saved. Choose a valid destination or retry. It was not saved anywhere else.` };
  if (await adapter.exists(plan.target, plan.finalName)) return { state: 'SAVE_PENDING', job: { ...pending, error: 'name taken' }, message: 'A file with that name appeared. Nothing was overwritten. Plan the save again.' };
  let receipt: string;
  try { receipt = (await adapter.write(plan.target, plan.finalName, bytes)).receipt; } catch { return { state: 'SAVE_PENDING', job: { ...pending, error: 'write failed' }, message: 'The destination did not accept the file. Not saved. Nothing was saved anywhere else.' }; }
  const back = await adapter.read(plan.target, plan.finalName);
  if (!back || sha(back) !== job.sha256 || back.length !== job.bytes) return { state: 'FAILED', job: { ...pending, state: 'failed', error: 'read-back mismatch' }, message: 'Read-back check failed. The file is NOT confirmed saved.' };
  const saved: ArtifactJob = { ...pending, state: 'saved', providerReceipt: receipt, error: null };
  return { state: 'SAVED', job: saved, message: `Saved ${plan.finalName} to ${plan.destination} (${plan.where}). Verified by reading it back. No other copy was made.` };
}

/* ---------- in-memory mock adapters: test fixtures only. The request wiring below never uses them. ---------- */
export function mockDrive(opts: { connected: boolean; folders: string[] }): Adapter & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>(); const key = (t: SaveTarget, n: string) => `${t.kind === 'drive' ? t.folderId : ''}/${n}`;
  return { kind: 'drive', files,
    unavailable: (t) => (!opts.connected ? 'Google Drive is not connected.' : t.kind === 'drive' && !opts.folders.includes(t.folderId) ? 'That Drive folder is not available.' : null),
    exists: async (t, n) => files.has(key(t, n)), write: async (t, n, b) => { files.set(key(t, n), new Uint8Array(b)); return { receipt: `mock-drive-${sha(b).slice(0, 8)}` }; }, read: async (t, n) => files.get(key(t, n)) ?? null };
}
export function mockDevice(opts: { online: boolean; id: string; allowed: string[] }): Adapter & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>(); const key = (t: SaveTarget, n: string) => `${t.kind === 'device' ? t.deviceId + ':' + t.directory : ''}/${n}`;
  return { kind: 'device', files,
    unavailable: (t) => (t.kind !== 'device' || t.deviceId !== opts.id ? 'That device is not paired.' : !opts.online ? 'The device is offline.' : !opts.allowed.includes(t.directory) ? 'That folder is not on the device allow-list.' : null),
    exists: async (t, n) => files.has(key(t, n)), write: async (t, n, b) => { files.set(key(t, n), new Uint8Array(b)); return { receipt: `mock-device-${sha(b).slice(0, 8)}` }; }, read: async (t, n) => files.get(key(t, n)) ?? null };
}

/* ---------- request-level wiring used by /api/companion ----------
 * No real save destination exists yet: Drive is not connected for file saves, and companion devices run
 * commands but cannot receive files. So the honest behavior is to say that and save nothing. The pure
 * plan/execute functions above stay unchanged for the day a real Drive or device adapter is wired in.
 */
const NO_DESTINATION = 'No save destination is connected yet. Connect Google Drive in SETTINGS > PROVIDERS, then saving asks for your approval of the exact plan. Nothing was saved.';

export function saveDestinations() {
  return { ok: true, items: [
    { kind: 'drive', label: 'Google Drive', connected: false, note: 'Not connected. Connect it in SETTINGS > PROVIDERS, then saving here will ask for your approval of the exact plan.' },
    { kind: 'device', label: 'Connected device', connected: false, note: 'Saving files to a paired device is not available yet.' },
  ] };
}

/** action save_plan: refuses honestly while no real destination exists. Writes nothing. */
export async function savePlanAction(_ownerId: string, _body: any) {
  return { ok: false, error: NO_DESTINATION };
}

/** action save_run: refuses honestly while no real destination exists. Writes nothing. */
export async function saveRunAction(_ownerId: string, _body: any) {
  return { ok: false, error: NO_DESTINATION };
}
