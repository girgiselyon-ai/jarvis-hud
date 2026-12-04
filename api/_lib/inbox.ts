/**
 * One read-only view of everything waiting for Elyon's decision, gathered from the queues that already exist.
 * Nothing here approves anything: each item carries the exact body the owning panel would send, hash included,
 * so the notification centre can only repeat an approval that the owner's own rules already allow.
 */
type Doc = Record<string, any>;
import { mediaJobs } from './data/media.js';
import { classifyAudit, dedupeNotices } from './notify-events.js';

export interface InboxItem {
  id: string;
  type: 'device' | 'drive' | 'pull_request' | 'core_memory' | 'wiki' | 'restore' | 'spend' | 'registry' | 'agent_run' | 'gworkspace' | 'media' | 'usage';
  title: string;
  detail: string;
  at: string;
  hash?: string;
  where: string;
  endpoint?: string;
  body?: Record<string, unknown>;
}

const cut = (s: unknown, n = 120): string => String(s ?? '').replace(/\s+/g, ' ').slice(0, n);

export async function inbox(db: any): Promise<{ total: number; counts: Record<string, number>; items: InboxItem[]; notices: Array<{ at: string; type: string; detail: string }> }> {
  const items: InboxItem[] = [];
  const [dev, drive, gh, core, prof, prom, wiki4, wiki5, restore, spend, gw, media, paidTools] = await Promise.all([
    db.collection('dev_commands').find({ status: 'pending_approval' }).sort({ createdAt: -1 }).limit(20).toArray(),
    db.collection('drive_actions').find({ status: 'pending_approval' }).sort({ createdAt: -1 }).limit(20).toArray(),
    db.collection('gh_actions').find({ status: 'pending_approval' }).sort({ createdAt: -1 }).limit(10).toArray(),
    db.collection('core_proposals').find({ status: 'pending' }).sort({ createdAt: -1 }).limit(20).toArray(),
    db.collection('profile_proposals').find({ status: 'pending' }).sort({ createdAt: -1 }).limit(10).toArray(),
    db.collection('promises').find({ status: 'proposed' }).sort({ createdAt: -1 }).limit(10).toArray(),
    db.collection('wiki_proposals').find({ status: 'pending' }).sort({ at: -1 }).limit(20).toArray(),
    db.collection('wiki_pages').find({ status: 'draft' }).sort({ createdAt: -1 }).limit(20).toArray(),
    db.collection('restore_actions').find({ status: 'pending_approval' }).sort({ createdAt: -1 }).limit(5).toArray(),
    db.collection('approvals').find({ status: 'pending' }).sort({ createdAt: -1 }).limit(10).toArray(),
    db.collection('gw_actions').find({ status: 'pending_approval' }).sort({ createdAt: -1 }).limit(20).toArray(),
    mediaJobs(db).find({ state: 'WAITING_APPROVAL' }).sort({ createdAt: -1 }).limit(10).toArray(),
    db.collection('paid_jobs').find({ state: 'WAITING_APPROVAL' }).sort({ createdAt: -1 }).limit(10).toArray(),
  ]);
  const usage: Doc[] = await db.collection('usage_alerts').find({ ack: null }).sort({ at: -1 }).limit(20).toArray();
  for (const u of usage) {
    items.push({
      id: String(u._id), type: 'usage', at: String(u.at ?? ''),
      title: `Usage: ${String(u.name ?? u.provider)} crossed ${Number(u.pct)}%`,
      detail: `$${Number(u.spendUsd)} of the $${Number(u.limitUsd)} monthly limit this month. The monthly limit is the hard stop at 100%; this alert never blocks. Approve to acknowledge.`,
      where: 'settings/providers', endpoint: '/api/companion', body: { action: 'usage_ack', id: String(u._id) },
    });
  }

  for (const c of dev as Doc[]) {
    items.push({
      id: String(c._id), type: 'device', at: String(c.createdAt ?? ''),
      title: `Device: ${String(c.type ?? 'command')}`,
      detail: cut(c.args?.path ?? c.args?.text ?? c.args?.query ?? JSON.stringify(c.args ?? {})),
      hash: String(c.hash ?? ''), where: 'companion',
      endpoint: '/api/companion', body: { action: 'approve', id: String(c._id), hash: String(c.hash ?? '') },
    });
  }
  for (const a of drive as Doc[]) {
    const labels = a.labels ?? {};
    items.push({
      id: String(a._id), type: 'drive', at: String(a.createdAt ?? ''),
      title: `Drive: ${String(a.type ?? 'action')} ${labels.fileId ? `"${cut(labels.fileId, 40)}"` : ''}`.trim(),
      detail: cut(`${a.args?.name ? `${a.args.name} ` : ''}${a.args?.toFolderId && labels.toFolderId ? `to ${labels.toFolderId}` : ''}${a.args?.content ? cut(a.args.content, 80) : ''}`),
      hash: String(a.hash ?? ''), where: 'files',
      endpoint: '/api/companion', body: { action: 'drive_decide', id: String(a._id), approve: true, hash: String(a.hash ?? '') },
    });
  }
  for (const p of gh as Doc[]) {
    items.push({
      id: String(p._id), type: 'pull_request', at: String(p.createdAt ?? ''),
      title: `Pull request: ${cut(p.repo, 40)}`,
      detail: cut(`${p.title ?? ''} (${(p.files ?? []).length} file(s))`),
      hash: String(p.hash ?? ''), where: 'agents',
      endpoint: '/api/companion', body: { action: 'gh_decide', id: String(p._id), approve: true, hash: String(p.hash ?? '') },
    });
  }
  for (const p of core as Doc[]) {
    items.push({
      id: String(p._id), type: 'core_memory', at: String(p.createdAt ?? ''),
      title: `Core memory: ${String(p.kind ?? 'write')}`,
      detail: cut(p.text),
      ...(p.kind === 'add' ? { text: String(p.text ?? '').slice(0, 300) } : {}),
      where: 'memory',
      endpoint: '/api/companion', body: { action: 'core_decide', id: String(p._id), approve: true },
    });
  }
  for (const p of prof as Doc[]) {
    items.push({
      id: String(p._id), type: 'core_memory', at: String(p.createdAt ?? ''),
      title: `Profile: learned ${String(p.kind ?? 'pattern')}`,
      detail: cut(p.text),
      text: String(p.text ?? '').slice(0, 300),
      where: 'memory',
      endpoint: '/api/companion', body: { action: 'profile_decide', id: String(p._id), approve: true },
    });
  }
  for (const p of prom as Doc[]) {
    items.push({
      id: String(p._id), type: 'core_memory', at: String(p.createdAt ?? ''),
      title: `Promise (${p.who === 'user' ? 'you' : 'JARVIS'}): ${cut(p.text, 60)}`,
      detail: cut(p.text),
      text: String(p.text ?? '').slice(0, 300),
      where: 'tasks',
      endpoint: '/api/companion', body: { action: 'promise_decide', id: String(p._id), approve: true },
    });
  }
  const [wiki, wikiDrafts] = [wiki4, wiki5];
  for (const p of wiki as Doc[]) {
    items.push({
      id: String(p._id), type: 'wiki', at: String(p.at ?? ''),
      title: `Wiki edit: ${cut(p.title, 60)}`,
      detail: cut(p.body, 140),
      where: 'wiki',
      endpoint: '/api/companion', body: { action: 'wiki_decide', id: String(p._id), approve: true },
    });
  }
  for (const p of wikiDrafts as Doc[]) {
    items.push({
      id: String(p._id), type: 'wiki', at: String(p.createdAt ?? ''),
      title: `Wiki draft: ${cut(p.title, 60)}`,
      detail: cut(p.body, 140),
      where: 'wiki',
      endpoint: '/api/companion', body: { action: 'wiki_approve_draft', slug: String(p._id) },
    });
  }
  for (const r of restore as Doc[]) {
    items.push({
      id: String(r._id), type: 'restore', at: String(r.createdAt ?? ''),
      title: 'Restore from backup',
      detail: cut((r.payload?.plan ?? []).map((x: Doc) => `${x.collection}=${x.docs}`).join(' ') || 'preview ready'),
      hash: String(r.hash ?? ''), where: 'settings',
      endpoint: '/api/companion', body: { action: 'restore_decide', id: String(r._id), approve: true, hash: String(r.hash ?? '') },
    });
  }
  for (const a of spend as Doc[]) {
    items.push({
      id: String(a._id), type: 'spend', at: String(a.createdAt ?? ''),
      title: `Spend approval: ${cut(a.provider, 20)} ${cut(a.model, 30)}`,
      detail: cut(`about $${a.estUsd ?? '?'} for a ${a.sensitivity ?? 'internal'} request`),
      hash: String(a.fingerprint ?? ''), where: 'providers',
      endpoint: '/api/dispatch', body: { action: 'decide', approvalId: String(a._id), fingerprint: String(a.fingerprint ?? ''), approve: true },
    });
  }
  for (const a of gw as Doc[]) {
    const labels = a.labels ?? {};
    items.push({
      id: String(a._id), type: 'gworkspace', at: String(a.createdAt ?? ''),
      title: `Google: ${String(a.type ?? 'action')}`,
      detail: cut(Object.values(labels as Record<string, unknown>).join(' ') || JSON.stringify(a.args ?? {})),
      hash: String(a.hash ?? ''), where: 'gworkspace',
      endpoint: '/api/companion', body: { action: 'gw_decide', id: String(a._id), approve: true, hash: String(a.hash ?? '') },
    });
  }
  for (const p of paidTools as Doc[]) {
    const label = p.kind === 'openai_web_search' ? 'OpenAI web search' : 'OpenRouter paid voice';
    items.push({
      id: String(p._id), type: 'spend', at: String(p.createdAt ?? ''),
      title: `${label}: "${cut(p.query, 60)}"`,
      detail: cut(`About $${p.estimateUsd} (${p.estimateParts}). Exactly this ${p.kind === 'openrouter_tts' ? 'text spoken' : 'query'} and nothing else; nothing ran yet and nothing is spent before APPROVE.`, 260),
      hash: String(p.hash ?? ''), where: 'chat', endpoint: '/api/companion',
      body: { action: 'paid_tool_decide', id: String(p._id), approve: true, ceilingUsd: Number(p.estimateUsd), hash: String(p.hash ?? '') },
    });
  }
  for (const m of media as Doc[]) {
    const chainText = Array.isArray(m.chainSnapshot) && m.chainSnapshot.length
      ? `Chain: ${m.chainSnapshot.map((x: Doc) => `${x.name} (${x.price})`).join(' > ')}. The first provider that answers makes the image; every failed step is shown.`
      : '';
    const cost = m.estimateUsd === null || m.estimateUsd === undefined ? 'OpenAI-style token billing: no fixed price per image, the real cost shows after it runs' : m.estimateUsd === 0 ? 'cost $0' : `cost about $${m.estimateUsd}`;
    items.push({
      id: String(m._id), type: 'media', at: String(m.createdAt ?? ''),
      title: `Image: "${cut(m.params?.prompt, 60)}"`,
      detail: cut(`${m.capabilityId}, ${cost}. ${chainText ? `${chainText} ` : ''}Exactly this prompt and nothing else.`, 260),
      hash: String(m.payloadHash ?? ''), where: 'files',
      endpoint: '/api/companion', body: { action: 'media_decide', id: String(m._id), approve: true, hash: String(m.payloadHash ?? '') },
    });
  }

  const counts: Record<string, number> = {};
  for (const i of items) counts[i.type] = (counts[i.type] ?? 0) + 1;

  const auditRows: Doc[] = await db.collection('net_audit').find({}).sort({ at: -1 }).limit(400).toArray();
  const notices = dedupeNotices(
    auditRows
      .filter((a) => classifyAudit(String(a.type)) === 'notice')
      .map((a) => ({ at: String(a.at ?? ''), type: String(a.type ?? ''), detail: cut(`${a.target ?? ''} ${a.detail ?? ''}`, 110) })),
  );

  items.sort((a, b) => (a.at < b.at ? 1 : -1));
  return { total: items.length, counts, items, notices };
}
