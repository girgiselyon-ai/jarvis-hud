import { getDb, resetDb } from './_lib/db.js';
import { requireSession } from './_lib/session.js';
import { wikiList, wikiSave, wikiPropose, wikiDecide, wikiApproveDraft, wikiDelete, wikiSearch } from './_lib/wiki.js';
import { addReminder, listReminders, dismissReminder, findReminder, editReminder, cancelReminder } from './_lib/reminders.js';
import { knowOcr } from './_lib/ocr.js';
import { knowList, knowPart, knowEdit, knowDelete, knowSearch } from './_lib/knowledge.js';
import { driveReadText } from './_lib/drive.js';
import { runSheetsNow } from './_lib/gsheets.js';
import { runDocsNow } from './_lib/gdocs.js';
import { runTasksNow } from './_lib/gtasks.js';
import { runAnalyticsNow, runYoutubeNow } from './_lib/gmedia.js';
import { decideGwAction, gwCallback, gwDisconnect, gwDisconnectAll, gwLast, gwProbe, gwProductDisconnect, gwProductStart, gwProductsStart, gwProductsStatus, gwStart, gwStatus, listGwActions, queueGwAction, GW_ACTIONS, runGwNow, getWatch, saveWatch, gwWatchTick } from './_lib/gworkspace.js';
import { driveProjectFolder, decideDriveAction, driveCallback, driveDisconnect, driveFinish, driveInline, driveList, driveLs, driveMockDelete, driveReadForModel, driveStart, driveStatus, driveUploadSession, driveUserTrash, listDriveActions, queueDriveAction, setDriveAutoCreate, attachForModel, attachStored, DRIVE_ACTIONS } from './_lib/drive.js';
import { ghDecide, ghList, ghPropose, ghReview, ghSaveRepos } from './_lib/gitpr.js';
import { goalAdd, goalLink, goalList, goalProgress, goalReview, goalStatus } from './_lib/goals.js';
import { contactAdd, contactList, dealAdd, dealList, dealStage } from './_lib/crm.js';
import { draftReply } from './_lib/gworkspace.js';
import { tgDecide, tgInbox, tgInbound, tgSend, tgStatus } from './_lib/telegram.js';
import { semanticSearch } from './_lib/memory-search.js';
import { coreAdd, coreDecide, coreDelete, coreEdit, coreList, corePropose, coreShare } from './_lib/core.js';
import { agentCatalog, setCeiling } from './_lib/data/agent-catalog.js';
import { agentMetrics } from './_lib/data/agent-metrics.js';
import { setLearning } from './_lib/learn.js';
import { profileList, profileDecide, profileDelete, profileDistill, observeDecision } from './_lib/profile.js';
import { promiseList, promiseAdd, promisePropose, promiseDecide, promiseClose, findPromise, promiseEdit, promiseCancel } from './_lib/promises.js';
import { limitsView } from './_lib/limits.js';
import { listHooks, listIncidents, closeIncident } from './_lib/hooks.js';
import { studioBuild } from './_lib/studio.js';
import { runSelfScan } from './_lib/selfscan.js';
import { mediaCatalog, mediaQuote, mediaRun } from './_lib/media-jobs.js';
import { withLock } from './_lib/locks.js';
import { withIdempotency } from './_lib/idempotency.js';
import { mediaCatalogLive, mediaChain, mediaChainSave, mediaDecide, mediaList, mediaOption, mediaPropose, mediaResult, mediaSaveToDevice, providerStates } from './_lib/media-service.js';
import { saveDestinations, savePlanAction, saveRunAction } from './_lib/save-plan.js';
import { inbox } from './_lib/inbox.js';
import { CLOUD_ID, CLOUD_NAME, runCloudCommand } from './_lib/cloudbrowser.js';
import { smokeRun, smokeLast } from './_lib/smoke.js';
import { RISK_TABLE } from './_lib/risk.js';
import { backupToDrive } from './_lib/backup.js';
import { restoreDecide, restoreList, restorePropose } from './_lib/restore.js';
import { mcpAllow, mcpCall, mcpList, mcpRemove, mcpSave, mcpTools } from './_lib/mcp.js';
import { getMaxActive, runGet, runList, runStart, runStep, runStop, setMaxActive } from './_lib/runner.js';
import { markRunsAnnounced, peekRunResults, unannounceRun } from './_lib/run-results.js';
import { sanitizeTurnId, traceEvent, traceGet, traceList, tracePush } from './_lib/trace.js';
import { webFetch, webSearch, webStatus, setWebEnabled, mapsSearch, mapsStatus, cfSourceSearch } from './_lib/web.js';
import { proposePaidTool, decidePaidTool } from './_lib/paid-tools.js';
import { deleteArtifact, listArtifacts, saveArtifact, authDevice, createPairCode, decideCommand, pairDevice, pollCommands, queueCommand, reportResult, revokeDevice, setDeviceAllow, WHITELIST, APPROVAL_SECONDS } from './_lib/companion.js';

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  const b = req.body ?? {};
  const bearer = String(req.headers?.authorization ?? '').replace(/^Bearer\s+/i, '');
  try {
    // Device side: pairing (needs a valid one-time code), poll and report (need a device token). No HUD session involved.
    if (req.method === 'POST' && ['pair', 'poll', 'report'].includes(String(b.action))) {
      const db = await getDb();
      if (!db) { res.status(503).json({ error: 'Store not configured' }); return; }
      if (b.action === 'pair') {
        const r = await pairDevice(db, String(b.code ?? ''), String(b.name ?? ''));
        res.status(r.ok ? 200 : 403).json(r.ok ? { token: r.token, deviceId: r.deviceId, whitelist: Object.keys(WHITELIST) } : { error: r.error });
        return;
      }
      const dev = await authDevice(db, bearer);
      if (!dev) { res.status(401).json({ error: 'unknown or revoked device' }); return; }
      const gl: any = await db.collection('net_policy').findOne({ _id: 'global' });
      if (gl?.killSwitch?.active) { res.status(423).json({ error: 'kill switch active', commands: [] }); return; }
      if (b.action === 'poll') {
        res.status(200).json({ commands: await pollCommands(db, dev) });
        return;
      }
      res.status(200).json({ ok: await reportResult(db, dev, String(b.id ?? ''), b.ok === true, b.result, b.image) });
      return;
    }

    // Telegram calls this path. The secret header is the only proof it is really Telegram, and the message is stored
    // as untrusted data that waits for the owner's approval in the app. Nothing a message carries runs here.
    if (req.method === 'POST' && String(req.query?.tg ?? '') === '1') {
      const db = await getDb();
      if (!db) { res.status(503).json({ ok: false }); return; }
      const r = await tgInbound(db, b, req.headers?.['x-telegram-bot-api-secret-token']);
      res.status(200).json(r);
      return;
    }

    // Google redirects the browser back here. The one-time state we issued is the proof. No data is shown, only a redirect.
    if (req.method === 'GET' && req.query?.drive === 'callback') {
      const db = await getDb();
      let ok = false;
      if (db && req.query?.code) ok = (await driveCallback(db, String(req.headers.host), String(req.query.code), String(req.query.state ?? ''))).ok;
      res.setHeader('Location', `/?drive=${ok ? 'connected' : 'failed'}#settings`);
      res.status(302).end();
      return;
    }

    // Google redirects the browser back here (Gmail/Calendar flow, separate from Drive). The one-time state is the proof.
    if (req.method === 'GET' && req.query?.gw === 'callback') {
      const db = await getDb();
      let landing = 'failed';
      if (db && req.query?.code) {
        const r = await gwCallback(db, String(req.headers.host), String(req.query.code), String(req.query.state ?? ''));
        landing = r.ok ? 'connected' : r.error === 'partial' ? 'partial' : 'failed';
      }
      res.setHeader('Location', `/?gw=${landing}#settings`);
      res.status(302).end();
      return;
    }

    // HUD side: needs the signed-in session.
    if (!(await requireSession(req, res))) return;
    const db = await getDb();
    if (!db) { res.status(503).json({ error: 'Store not configured' }); return; }
    if (req.method === 'POST') {
      const a = String(b.action ?? '');
      if (a === 'memory_ask') { const r = await semanticSearch(db, b); res.status(r.ok ? 200 : 400).json(r); return; }
      if (a === 'tg_status') { res.status(200).json({ ok: true, ...(await tgInbox(db)) }); return; }
      if (a === 'tg_send') { const r = await tgSend(db, b.text); res.status(r.ok ? 200 : 400).json(r); return; }
      if (a === 'tg_decide') { const r = await tgDecide(db, b.id, b.approve === true); res.status(r.ok ? 200 : 400).json(r); return; }
      if (a === 'pair_code') {
        res.status(200).json(await createPairCode(db));
        return;
      }
      if (a === 'media_state') { const devs = (await db.collection('dev_devices').find({ revoked: { $ne: true } }).toArray()).map((d: any) => ({ id: d._id, name: d.name, lastSeen: d.lastSeen ?? null })); res.status(200).json({ ok: true, items: await mediaCatalogLive(db), providers: await providerStates(db), devices: devs, chain: await mediaChain(db), ...(await mediaList(db)) }); return; }
      if (a === 'media_propose') { const r = await mediaPropose(db, String(b.capabilityId ?? ''), { prompt: String(b.prompt ?? '') }); res.status(r.ok ? 200 : 400).json(r); return; }
      if (a === 'paid_tool_decide') {
        const r = await decidePaidTool(db, String(b.id ?? ''), b.approve === true, b.ceilingUsd, String(b.hash ?? ''));
        res.status(r.ok ? 200 : 400).json(r.ok ? { ...r, result: r.job.state === 'SUCCEEDED' ? (r.job.result?.kind === 'audio' ? `voice note ready, ${r.job.result.size} bytes${r.job.result.saved?.where === 'drive' ? `, saved to Drive ${r.job.result.saved.path}` : ''}, recorded cost $${r.job.spentUsd}${r.job.spentNote ? ` (${r.job.spentNote})` : ''}` : `${r.job.result?.text ?? ''}`.slice(0, 500) + ` (real cost $${r.job.spentUsd})`) : r.job.state === 'CANCELLED' ? 'cancelled' : r.job.error ?? r.job.state } : r);
        return;
      }
      if (a === 'media_decide') {
        // One decision at a time per job: a double tap cannot run the same approved job twice.
        const locked = await withLock(db, `media_decide:${String(b.id ?? '')}`, 120000, async () => mediaDecide(db, String(b.id ?? ''), b.approve === true, String(b.hash ?? '')));
        if (!locked.ok) { res.status(409).json({ ok: false, error: 'This job is already being decided. Nothing was run twice.' }); return; }
        const r = locked.value;
        res.status(r.ok ? 200 : 400).json(r.ok ? { ...r, result: r.job.state === 'SUCCEEDED' ? `${r.job.provider} image, ${r.job.size} bytes${r.job.saved ? `, ${r.job.saved.where === 'drive' ? `saved to Drive ${r.job.saved.path}` : r.job.saved.note}` : ''}` : r.job.state === 'CANCELLED' ? 'cancelled' : r.job.error ?? r.job.state } : r);
        return;
      }
      if (a === 'usage_get') { const { usageQuery } = await import('./_lib/usage.js'); const rows = await usageQuery(db, Number(b.from) || 0, Number(b.to) || Date.now()); res.status(200).json({ ok: true, rows }); return; }
      if (a === 'usage_ack') { const { usageAlertAck } = await import('./_lib/usage-alerts.js'); const r = await usageAlertAck(db, String(b.id ?? '')); res.status(r.ok ? 200 : 400).json(r); return; }
      if (a === 'media_option') { const r = await mediaOption(db, String(b.id ?? ''), b.on === true); res.status(r.ok ? 200 : 400).json(r); return; }
      if (a === 'media_save_device') {
        // The same file saved to the same place for the same job is the same write: a retry gets the first answer.
        const key = `${String(b.jobId ?? '')}|${String(b.deviceId ?? '')}|${String(b.path ?? '')}`;
        const run = await withIdempotency(db, { scope: 'media_save_device', key }, async () => mediaSaveToDevice(db, String(b.jobId ?? ''), String(b.deviceId ?? ''), String(b.path ?? '')));
        if (run.busy) { res.status(409).json({ ok: false, error: 'That save is already running.' }); return; }
        res.status(run.result?.ok ? 200 : 400).json(run.replayed ? { ...run.result, replayed: true } : run.result);
        return;
      }
      if (a === 'media_chain_save') { const r = await mediaChainSave(db, b.order); res.status(r.ok ? 200 : 400).json(r); return; }
      if (a === 'media_result') { const r = await mediaResult(db, String(b.id ?? '')); res.status(r.ok ? 200 : 404).json(r); return; }
      if (a === 'media_catalog') { res.status(200).json({ ok: true, items: mediaCatalog() }); return; }
      if (a === 'media_quote') { const r = mediaQuote(String(b.capabilityId ?? ''), b.params ?? {}); res.status(r.ok ? 200 : 400).json(r); return; }
      if (a === 'media_run') {
        // The approved hash names one exact run. The lock makes a double submit wait instead of charging twice.
        const hash = String(b.approvedHash ?? '');
        const locked = await withLock(db, `media_run:${String(b.capabilityId ?? '')}:${hash}`, 180000, async () => mediaRun('session', String(b.capabilityId ?? ''), b.params ?? {}, hash, Number(b.ceilingUsd)));
        if (!locked.ok) { res.status(409).json({ ok: false, error: 'This exact run is already in progress. Nothing was charged twice.' }); return; }
        res.status(locked.value.ok ? 200 : 400).json(locked.value);
        return;
      }
      if (a === 'selfscan_run') { const host = String(req.headers?.host ?? '').toLowerCase() || null; const report = await runSelfScan({ host, env: process.env as any }); const findings = Array.isArray((report as any).findings) ? (report as any).findings.length : Array.isArray((report as any).checks) ? (report as any).checks.length : 0; const overall = String((report as any).overall ?? (report as any).status ?? 'done'); await audit(db, 'selfscan_report', host ?? 'local', `${overall}: ${findings} check(s)`); res.status(200).json({ ok: true, report }); return; }
      if (a === 'registry_event') {
        const ev = String(b.event ?? '');
        const kind = String(b.kind ?? '').slice(0, 12);
        const name = String(b.name ?? '').slice(0, 60);
        const allowed: Record<string, string> = { draft_created: 'registry_draft_created', approved: 'registry_approved', disabled: 'registry_disabled', removed: 'registry_removed', updated: 'registry_updated' };
        const type = allowed[ev];
        if (!type || !['agent', 'skill', 'plugin'].includes(kind)) { res.status(400).json({ ok: false, error: 'bad registry event' }); return; }
        await audit(db, type, kind, name);
        res.status(200).json({ ok: true });
        return;
      }
      if (a === 'studio_build') { const r = await studioBuild(b); res.status(r.ok ? 200 : 400).json(r); return; }
      // Step 3 save step. Owner key is the existing HUD session, same as media_run; the identity layer will supply a real owner id.
      if (a === 'save_destinations') { res.status(200).json(saveDestinations()); return; }
      if (a === 'save_plan') { const r = await savePlanAction('session', b); res.status(r.ok ? 200 : 400).json(r); return; }
      if (a === 'save_run') { const r = await saveRunAction('session', b); res.status(r.ok ? 200 : 400).json(r); return; }
      if (a === 'limits_get') { res.status(200).json({ ok: true, ...(await limitsView(db)), smoke: await smokeLast(db) }); return; }
      if (a === 'risk_get') { res.status(200).json({ ok: true, table: RISK_TABLE }); return; }
      if (a === 'smoke_run') { const r = await smokeRun(db); res.status(r.ok ? 200 : 429).json(r); return; }
      if (a.startsWith('reminder_')) {
        let r: any;
        if (a === 'reminder_add') r = await addReminder(db, b.text, b.at, b.source === 'model' ? 'model' : 'user');
        else if (a === 'reminder_list') r = await listReminders(db);
        else if (a === 'reminder_dismiss') r = await dismissReminder(db, b.id);
        else if (a === 'reminder_edit' || a === 'reminder_cancel') {
          // Found by id or by one snippet of its text; several matches are reported, never guessed.
          let id = String(b.id ?? '');
          if (!id) {
            const f = await findReminder(db, b.match);
            if (!f.row) r = { ok: false, error: f.many.length > 1 ? `more than one reminder matches "${String(b.match ?? '')}": ${f.many.map((x: any) => `"${x.text}"`).join(', ')}. Say which one.` : 'no reminder matched' };
            else id = String(f.row._id);
          }
          if (!r) r = a === 'reminder_edit' ? await editReminder(db, id, { text: b.text, at: b.at }) : await cancelReminder(db, id);
        }
        else r = { ok: false, error: 'unknown action' };
        res.status(r.ok ? 200 : 400).json(r);
        return;
      }
      if (a.startsWith('wiki_')) {
        let r: any;
        if (a === 'wiki_list') r = { ok: true, ...(await wikiList(db)) };
        else if (a === 'wiki_save') r = await wikiSave(db, b);
        else if (a === 'wiki_propose') r = await wikiPropose(db, b);
        else if (a === 'wiki_decide') r = await wikiDecide(db, String(b.id ?? ''), b.approve === true);
        else if (a === 'wiki_approve_draft') r = await wikiApproveDraft(db, String(b.slug ?? ''));
        else if (a === 'wiki_delete') r = b.confirm === true ? await wikiDelete(db, String(b.slug ?? '')) : { ok: false, error: 'delete needs confirm' };
        else if (a === 'wiki_search') r = await wikiSearch(db, String(b.query ?? ''), b.slug ? String(b.slug) : undefined);
        else r = { ok: false, error: 'unknown action' };
        res.status(r.ok ? 200 : 400).json(r);
        return;
      }
      // Webhooks and incidents live on their own action prefixes: a family without its own block falls through
      // to "unknown action" and a panel then waits forever, so each new family gets its own branch.
      if (a.startsWith('hook_')) {
        let r: any;
        if (a === 'hook_list') r = { ok: true, rows: await listHooks(db, Number(b.limit) || 40) };
        else r = { ok: false, error: 'unknown action' };
        res.status(r.ok ? 200 : 400).json(r);
        return;
      }
      if (a.startsWith('incident_')) {
        let r: any;
        if (a === 'incident_list') r = { ok: true, rows: await listIncidents(db, b.openOnly === true) };
        else if (a === 'incident_close') r = b.confirm === true ? await closeIncident(db, String(b.id ?? ''), String(b.note ?? ''), 'owner') : { ok: false, error: 'closing an incident needs confirm' };
        else r = { ok: false, error: 'unknown action' };
        res.status(r.ok ? 200 : 400).json(r);
        return;
      }
      if (a.startsWith('know_')) {
        let r: any;
        if (a === 'know_list') r = { ok: true, ...(await knowList(db)) };
        else if (a === 'know_part') r = await knowPart(db, b);
        else if (a === 'know_edit') r = await knowEdit(db, String(b.id ?? ''), b);
        else if (a === 'know_delete') r = b.confirm === true ? await knowDelete(db, String(b.id ?? '')) : { ok: false, error: 'delete needs confirm' };
        else if (a === 'know_search') r = await knowSearch(db, String(b.query ?? ''), b.docId ? String(b.docId) : undefined);
        else if (a === 'know_ocr') r = await knowOcr(db, b);
        else if (a === 'know_from_drive') { const x = await driveReadText(db, String(b.fileId ?? ''), 1_500_000); r = x.ok ? { ok: true, text: x.text, truncated: x.text.length >= 1_500_000 } : x; }
        else r = { ok: false, error: 'unknown action' };
        res.status(r.ok ? 200 : 400).json(r);
        return;
      }
      // The agent catalog lives on its own action prefix. It used to sit inside the core_ block, where its name
      // never matched, so every agent_catalog call fell through to 'unknown action' and the ceilings block could
      // never load. A prefix of its own is what keeps that from happening again.
      if (a.startsWith('agent_')) {
        let r: any;
        if (a === 'agent_catalog') r = { ok: true, agents: await agentCatalog(db) };
        else if (a === 'agent_metrics') r = { ok: true, agents: await agentMetrics(db) };
        else if (a === 'agent_ceiling_set') r = await setCeiling(db, String(b.agent ?? b.id ?? ''), b);
        else r = { ok: false, error: 'unknown action' };
        res.status(r.ok ? 200 : 400).json(r);
        return;
      }
      if (a.startsWith('core_')) {
        let r: any;
        if (a === 'core_list') r = { ok: true, ...(await coreList(db, { q: b.q, category: b.category, limit: b.limit, cursor: b.cursor })) };
        else if (a === 'core_add') r = await coreAdd(db, b);
        else if (a === 'core_edit') r = await coreEdit(db, String(b.id ?? ''), b);
        else if (a === 'core_share') r = await coreShare(db, String(b.id ?? ''), b.share === true);
        else if (a === 'core_delete') r = b.confirm === true ? await coreDelete(db, String(b.id ?? '')) : { ok: false, error: 'delete needs confirm' };
        else if (a === 'core_propose') r = await corePropose(db, b);
        else if (a === 'core_decide') r = await coreDecide(db, String(b.id ?? ''), b.approve === true, typeof b.text === 'string' ? b.text : undefined);
        else if (a === 'core_learning') r = await setLearning(db, b.enabled === true);
        else r = { ok: false, error: 'unknown action' };
        res.status(r.ok ? 200 : 400).json(r);
        return;
      }
      if (a.startsWith('promise_')) {
        let r: any;
        if (a === 'promise_list') r = await promiseList(db);
        else if (a === 'promise_add') r = await promiseAdd(db, b);
        else if (a === 'promise_propose') r = await promisePropose(db, b, b.evidence);
        else if (a === 'promise_decide') r = await promiseDecide(db, String(b.id ?? ''), b.approve === true, typeof b.text === 'string' ? b.text : undefined);
        else if (a === 'promise_close') r = await promiseClose(db, String(b.id ?? ''), String(b.outcome ?? 'kept'));
        else if (a === 'promise_edit' || a === 'promise_cancel') {
          let id = String(b.id ?? '');
          if (!id) {
            const f = await findPromise(db, b.match);
            if (!f.row) r = { ok: false, error: f.many.length > 1 ? `more than one open promise matches "${String(b.match ?? '')}": ${f.many.map((x: any) => `"${x.text}"`).join(', ')}. Say which one.` : 'no open promise matched' };
            else id = String(f.row._id);
          }
          if (!r) r = a === 'promise_edit' ? await promiseEdit(db, id, { text: b.text, dueAt: b.dueAt }) : await promiseCancel(db, id);
        }
        else r = { ok: false, error: 'unknown action' };
        res.status(r.ok ? 200 : 400).json(r);
        return;
      }
      if (a.startsWith('profile_')) {
        let r: any;
        if (a === 'profile_list') r = { ok: true, ...(await profileList(db)) };
        else if (a === 'profile_decide') r = await profileDecide(db, String(b.id ?? ''), b.approve === true, typeof b.text === 'string' ? b.text : undefined);
        else if (a === 'profile_delete') r = b.confirm === true ? await profileDelete(db, String(b.id ?? '')) : { ok: false, error: 'delete needs confirm' };
        else if (a === 'profile_distill') r = await profileDistill(db);
        else r = { ok: false, error: 'unknown action' };
        res.status(r.ok ? 200 : 400).json(r);
        return;
      }
      if (a === 'gw_reply_draft') { const r = await draftReply(db, b); res.status(r.ok ? 200 : 400).json(r); return; }
      if (a.startsWith('crm_')) {
        let r: any;
        if (a === 'crm_contacts') r = { ok: true, ...(await contactList(db)) };
        else if (a === 'crm_contact_add') r = await contactAdd(db, b);
        else if (a === 'crm_deals') r = { ok: true, ...(await dealList(db)) };
        else if (a === 'crm_deal_add') r = await dealAdd(db, b);
        else if (a === 'crm_deal_stage') r = await dealStage(db, b.id, b.stage);
        else r = { ok: false, error: 'unknown action' };
        res.status(r.ok ? 200 : 400).json(r);
        return;
      }
      if (a.startsWith('goal_')) {
        let r: any;
        if (a === 'goal_list') r = { ok: true, ...(await goalList(db)) };
        else if (a === 'goal_add') r = await goalAdd(db, b);
        else if (a === 'goal_progress') r = await goalProgress(db, b.id, b.current, b.note);
        else if (a === 'goal_review') r = await goalReview(db, b.id, b.note);
        else if (a === 'goal_status') r = await goalStatus(db, b.id, b.status);
        else if (a === 'goal_link') r = await goalLink(db, b.id, b.kind, b.ref);
        else r = { ok: false, error: 'unknown action' };
        res.status(r.ok ? 200 : 400).json(r);
        return;
      }
      if (a.startsWith('gh_')) {
        if (a === 'gh_list') { res.status(200).json(await ghList(db)); return; }
        if (a === 'gh_repos') { const r = await ghSaveRepos(db, b.repos); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'gh_propose') { const r = await ghPropose(db, b.repo, b.title, b.body, b.files, b.model === true ? 'model' : 'user'); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'gh_decide') { const r = await ghDecide(db, String(b.id ?? ''), b.approve === true, String(b.hash ?? '')); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'gh_review') { const r = await ghReview(db, String(b.id ?? '')); res.status(r.ok ? 200 : 400).json(r); return; }
        res.status(400).json({ error: 'unknown action' });
        return;
      }
      if (a.startsWith('restore_')) {
        let r: any;
        if (a === 'restore_list') r = await restoreList(db);
        else if (a === 'restore_propose') r = await restorePropose(db, b.stamp);
        else if (a === 'restore_decide') r = await restoreDecide(db, b.id, b.approve === true, String(b.hash ?? ''));
        else r = { ok: false, error: 'unknown action' };
        res.status(r.ok ? 200 : 400).json(r);
        return;
      }
      if (a.startsWith('mcp_')) {
        if (a === 'mcp_list') { res.status(200).json({ servers: await mcpList(db) }); return; }
        if (a === 'mcp_save') { const r = await mcpSave(db, b); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'mcp_allow') { const r = await mcpAllow(db, String(b.id ?? ''), b.tools); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'mcp_remove') { res.status(200).json(await mcpRemove(db, String(b.id ?? ''))); return; }
        if (a === 'mcp_tools') { const r = await mcpTools(db, String(b.id ?? '')); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'mcp_call') { const r = await mcpCall(db, String(b.id ?? ''), b.tool, b.args); res.status(r.ok ? 200 : 400).json(r); return; }
        res.status(400).json({ error: 'unknown action' });
        return;
      }
      if (a === 'trace_tool') {
        // Client reports a tool the model picked (metadata only: name, status, ms) into the same turn trace.
        const tid = sanitizeTurnId(b.turnId);
        if (tid) await tracePush(db, tid, [traceEvent('tool', { name: String(b.name ?? '').slice(0, 40), status: String(b.status ?? '').slice(0, 20), ms: Number(b.ms) || 0, round: Number(b.round) || 0 })]);
        res.status(200).json({ ok: true });
        return;
      }
      if (a === 'trace_list') { res.status(200).json({ traces: await traceList(db, 10) }); return; }
      if (a === 'trace_get') { const tid = sanitizeTurnId(b.turnId); res.status(200).json({ trace: tid ? await traceGet(db, tid) : null }); return; }
      if (a.startsWith('run_')) {
        if (a === 'run_start') { const r = await runStart(db, b.goal, b.agentId, b.mode, b.project); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'run_step') { res.status(200).json(await runStep(db, String(b.id ?? ''))); return; }
        if (a === 'run_stop') { res.status(200).json(await runStop(db, String(b.id ?? ''))); return; }
        if (a === 'run_get') { res.status(200).json(await runGet(db, String(b.id ?? ''))); return; }
        if (a === 'run_list') { res.status(200).json({ runs: await runList(db), maxActive: await getMaxActive(db) }); return; }
        // Proactive run announcement: the NOTIFY poll collects finished-unannounced runs here so the
        // outcome reaches chat within one poll even when he writes nothing. Same shared collector as the
        // chat reply path - the announced flag dedupes them. The 24h window keeps long-finished
        // historical runs (announced field predates the feature) from flooding a fresh session.
        if (a === 'run_announce') { res.status(200).json({ runResults: await peekRunResults(db, { sinceMs: Date.now() - 24 * 3600 * 1000 }) }); return; }
        // Two-phase announce: the poll peeks, renders, then confirms - a lost render never loses the announcement.
        if (a === 'run_announced') { await markRunsAnnounced(db, Array.isArray(b.ids) ? b.ids : []); res.status(200).json({ ok: true }); return; }
        // Recovery: re-announce one run whose rendered result was lost (e.g. a pre-hydration append).
        if (a === 'run_unannounce') { res.status(200).json(await unannounceRun(db, String(b.id ?? ''))); return; }
        if (a === 'runner_settings') { res.status(200).json(await setMaxActive(db, b.maxActive)); return; }
        res.status(400).json({ error: 'unknown action' });
        return;
      }
      if (a === 'docs_run') { const r = await runDocsNow(db, b.type, b.args, b.source === 'model' ? 'model' : 'user'); res.status(r.ok ? 200 : 400).json(r); return; }
      if (a === 'tasks_run') { const r = await runTasksNow(db, b.type, b.args, b.source === 'model' ? 'model' : 'user'); res.status(r.ok ? 200 : 400).json(r); return; }
      if (a === 'analytics_run') { const r = await runAnalyticsNow(db, b.type, b.args, b.source === 'model' ? 'model' : 'user'); res.status(r.ok ? 200 : 400).json(r); return; }
      if (a === 'youtube_run') { const r = await runYoutubeNow(db, b.type, b.args, b.source === 'model' ? 'model' : 'user'); res.status(r.ok ? 200 : 400).json(r); return; }
      if (a === 'sheets_run') { const r = await runSheetsNow(db, b.type, b.args, b.source === 'model' ? 'model' : 'user'); res.status(r.ok ? 200 : 400).json(r); return; }
      if (a === 'web_enable') { await setWebEnabled(db, b.on === true); res.status(200).json(await webStatus(db)); return; }
      if (a.startsWith('gw_')) {
        const host = String(req.headers.host);
        if (a === 'gw_start') { const r = await gwStart(db, host); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'gw_products_start') { const r = await gwProductsStart(db, host, b.selection); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'gw_product_start') { const r = await gwProductStart(db, host, b.product, b.level); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'gw_product_disconnect') { const r = await gwProductDisconnect(db, b.product); res.status(r.ok ? 200 : 400).json({ ...r, products: await gwProductsStatus(db) }); return; }
        if (a === 'gw_probe') { const r = await gwProbe(db); res.status(200).json({ at: r.at, probe: r.products, products: await gwProductsStatus(db), last: await gwLast(db) }); return; }
        if (a === 'gw_disconnect') { res.status(200).json({ ...(await gwDisconnect(db)), status: await gwStatus(db) }); return; }
        if (a === 'gw_disconnect_all') { const r = await gwDisconnectAll(db); res.status(200).json({ ...r, status: await gwStatus(db), drive: await driveStatus(db) }); return; }
        if (a === 'gw_run') { const r = await runGwNow(db, b.type, b.args, b.source === 'model' ? 'model' : 'user'); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'gw_watch_get') { res.status(200).json(await getWatch(db)); return; }
        if (a === 'gw_watch_save') { res.status(200).json(await saveWatch(db, b)); return; }
        if (a === 'gw_queue') { const r = await queueGwAction(db, b.type, b.args, b.source === 'model' ? 'model' : 'user'); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'gw_decide') { const r = await decideGwAction(db, String(b.id ?? ''), b.approve === true, String(b.hash ?? '')); res.status(r.ok ? 200 : 400).json({ ...r, actions: await listGwActions(db) }); return; }
        res.status(400).json({ error: 'unknown action' });
        return;
      }
      if (a.startsWith('drive_')) {
        const host = String(req.headers.host);
        if (a === 'drive_start') { const r = await driveStart(db, host, b.full === true); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'drive_disconnect') { res.status(200).json({ ...(await driveDisconnect(db)), status: await driveStatus(db) }); return; }
        if (a === 'drive_project_folder') { const r = await driveProjectFolder(db, b.name); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'drive_upload_session') { const r = await driveUploadSession(db, host, b.name, b.mime, b.size, b.parentId); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'drive_finish') { const r = await driveFinish(db, String(b.id ?? '')); res.status(r.ok ? 200 : 400).json({ ...r, drive: await driveList(db) }); return; }
        if (a === 'drive_delete') {
          const id = String(b.id ?? '');
          const r = id.startsWith('mock-') ? { ok: await driveMockDelete(db, id), note: '' } : await driveUserTrash(db, id);
          res.status(r.ok ? 200 : 400).json({ ...r, drive: await driveList(db) });
          return;
        }
        if (a === 'drive_backup') { const r = await backupToDrive(db); res.status(200).json(r); return; }
        if (a === 'drive_auto_create') { const r = await setDriveAutoCreate(db, b.on === true); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'drive_attach_check') { const r = await attachForModel(db, b.name, b.text); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'drive_attach_stored') { await attachStored(db, b.name, String(b.where ?? '').slice(0, 60), b.size); res.status(200).json({ ok: true }); return; }
        if (a === 'drive_queue') { const r = await queueDriveAction(db, b.type, b.args, b.source === 'model' ? 'model' : 'user'); res.status(r.ok ? 200 : 400).json(r); return; }
        if (a === 'drive_decide') { const r = await decideDriveAction(db, String(b.id ?? ''), b.approve === true, String(b.hash ?? '')); res.status(r.ok ? 200 : 400).json({ ...r, actions: await listDriveActions(db) }); return; }
        res.status(400).json({ error: 'unknown action' });
        return;
      }
      if (a === 'artifact_save') {
        let input: any = { name: b.name, mime: b.mime, data: b.data, source: 'upload' };
        if (b.fromCommand) {
          const c: any = await db.collection('dev_commands').findOne({ _id: String(b.fromCommand) });
          if (!c || (c.status !== 'done')) { res.status(400).json({ error: 'that command has no saved output' }); return; }
          input = c.image ? { name: `${c.type}-${c.id ?? c._id}.${c.image.startsWith('iVBOR') ? 'png' : 'jpg'}`, mime: c.image.startsWith('iVBOR') ? 'image/png' : 'image/jpeg', data: c.image, source: 'device' } : { name: `${c.type}-${c._id}.txt`, mime: 'text/plain', data: c.result ?? '', source: 'device' };
        }
        const r = await saveArtifact(db, input);
        if (!r.ok) { res.status(400).json({ error: r.error }); return; }
        res.status(200).json({ ok: true, id: r.id, artifacts: await listArtifacts(db) });
        return;
      }
      if (a === 'artifact_delete') {
        if (!(await deleteArtifact(db, String(b.id ?? '')))) { res.status(400).json({ error: 'unknown file' }); return; }
        res.status(200).json({ ok: true, artifacts: await listArtifacts(db) });
        return;
      }
      if (a === 'queue') {
        const r = await queueCommand(db, String(b.deviceId ?? ''), b.type, b.args, b.source === 'model' ? 'model' : 'user');
        if (!r.ok) { res.status(400).json({ error: r.error }); return; }
      } else if (a === 'approve' || a === 'reject') {
        const r = await decideCommand(db, String(b.id ?? ''), a === 'approve', String(b.hash ?? ''));
        if (!r.ok) { res.status(400).json({ error: r.error }); return; }
        if (a === 'approve') { const c: any = await db.collection('dev_commands').findOne({ _id: String(b.id ?? '') }); if (c?.deviceId === CLOUD_ID) await runCloudCommand(db, c._id); }
      } else if (a === 'revoke') {
        if (!(await revokeDevice(db, String(b.id ?? '')))) { res.status(400).json({ error: 'unknown device' }); return; }
      } else if (a === 'device_allow') {
        const r = await setDeviceAllow(db, String(b.id ?? ''), b.types);
        if (!r.ok) { res.status(400).json({ error: r.error }); return; }
      } else {
        res.status(400).json({ error: 'unknown action' });
        return;
      }
    } else if (req.method === 'GET' && req.query?.inbox) {
      // GitHub's free scheduler can run hours apart, so an open HUD also drives the Google watch (at most once every 5 minutes).
      await gwWatchTick(db, new Date(), 5).catch(() => null);
      res.status(200).json({ ...(await inbox(db)), reminders: await listReminders(db) });
      return;
    } else if (req.method === 'GET' && req.query?.webstatus) {
      res.status(200).json(await webStatus(db));
      return;
    } else if (req.method === 'GET' && req.query?.websearch) {
      const r = await webSearch(db, String(req.query.websearch));
      res.status(r.ok ? 200 : 400).json(r);
      return;
    } else if (req.method === 'GET' && req.query?.webfetch) {
      const r = await webFetch(db, String(req.query.webfetch));
      res.status(r.ok ? 200 : 400).json(r);
      return;
    } else if (req.method === 'GET' && req.query?.mapssearch !== undefined) {
      const r = await mapsSearch(db, String(req.query.mapssearch), req.query.lat !== undefined ? Number(req.query.lat) : undefined, req.query.lng !== undefined ? Number(req.query.lng) : undefined);
      res.status(r.ok ? 200 : 400).json(r);
      return;
    } else if (req.method === 'GET' && req.query?.cfsearch !== undefined) {
      const r = await cfSourceSearch(db, String(req.query.cfsearch));
      res.status(r.ok ? 200 : 400).json(r);
      return;
    } else if (req.method === 'GET' && req.query?.paidtts !== undefined) {
      const kind = String(req.query.kind ?? 'openrouter_tts');
      if (kind !== 'openrouter_tts' && kind !== 'openai_tts') { res.status(400).json({ ok: false, error: 'unknown paid voice kind' }); return; }
      const r = await proposePaidTool(db, kind, String(req.query.paidtts));
      res.status(r.ok ? 200 : 400).json(r);
      return;
    } else if (req.method === 'GET' && req.query?.paidsearch !== undefined) {
      const r = await proposePaidTool(db, 'openai_web_search', String(req.query.paidsearch));
      res.status(r.ok ? 200 : 400).json(r);
      return;
    } else if (req.method === 'GET' && req.query?.paidresult !== undefined) {
      const j: any = await db.collection('paid_jobs').findOne({ _id: String(req.query.paidresult) });
      if (!j || j.state !== 'SUCCEEDED') { res.status(404).json({ ok: false, error: 'no finished paid result with this id' }); return; }
      res.status(200).json({ ok: true, kind: j.kind, result: j.result, spentUsd: j.spentUsd, spentNote: j.spentNote ?? null });
      return;
    } else if (req.method === 'GET' && req.query?.gwstatus) {
      res.status(200).json({ ...(await gwStatus(db)), products: await gwProductsStatus(db), last: await gwLast(db) });
      return;
    } else if (req.method === 'GET' && req.query?.gwactions) {
      res.status(200).json({ actions: await listGwActions(db), types: GW_ACTIONS });
      return;
    } else if (req.method === 'GET' && req.query?.drivestatus) {
      res.status(200).json(await driveStatus(db));
      return;
    } else if (req.method === 'GET' && req.query?.drivels) {
      const r = await driveLs(db, req.query.drivels === '1' ? undefined : String(req.query.drivels));
      res.status(r.ok ? 200 : 400).json(r);
      return;
    } else if (req.method === 'GET' && req.query?.driveread) {
      const r = await driveReadForModel(db, String(req.query.driveread));
      res.status(r.ok ? 200 : 400).json(r);
      return;
    } else if (req.method === 'GET' && req.query?.driveactions) {
      res.status(200).json({ actions: await listDriveActions(db), types: DRIVE_ACTIONS });
      return;
    } else if (req.method === 'GET' && req.query?.drivefile) {
      const r = await driveInline(db, String(req.query.drivefile));
      res.status(r.ok ? 200 : 400).json(r);
      return;
    } else if (req.method === 'GET' && req.query?.artifacts) {
      res.status(200).json({ artifacts: await listArtifacts(db), drive: await driveList(db), status: await driveStatus(db) });
      return;
    } else if (req.method === 'GET' && req.query?.artifact) {
      const x: any = await db.collection('artifacts').findOne({ _id: String(req.query.artifact) });
      res.status(x ? 200 : 404).json(x ? { id: x._id, name: x.name, kind: x.kind, mime: x.mime, data: x.data } : { error: 'unknown file' });
      return;
    } else if (req.method === 'GET' && req.query?.image) {
      const c: any = await db.collection('dev_commands').findOne({ _id: String(req.query.image) });
      res.status(200).json({ image: c?.image ?? null });
      return;
    } else if (req.method !== 'GET') {
      res.status(405).json({ error: 'method not allowed' });
      return;
    }
    const devices = [...(await db.collection('dev_devices').find({}).toArray()).map((d: any) => ({ id: d._id, name: d.name, createdAt: d.createdAt, lastSeen: d.lastSeen, revoked: d.revoked, allow: Array.isArray(d.allow) ? d.allow : null })), { id: CLOUD_ID, name: CLOUD_NAME, createdAt: null, lastSeen: null, revoked: false, cloud: true }];
    const commands = (await db.collection('dev_commands').find({}).sort({ createdAt: -1 }).limit(20).toArray()).map((c: any) => ({ id: c._id, deviceId: c.deviceId, type: c.type, args: c.args, status: c.status, source: c.source ?? 'user', hash: c.hash ?? '', hasImage: !!c.image, createdAt: c.createdAt, approvedUntil: c.approvedUntil ?? null, result: c.result ?? null }));
    res.status(200).json({ devices, commands, whitelist: WHITELIST, approvalSeconds: APPROVAL_SECONDS });
  } catch (e: any) {
    await resetDb();
    // A Drive or Google failure used to hide behind this message; keep its own words when it has them.
    const msg = String(e?.message ?? '').slice(0, 140);
    res.status(502).json({ error: 'store unreachable', ...(/^(drive|Drive|folder)/.test(msg) ? { detail: msg } : {}) });
  }
}
