import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Item { id: string; text: string; status: string; receivedAt: string; taskId: string | null }
interface Status { mode: string; chat: string; webhookSecret: string; reason: string }

async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, any> };
}
const box = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-xs text-[var(--text-main)] outline-none';
const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';

/** Telegram: notices out, and messages in that only become work when you approve them here. */
export function TelegramPanel() {
  const [st, setSt] = useState<Status | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');

  const refresh = async () => {
    const { j } = await post({ action: 'tg_status' });
    setSt((j.status as Status) ?? null);
    setItems(Array.isArray(j.items) ? j.items : []);
  };
  useEffect(() => { void refresh(); }, []);

  const send = async () => {
    const { ok, j } = await post({ action: 'tg_send', text });
    setMsg(ok ? 'Sent to your Telegram chat.' : String(j.error ?? 'not sent'));
    if (ok) setText('');
    await refresh();
  };
  const decide = async (it: Item, approve: boolean) => {
    const { ok, j } = await post({ action: 'tg_decide', id: it.id, approve });
    setMsg(ok ? (approve ? `Approved: a task was created (${String(j.taskId ?? '')}).` : 'Declined. Nothing ran.') : String(j.error ?? 'refused'));
    await refresh();
  };

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">TELEGRAM . {st?.mode ?? '—'}</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">notices out . a message in is data until you approve it . the token stays on the server</span>
      </div>
      {st && (
        <div className="font-mono-tech text-[11px] flex flex-col gap-1">
          <span className={st.mode === 'LIVE' ? 'text-[var(--ok)]' : 'text-[var(--warn,#fbbf24)]'}>{st.reason}</span>
          <span className="text-[var(--text-dim)]">chat id: {st.chat} . webhook secret: {st.webhookSecret}</span>
        </div>
      )}
      <div className="flex flex-wrap gap-2 items-center font-mono-tech text-xs">
        <input className={`${box} flex-1 min-w-[240px]`} placeholder="a notice to send to your Telegram chat" value={text} onChange={(e) => setText(e.target.value)} />
        <button className={btn} disabled={!text.trim()} onClick={() => void send()}>SEND NOTICE</button>
      </div>
      {msg && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">{msg}</div>}
      {items.length === 0 && <div className="font-mono-tech text-xs text-[var(--text-dim)]">No messages from Telegram yet. Anything that arrives waits here until you approve or decline it.</div>}
      {items.map((it) => (
        <div key={it.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2.5 flex flex-col gap-1.5 font-mono-tech text-xs">
          <div className="flex justify-between flex-wrap gap-2">
            <span className="text-[var(--text-main)] break-words">{it.text}</span>
            <span className="text-[var(--primary)]">{it.status.toUpperCase()}</span>
          </div>
          <span className="text-[var(--text-dim)]">{new Date(it.receivedAt).toLocaleString()}{it.taskId ? ` . task ${it.taskId}` : ''}</span>
          {it.status === 'waiting_approval' && (
            <div className="flex gap-2">
              <button className={btn} onClick={() => void decide(it, true)}>APPROVE AND MAKE A TASK</button>
              <button className={btn} onClick={() => void decide(it, false)}>DECLINE</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
