import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

/** Each user's own reminder settings for their own Google account. Nothing here is shared or preset to anyone. */
export default function GwWatch() {
  const [w, setW] = useState<{ enabled: boolean; leadMin: number; importantSenders: string[]; keywords: string[] } | null>(null);
  const [senders, setSenders] = useState('');
  const [keywords, setKeywords] = useState('');
  const [note, setNote] = useState('');
  const call = async (body: Record<string, unknown>) => {
    const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
    return r.ok ? await r.json() : null;
  };
  useEffect(() => {
    void call({ action: 'gw_watch_get' }).then((j) => { if (j) { setW(j); setSenders((j.importantSenders ?? []).join(', ')); setKeywords((j.keywords ?? []).join(', ')); } });
  }, []);
  if (!w) return null;
  const save = async (patch: Partial<typeof w>) => {
    const next = { ...w, ...patch };
    const j = await call({ action: 'gw_watch_save', ...next, importantSenders: senders, keywords });
    if (j) { setW(j); setNote('Saved.'); } else setNote('Could not save.');
  };
  const input = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 text-[11px] text-[var(--text-main)] w-full';
  return (
    <div className="flex flex-col gap-1.5 font-mono-tech text-[10px] text-[var(--text-dim)] border-t border-[rgba(var(--primary-rgb),0.15)] pt-2" data-testid="gw-watch">
      <span className="tracking-widest text-[var(--text-main)]">REMINDERS FROM YOUR GOOGLE</span>
      <label className="flex items-center gap-1.5 text-[var(--text-main)]"><input type="checkbox" checked={w.enabled} onChange={(e) => void save({ enabled: e.target.checked })} />remind me before calendar events and tell me about important mail (checked every ~10 minutes, shows in the NOTIFY bell)</label>
      <label className="flex flex-col gap-1">REMIND ME THIS MANY MINUTES BEFORE AN EVENT
        <input className={input} type="number" min={5} max={240} value={w.leadMin} onChange={(e) => setW({ ...w, leadMin: Number(e.target.value) })} onBlur={() => void save({})} />
      </label>
      <label className="flex flex-col gap-1">ALWAYS IMPORTANT SENDERS (comma separated emails or names; optional)
        <input className={input} value={senders} onChange={(e) => setSenders(e.target.value)} onBlur={() => void save({})} placeholder="boss@company.com, mum" />
      </label>
      <label className="flex flex-col gap-1">IMPORTANT WORDS IN THE SUBJECT (optional)
        <input className={input} value={keywords} onChange={(e) => setKeywords(e.target.value)} onBlur={() => void save({})} placeholder="invoice, urgent" />
      </label>
      <span>Default: any real person (not a newsletter or automatic sender) who writes to you directly counts as important. Only sender, subject and time are used for these alerts.</span>
      {note && <span className="text-[var(--primary)]">{note}</span>}
    </div>
  );
}
