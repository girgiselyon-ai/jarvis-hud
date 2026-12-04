import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { AREAS, CHAIN, CHECKLIST } from '../lib/securityKb';
import { SubTabs } from './TabFrame';
import { HooksPanel } from './HooksPanel';

const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';
const COL: Record<string, string> = { ok: 'var(--ok)', finding: 'var(--danger)', info: 'var(--warn)', not_checked: '#8aa' };
const LAB: Record<string, string> = { ok: 'OK', finding: 'FINDING', info: 'NOTE', not_checked: 'NOT CHECKED' };
const ORDER = ['finding', 'not_checked', 'info', 'ok'];

export function LimitsBanner({ limits }: { limits?: string[] }) {
  return (
    <div className="border border-[var(--warn)] rounded p-2.5 font-mono-tech text-[11px] leading-relaxed" style={{ background: 'rgba(var(--warn-rgb),0.07)' }} data-testid="limits">
      <div className="font-orbitron text-[10px] tracking-widest text-[var(--warn)] mb-1">LIMITS . READ THIS FIRST</div>
      <ul className="list-disc pl-4">
        {(limits ?? ['This is not a penetration test. It does not prove the app has no vulnerabilities.', 'It checks a short fixed list. Anything not on the list was not looked at.', 'NOT CHECKED means it was not checked. It is never a pass.']).map((l, i) => <li key={i}>{l}</li>)}
      </ul>
    </div>
  );
}

