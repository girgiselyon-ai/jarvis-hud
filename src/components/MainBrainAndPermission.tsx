import { useState } from 'react';

/**
 * Two design mocks for Access Center (v1.3):
 * 1. Main brain: the user picks one of their own accounts as the main brain, which distributes work and decides
 *    which provider and account serves each task.
 * 2. Asking for a permission: JARVIS says exactly what it needs, on which account, why, and how to grant it.
 *    Approval is bound to one exact plan. A spoken yes counts once, only for that plan, and is shown back as text.
 * Nothing here calls a provider or grants anything for real.
 */
const btn = 'hud-btn px-2 py-1 font-mono-tech text-[10px] tracking-widest disabled:opacity-40';
const field = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-[11px] text-[var(--text-main)] outline-none';
const ACCOUNTS = [
  { id: 'g1', label: 'GOOGLE . girgiselyon@gmail.com . PAID', enabled: true },
  { id: 'g2', label: 'GOOGLE . second Google (work) . FREE', enabled: false },
  { id: 'o1', label: 'OPENAI . ChatGPT Plus . PAID', enabled: true },
  { id: 'o2', label: 'OPENAI . ChatGPT free account . FREE', enabled: true },
  { id: 'a1', label: 'ANTHROPIC . Claude Pro . PAID', enabled: true },
];
const PLAN = 'WRITE on GOOGLE account "girgiselyon@gmail.com" for FILES. Reason: to create the Google Doc you asked for.';
const CODE = 'A1B2C3';

export function MainBrainAndPermission() {
  const [brain, setBrain] = useState('g1');
  const [brainSource, setBrainSource] = useState<'default' | 'user'>('default');
  const [said, setSaid] = useState('');
  const [voice, setVoice] = useState<{ state: 'idle' | 'approved' | 'refused' | 'used'; text: string }>({ state: 'idle', text: '' });
  const [appr, setAppr] = useState(false);
  const usable = ACCOUNTS.filter((a) => a.enabled);

  const say = () => {
    if (appr) { setVoice({ state: 'used', text: 'This plan was already approved once. A spoken yes does not carry over: ask again for a new plan.' }); return; }
    const clean = said.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!new RegExp(`(^| )${CODE.toLowerCase()}( |$)`).test(clean)) { setVoice({ state: 'refused', text: 'The spoken approval did not name this plan code, so nothing was approved.' }); return; }
    setAppr(true);
    setVoice({ state: 'approved', text: `Approved by voice: ${PLAN} (plan ${CODE}). Spoken approval counted once, for this plan only.` });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="hud-panel corner-brackets p-3 flex flex-col gap-2" aria-label="Main brain">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">MAIN BRAIN</span>
          <span className="font-mono-tech text-[10px] text-[var(--alert)]">MOCK . NOT SAVED</span>
        </div>
        <p className="font-mono-tech text-[11px] text-[var(--text-dim)]">
          One main brain per user account. It distributes the work and decides which provider and which account serves each task,
          inside the permissions and caps you set. Only your own accounts appear here, and there is no per-project main brain.
        </p>
        <label className="flex flex-wrap items-center gap-2 font-mono-tech text-[11px] text-[var(--text-main)]">MAIN BRAIN ACCOUNT
          <select aria-label="Main brain account" className={`${field} min-w-[280px]`} value={brain} onChange={(e) => { setBrain(e.target.value); setBrainSource('user'); }}>
            {usable.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </label>
        <p className="font-mono-tech text-[11px] text-[var(--text-main)]">CURRENT . <b>{brainSource === 'default' ? 'DEFAULT . your Google/Gemini account' : 'CHOSEN BY YOU'}</b></p>
        <p className="font-mono-tech text-[10px] text-[var(--text-dim)]">
          Default is your own Google/Gemini account when you have one; if you have none, JARVIS asks instead of picking. You can change it at any time.
          A disabled account cannot be the main brain, and if the chosen account is removed or disabled JARVIS asks again rather than switching to another account on its own.
        </p>
      </div>

      <div className="hud-panel corner-brackets p-3 flex flex-col gap-2" aria-label="Ask for permission">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">ASKING FOR A PERMISSION</span>
          <span className="font-mono-tech text-[10px] text-[var(--alert)]">MOCK . NOTHING IS GRANTED</span>
        </div>
        <p className="font-mono-tech text-[11px] text-[var(--text-dim)]">
          Default is READ only. When a task needs more, JARVIS stops, says exactly what it needs and on which account, why, and how to grant it.
          You can approve in the app or by voice. Approval is tied to one exact plan and never carries over to another.
        </p>
        <div className="border border-[rgba(var(--primary-rgb),0.25)] rounded p-2 flex flex-col gap-1 bg-black/30">
          <span className="font-mono-tech text-[11px] text-[var(--text-main)]">NEEDS <b>WRITE</b> on <b>GOOGLE . girgiselyon@gmail.com</b> for <b>FILES</b></span>
          <span className="font-mono-tech text-[11px] text-[var(--text-main)]">WHY to create the Google Doc you asked for.</span>
          <span className="font-mono-tech text-[11px] text-[var(--text-main)]">HOW TO GRANT open Access Center, choose the account, switch WRITE on, or say "approve plan {CODE}".</span>
          <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">plan {PLAN}</span>
          <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">plan code {CODE} . in the real build this is the first six characters of the plan hash, computed on the server</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btn} disabled={appr} onClick={() => setAppr(true)}>APPROVE IN THE APP (MOCK)</button>
          <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">{appr ? 'Approved once. A second approval needs a new request.' : 'Approving here grants nothing real.'}</span>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 font-mono-tech text-[10px] text-[var(--text-dim)]">WHAT YOU WOULD SAY
            <input aria-label="Spoken approval" className={`${field} w-[260px]`} placeholder={`approve plan ${CODE}`} value={said} maxLength={120} onChange={(e) => setSaid(e.target.value)} />
          </label>
          <button type="button" className={btn} onClick={say}>APPROVE BY VOICE (MOCK)</button>
          <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">The voice channel itself is not built. This shows the rule it must follow.</span>
        </div>
        {voice.state !== 'idle' && (
          <p role="status" aria-label="Voice result" className={`font-mono-tech text-[11px] ${voice.state === 'approved' ? 'text-[var(--primary)]' : 'text-[var(--alert)]'}`}>
            {voice.state === 'approved' ? 'APPROVED . ' : 'NOT APPROVED . '}{voice.text}
          </p>
        )}
      </div>
    </div>
  );
}
