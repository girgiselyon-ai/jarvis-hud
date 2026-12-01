import { useSyncExternalStore } from 'react';

export type TerminalLevel = 'info' | 'warn' | 'alert' | 'jarvis';
export type ThemeName = 'base' | 'mark7' | 'solar' | 'combat';
export type AlertLevel = 'nominal' | 'caution' | 'critical';
export type MicState = 'DISCONNECTED' | 'INITIALIZING...' | 'LIVE LINK ACTIVE';
export type AudioMode = 'simulation' | 'live';
export type CoreState = 'J.A.R.V.I.S.' | 'SPEAKING' | 'LISTENING';

export interface TerminalEntry {
  id: number;
  ts: string;
  text: string;
  level: TerminalLevel;
}

export interface Subsystem {
  id: string;
  name: string;
  code: string;
  active: boolean;
}

export interface HudState {
  theme: ThemeName;
  alertLevel: AlertLevel;
  alertReason: string;
  subsystems: Subsystem[];
  terminal: TerminalEntry[];
  fps: number;
  fpsHistory: number[];
  memValue: string;
  memPct: number;
  memHistory: number[];
  clock: string;
  dateLabel: string;
  uptime: string;
  coreTemp: string;
  cpuCores: string;
  cpuLoad: number;
  batteryPct: string;
  batteryStatus: string;
  netType: string;
  netDownlink: string;
  netLatency: string;
  micState: MicState;
  audioMode: AudioMode;
  coreState: CoreState;
  voiceLoop: boolean;
  dbReadout: string;
  scanToken: number;
  nodeLocation: string;
  brainNotice: string;
  /** True while the owner kill switch has the provider link cut (gateway-enforced). */
  linkKilled: boolean;
}

const initialSubsystems: Subsystem[] = [
  { id: 'neural', name: 'NEURAL NET', code: 'SYN-01', active: true },
  { id: 'radar', name: 'SONAR / RADAR', code: 'RDR-04', active: true },
  { id: 'thermal', name: 'THERMAL OPTICS', code: 'OPT-09', active: false },
  { id: 'defense', name: 'DEFENSE GRID', code: 'SHD-07', active: true },
  { id: 'comms', name: 'COMMS UPLINK', code: 'SAT-12', active: true },
];

const initialState: HudState = {
  theme: 'base',
  alertLevel: 'nominal',
  linkKilled: false,
  alertReason: '',
  brainNotice: '',
  subsystems: initialSubsystems,
  terminal: [],
  fps: 60,
  fpsHistory: Array(36).fill(60),
  memValue: '-- MB',
  memPct: 38,
  memHistory: Array(36).fill(42),
  clock: '00:00:00',
  dateLabel: 'LOADING...',
  uptime: '00:00:00',
  coreTemp: '34.2°C',
  cpuCores: '--',
  cpuLoad: 18,
  batteryPct: '100%',
  batteryStatus: 'EXTERNAL PWR',
  netType: '5G / FIBER',
  netDownlink: '-- Mbps',
  netLatency: '-- ms',
  micState: 'DISCONNECTED',
  audioMode: 'simulation',
  coreState: 'J.A.R.V.I.S.',
  voiceLoop: false,
  dbReadout: 'OUTPUT: -14.2 dB',
  scanToken: 0,
  nodeLocation: 'SECTOR-07G',
};

let state: HudState = initialState;
const listeners = new Set<() => void>();

export function getHudState(): HudState {
  return state;
}

export function setHudState(patch: Partial<HudState> | ((prev: HudState) => Partial<HudState>)): void {
  const next = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useHud(): HudState {
  return useSyncExternalStore(subscribe, getHudState, getHudState);
}

let logSeq = 0;

export function timestamp(): string {
  return new Date().toTimeString().split(' ')[0];
}

export function patchTerminal(id: number, text: string): void {
  setHudState((prev) => ({ terminal: prev.terminal.map((e) => (e.id === id ? { ...e, text } : e)) }));
}

export function logTerminal(text: string, level: TerminalLevel = 'info'): number {
  const entry: TerminalEntry = { id: ++logSeq, ts: timestamp(), text, level };
  setHudState((prev) => {
    const terminal = [...prev.terminal, entry];
    while (terminal.length > 45) terminal.shift();
    return { terminal };
  });
  return entry.id;
}

export function clearTerminal(): void {
  setHudState({ terminal: [] });
}
