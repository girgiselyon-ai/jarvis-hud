#!/usr/bin/env node
// JARVIS device companion. No dependencies. Outbound HTTPS only, no listening port.
// Runs ONLY the 4 whitelisted commands, and only after you pressed APPROVE in the HUD.
// Usage: node jarvis-companion.mjs --url https://your-hud --code PAIRCODE   (first time)
//        node jarvis-companion.mjs                                          (afterwards)
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CFG = process.env.JARVIS_COMPANION_CONFIG || path.join(os.homedir(), '.jarvis-companion.json');
const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : undefined; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(CFG, 'utf8')); } catch {}
const base = (arg('url') || cfg.url || '').replace(/\/$/, '');
if (!base.startsWith('https://') && !base.startsWith('http://localhost') && !base.startsWith('http://127.0.0.1')) {
  console.error('Need --url https://... (https only)'); process.exit(1);
}

async function call(body, token) {
  const r = await fetch(base + '/api/companion', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, j };
}

if (arg('code')) {
  const { status, j } = await call({ action: 'pair', code: arg('code'), name: arg('name') || os.hostname() });
  if (status !== 200) { console.error('Pairing failed:', j.error); process.exit(1); }
  fs.writeFileSync(CFG, JSON.stringify({ url: base, token: j.token }), { mode: 0o600 });
  fs.chmodSync(CFG, 0o600);
  cfg = { url: base, token: j.token };
  console.log('Paired. Token saved to', CFG, '(never shown, never sent anywhere else).');
}
if (!cfg.token) { console.error('Not paired. Run with --code.'); process.exit(1); }

const run = (cmd, args) => new Promise((res) => execFile(cmd, args, { timeout: 8000 }, (e, out) => res(e ? { ok: false, out: String(e.message) } : { ok: true, out })));

const HANDLERS = {
  ping: async () => ({ ok: true, result: { pong: true, at: new Date().toISOString() } }),
  system_info: async () => ({ ok: true, result: { platform: os.platform(), release: os.release(), arch: os.arch(), uptimeSec: Math.round(os.uptime()), load: os.loadavg().map((x) => +x.toFixed(2)), cpus: os.cpus().length, freeMemMB: Math.round(os.freemem() / 1048576), totalMemMB: Math.round(os.totalmem() / 1048576) } }),
  notify: async (a) => {
    const text = String(a.text || '').slice(0, 120);
    const p = os.platform();
    if (p === 'darwin') return { ...(await run('osascript', ['-e', `display notification ${JSON.stringify(text)} with title "JARVIS"`])), result: 'shown' };
    if (p === 'linux') return { ...(await run('notify-send', ['JARVIS', text])), result: 'shown' };
    if (p === 'win32') {
      const ps = "Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show($env:JARVIS_TXT,'JARVIS') | Out-Null";
      return new Promise((res) => execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 60000, env: { ...process.env, JARVIS_TXT: text } }, (e) => res({ ok: !e, result: e ? String(e.message) : 'shown' })));
    }
    return { ok: false, result: 'unsupported platform' };
  },
  open_url: async (a) => {
    const u = new URL(String(a.url));
    if (u.protocol !== 'https:' || u.username || u.password) return { ok: false, result: 'refused' };
    const p = os.platform();
    const r = p === 'darwin' ? await run('open', [u.href]) : p === 'win32' ? await run('rundll32', ['url.dll,FileProtocolHandler', u.href]) : await run('xdg-open', [u.href]);
    return { ok: r.ok, result: r.ok ? 'opened' : r.out };
  },
};

console.log('Polling', base, 'every 5s. Ctrl+C to stop.');
for (;;) {
  try {
    const { status, j } = await call({ action: 'poll' }, cfg.token);
    if (status === 401) { console.error('Device revoked or unknown. Stopping.'); process.exit(1); }
    if (status === 423) console.log('Kill switch active, idle.');
    for (const c of j.commands || []) {
      const h = Object.hasOwn(HANDLERS, c.type) ? HANDLERS[c.type] : null;
      const out = h ? await h(c.args || {}) : { ok: false, result: 'not whitelisted' };
      console.log(new Date().toISOString(), c.type, out.ok ? 'ok' : 'failed');
      await call({ action: 'report', id: c.id, ok: out.ok, result: out.result }, cfg.token);
    }
  } catch (e) { console.error('link error:', e.message); }
  await sleep(5000);
}
