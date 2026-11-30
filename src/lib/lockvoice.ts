/** Browser voice for the screens before a session exists (lock and first run). */
const VOICE_KEY = 'jarvis_lock_voice';

export function voiceOn(): boolean {
  try { return localStorage.getItem(VOICE_KEY) !== 'off'; } catch { return true; }
}

export function setVoice(on: boolean): void {
  try { localStorage.setItem(VOICE_KEY, on ? 'on' : 'off'); } catch { /* ignore */ }
  if (!on) window.speechSynthesis?.cancel();
}

/** Speak one line with the HUD voice. Silently does nothing when the voice is off or unsupported. */
export function say(text: string, alarm = false): void {
  if (!voiceOn() || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voices = window.speechSynthesis.getVoices();
  const v = voices.find((x) => x.lang.includes('en-GB') && /male|daniel|arthur|oliver|george/i.test(x.name)) ?? voices.find((x) => x.lang.includes('en-GB')) ?? voices.find((x) => x.lang.startsWith('en'));
  if (v) u.voice = v;
  u.rate = alarm ? 0.92 : 0.98;
  u.pitch = alarm ? 0.7 : 0.85;
  window.speechSynthesis.speak(u);
}
