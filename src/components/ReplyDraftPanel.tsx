import { useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Suggestion { messageId: string; to: string; subject: string; body: string; threadId: string | null; basis: string }

async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, any> };
}
const box = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-xs text-[var(--text-main)] outline-none';
const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';

/** A reply suggestion for one email. The body is your words, never a sentence JARVIS wrote, and the suggestion is
 *  only ever queued: it goes out when you press APPROVE on the card in WAITING FOR YOU, never before. */
export function ReplyDraftPanel() {
  const [messageId, setMessageId] = useState('');
  const [text, setText] = useState('');
  const [s, setS] = useState<Suggestion | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const draft = async () => {
    setBusy(true);
    setMsg('');
    const { ok, j } = await post({ action: 'gw_reply_draft', messageId: messageId.trim(), text });
    setBusy(false);
    if (j.suggestion) setS(j.suggestion as Suggestion);
    if (ok) setMsg(String(j.note ?? 'Queued. Nothing was sent.'));
    else setMsg(String(j.error ?? 'refused'));
  };

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">REPLY SUGGESTION</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">your words only . answered on the same thread . nothing is sent before you approve</span>
      </div>
      <div className="flex flex-wrap gap-2 items-center font-mono-tech text-xs">
        <input className={`${box} w-64`} placeholder="the message id it answers" value={messageId} onChange={(e) => setMessageId(e.target.value)} />
        <button className={btn} disabled={busy || !messageId.trim() || !text.trim()} onClick={() => void draft()}>MAKE THE SUGGESTION</button>
      </div>
      <textarea className={`${box} h-28`} placeholder="what the reply should say, in your own words" value={text} onChange={(e) => setText(e.target.value)} />
      {msg && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">{msg}</div>}
      {s && (
        <div className="border border-[rgba(var(--primary-rgb),0.25)] rounded-lg p-2.5 flex flex-col gap-1 font-mono-tech text-xs">
          <span className="text-[var(--primary)]">TO {s.to}</span>
          <span className="text-[var(--text-main)]">{s.subject}</span>
          <pre className="whitespace-pre-wrap break-words text-[var(--text-main)] bg-black/30 p-2 rounded">{s.body}</pre>
          <span className="text-[var(--text-dim)]">basis: {s.basis}</span>
          <span className="text-[var(--text-dim)]">It waits as a send that needs your APPROVE. If you do not approve it, nothing leaves your account.</span>
        </div>
      )}
      {!s && <div className="font-mono-tech text-xs text-[var(--text-dim)]">Paste the id of the email you are answering, write what the reply should say, and press MAKE THE SUGGESTION. The exact message is shown back before anything is queued.</div>}
    </div>
  );
}
