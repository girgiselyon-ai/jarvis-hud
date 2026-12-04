#!/usr/bin/env node
// JARVIS device companion. No dependencies. Outbound HTTPS only, no listening port.
// Runs ONLY whitelisted commands, and only after you pressed APPROVE in the HUD for that exact payload.
// Each command arrives with a hash of its payload; if it does not match, nothing runs.
// Approving a command without reading it in full is the same as giving full access to this PC.
// Optional: --local-confirm asks y/N in this window before every high-risk command.
// Usage: node jarvis-companion.mjs --url https://your-hud --code PAIRCODE   (first time)
//        node jarvis-companion.mjs                                          (afterwards)
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline/promises';

const CFG = process.env.JARVIS_COMPANION_CONFIG || path.join(os.homedir(), '.jarvis-companion.json');
const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : undefined; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(CFG, 'utf8')); } catch {}
const base = (arg('url') || cfg.url || '').replace(/\/$/, '');
const SELFTEST = process.argv.includes('--selftest');
if (!SELFTEST && !base.startsWith('https://') && !base.startsWith('http://localhost') && !base.startsWith('http://127.0.0.1')) {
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
  fs.writeFileSync(CFG, JSON.stringify({ url: base, token: j.token, deviceId: j.deviceId }), { mode: 0o600 });
  fs.chmodSync(CFG, 0o600);
  cfg = { url: base, token: j.token, deviceId: j.deviceId };
  console.log('Paired. Token saved to', CFG, '(never shown, never sent anywhere else).');
}
if (!cfg.token && !SELFTEST) { console.error('Not paired. Run with --code.'); process.exit(1); }

const WIN = os.platform() === 'win32', MAC = os.platform() === 'darwin';
const run = (cmd, args, opts = {}, input) => new Promise((res) => {
  const ch = execFile(cmd, args, { timeout: 30000, maxBuffer: 1 << 20, windowsHide: true, ...opts }, (e, out, err) => res({ ok: !e, out: String(out || '') + (err ? '\n' + String(err) : ''), err: e ? String(e.message) : '' }));
  if (input !== undefined) { ch.stdin.write(input); ch.stdin.end(); }
});
const ps = (script, env = {}) => run('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, ...env } });
const fail = (m) => ({ ok: false, result: String(m).slice(0, 500) });
const T = (x) => ({ ok: true, result: String(x).slice(0, 2000) });
const canon = (v) => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : (JSON.stringify(v) ?? 'null');
const abs = (p) => typeof p === 'string' && (path.isAbsolute(p) || /^[A-Za-z]:[\\/]/.test(p));
const which = async (c) => (await run(WIN ? 'where' : 'which', [c])).ok;

const tmpFile = (ext) => path.join(os.tmpdir(), 'jarvis-' + crypto.randomBytes(5).toString('hex') + ext);


// ---- Browser: clean headless Chrome/Edge (fresh empty profile: no cookies, no logins). Public https pages only. ----
const PRIVATE_HOST = /^(localhost|.*\.(local|internal|lan|home|corp|intranet))$/i;
const publicHttps = (v) => {
  let u; try { u = new URL(String(v)); } catch { return null; }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
  if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':') || PRIVATE_HOST.test(h)) return null;
  return u;
};
const findBrowser = async () => {
  const cands = WIN ? [process.env['ProgramFiles'] + '\\Google\\Chrome\\Application\\chrome.exe', process.env['ProgramFiles(x86)'] + '\\Google\\Chrome\\Application\\chrome.exe', process.env['ProgramFiles(x86)'] + '\\Microsoft\\Edge\\Application\\msedge.exe', process.env['ProgramFiles'] + '\\Microsoft\\Edge\\Application\\msedge.exe']
    : MAC ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
    : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
  for (const c of cands) { try { await fs.promises.access(c); return c; } catch {} }
  return null;
};
const visibleText = (html) => html
  .replace(/<(script|style|noscript|template|svg)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article)>|<br\s*\/?>/gi, '\n')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
const headless = async (extra, url) => {
  const exe = await findBrowser();
  if (!exe) return { ok: false, err: 'no Chrome or Edge found on this PC' };
  const prof = path.join(os.tmpdir(), 'jarvis-prof-' + crypto.randomBytes(5).toString('hex'));
  try {
    return await run(exe, ['--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--mute-audio', '--user-data-dir=' + prof, '--virtual-time-budget=8000', ...extra, url], { timeout: 30000, maxBuffer: 8 << 20 });
  } finally { fs.promises.rm(prof, { recursive: true, force: true }).catch(() => {}); }
};

