/** First-run setup calls: does this instance have an owner yet, create one, recover access. */
import { authHeaders } from './projects';
export type CreateResult = { ok: true; recoveryCode: string } | { ok: false; error: string };
export interface SimpleResult { ok: boolean; error?: string }

export async function setupNeeded(): Promise<boolean> {
  try {
    const r = await fetch('/api/setup', { cache: 'no-store' });
    if (!r.ok) return false;
    const j = await r.json();
    return j?.needsSetup === true;
  } catch {
    return false;
  }
}

export async function createOwner(ownerName: string, passcode: string): Promise<CreateResult> {
  try {
    const r = await fetch('/api/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'create', ownerName, passcode }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) return { ok: false, error: String(j?.error ?? 'The instance could not be set up.') };
    return { ok: true, recoveryCode: String(j.recoveryCode ?? '') };
  } catch {
    return { ok: false, error: 'The setup link is unavailable.' };
  }
}

export async function recoverOwner(recoveryCode: string, newPasscode: string): Promise<{ ok: true; recoveryCode: string } | { ok: false; error: string }> {
  try {
    const r = await fetch('/api/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'recover', recoveryCode, newPasscode }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) return { ok: false, error: String(j?.error ?? 'Recovery was refused.') };
    return { ok: true, recoveryCode: String(j.recoveryCode ?? '') };
  } catch {
    return { ok: false, error: 'The setup link is unavailable.' };
  }
}

export type ChangeResult = { ok: true; recoveryCode?: string } | { ok: false; error: string };

/** Change the owner passcode. On an instance that only had a server passcode, this also records the owner and returns a recovery code once. */
export async function changePasscode(currentPasscode: string, newPasscode: string, ownerName?: string): Promise<ChangeResult> {
  try {
    const r = await fetch('/api/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ action: 'change', currentPasscode, newPasscode, ownerName }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) return { ok: false, error: String(j?.error ?? 'The passcode was not changed.') };
    return { ok: true, recoveryCode: j.recoveryCode ? String(j.recoveryCode) : undefined };
  } catch {
    return { ok: false, error: 'The setup link is unavailable.' };
  }
}
