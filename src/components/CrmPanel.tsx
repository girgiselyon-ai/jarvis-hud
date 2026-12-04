import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Contact { id: string; name: string; org: string; email: string; phone: string; notes: string; deals: Array<{ id: string; title: string; stage: string; amount: number | null; currency: string | null }> }
interface Deal { id: string; title: string; contactId: string | null; contact: string; amount: number | null; currency: string | null; stage: string; nextStep: string }
interface Pipeline { byCurrency: Array<{ currency: string; total: number; counted: number }>; withoutAmount: number; open: number; won: number; lost: number }

async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, any> };
}
const box = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-xs text-[var(--text-main)] outline-none';
const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';
const STAGES = ['lead', 'qualified', 'proposal', 'won', 'lost'];

export function CrmPanel() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [pipeline, setPipeline] = useState<Pipeline | null>(null);
  const [msg, setMsg] = useState('');
  const [c, setC] = useState({ name: '', org: '', email: '', phone: '', notes: '' });
  const [d, setD] = useState({ title: '', contactId: '', amount: '', currency: '', stage: 'lead', nextStep: '' });

  const refresh = async () => {
    const [a, b] = await Promise.all([post({ action: 'crm_contacts' }), post({ action: 'crm_deals' })]);
    setContacts(Array.isArray(a.j.contacts) ? a.j.contacts : []);
    setDeals(Array.isArray(b.j.deals) ? b.j.deals : []);
    setPipeline(b.j.pipeline ?? null);
  };
  useEffect(() => { void refresh(); }, []);

  const addContact = async () => {
    const { ok, j } = await post({ action: 'crm_contact_add', ...c });
    setMsg(ok ? 'Contact recorded.' : String(j.error ?? 'refused'));
    if (ok) setC({ name: '', org: '', email: '', phone: '', notes: '' });
    await refresh();
  };
  const addDeal = async () => {
    const { ok, j } = await post({ action: 'crm_deal_add', ...d, amount: d.amount === '' ? null : Number(d.amount), currency: d.currency });
    setMsg(ok ? `Deal recorded${j.deal?.amount == null ? ' with no amount, so it is not counted in the total' : ''}.` : String(j.error ?? 'refused'));
    if (ok) setD({ title: '', contactId: '', amount: '', currency: '', stage: 'lead', nextStep: '' });
    await refresh();
  };
  const move = async (deal: Deal, stage: string) => {
    const { ok, j } = await post({ action: 'crm_deal_stage', id: deal.id, stage });
    setMsg(ok ? `${deal.title}: ${stage}.` : String(j.error ?? 'refused'));
    await refresh();
  };

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">CRM . {contacts.length} CONTACTS . {deals.length} DEALS</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Only what you state is recorded . a deal with no amount is never counted as zero . JARVIS writes nothing here on its own</span>
      </div>

      {pipeline && (
        <div className="font-mono-tech text-[11px] text-[var(--text-dim)] flex flex-wrap gap-3">
          <span>{pipeline.open} open . {pipeline.won} won . {pipeline.lost} lost</span>
          {pipeline.byCurrency.map((p) => <span key={p.currency} className="text-[var(--primary)]">{p.total.toLocaleString()} {p.currency} ({p.counted} deal{p.counted === 1 ? '' : 's'})</span>)}
          {pipeline.withoutAmount > 0 && <span>{pipeline.withoutAmount} deal(s) have no amount and are not in any total</span>}
          {pipeline.byCurrency.length === 0 && <span>No deal carries an amount yet, so there is no total to show.</span>}
        </div>
      )}

      <div className="flex flex-wrap gap-2 items-center font-mono-tech text-xs">
        <input className={`${box} w-40`} placeholder="contact name" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} />
        <input className={`${box} w-36`} placeholder="company" value={c.org} onChange={(e) => setC({ ...c, org: e.target.value })} />
        <input className={`${box} w-48`} placeholder="email" value={c.email} onChange={(e) => setC({ ...c, email: e.target.value })} />
        <input className={`${box} w-32`} placeholder="phone" value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} />
        <button className={btn} onClick={() => void addContact()}>ADD CONTACT</button>
      </div>
      <div className="flex flex-wrap gap-2 items-center font-mono-tech text-xs">
        <input className={`${box} w-44`} placeholder="deal title" value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} />
        <select className={box} value={d.contactId} onChange={(e) => setD({ ...d, contactId: e.target.value })}>
          <option value="">no contact</option>
          {contacts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <input className={`${box} w-24`} placeholder="amount" value={d.amount} onChange={(e) => setD({ ...d, amount: e.target.value })} />
        <input className={`${box} w-20`} placeholder="currency" value={d.currency} onChange={(e) => setD({ ...d, currency: e.target.value })} />
        <select className={box} value={d.stage} onChange={(e) => setD({ ...d, stage: e.target.value })}>
          {STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <input className={`${box} w-48`} placeholder="next step" value={d.nextStep} onChange={(e) => setD({ ...d, nextStep: e.target.value })} />
        <button className={btn} onClick={() => void addDeal()}>ADD DEAL</button>
      </div>
      {msg && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">{msg}</div>}

      {contacts.length === 0 && deals.length === 0 && <div className="font-mono-tech text-xs text-[var(--text-dim)]">Nothing recorded yet. Add a contact or a deal above, or ask JARVIS in chat.</div>}

      {contacts.map((x) => (
        <div key={x.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2.5 flex flex-col gap-1 font-mono-tech text-xs">
          <span className="text-[var(--text-main)]">{x.name}{x.org ? ` . ${x.org}` : ''}</span>
          <span className="text-[var(--text-dim)]">{[x.email, x.phone, x.notes].filter(Boolean).join(' . ') || 'no details recorded'}</span>
          {x.deals.map((dd) => <span key={dd.id} className="text-[var(--text-dim)]">deal {dd.title} . {dd.stage} . {dd.amount === null ? 'no amount' : `${dd.amount} ${dd.currency}`}</span>)}
        </div>
      ))}

      {deals.map((x) => (
        <div key={x.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2.5 flex flex-col gap-1.5 font-mono-tech text-xs">
          <div className="flex justify-between flex-wrap gap-2">
            <span className="text-[var(--text-main)]">{x.title}{x.contact ? ` . ${x.contact}` : ''}</span>
            <span className="text-[var(--primary)]">{x.stage.toUpperCase()} . {x.amount === null ? 'no amount' : `${x.amount} ${x.currency}`}</span>
          </div>
          {x.nextStep && <span className="text-[var(--text-dim)]">next: {x.nextStep}</span>}
          <div className="flex flex-wrap gap-1.5">
            {STAGES.filter((s) => s !== x.stage).map((s) => <button key={s} className={btn} onClick={() => void move(x, s)}>{s.toUpperCase()}</button>)}
          </div>
        </div>
      ))}
    </div>
  );
}
