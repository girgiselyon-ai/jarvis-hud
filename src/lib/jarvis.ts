import type { LiveServerMessage, Session } from '@google/genai';
import { MicCapture, VoicePlayer } from './audio';
import {
  LIVE_MODELS,
  executeToolCall,
  fetchServerStatus,
  liveConfig,
  mintLiveClient,
} from './gemini';
import { refreshRadarContacts, setHudTheme, triggerScanEffect } from './hudActions';
import { runtime } from './runtime';
import { clearTerminal, getHudState, logTerminal, setHudState } from './store';

const player = new VoicePlayer();
let serverConfigured = false;
const mic = new MicCapture();
let liveSession: Session | null = null;
let modelCursor = 0;
let outputBuffer = '';
let inputBuffer = '';

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return 'unknown error';
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`handshake timed out after ${Math.round(ms / 1000)}s`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function setSpeaking(speaking: boolean): void {
  runtime.isSpeaking = speaking;
  const live = getHudState().micState === 'LIVE LINK ACTIVE';
  setHudState({ coreState: speaking ? 'SPEAKING' : live ? 'LISTENING' : 'J.A.R.V.I.S.' });
}

function flushTranscripts(): void {
  if (inputBuffer.trim()) logTerminal(`SIR: "${inputBuffer.trim()}"`, 'info');
  if (outputBuffer.trim()) logTerminal(`J.A.R.V.I.S.: "${outputBuffer.trim()}"`, 'jarvis');
  inputBuffer = '';
  outputBuffer = '';
}

function handleLiveMessage(message: LiveServerMessage): void {
  if (message.toolCall?.functionCalls?.length) {
    const functionResponses = message.toolCall.functionCalls.map((call) => {
      const args = (call.args ?? {}) as Record<string, unknown>;
      const result = executeToolCall(call.name ?? '', args);
      logTerminal(
        `TOOL EXEC // ${call.name} ${JSON.stringify(args)} -> ${result.status.toUpperCase()}`,
        result.status === 'executed' ? 'info' : 'alert',
      );
      return { id: call.id, name: call.name, response: result as unknown as Record<string, unknown> };
    });
    liveSession?.sendToolResponse({ functionResponses });
  }

  const content = message.serverContent;
  if (content) {
    if (content.interrupted) {
      player.stopAll();
      setSpeaking(false);
      logTerminal('OUTPUT INTERRUPTED BY USER VOICE.', 'warn');
    }
    content.modelTurn?.parts?.forEach((part) => {
      const data = part.inlineData?.data;
      if (data) {
        player.play(data);
        runtime.analyser = player.analyser;
        setSpeaking(true);
      }
    });
    if (content.outputTranscription?.text) outputBuffer += content.outputTranscription.text;
    if (content.inputTranscription?.text) inputBuffer += content.inputTranscription.text;
    if (content.turnComplete) {
      flushTranscripts();
      setSpeaking(false);
    }
  }

  if (message.setupComplete) {
    logTerminal('LIVE HANDSHAKE COMPLETE — BIDIRECTIONAL AUDIO STREAM OPEN.', 'info');
  }
  if (message.goAway) {
    logTerminal('SERVER GO-AWAY RECEIVED — LIVE LINK WILL NEED RE-ENGAGING.', 'warn');
  }
}

async function connectLive(): Promise<void> {
  let lastError: unknown = null;

  for (let index = modelCursor; index < LIVE_MODELS.length; index++) {
    const model = LIVE_MODELS[index];
    try {
      const ai = await mintLiveClient();
      logTerminal(`NEGOTIATING LIVE SESSION ON ${model}...`, 'info');
      const session = await withTimeout(
        ai.live.connect({
          model,
          config: liveConfig(),
          callbacks: {
            onopen: () => logTerminal('WEBSOCKET LINK ESTABLISHED.', 'info'),
            onmessage: handleLiveMessage,
            onerror: (event: ErrorEvent) => {
              logTerminal(`LIVE LINK ERROR: ${event?.message ?? 'socket error'}`, 'alert');
            },
            onclose: (event: CloseEvent) => {
              if (event?.reason) logTerminal(`LIVE LINK CLOSED: ${event.reason}`, 'warn');
              teardownLive();
            },
          },
        }),
        15000,
      );
      liveSession = session;
      modelCursor = index;
      mic.onChunk = (base64) => {
        liveSession?.sendRealtimeInput({ audio: { data: base64, mimeType: 'audio/pcm;rate=16000' } });
      };
      runtime.audioMode = 'live';
      runtime.analyser = player.analyser;
      setHudState({ micState: 'LIVE LINK ACTIVE', audioMode: 'live', coreState: 'LISTENING' });
      logTerminal(`LIVE LINK ACTIVE // ${model} // VOICE: FENRIR`, 'jarvis');
      return;
    } catch (err) {
      lastError = err;
      logTerminal(`MODEL ${model} REFUSED: ${errorMessage(err)}`, 'warn');
    }
  }

  teardownLive();
  logTerminal(`LIVE LINK UNAVAILABLE: ${errorMessage(lastError)}. TEXT CONSOLE REMAINS ACTIVE.`, 'alert');
}

