import { queueDriveAction } from './drive.js';

type Doc = Record<string, any>;
const strip = ({ _id, ...rest }: Doc): Doc => ({ id: String(_id ?? ''), ...rest });

/** Settings + memory backup into Drive JARVIS/backups. Create-only (new names, never overwrite), DLP-checked by the Drive layer.
 *  Never includes credentials, device tokens, Drive tokens or MCP key values. */
export async function backupToDrive(db: any): Promise<{ ok: boolean; files?: string[]; pending?: number; errors?: string[]; error?: string }> {
  const all = async (n: string): Promise<Doc[]> => (await db.collection(n).find({}).toArray()).map(strip);
  const policy = (await all('net_policy')).filter((p) => p.id !== 'ladder' || true).map((p) => { const { apiKey, key, secret, token, ...rest } = p as Doc; return rest; });
  const mcp = (await all('mcp_servers')).map((s) => { const { key, apiKey, secret, token, ...rest } = s as Doc; return rest; });
  const parts: Array<[string, Doc]> = [
    ['settings', { settings: await all('settings'), policy, web: (await all('web_conf')).map(({ key, apiKey, ...r }: Doc) => r), mcp }],
    ['memory', { projects: await all('projects'), memories: await all('memories') }],
    ['library', { registry: await all('registry'), net_registry: await all('net_registry'), agents: await all('agents_md') }],
    ['routines', { routines: await all('routines') }],
  ];
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const mk = await queueDriveAction(db, 'mkdir', { name: 'backups' }, 'user');
  if (!mk.ok && !/already exists/.test(mk.error)) return { ok: false, error: mk.error };
  const files: string[] = [];
  const errors: string[] = [];
  let pending = 0;
  for (const [name, data] of parts) {
    const content = JSON.stringify({ kind: `jarvis-backup-${name}`, at: new Date().toISOString(), data }, null, 1);
    const fname = `backup-${stamp}-${name}.json`;
    if (content.length > 100_000) { errors.push(`${name}: too large for one file (${content.length} chars)`); continue; }
    const r = await queueDriveAction(db, 'write_text', { parentPath: 'backups', name: fname, content }, 'user');
    if (!r.ok) errors.push(`${name}: ${r.error}`);
    else if (r.auto) files.push(fname);
    else pending++;
  }
  return { ok: errors.length === 0, files, pending, errors };
}
