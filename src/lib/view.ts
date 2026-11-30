import { useSyncExternalStore } from 'react';

export type View = 'framed' | 'centered' | 'full';
const KEY = 'jarvis.view';
const fromUrl = (): View | null => { const l = new URLSearchParams(window.location.search).get('layout'); return l === 'classic' ? 'framed' : l === 'center' ? 'centered' : null; };
let cur: View = (() => { const u = fromUrl(); if (u) return u; try { const v = localStorage.getItem(KEY); if (v === 'framed' || v === 'centered' || v === 'full') return v; } catch { /* private mode */ } return 'full'; })();
const subs = new Set<() => void>();
export const getView = (): View => cur;
export function setView(v: View): void { cur = v; try { localStorage.setItem(KEY, v); } catch { /* ignore */ } subs.forEach((f) => f()); }
export const useView = (): View => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => cur);