function teardownLive(): void {
  mic.onChunk = null;
  mic.stop();
  player.stopAll();
  runtime.analyser = null;
  runtime.audioMode = 'simulation';
  setHudState({ micState: 'DISCONNECTED', audioMode: 'simulation', coreState: 'J.A.R.V.I.S.' });
  runtime.isSpeaking = false;
}

export async function toggleMicrophone(): Promise<void> {
  if (getHudState().micState === 'LIVE LINK ACTIVE' || getHudState().micState === 'INITIALIZING...') {
    liveSession?.close();
    liveSession = null;
    teardownLive();
    logTerminal('LIVE LINK TERMINATED. AUDIO CORE BACK TO SIMULATION.', 'info');
    return;
  }

  const status = await fetchServerStatus();
  serverConfigured = status.configured;
  if (!serverConfigured) {
    logTerminal('GEMINI LINK OFFLINE: NO API KEY BOUND TO THIS DEPLOYMENT. TEXT CONSOLE IN SIMULATION ONLY.', 'alert');
    return;
  }

  setHudState({ micState: 'INITIALIZING...' });
  logTerminal('ACOUSTIC SENSORS ONLINE: REQUESTING MICROPHONE ARRAY...', 'info');

  try {
    player.ensure();
    await mic.start();
  } catch (err) {
    teardownLive();
    logTerminal(`MIC ACCESS UNAVAILABLE (${errorMessage(err)}). REVERTING TO VOICE SIMULATION.`, 'warn');
    return;
  }

  await connectLive();
}

export function enableSimulationMode(): void {
  liveSession?.close();
  liveSession = null;
  teardownLive();
  logTerminal('AUDIO CORE SET TO SYNTHETIC CADENCE SIMULATION.', 'info');
}

function speakText(text: string): void {
  if (!('speechSynthesis' in window)) {
    logTerminal('SPEECH SYNTHESIS UNSUPPORTED IN THIS BROWSER.', 'warn');
    runtime.manualPulse = 1;
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  const voices = window.speechSynthesis.getVoices();
  const preferredVoice =
    voices.find((v) => v.lang.includes('en-GB') && /male|daniel|arthur|oliver|george/i.test(v.name)) ??
    voices.find((v) => v.lang.includes('en-GB')) ??
    voices.find((v) => v.lang.startsWith('en'));
  if (preferredVoice) utterance.voice = preferredVoice;
  utterance.rate = 1.03;
  utterance.pitch = 0.94;
  utterance.onstart = () => setSpeaking(true);
  utterance.onend = () => setSpeaking(false);
  utterance.onerror = () => setSpeaking(false);
  window.speechSynthesis.speak(utterance);
}

export function speakBriefing(customText?: string): void {
  const defaultReport = `All systems nominal, Sir. Arc reactor output is stable at 98.4 percent. Optical frame rate locked at ${getHudState().fps} frames per second, and perimeter sonar shows zero hostile anomalies. How may I assist you?`;
  const textToSpeak = customText ?? defaultReport;
  logTerminal(`J.A.R.V.I.S.: "${textToSpeak}"`, 'jarvis');
  speakText(textToSpeak);
}

interface ChatReply {
  text: string;
  functionCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>;
}

async function postChat(contents: unknown[]): Promise<ChatReply> {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents }),
  });
  const data: { text?: string; functionCalls?: ChatReply['functionCalls']; error?: string } = await response.json();
  if (!response.ok) throw new Error(data.error ?? 'text link refused the turn');
  return { text: data.text ?? '', functionCalls: data.functionCalls ?? [] };
}