const HANDLERS = {
  ping: async () => ({ ok: true, result: { pong: true, at: new Date().toISOString() } }),
  system_info: async () => ({ ok: true, result: { platform: os.platform(), release: os.release(), arch: os.arch(), uptimeSec: Math.round(os.uptime()), load: os.loadavg().map((x) => +x.toFixed(2)), cpus: os.cpus().length, freeMemMB: Math.round(os.freemem() / 1048576), totalMemMB: Math.round(os.totalmem() / 1048576) } }),
  notify: async (a) => {
    const text = String(a.text || '').slice(0, 120);
    if (MAC) { const r = await run('osascript', ['-e', `display notification ${JSON.stringify(text)} with title "JARVIS"`]); return r.ok ? T('shown') : fail(r.err); }
    if (WIN) { const r = await ps("Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show($env:JARVIS_TXT,'JARVIS') | Out-Null", { JARVIS_TXT: text }); return r.ok ? T('shown') : fail(r.err); }
    const r = await run('notify-send', ['JARVIS', text]); return r.ok ? T('shown') : fail(r.err);
  },
  open_url: async (a) => {
    const u = new URL(String(a.url));
    if (u.protocol !== 'https:' || u.username || u.password) return fail('refused');
    const r = MAC ? await run('open', [u.href]) : WIN ? await run('rundll32', ['url.dll,FileProtocolHandler', u.href]) : await run('xdg-open', [u.href]);
    return r.ok ? T('opened') : fail(r.err);
  },
  run_command: async (a) => {
    if (WIN && a.cwd) return fail('cwd is not supported on Windows here; use Set-Location inside the command');
    const r = WIN ? await ps(String(a.command)) : await run('/bin/sh', ['-c', String(a.command)], a.cwd && abs(a.cwd) ? { cwd: a.cwd } : {});
    const text = r.out.trim() || (r.ok ? '(no output)' : r.err);
    return { ok: r.ok, result: text.slice(0, 2000) };
  },
  file_read: async (a) => {
    if (!abs(a.path)) return fail('absolute path required');
    const st = await fs.promises.stat(a.path);
    if (!st.isFile()) return fail('not a file');
    const fh = await fs.promises.open(a.path, 'r');
    const buf = Buffer.alloc(2000);
    const { bytesRead } = await fh.read(buf, 0, 2000, 0);
    await fh.close();
    return T(buf.subarray(0, bytesRead).toString('utf8') + (st.size > 2000 ? `\n[truncated, file is ${st.size} bytes]` : ''));
  },
  file_list: async (a) => {
    if (!abs(a.path)) return fail('absolute path required');
    const items = await fs.promises.readdir(a.path, { withFileTypes: true });
    return T(items.slice(0, 100).map((d) => (d.isDirectory() ? d.name + '/' : d.name)).join('\n') + (items.length > 100 ? `\n[+${items.length - 100} more]` : ''));
  },
  file_write: async (a) => {
    if (!abs(a.path)) return fail('absolute path required');
    await (a.append ? fs.promises.appendFile : fs.promises.writeFile)(a.path, String(a.content), 'utf8');
    return T(`${a.append ? 'appended' : 'wrote'} ${String(a.content).length} chars to ${a.path}`);
  },
  file_write_binary: async (a) => {
    if (!abs(a.path)) return fail('absolute path required');
    const buf = Buffer.from(String(a.contentBase64), 'base64');
    if (!buf.length || buf.length > 700000) return fail('bad or oversized image data');
    await fs.promises.writeFile(a.path, buf);
    return T(`wrote ${buf.length} bytes (${a.mime}) to ${a.path}`);
  },
  file_delete: async (a) => {
    if (!abs(a.path)) return fail('absolute path required');
    const st = await fs.promises.lstat(a.path);
    if (!st.isFile()) return fail('only single files can be deleted, not folders or links');
    await fs.promises.unlink(a.path);
    return T('deleted ' + a.path);
  },
  open_app: async (a) => {
    const app = String(a.app);
    const r = MAC ? await run('open', ['-a', app]) : WIN ? await ps('Start-Process -FilePath $env:JARVIS_APP', { JARVIS_APP: app }) : await new Promise((res) => { try { const ch = execFile(app, [], { detached: true }, () => {}); ch.on('error', (e) => res({ ok: false, err: e.message })); setTimeout(() => res({ ok: true }), 500); ch.unref(); } catch (e) { res({ ok: false, err: e.message }); } });
    return r.ok ? T('started ' + app) : fail(r.err);
  },
  clipboard_get: async () => {
    const r = MAC ? await run('pbpaste', []) : WIN ? await ps('Get-Clipboard -Raw') : (await which('xclip')) ? await run('xclip', ['-selection', 'clipboard', '-o']) : (await which('wl-paste')) ? await run('wl-paste', []) : { ok: false, err: 'no clipboard tool (install xclip or wl-clipboard)' };
    return r.ok ? T(r.out) : fail(r.err);
  },
  clipboard_set: async (a) => {
    const text = String(a.text);
    const r = MAC ? await run('pbcopy', [], {}, text) : WIN ? await ps('Set-Clipboard -Value $env:JARVIS_TXT', { JARVIS_TXT: text }) : (await which('xclip')) ? await run('xclip', ['-selection', 'clipboard'], {}, text) : (await which('wl-copy')) ? await run('wl-copy', [], {}, text) : { ok: false, err: 'no clipboard tool (install xclip or wl-clipboard)' };
    return r.ok ? T('clipboard set') : fail(r.err);
  },
  input_type: async (a) => {
    const text = String(a.text);
    if (WIN) { const esc = text.replace(/[+^%~(){}[\]]/g, (c) => '{' + c + '}'); const r = await ps('Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait($env:JARVIS_TXT)', { JARVIS_TXT: esc }); return r.ok ? T('typed') : fail(r.err); }
    if (MAC) { const r = await run('osascript', ['-e', `tell application "System Events" to keystroke ${JSON.stringify(text)}`]); return r.ok ? T('typed') : fail(r.err); }
    if (!(await which('xdotool'))) return fail('xdotool not installed');
    const r = await run('xdotool', ['type', '--', text]); return r.ok ? T('typed') : fail(r.err);
  },
  input_key: async (a) => {
    const parts = String(a.key).split('+');
    const key = parts.pop();
    const mods = parts;
    const NAMED = { enter: 'ENTER', tab: 'TAB', esc: 'ESC', escape: 'ESC', space: ' ', backspace: 'BACKSPACE', delete: 'DELETE', up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT', home: 'HOME', end: 'END' };
    if (WIN) {
      const m = { ctrl: '^', shift: '+', alt: '%' };
      if (mods.some((x) => !m[x])) return fail('modifiers: ctrl, shift, alt');
      const k = NAMED[key] ? (NAMED[key] === ' ' ? ' ' : '{' + NAMED[key] + '}') : key.length === 1 ? key : /^f\d{1,2}$/.test(key) ? '{' + key.toUpperCase() + '}' : null;
      if (!k) return fail('unknown key');
      const r = await ps('Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait($env:JARVIS_TXT)', { JARVIS_TXT: mods.map((x) => m[x]).join('') + k });
      return r.ok ? T('pressed ' + a.key) : fail(r.err);
    }
    if (MAC) {
      const m = { ctrl: 'control down', shift: 'shift down', alt: 'option down', cmd: 'command down' };
      if (mods.some((x) => !m[x])) return fail('modifiers: ctrl, shift, alt, cmd');
      const codes = { enter: 36, tab: 48, esc: 53, escape: 53, space: 49, backspace: 51, delete: 117, up: 126, down: 125, left: 123, right: 124 };
      const using = mods.length ? ` using {${mods.map((x) => m[x]).join(', ')}}` : '';
      const act = codes[key] !== undefined ? `key code ${codes[key]}` : key.length === 1 ? `keystroke ${JSON.stringify(key)}` : null;
      if (!act) return fail('unknown key');
      const r = await run('osascript', ['-e', `tell application "System Events" to ${act}${using}`]); return r.ok ? T('pressed ' + a.key) : fail(r.err);
    }
    if (!(await which('xdotool'))) return fail('xdotool not installed');
    const r = await run('xdotool', ['key', String(a.key).replace('enter', 'Return').replace('esc', 'Escape')]); return r.ok ? T('pressed ' + a.key) : fail(r.err);
  },
  mouse_click: async (a) => {
    const { x, y } = a; const right = a.button === 'right'; const n = a.double ? 2 : 1;
    if (WIN) {
      const src = 'Add-Type -TypeDefinition \'using System;using System.Runtime.InteropServices;public class M{[DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);[DllImport("user32.dll")]public static extern void mouse_event(int f,int x,int y,int d,int e);}\';' +
        `[M]::SetCursorPos(${x | 0},${y | 0});1..${n} | % { [M]::mouse_event(${right ? '8' : '2'},0,0,0,0); [M]::mouse_event(${right ? '16' : '4'},0,0,0,0) }`;
      const r = await ps(src); return r.ok ? T(`clicked ${x},${y}`) : fail(r.err);
    }
    if (MAC) { if (!(await which('cliclick'))) return fail('install cliclick (brew install cliclick) for mouse control'); const r = await run('cliclick', [`${right ? 'rc' : a.double ? 'dc' : 'c'}:${x | 0},${y | 0}`]); return r.ok ? T(`clicked ${x},${y}`) : fail(r.err); }
    if (!(await which('xdotool'))) return fail('xdotool not installed');
    const r = await run('xdotool', ['mousemove', String(x | 0), String(y | 0), 'click', '--repeat', String(n), right ? '3' : '1']); return r.ok ? T(`clicked ${x},${y}`) : fail(r.err);
  },
  browser_read: async (a) => {
    const u = publicHttps(a.url); if (!u) return fail('public https pages only');
    const r = await headless(['--dump-dom'], u.href);
    if (!r.ok && !r.out) return fail(r.err);
    const t = visibleText(r.out.split('\n').filter((l) => !/^\[\d+:\d+:\d+\/[\d.]+:(ERROR|WARNING|INFO|VERBOSE)/.test(l)).join('\n'));
    return t ? { ok: true, result: ('[UNTRUSTED page text from ' + u.hostname + ']\n' + t).slice(0, 6000) } : fail('page returned no visible text');
  },
  browser_shot: async (a) => {
    const u = publicHttps(a.url); if (!u) return fail('public https pages only');
    const f = tmpFile('.png');
    const r = await headless(['--screenshot=' + f, '--window-size=1024,720', '--hide-scrollbars'], u.href);
    try {
      const b = await fs.promises.readFile(f);
      if (b.length > 650000) return fail(`picture too large (${b.length} bytes)`);
      return { ok: true, result: `picture of ${u.hostname}, ${b.length} bytes`, image: b.toString('base64') };
    } catch { return fail(r.err || 'no picture was produced'); } finally { fs.promises.unlink(f).catch(() => {}); }
  },
  screenshot: async () => {
    const f = tmpFile('.jpg');
    let r;
    if (WIN) r = await ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $bmp=New-Object System.Drawing.Bitmap($b.Width,$b.Height); $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left,$b.Top,0,0,$bmp.Size); $bmp.Save($env:JARVIS_OUT,[System.Drawing.Imaging.ImageFormat]::Jpeg)`, { JARVIS_OUT: f });
    else if (MAC) r = await run('screencapture', ['-x', '-t', 'jpg', f]);
    else if (await which('import')) r = await run('import', ['-window', 'root', '-resize', '1280x', f]);
    else if (await which('scrot')) r = await run('scrot', ['-o', f]);
    else if (await which('gnome-screenshot')) r = await run('gnome-screenshot', ['-f', f]);
    else r = { ok: false, err: 'no screenshot tool found' };
    try {
      if (!r.ok) return fail(r.err);
      const b = await fs.promises.readFile(f);
      if (b.length > 650000) return fail(`screenshot too large (${b.length} bytes)`);
      return { ok: true, result: `screenshot ${b.length} bytes`, image: b.toString('base64') };
    } catch (e) { return fail(e.message); } finally { fs.promises.unlink(f).catch(() => {}); }
  },
};
const HIGH = new Set(['run_command', 'file_write', 'file_write_binary', 'file_delete', 'open_app', 'input_type', 'input_key', 'mouse_click', 'clipboard_set']);
// --selftest: prove this machine can serve the commands, before pairing and without approving anything.
// It runs only the two harmless handlers (ping, system_info) and looks for the tools each command needs.
if (SELFTEST) {
  const rows = [];
  const check = async (name, fn) => {
    let detail = '';
    let ok = false;
    try { const r = await fn(); ok = r.ok !== false; detail = String(typeof r.result === 'object' ? JSON.stringify(r.result) : r.result).slice(0, 120); } catch (e) { detail = e instanceof Error ? e.message : 'error'; }
    rows.push(`${ok ? 'OK  ' : 'NO  '} ${name}${detail ? ' - ' + detail : ''}`);
  };
  console.log('JARVIS companion self-test on ' + os.platform() + ' ' + os.arch() + ', node ' + process.version);
  await check('ping', () => HANDLERS.ping());
  await check('system_info', () => HANDLERS.system_info());
  const tools = WIN ? ['powershell', 'where'] : MAC ? ['osascript', 'screencapture', 'open'] : ['xdotool', 'scrot', 'xclip', 'which'];
  for (const t of tools) await check('tool ' + t, async () => ({ ok: await which(t), result: (await which(t)) ? 'found' : 'not found' }));
  const needs = {
    notify: WIN ? 'powershell' : MAC ? 'osascript' : 'notify-send',
    open_url: 'the desktop browser',
    run_command: 'a shell on this machine',
    file_read: 'nothing extra', file_list: 'nothing extra', file_write: 'nothing extra', file_write_binary: 'nothing extra', file_delete: 'nothing extra',
    open_app: 'nothing extra',
    input_type: WIN ? 'powershell' : MAC ? 'osascript' : 'xdotool',
    input_key: WIN ? 'powershell' : MAC ? 'osascript' : 'xdotool',
    mouse_click: WIN ? 'powershell' : MAC ? 'osascript' : 'xdotool',
    screenshot: WIN ? 'powershell' : MAC ? 'screencapture' : 'scrot or import',
    clipboard_get: WIN ? 'powershell' : MAC ? 'osascript' : 'xclip',
    clipboard_set: WIN ? 'powershell' : MAC ? 'osascript' : 'xclip',
    browser_read: 'nothing extra (headless browser inside this file)',
    browser_shot: 'nothing extra (headless browser inside this file)',
  };
  console.log('');
  console.log('Commands this build knows, and what each one needs here:');
  for (const [name, need] of Object.entries(needs)) console.log(`  ${HIGH.has(name) ? 'HIGH' : 'LOW '} ${name.padEnd(18)} needs: ${need}`);
  console.log('');
  console.log(rows.join('\n'));
  console.log('');
  console.log('Nothing was approved, queued or changed by this test. High-risk commands still need your APPROVE in the HUD, and --local-confirm asks y/N here as well.');
  process.exit(0);
}

const rl = process.argv.includes('--local-confirm') ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null;

console.log('Polling', base, 'every 5s. Ctrl+C to stop.');
for (;;) {
  try {
    const { status, j } = await call({ action: 'poll' }, cfg.token);
    if (status === 401) { console.error('Device revoked or unknown. Stopping.'); process.exit(1); }
    if (status === 423) console.log('Kill switch active, idle.');
    for (const c of j.commands || []) {
      const h = Object.hasOwn(HANDLERS, c.type) ? HANDLERS[c.type] : null;
      let out;
      const expect = canon({ id: c.id, deviceId: cfg.deviceId, type: c.type, args: c.args });
      // The server hashed (id, device, type, args) at approval. Recompute here: tampering or a mix-up means nothing runs.
      const okHash = c.hash && cfg.deviceId && (crypto.createHash('sha256').update(expect).digest('hex') === c.hash);
      if (!h) out = fail('not whitelisted');
      else if (!okHash) out = fail('payload hash mismatch, refused');
      else {
        console.log(new Date().toISOString(), 'APPROVED:', c.type, JSON.stringify(c.args).slice(0, 300));
        if (rl && HIGH.has(c.type) && (await rl.question('Run this on this PC? [y/N] ')).trim().toLowerCase() !== 'y') out = fail('declined locally');
        else { try { out = await h(c.args || {}); } catch (e) { out = fail(e.message); } }
      }
      console.log(new Date().toISOString(), c.type, out.ok ? 'ok' : 'failed');
      await call({ action: 'report', id: c.id, ok: out.ok, result: out.result, image: out.image }, cfg.token);
    }
  } catch (e) { console.error('link error:', e.message); }
  await sleep(5000);
}
