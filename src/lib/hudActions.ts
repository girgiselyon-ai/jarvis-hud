import { getHudState, logTerminal, setHudState, type AlertLevel, type ThemeName } from './store';
import { runtime, syncThemeColors } from './runtime';

const THEME_LABEL: Record<ThemeName, string> = {
  astral: 'ASTRAL COSMIC FIELD',
  mark7: 'MARK VII STANDARD CYAN',
  stealth: 'STEALTH RECON EMERALD',
  combat: 'TACTICAL COMBAT CRIMSON',
};

/** Switch HUD color protocol (MARK VII, STEALTH, COMBAT). */
export function setHudTheme(themeName: ThemeName, silent = false): void {
  document.body.setAttribute('data-theme', themeName);
  syncThemeColors();
  setHudState({ theme: themeName });

  if (!silent) {
    logTerminal(`PROTOCOL SHIFT: ${THEME_LABEL[themeName]} ENGAGED.`, themeName === 'combat' ? 'warn' : 'info');
    runtime.manualPulse = 0.85;
  }
}

export function setSubsystemActive(id: string, active: boolean, announce = true): boolean {
  const current = getHudState().subsystems;
  const target = current.find((sys) => sys.id === id);
  if (!target) return false;
  if (target.active === active) {
    if (announce) {
      logTerminal(`SUBSYSTEM [${target.name}] ALREADY ${active ? 'ACTIVATED' : 'DEACTIVATED'}.`, 'info');
    }
    return true;
  }
  setHudState({ subsystems: current.map((sys) => (sys.id === id ? { ...sys, active } : sys)) });
  runtime.manualPulse = 0.6;
  if (announce) {
    logTerminal(`SUBSYSTEM [${target.name}] -> ${active ? 'ACTIVATED' : 'DEACTIVATED'}`, active ? 'info' : 'warn');
  }
  return true;
}

export function toggleSubsystemIndex(index: number): void {
  const sys = getHudState().subsystems[index];
  if (!sys) return;
  setSubsystemActive(sys.id, !sys.active, false);
  logTerminal(`SUBSYSTEM [${sys.name}] -> ${!sys.active ? 'ACTIVATED' : 'DEACTIVATED'}`, !sys.active ? 'info' : 'warn');
}

/** Diagnostic sweep flash + faster radar sweep. */
export function triggerScanEffect(): void {
  runtime.manualPulse = 1.15;
  runtime.sweepBoost = 1;
  setHudState((prev) => ({ scanToken: prev.scanToken + 1 }));
}

export function refreshRadarContacts(): void {
  runtime.radarContacts.forEach((contact) => {
    contact.angle = (contact.angle + 1.1) % (Math.PI * 2);
    contact.dist = 0.25 + Math.random() * 0.6;
  });
}

export function contactSummary(): string {
  return runtime.radarContacts
    .map((c) => `${c.label} @ ${Math.round(c.dist * 100)}% range bearing ${Math.round((c.angle * 180) / Math.PI)}°`)
    .join('; ');
}

const ALERT_TEXT: Record<AlertLevel, string> = {
  nominal: 'ONLINE',
  caution: 'CAUTION',
  critical: 'CRITICAL ALERT',
};

export function triggerAlert(level: AlertLevel, reason: string): void {
  setHudState({ alertLevel: level, alertReason: reason });
  triggerScanEffect();
  const text = reason ? `${ALERT_TEXT[level]}: ${reason}` : `${ALERT_TEXT[level]} STATUS CONFIRMED.`;
  logTerminal(text, level === 'nominal' ? 'info' : 'alert');
}