function Scan({ onReport }: { onReport: (r: any) => void }) {
  const [rep, setRep] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const run = async () => {
    setBusy(true); setErr('');
    try {
      const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'selfscan_run' }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.report) { setRep(j.report); onReport(j.report); } else setErr(r.status === 401 ? 'Sign in first. The scan needs a session.' : String(j.error ?? `The scan did not run (HTTP ${r.status}). Nothing was checked.`));
    } catch { setErr('The scan could not reach the server. Nothing was checked.'); }
    setBusy(false);
  };
  const groups = ORDER.map((s) => ({ s, items: (rep?.findings ?? []).filter((f: any) => f.status === s) })).filter((g) => g.items.length);
  return (
    <div className="flex flex-col gap-3">
      <LimitsBanner limits={rep?.limits} />
      <div className="flex items-center gap-2 flex-wrap">
        <button className={`${btn} ${busy ? 'opacity-60' : ''}`} disabled={busy} onClick={() => void run()}>{busy ? 'SCANNING...' : 'SELF SCAN'}</button>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Read-only. Free. Calls only this app, no provider, changes nothing.</span>
      </div>
      {err && <div className="text-[var(--alert)] font-mono-tech text-[11px]">{err}</div>}
      {rep && (
        <>
          <div className="flex gap-3 flex-wrap font-orbitron text-[11px] tracking-widest" data-testid="summary">
            {ORDER.map((s) => <span key={s} style={{ color: COL[s] }}>{LAB[s]} {rep.summary[s]}</span>)}
          </div>
          <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">
            Scanned {new Date(rep.ranAt).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })} Cairo . host {rep.environment.host ?? 'unknown'} . live checks {rep.environment.liveChecks ? 'ran' : 'did NOT run'} . build report {rep.build.generatedAt ? new Date(rep.build.generatedAt).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' }) + (rep.build.commit ? ' (' + rep.build.commit + ')' : '') : 'absent'}
          </div>
          {groups.map((g) => (
            <div key={g.s} className="flex flex-col gap-2">
              <div className="font-orbitron text-[10px] tracking-widest" style={{ color: COL[g.s] }}>{LAB[g.s]} ({g.items.length})</div>
              {g.items.map((f: any) => (
                <div key={f.id} className="border rounded p-2 font-mono-tech text-[11px] leading-relaxed" style={{ borderColor: COL[f.status] + '66' }}>
                  <div className="flex justify-between gap-2"><b className="text-[var(--text-main)]">{f.title}</b><span style={{ color: COL[f.status] }} className="shrink-0">{LAB[f.status]}{f.severity ? ' . ' + f.severity.toUpperCase() : ''}</span></div>
                  <div><span className="text-[var(--text-dim)]">CHECKED </span>{f.checked}</div>
                  <div><span className="text-[var(--text-dim)]">FOUND </span>{f.found}</div>
                  <div><span className="text-[var(--text-dim)]">HOW </span>{f.how}</div>
                  {f.fix && <div><span className="text-[var(--text-dim)]">FIX </span>{f.fix}</div>}
                </div>
              ))}
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function Knowledge() {
  return (
    <div className="flex flex-col gap-3 font-mono-tech text-[11px] leading-relaxed">
      <div className="text-[var(--text-dim)]">How attacks usually unfold, so we know what to protect. This is for defence only. JARVIS has no feature that attacks anything.</div>
      {CHAIN.map((s) => (
        <div key={s.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded p-2">
          <b className="text-[var(--primary)]">{s.name}</b>
          <div>{s.idea}</div>
          <div className="text-[var(--text-dim)]">Looks like: {s.looksLike}</div>
          <ul className="list-disc pl-4 mt-1">{s.jarvis.map((j, i) => <li key={i}>{j}</li>)}</ul>
        </div>
      ))}
      <div className="font-orbitron text-[10px] tracking-widest text-[var(--text-dim)]">WHAT TO CHECK IN OUR OWN CODE</div>
      {AREAS.map((a) => (
        <div key={a.area}><b>{a.area}</b><ul className="list-disc pl-4">{a.check.map((c, i) => <li key={i}>{c}</li>)}</ul></div>
      ))}
    </div>
  );
}

function Checklist({ report }: { report: any }) {
  const [done, setDone] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem('jarvis.sec.checklist') ?? '{}'); } catch { return {}; } });
  useEffect(() => { try { localStorage.setItem('jarvis.sec.checklist', JSON.stringify(done)); } catch { /* storage unavailable */ } }, [done]);
  const state = (key?: string) => {
    if (!key || !report) return null;
    const fs = report.findings.filter((f: any) => (key === 'headers' ? f.id.startsWith('hdr-') : f.id === key));
    if (!fs.length) return null;
    return fs.some((f: any) => f.status === 'finding') ? 'finding' : fs.some((f: any) => f.status === 'not_checked') ? 'not_checked' : 'ok';
  };
  return (
    <div className="flex flex-col gap-2 font-mono-tech text-[11px]">
      <div className="text-[var(--text-dim)]">Your own tick-list is saved in this browser. The scan result beside an item comes from the last SELF SCAN you ran; it does not tick anything for you.</div>
      {CHECKLIST.map((c) => { const st = state(c.auto); return (
        <label key={c.id} className="flex items-start gap-2 border border-[rgba(var(--primary-rgb),0.2)] rounded p-2">
          <input type="checkbox" checked={!!done[c.id]} onChange={(e) => setDone({ ...done, [c.id]: e.target.checked })} className="mt-0.5" />
          <span className="flex-1">{c.text}</span>
          {st && <span className="shrink-0" style={{ color: COL[st] }}>scan: {LAB[st]}</span>}
        </label>
      ); })}
    </div>
  );
}

export function SecurityPanel() {
  const [report, setReport] = useState<any>(null);
  return (
    <SubTabs name="audit" items={[
      { id: 'scan', label: 'SELF SCAN', hint: 'Run a read-only check of this app. Not a penetration test.', node: <Scan onReport={setReport} /> },
      { id: 'kb', label: 'KNOWLEDGE', hint: 'How attacks are chained and what we check, in plain words.', node: <Knowledge /> },
      { id: 'list', label: 'CHECKLIST', hint: 'Hardening list with the latest scan result beside it.', node: <Checklist report={report} /> },
      { id: 'hooks', label: 'HOOKS & INCIDENTS', hint: 'Signed deliveries from GitHub with their state and reason, and every incident with how many times it happened.', node: <HooksPanel /> },
    ]} />
  );
}
