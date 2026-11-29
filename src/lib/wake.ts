import { useSyncExternalStore } from 'react';
import { executeCommand, toggleMicrophone } from './jarvis';
import { runtime } from './runtime';
import { logTerminal } from './store';
import { parseWake } from './wake-parse';

export { parseWake };

export type WakeStatus = 'off' | 'listening' | 'unsupported' | 'denied' | 'error';
interface WakeState { enabled: boolean; status: WakeStatus }

const KEY = 'jarvis.wake';
let state: WakeState = { enabled: false, status: 'off' };
const listeners = new Set<() => void>();
const set = (p: Partial<WakeState>) => {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
};
export const useWake = (): WakeState =>
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state);

export const wakeSupported = (): boolean => typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
export const savedWake = (): boolean => {
  try { return window.localStorage.getItem(KEY) === 'on'; } catch { return false; }
};

let rec: any = null;
let wantOn = false;
let lastHit = 0;

function begin(): void {
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!Ctor) { set({ enabled: false, status: 'unsupported' }); return; }
  rec = new Ctor();
  rec.continuous = true;
  rec.interimResults = false;
  rec.lang = 'en-US';
  rec.onresult = (ev: any) => {
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      if (!ev.results[i].isFinal) continue;
      const text = String(ev.results[i][0]?.transcript ?? '');
      const { hit, rest } = parseWake(text);
      // Ignore JARVIS hearing itself, and duplicate hits within 2s.
      if (!hit || runtime.isSpeaking || Date.now() - lastHit < 2000) continue;
      lastHit = Date.now();
      if (rest) {
        logTerminal(`WAKE WORD: "${rest}"`, 'info');
        executeCommand(rest);
      } else {
        logTerminal('WAKE WORD HEARD. LISTENING FOR YOUR TURN...', 'info');
        void toggleMicrophone();
      }
    }
  };
  rec.onerror = (ev: any) => {
    if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
      wantOn = false;
      set({ enabled: false, status: 'denied' });
    } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
      set({ status: 'error' });
    }
  };
  rec.onend = () => {
    if (wantOn) setTimeout(() => { try { rec?.start(); } catch { /* already started */ } }, 400);
  };
  try {
    rec.start();
    set({ enabled: true, status: 'listening' });
  } catch {
    set({ enabled: false, status: 'error' });
  }
}

/** Turn wake-word listening on or off. Never starts by itself unless the user saved it on. */
export function setWake(on: boolean, persist = true): void {
  wantOn = on;
  if (persist) { try { window.localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* ignore */ } }
  if (!on) {
    try { rec?.stop(); } catch { /* ignore */ }
    rec = null;
    set({ enabled: false, status: 'off' });
    return;
  }
  if (!wakeSupported()) { wantOn = false; set({ enabled: false, status: 'unsupported' }); return; }
  begin();
}