async function runTextCommand(raw: string): Promise<void> {
  if (!serverConfigured) {
    const status = await fetchServerStatus();
    serverConfigured = status.configured;
  }
  if (!serverConfigured) {
    logTerminal('GEMINI LINK OFFLINE: NO API KEY BOUND TO THIS DEPLOYMENT.', 'warn');
    return;
  }
  try {
    const first = await postChat([{ role: 'user', parts: [{ text: raw }] }]);
    let text = first.text;

    if (first.functionCalls.length > 0) {
      const modelParts = first.functionCalls.map((call) => ({
        functionCall: { name: call.name, args: call.args, id: call.id },
      }));
      const responseParts = first.functionCalls.map((call) => {
        const result = executeToolCall(call.name, call.args);
        logTerminal(
          `TOOL EXEC // ${call.name} ${JSON.stringify(call.args)} -> ${result.status.toUpperCase()}`,
          result.status === 'executed' ? 'info' : 'alert',
        );
        return { functionResponse: { name: call.name, id: call.id, response: result } };
      });
      const second = await postChat([
        { role: 'user', parts: [{ text: raw }] },
        { role: 'model', parts: modelParts },
        { role: 'user', parts: responseParts },
      ]);
      text = second.text || text;
    }

    if (text) {
      logTerminal(`J.A.R.V.I.S.: "${text}"`, 'jarvis');
      speakText(text);
    } else {
      logTerminal('J.A.R.V.I.S. RETURNED NO TEXT PAYLOAD.', 'warn');
    }
  } catch (err) {
    logTerminal(`TEXT LINK ERROR: ${errorMessage(err)}`, 'alert');
  }
}

export function executeCommand(rawCmd: string): void {
  const cmd = rawCmd.toLowerCase().trim();
  logTerminal(`> EXEC: ${rawCmd.toUpperCase()}`, 'info');

  if (cmd === 'status') {
    const state = getHudState();
    const activeCount = state.subsystems.filter((s) => s.active).length;
    speakBriefing(
      `Diagnostics complete. ${activeCount} of ${state.subsystems.length} subsystems online. Render throughput at ${state.fps} FPS.`,
    );
    return;
  }
  if (cmd === 'scan') {
    triggerScanEffect();
    refreshRadarContacts();
    logTerminal('FULL-SPECTRUM DIAGNOSTIC & PERIMETER SWEEP INITIATED...', 'info');
    speakBriefing('Executing full-spectrum perimeter scan. Three non-hostile signatures tracked.');
    return;
  }
  if (cmd === 'protocol house party' || cmd === 'house party') {
    triggerScanEffect();
    setHudState({ subsystems: getHudState().subsystems.map((sys) => ({ ...sys, active: true })) });
    logTerminal('PROTOCOL HOUSE PARTY ENGAGED: ALL AUXILIARY SUITS & SUBSYSTEMS ONLINE.', 'warn');
    speakBriefing('Initiating House Party Protocol, Sir. All auxiliary subsystems and defense grids are now online.');
    return;
  }
  if (cmd === 'alert') {
    setHudTheme('combat', true);
    triggerScanEffect();
    setHudState({ alertLevel: 'critical', alertReason: 'TACTICAL OVERRIDE' });
    logTerminal('WARNING: HIGH-ALERT TACTICAL OVERRIDE ENGAGED.', 'alert');
    speakBriefing('Alert status confirmed. Switching HUD to tactical combat configuration.');
    return;
  }
  if (cmd === 'clear') {
    clearTerminal();
    logTerminal('TERMINAL BUFFER PURGED.', 'info');
    return;
  }
  if (cmd === 'help') {
    logTerminal('LOCAL DIRECTIVES: STATUS | SCAN | PROTOCOL HOUSE PARTY | ALERT | CLEAR | HELP', 'info');
    logTerminal('ANY OTHER LINE GOES TO J.A.R.V.I.S. — SPEAK OR TYPE NATURALLY, SIR.', 'info');
    return;
  }

  // A live session takes typed input as a realtime text turn; otherwise the
  // text model answers with the same instruction and tool set.
  if (liveSession && getHudState().micState === 'LIVE LINK ACTIVE') {
    liveSession.sendRealtimeInput({ text: rawCmd });
    return;
  }

  runtime.manualPulse = 0.7;
  void runTextCommand(rawCmd);
}

export function bootSequence(): void {
  logTerminal('J.A.R.V.I.S. KERNEL v7.4 INITIALIZED.', 'info');
  logTerminal('BIOMETRIC & HARDWARE TELEMETRY BRIDGES LOCKED.', 'info');
  void fetchServerStatus().then((status) => {
    serverConfigured = status.configured;
    if (status.configured) {
      logTerminal('GEMINI LINK BOUND: SERVER-SIDE KEY, EPHEMERAL LIVE TOKENS.', 'info');
    } else {
      logTerminal('GEMINI CREDENTIALS ABSENT — RUNNING IN SIMULATION. BIND API_KEY TO ENABLE THE VOICE CORE.', 'warn');
    }
  });
  logTerminal('READY FOR DIRECTIVES, SIR. CLICK CORE OR TYPE "HELP".', 'jarvis');
}

if ('speechSynthesis' in window) {
  window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
}
