/**
 * Groq voice loop: record a clip in the browser, transcribe it on the server
 * (Whisper), and speak the reply with server-side Orpheus, falling back to the
 * browser voice when the server has no key.
 */
import { authHeaders } from './projects';
import { logTerminal, setHudState } from './store';

let recorder: MediaRecorder | null = null;
let chunks: Blob[] = [];
let stream: MediaStream | null = null;
let context: AudioContext | null = null;

function pickMimeType(): string {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
  for (const type of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

function releaseStream(): void {
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
}

export function isRecording(): boolean {
  return recorder !== null && recorder.state === 'recording';
}

/** Opens the microphone and starts recording one turn. */
export async function startRecording(): Promise<void> {
  stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  chunks = [];
  const mimeType = pickMimeType();
  const instance = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  instance.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  instance.start();
  recorder = instance;
  setHudState({ micState: 'LIVE LINK ACTIVE', coreState: 'LISTENING' });
  logTerminal('ACOUSTIC SENSORS ONLINE: RECORDING YOUR TURN.', 'info');
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error('could not read the clip'));
    reader.readAsDataURL(blob);
  });
}

/** Stops the recording and returns the transcript, or an empty string. */
export async function stopRecordingAndTranscribe(): Promise<string> {
  const instance = recorder;
  recorder = null;
  setHudState({ micState: 'INITIALIZING...' });
  if (!instance) {
    releaseStream();
    return '';
  }

  const stopped = new Promise<void>((resolve) => {
    instance.onstop = () => resolve();
  });
  instance.stop();
  await stopped;
  releaseStream();

  const blob = new Blob(chunks, { type: instance.mimeType || 'audio/webm' });
  chunks = [];
  if (blob.size < 1200) {
    setHudState({ micState: 'DISCONNECTED' });
    logTerminal('CLIP TOO SHORT — NOTHING TRANSMITTED.', 'warn');
    return '';
  }

  logTerminal('CLIP CAPTURED — TRANSCRIBING ON THE GROQ LINK...', 'info');
  try {
    const response = await fetch('/api/stt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ audio: await blobToBase64(blob), mimeType: blob.type }),
    });
    const data: { text?: string; error?: string } = await response.json();
    if (!response.ok) throw new Error(data.error ?? 'transcription refused');
    const text = (data.text ?? '').trim();
    logTerminal(text ? `HEARD: "${text}"` : 'TRANSCRIPT EMPTY.', text ? 'info' : 'warn');
    return text;
  } catch (err) {
    logTerminal(`TRANSCRIBER ERROR: ${err instanceof Error ? err.message : String(err)}`, 'alert');
    return '';
  } finally {
    setHudState({ micState: 'DISCONNECTED' });
  }
}

/** Speaks text with the server voice; falls back to the browser voice. */
export async function speakWithServer(text: string): Promise<boolean> {
  const trimmed = text.trim();
  if (!trimmed) return false;
  try {
    const response = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ text: trimmed }),
    });
    if (!response.ok) return false;
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength === 0) return false;
    context = context ?? new AudioContext();
    const buffer = await context.decodeAudioData(bytes.slice(0));
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start();
    return true;
  } catch {
    return false;
  }
}
