/** First-run setup calls: does this instance have an owner yet, create one, recover access. */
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

export async function recoverOwner(recoveryCode: string, newPasscode: string): Promise<SimpleResult> {
  try {
    const r = await fetch('/api/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'recover', recoveryCode, newPasscode }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) return { ok: false, error: String(j?.error ?? 'Recovery was refused.') };
    return { ok: true };
  } catch {
    return { ok: false, error: 'The setup link is unavailable.' };
  }
}
