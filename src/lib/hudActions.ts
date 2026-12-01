import { getHudState, logTerminal, setHudState, type AlertLevel, type ThemeName } from './store';
import { runtime, syncThemeColors } from './runtime';

const THEME_LABEL: Record<ThemeName, string> = {
  base: 'MAUVE CORE',
  mark7: 'STANDARD CYAN',
  solar: 'SOLAR GOLD',
  combat: 'TACTICAL COMBAT CRIMSON',
};

/** Switch HUD color protocol (BASE mauve, CYAN, GOLD, COMBAT). Manual picks persist until another manual pick. */
export function setHudTheme(themeName: ThemeName, silent = false): void {
  document.body.setAttribute('data-theme', themeName);
  try { localStorage.setItem('jarvis_theme', themeName); } catch { /* ignore */ }
  syncThemeColors();
  setHudState({ theme: themeName });

  if (!silent) {
    logTerminal(`PROTOCOL SHIFT: ${THEME_LABEL[themeName]} ENGAGED.`, themeName === 'combat' ? 'warn' : 'info');
    runtime.manualPulse = 0.85;
  }
}

/** Re-apply the saved manual colour at boot (default: base mauve). */
export function initHudTheme(): void {
  try {
    const t = localStorage.getItem('jarvis_theme');
    if (t && ['base', 'mark7', 'solar', 'combat'].includes(t)) { setHudTheme(t as ThemeName, true); return; }
  } catch { /* ignore */ }
  setHudTheme('base', true);
}

// Brain accent tints: one structure (base mauve) for every brain; only the accent shifts.
// STANDARD = cyan, DEEP = gold, AUTO = light mauve at rest and follows the resolved route live.
const BRAIN_ACCENT: Record<string, [string, string]> = {
  standard: ['#22d3ee', '34, 211, 238'],
  deep_thinking: ['#f5c542', '245, 197, 66'],
  automatic: ['#b79aff', '183, 154, 255'],
};

export function applyBrainAccent(mode: string): void {
  const a = BRAIN_ACCENT[mode] ?? BRAIN_ACCENT.automatic;
  document.body.style.setProperty('--accent', a[0]);
  document.body.style.setProperty('--accent-rgb', a[1]);
}

/** AUTO brain: tint the accent to the brain that actually answered (cyan standard, gold deep). */
export function tintAccentForRoute(isAutomatic: boolean, resolved: string): void {
  if (!isAutomatic) return;
  applyBrainAccent(resolved === 'deep_thinking' ? 'deep_thinking' : 'standard');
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

/** Radar blips are real (providers, agents, running tasks), so a scan never invents or moves them. */
export function refreshRadarContacts(): void {}

export function contactSummary(): string {
  return runtime.radarContacts.length ? runtime.radarContacts.map((c) => c.label).join('; ') : 'no live contacts yet';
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
