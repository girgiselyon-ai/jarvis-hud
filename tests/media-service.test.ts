import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fakeDb } from './fakedb.ts';
import { mediaPropose, mediaDecide, mediaList, mediaResult, mediaCatalogLive, providerStates, setMediaFetch, setMediaSaver, mediaOption, mediaSaveToDevice, mediaChain, mediaChainSave } from '../api/_lib/media-service.ts';
import { decideCommand, pollCommands } from '../api/_lib/companion.ts';
import { runCloudflare, runHuggingFace, runGemini, runOpenAI, runOpenRouter, runPollinations, MediaError, parseCloudflareSecret } from '../api/_lib/media-providers.ts';
import { classifyAudit } from '../api/_lib/notify-events.ts';
import { inbox } from '../api/_lib/inbox.ts';

process.env.JARVIS_MASTER_KEY = 'x'.repeat(40);
const ACCT = 'a'.repeat(32);
const CF = `${ACCT}:${'t'.repeat(30)}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

function seal(provider: string, secret: string) {
  const key = crypto.scryptSync(process.env.JARVIS_MASTER_KEY!, 'jarvis-net-v1', 32);
  const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(Buffer.from(provider));
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}
async function connect(db: any, id: string, secret: string, extra: any = {}) {
  await db.collection('net_credentials').insertOne({ _id: id, ...seal(id, secret), last4: secret.slice(-4), status: 'verified' });
  await db.collection('net_policy').insertOne({ _id: id, enabled: true, mode: 'real', ...extra });
}
const resp = (status: number, body: any, bin = false) => new Response(bin ? body : JSON.stringify(body), { status });
const calls: string[] = [];
const router = (map: Record<string, (init: any) => Response>) => (async (url: any, init: any) => { const u = String(url); calls.push(u); const k = Object.keys(map).find((x) => u.includes(x)); if (!k) throw new Error('unexpected ' + u); return map[k](init); }) as any;
const cfOk = () => resp(200, { success: true, result: { image: JPG.toString('base64') } });
const cfQuota = () => resp(429, { success: false, errors: [{ code: 3036, message: 'used up' }] });
const hfOk = () => resp(200, PNG, true);

test('cloudflare secret must be ACCOUNT_ID:TOKEN', () => {
  assert.ok(parseCloudflareSecret(CF));
  assert.equal(parseCloudflareSecret('just-a-token-without-account'), null);
});

test('providers: success, quota and auth are told apart', async () => {
  const g = await runCloudflare(CF, 'a cat', router({ 'api.cloudflare.com': cfOk }));
  assert.equal(g.mime, 'image/jpeg'); assert.equal(g.costUsd, 0);
  await assert.rejects(runCloudflare(CF, 'x', router({ 'api.cloudflare.com': cfQuota })), (e: any) => e instanceof MediaError && e.kind === 'quota');
  await assert.rejects(runCloudflare(CF, 'x', router({ 'api.cloudflare.com': () => resp(403, { errors: [{ code: 10000 }] }) })), (e: any) => e.kind === 'auth');
  const h = await runHuggingFace('hf_x', 'x', router({ 'router.huggingface.co': hfOk }));
  assert.equal(h.mime, 'image/png');
  await assert.rejects(runHuggingFace('hf_x', 'x', router({ 'router.huggingface.co': () => resp(402, { error: 'credits' }) })), (e: any) => e.kind === 'quota');
  const gm = await runGemini('k', 'gemini-nano-banana-2.1', 'x', 0.0336, router({ 'generativelanguage.googleapis.com': () => resp(200, { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: PNG.toString('base64') } }] } }] }) }));
  assert.equal(gm.costUsd, 0.0336);
  await assert.rejects(runGemini('k', 'm', 'x', 0.03, router({ 'generativelanguage.googleapis.com': () => resp(200, { candidates: [{ content: { parts: [{ text: 'no' }] } }] }) })), (e: any) => e.kind === 'refused');
  const o = await runOpenAI('k', 'gpt-image-2.6-flare', 'x', router({ 'api.openai.com': () => resp(200, { data: [{ b64_json: PNG.toString('base64') }], usage: { input_tokens: 100, output_tokens: 1000 } }) }));
  assert.equal(o.costUsd, 0.0305);
  const orr = await runOpenRouter('or_x', 'a fox', router({
    'images/models': () => resp(200, { data: [{ id: 'acme/painter-xl' }, { id: 'acme/painter-xl:free' }] }),
    'api/v1/images': () => resp(200, { data: [{ b64_json: PNG.toString('base64') }], usage: { prompt_tokens: 10, completion_tokens: 500, cost: 0 } }),
  }));
  assert.equal(orr.mime, 'image/png');
  assert.equal(orr.model, 'acme/painter-xl:free');
  assert.equal(orr.costUsd, 0);
  await assert.rejects(runOpenRouter('or_x', 'x', router({ 'images/models': () => resp(200, { data: [{ id: 'acme/painter-xl' }] }) })), (e: any) => e.kind === 'unavailable' && /no free image model/.test(e.message));
  await assert.rejects(runOpenRouter('or_x', 'x', router({ 'images/models': () => resp(401, { error: 'bad key' }) })), (e: any) => e.kind === 'auth');
  await assert.rejects(runOpenRouter('or_x', 'x', router({ 'images/models': () => resp(200, { data: [{ id: 'a/b:free' }] }), 'api/v1/images': () => resp(402, { error: { message: 'no credits' } }) })), (e: any) => e.kind === 'quota');
});

test('nothing connected: no job is created and the reason is honest', async () => {
  const db = fakeDb();
  const r = await mediaPropose(db, 'free-image', { prompt: 'a red fox' });
  assert.equal(r.ok, false);
  assert.match((r as any).error, /no provider in your image chain is ready/);
  assert.equal((await db.collection('media_jobs').find({}).toArray()).length, 0);
  const cat = await mediaCatalogLive(db);
  assert.equal(cat.find((c) => c.id === 'free-image')!.availability, 'NEEDS_CONNECTION');
  assert.equal(cat.find((c) => c.id === 'real-video')!.availability, 'PLANNED');
});

test('free chain: Cloudflare first, result stored, cost 0, one run only', async () => {
  const db = fakeDb(); await connect(db, 'cloudflare', CF);
  setMediaFetch(router({ 'api.cloudflare.com': cfOk })); calls.length = 0;
  const p: any = await mediaPropose(db, 'free-image', { prompt: 'a red fox' });
  assert.ok(p.ok); assert.equal(p.job.estimateUsd, 0); assert.equal(p.job.state, 'WAITING_APPROVAL');
  assert.equal(calls.length, 0, 'proposing sends nothing');
  const bad: any = await mediaDecide(db, p.job.id, true, 'wrong-hash');
  assert.equal(bad.ok, false); assert.equal(calls.length, 0);
  const d: any = await mediaDecide(db, p.job.id, true, p.job.payloadHash);
  assert.equal(d.job.state, 'SUCCEEDED'); assert.equal(d.job.provider, 'cloudflare'); assert.equal(d.job.spentUsd, 0);
  const again: any = await mediaDecide(db, p.job.id, true, p.job.payloadHash);
  assert.equal(again.job.state, 'SUCCEEDED'); assert.equal(calls.length, 1, 'a second approve never runs the provider again');
  const res: any = await mediaResult(db, p.job.id); assert.equal(res.ok, true); assert.equal(res.mime, 'image/jpeg');
  const list = await mediaList(db); assert.equal(list.today.cloudflare, 1);
  setMediaFetch(undefined);
});

test('free chain: quota on Cloudflare switches to Hugging Face and says so, only when the user switched it on', async () => {
  const db = fakeDb(); await connect(db, 'cloudflare', CF); await connect(db, 'huggingface', 'hf_' + 'k'.repeat(20));
  assert.equal((await providerStates(db)).find((p) => p.id === 'huggingface')!.state, 'opt_in_off');
  setMediaFetch(router({ 'api.cloudflare.com': cfQuota, 'router.huggingface.co': hfOk })); calls.length = 0;
  const q: any = await mediaPropose(db, 'free-image', { prompt: 'x' });
  const off: any = await mediaDecide(db, q.job.id, true, q.job.payloadHash);
  assert.equal(off.job.state, 'FAILED'); assert.equal(calls.filter((u) => u.includes('huggingface')).length, 0, 'an option that is off is never called');
  assert.equal((await mediaOption(db, 'huggingface', true) as any).options.huggingface, true);
  setMediaFetch(router({ 'api.cloudflare.com': cfQuota, 'router.huggingface.co': hfOk })); calls.length = 0;
  const p: any = await mediaPropose(db, 'free-image', { prompt: 'a red fox' });
  const d: any = await mediaDecide(db, p.job.id, true, p.job.payloadHash);
  assert.equal(d.job.state, 'SUCCEEDED'); assert.equal(d.job.provider, 'huggingface');
  assert.equal(d.job.attempts.length, 2); assert.match(d.job.attempts[0].result, /quota/);
  const audits = (await db.collection('net_audit').find({}).toArray()).map((a: any) => a.type);
  assert.ok(audits.includes('media_provider_fallback'));
  setMediaFetch(undefined);
});

test('free chain: quota with no second provider fails honestly, and any failure (even a bad key) falls through to the next switched-on provider', async () => {
  const db = fakeDb(); await connect(db, 'cloudflare', CF);
  setMediaFetch(router({ 'api.cloudflare.com': cfQuota }));
  const p: any = await mediaPropose(db, 'free-image', { prompt: 'x' });
  const d: any = await mediaDecide(db, p.job.id, true, p.job.payloadHash);
  assert.equal(d.job.state, 'FAILED'); assert.match(d.job.error, /daily free allocation/); assert.equal(d.job.spentUsd, 0);
  assert.equal((await mediaResult(db, p.job.id)).ok, false);
  const db2 = fakeDb(); await connect(db2, 'cloudflare', CF); await connect(db2, 'huggingface', 'hf_' + 'k'.repeat(20)); await mediaOption(db2, 'huggingface', true);
  setMediaFetch(router({ 'api.cloudflare.com': () => resp(401, {}), 'router.huggingface.co': hfOk })); calls.length = 0;
  const p2: any = await mediaPropose(db2, 'free-image', { prompt: 'x' });
  const d2: any = await mediaDecide(db2, p2.job.id, true, p2.job.payloadHash);
  assert.equal(d2.job.state, 'SUCCEEDED'); assert.equal(d2.job.provider, 'huggingface');
  assert.equal(d2.job.attempts[0].provider, 'cloudflare'); assert.match(d2.job.attempts[0].result, /^auth/);
  setMediaFetch(undefined);
});

test('bytes are checked: a provider that returns junk is not accepted', async () => {
  const db = fakeDb(); await connect(db, 'huggingface', 'hf_' + 'k'.repeat(20)); await mediaOption(db, 'huggingface', true);
  setMediaFetch(router({ 'router.huggingface.co': () => resp(200, Buffer.from('<html>not an image</html>'), true) }));
  const p: any = await mediaPropose(db, 'free-image', { prompt: 'x' });
  const d: any = await mediaDecide(db, p.job.id, true, p.job.payloadHash);
  assert.equal(d.job.state, 'FAILED'); assert.match(d.job.error, /do not match/);
  setMediaFetch(undefined);
});

test('reject cancels and sends nothing; the approval card is in the inbox until decided', async () => {
  const db = fakeDb(); await connect(db, 'cloudflare', CF);
  setMediaFetch(router({})); calls.length = 0;
  const p: any = await mediaPropose(db, 'free-image', { prompt: 'a fox' });
  const box = await inbox(db);
  const it = box.items.find((i) => i.type === 'media'); assert.ok(it); assert.equal((it!.body as any).action, 'media_decide'); assert.equal(it!.hash, p.job.payloadHash);
  const r: any = await mediaDecide(db, p.job.id, false, p.job.payloadHash);
  assert.equal(r.job.state, 'CANCELLED'); assert.equal(calls.length, 0);
  assert.equal((await inbox(db)).items.filter((i) => i.type === 'media').length, 0);
  setMediaFetch(undefined);
});

test('paid: a known price must fit the provider daily limit and never runs unapproved; OpenAI (tokens, no fixed price) runs on approval and records real tokens', async () => {
  const db = fakeDb(); await connect(db, 'gemini', 'AIza' + 'k'.repeat(30), { monthlySpendLimitUsd: 0 });
  const gem = () => resp(200, { candidates: [{ content: { parts: [{ inlineData: { data: PNG.toString('base64') } }] } }] });
  setMediaFetch(router({ 'generativelanguage.googleapis.com': gem })); calls.length = 0;
  const p: any = await mediaPropose(db, 'gemini-nano-banana-2.1', { prompt: 'x' });
  assert.ok(p.ok); assert.equal(p.job.estimateUsd, 0.0336);
  const noLimit: any = await mediaDecide(db, p.job.id, true, p.job.payloadHash);
  assert.equal(noLimit.ok, false); assert.match(noLimit.error, /monthly limit/); assert.equal(calls.length, 0);
  await db.collection('net_policy').updateOne({ _id: 'gemini' }, { $set: { monthlySpendLimitUsd: 1 } });
  const ok: any = await mediaDecide(db, p.job.id, true, p.job.payloadHash);
  assert.equal(ok.job.state, 'SUCCEEDED'); assert.equal(ok.job.spentUsd, 0.0336); assert.equal(calls.length, 1);
  await connect(db, 'openai', 'sk-' + 'k'.repeat(30), { monthlySpendLimitUsd: 5 });
  const o: any = await mediaPropose(db, 'openai-gpt-image-2.6-flare', { prompt: 'x' });
  assert.ok(o.ok); assert.equal(o.job.estimateUsd, null);
  setMediaFetch(router({ 'api.openai.com': () => resp(200, { data: [{ b64_json: PNG.toString('base64') }], usage: { input_tokens: 100, output_tokens: 1000 } }) })); calls.length = 0;
  const od: any = await mediaDecide(db, o.job.id, true, o.job.payloadHash);
  assert.equal(od.ok, true); assert.equal(od.job.state, 'SUCCEEDED'); assert.equal(calls.length, 1);
  assert.equal(od.job.tokensIn, 100); assert.equal(od.job.tokensOut, 1000); assert.equal(od.job.spentUsd, 0.0305);
  setMediaFetch(undefined);
});

test('the kill switch blocks every provider; video is planned; audit classes', async () => {
  const db = fakeDb(); await connect(db, 'cloudflare', CF);
  await db.collection('net_policy').insertOne({ _id: 'global', killSwitch: { active: true } });
  const r: any = await mediaPropose(db, 'free-image', { prompt: 'x' });
  assert.equal(r.ok, false); assert.match(r.error, /kill switch/i);
  assert.equal((await providerStates(db)).find((p) => p.id === 'cloudflare')!.state, 'kill_switch');
  const v: any = await mediaPropose(db, 'real-video', { prompt: 'x', seconds: 3 } as any);
  assert.equal(v.ok, false);
  assert.equal(classifyAudit('media_job_failed'), 'notice'); assert.equal(classifyAudit('media_job_done'), 'skip');
});

test('no mock job exists: an unknown capability id is refused, never simulated', async () => {
  const db = fakeDb();
  const p: any = await mediaPropose(db, 'mock-image', { prompt: 'x' });
  assert.equal(p.ok, false); assert.match(p.error, /Unknown capability/);
  assert.equal((await db.collection('media_jobs').find({}).toArray()).length, 0);
});

test('pollinations: keyless, only after switched on, pacing answer falls through to the next option', async () => {
  const db = fakeDb(); await connect(db, 'cloudflare', CF);
  setMediaFetch(router({ 'api.cloudflare.com': cfQuota, 'image.pollinations.ai': () => resp(200, JPG, true) })); calls.length = 0;
  const a: any = await mediaPropose(db, 'free-image', { prompt: 'a lake' });
  const off: any = await mediaDecide(db, a.job.id, true, a.job.payloadHash);
  assert.equal(off.job.state, 'FAILED'); assert.equal(calls.filter((u) => u.includes('pollinations')).length, 0);
  await mediaOption(db, 'pollinations', true);
  const b: any = await mediaPropose(db, 'free-image', { prompt: 'a lake' });
  const ok: any = await mediaDecide(db, b.job.id, true, b.job.payloadHash);
  assert.equal(ok.job.state, 'SUCCEEDED'); assert.equal(ok.job.provider, 'pollinations');
  assert.ok(calls.some((u) => u.includes('image.pollinations.ai/prompt/a%20lake')));
  const g = await runPollinations('x', router({ 'image.pollinations.ai': () => resp(402, {}) }).bind(null) as any).catch((e: any) => e);
  assert.equal(g.kind, 'quota');
  const allSwitch: any = await mediaOption(db, 'cloudflare', true);
  assert.equal(allSwitch.ok, true, 'every image provider has an IN CHAIN switch now');
  assert.equal(allSwitch.options.cloudflare, true); assert.equal(allSwitch.options.gemini, false);
  setMediaFetch(undefined);
});

test('a finished image is saved automatically and announced; a failed save is told, never hidden', async () => {
  const db = fakeDb(); await connect(db, 'cloudflare', CF);
  setMediaFetch(router({ 'api.cloudflare.com': cfOk }));
  setMediaSaver(async () => ({ where: 'drive', id: 'drv1', path: 'MEDIA/jarvis-image-1.jpg' }));
  const p: any = await mediaPropose(db, 'free-image', { prompt: 'x' });
  const d: any = await mediaDecide(db, p.job.id, true, p.job.payloadHash);
  assert.equal(d.job.saved.where, 'drive'); assert.equal(d.job.saved.path, 'MEDIA/jarvis-image-1.jpg');
  let types = (await db.collection('net_audit').find({}).toArray()).map((a: any) => a.type);
  assert.ok(types.includes('media_saved'));
  assert.equal(classifyAudit('media_saved'), 'notice');
  setMediaSaver(undefined); // default saver: Drive not connected
  const p2: any = await mediaPropose(db, 'free-image', { prompt: 'y' });
  const d2: any = await mediaDecide(db, p2.job.id, true, p2.job.payloadHash);
  assert.equal(d2.job.state, 'SUCCEEDED'); assert.equal(d2.job.saved.where, 'jarvis'); assert.match(d2.job.saved.note, /Not saved to Drive/);
  types = (await db.collection('net_audit').find({}).toArray()).map((a: any) => a.type);
  assert.ok(types.includes('media_save_failed'));
  setMediaFetch(undefined);
});

test('save to device: queued as a high-risk approval, never sent before approval, exact path and bytes', async () => {
  const db = fakeDb(); await connect(db, 'cloudflare', CF);
  setMediaFetch(router({ 'api.cloudflare.com': cfOk }));
  setMediaSaver(async () => ({ where: 'jarvis', note: 'kept' }));
  const p: any = await mediaPropose(db, 'free-image', { prompt: 'x' });
  assert.equal((await mediaSaveToDevice(db, p.job.id, 'dev-1', '/tmp/a.jpg')).ok, false); // not finished yet
  const d: any = await mediaDecide(db, p.job.id, true, p.job.payloadHash);
  assert.equal(d.job.state, 'SUCCEEDED');
  assert.equal((await mediaSaveToDevice(db, p.job.id, 'dev-nope', '/tmp/a.jpg')).ok, false); // unknown device
  assert.equal((await mediaSaveToDevice(db, p.job.id, 'cloud', '/tmp/a.jpg')).ok, false); // the cloud browser cannot save files
  await db.collection('dev_devices').insertOne({ _id: 'dev-1', name: 'My PC', tokenHash: 'h', revoked: false });
  assert.equal((await mediaSaveToDevice(db, p.job.id, 'dev-1', '/tmp/a.png')).ok, false); // extension must match the image type
  const q: any = await mediaSaveToDevice(db, p.job.id, 'dev-1', '/tmp/a.jpg');
  assert.equal(q.ok, true);
  assert.equal(classifyAudit('media_save_device_queued'), 'skip');
  const c: any = await db.collection('dev_commands').findOne({ _id: q.id });
  assert.equal(c.status, 'pending_approval'); assert.equal(c.type, 'file_write_binary'); assert.equal(c.source, 'user');
  assert.deepEqual(await pollCommands(db, { _id: 'dev-1', name: 'My PC' }), []); // nothing delivered before approval
  const ib = await inbox(db);
  assert.ok(ib.items.some((i: any) => i.type === 'device' && i.id === q.id)); // the approval is in WAITING FOR YOU
  assert.equal((await decideCommand(db, q.id, true, c.hash)).ok, true);
  const [delivered] = await pollCommands(db, { _id: 'dev-1', name: 'My PC' });
  assert.equal(delivered.type, 'file_write_binary');
  assert.equal(delivered.args.path, '/tmp/a.jpg');
  const r: any = await mediaResult(db, p.job.id);
  assert.equal(delivered.args.contentBase64, r.base64); // the device gets exactly the stored bytes
  setMediaFetch(undefined); setMediaSaver(undefined);
});

test('image chain: the user arranges the order, free and paid mix, and the approval card lists the chain with prices', async () => {
  const db = fakeDb();
  assert.deepEqual(await mediaChain(db), ['cloudflare', 'pollinations', 'huggingface', 'openrouter', 'gemini', 'openai']); // default order
  assert.equal((await mediaChainSave(db, ['gemini', 'cloudflare'])).ok, false); // must list every chain provider exactly once
  assert.equal((await mediaChainSave(db, ['gemini', 'gemini', 'cloudflare', 'pollinations', 'huggingface', 'openrouter'])).ok, false);
  const saved: any = await mediaChainSave(db, ['gemini', 'openai', 'cloudflare', 'pollinations', 'huggingface', 'openrouter']);
  assert.equal(saved.ok, true);
  assert.deepEqual(await mediaChain(db), saved.chain);
  assert.equal(classifyAudit('media_chain_saved'), 'skip');

  // gemini first, switched on, inside its daily limit: the free request is made by gemini and charged its listed price
  await connect(db, 'cloudflare', CF);
  await connect(db, 'gemini', 'AIza' + 'k'.repeat(30), { monthlySpendLimitUsd: 1 });
  await mediaOption(db, 'gemini', true);
  const gem = () => resp(200, { candidates: [{ content: { parts: [{ inlineData: { data: PNG.toString('base64') } }] } }] });
  setMediaFetch(router({ 'api.cloudflare.com': cfOk, 'generativelanguage.googleapis.com': gem })); calls.length = 0;
  const p: any = await mediaPropose(db, 'free-image', { prompt: 'x' });
  assert.ok(p.ok);
  assert.deepEqual(p.job.chainSnapshot.map((x: any) => x.id), ['gemini', 'cloudflare']); // only switched-on steps, in the user's order
  assert.match(p.job.chainSnapshot[0].price, /\$0\.0336/); assert.equal(p.job.chainSnapshot[1].price, '$0');
  const ib = await inbox(db);
  const card = ib.items.find((i: any) => i.id === p.job.id);
  assert.match(card.detail, /Chain: Google Gemini \(\$0\.0336 per 1K image\) > Cloudflare Workers AI \(\$0\)/);
  const d: any = await mediaDecide(db, p.job.id, true, p.job.payloadHash);
  assert.equal(d.job.state, 'SUCCEEDED'); assert.equal(d.job.provider, 'gemini'); assert.equal(d.job.spentUsd, 0.0336);
  assert.equal(calls.filter((u) => u.includes('cloudflare')).length, 0); // the first chain provider answered, nothing else ran

  // a paid step over its monthly limit is skipped and told, the chain continues to the free one
  await db.collection('net_policy').updateOne({ _id: 'gemini' }, { $set: { monthlySpendLimitUsd: 0 } });
  const p2: any = await mediaPropose(db, 'free-image', { prompt: 'y' });
  const d2: any = await mediaDecide(db, p2.job.id, true, p2.job.payloadHash);
  assert.equal(d2.job.state, 'SUCCEEDED'); assert.equal(d2.job.provider, 'cloudflare'); assert.equal(d2.job.spentUsd, 0);
  assert.match(d2.job.attempts[0].result, /over its monthly limit/);
  setMediaFetch(undefined);
});

test('image chain: a paid step that does not answer stops the chain (it may already be charged), other failures fall through', async () => {
  const db = fakeDb();
  await connect(db, 'cloudflare', CF);
  await connect(db, 'gemini', 'AIza' + 'k'.repeat(30), { monthlySpendLimitUsd: 1 });
  await connect(db, 'openai', 'sk-' + 'k'.repeat(30), { monthlySpendLimitUsd: 5 });
  await mediaOption(db, 'gemini', true); await mediaOption(db, 'openai', true);
  await mediaChainSave(db, ['gemini', 'openai', 'cloudflare', 'pollinations', 'huggingface', 'openrouter']);
  setMediaFetch(router({ 'generativelanguage.googleapis.com': () => { throw new Error('socket hangup'); }, 'api.openai.com': () => resp(200, { data: [{ b64_json: PNG.toString('base64') }] }) })); calls.length = 0;
  const p: any = await mediaPropose(db, 'free-image', { prompt: 'x' });
  const d: any = await mediaDecide(db, p.job.id, true, p.job.payloadHash);
  assert.equal(d.job.state, 'UNKNOWN');
  assert.match(d.job.error, /did not answer/);
  assert.equal(calls.filter((u) => u.includes('openai')).length, 0); // the chain stopped; no second provider was tried
  assert.equal(calls.filter((u) => u.includes('cloudflare')).length, 0);
  setMediaFetch(undefined);
});

test('a decision without the card hash is refused, reject included', async () => {
  const db = fakeDb(); await connect(db, 'cloudflare', CF);
  setMediaFetch(router({ 'api.cloudflare.com': cfOk })); calls.length = 0;
  const p: any = await mediaPropose(db, 'free-image', { prompt: 'a red fox' });
  const noHash: any = await mediaDecide(db, p.job.id, false, '');
  assert.equal(noHash.ok, false);
  assert.match(noHash.error, /does not match this exact request/);
  const wrongHash: any = await mediaDecide(db, p.job.id, false, 'deadbeef');
  assert.equal(wrongHash.ok, false);
  const still: any = await mediaDecide(db, p.job.id, true, p.job.payloadHash);
  assert.equal(still.job.state, 'SUCCEEDED', 'the card was never decided by the hashless attempts');
  const reject: any = await mediaPropose(db, 'free-image', { prompt: 'a second fox' });
  const rejected: any = await mediaDecide(db, reject.job.id, false, reject.job.payloadHash);
  assert.equal(rejected.job.state, 'CANCELLED', 'a reject with the right hash still works');
  setMediaFetch(undefined);
});

test('a job from the list carries the hash a decision needs', async () => {
  const db = fakeDb(); await connect(db, 'cloudflare', CF);
  setMediaFetch(router({ 'api.cloudflare.com': cfOk })); calls.length = 0;
  const p: any = await mediaPropose(db, 'free-image', { prompt: 'a red fox' });
  const listed = (await mediaList(db)).jobs.find((j: any) => j.id === p.job.id) as any;
  assert.equal(typeof listed.hash, 'string');
  assert.equal(listed.hash, listed.payloadHash, 'hash is the same value under the name a decision body uses');
  const decided: any = await mediaDecide(db, listed.id, false, listed.hash);
  assert.equal(decided.job.state, 'CANCELLED', 'a decision built from the list alone is accepted');
  setMediaFetch(undefined);
});
