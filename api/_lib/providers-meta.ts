/**
 * Stage 1: static company metadata for the unified Provider Record (read layer).
 * Descriptive data only — routing and storage still live in the existing modules.
 * Later stages make this the single source; for now network.ts keeps its own lists.
 */
export interface ProviderMeta {
  id: string;
  company: string;
  name: string;
  origin: 'builtin';
  noKey?: boolean; // keyless free service (pollinations)
}

export const PROVIDERS_META: ProviderMeta[] = [
  { id: 'gemini', company: 'Google', name: 'Google Gemini', origin: 'builtin' },
  { id: 'anthropic', company: 'Anthropic', name: 'Anthropic Claude', origin: 'builtin' },
  { id: 'openai', company: 'OpenAI', name: 'OpenAI', origin: 'builtin' },
  { id: 'openrouter', company: 'OpenRouter', name: 'OpenRouter', origin: 'builtin' },
  { id: 'groq', company: 'Groq', name: 'Groq', origin: 'builtin' },
  { id: 'manus', company: 'Manus', name: 'Manus', origin: 'builtin' },
  { id: 'cloudflare', company: 'Cloudflare', name: 'Cloudflare Workers AI', origin: 'builtin' },
  { id: 'huggingface', company: 'Hugging Face', name: 'Hugging Face', origin: 'builtin' },
  { id: 'tavily', company: 'Tavily', name: 'Tavily', origin: 'builtin' },
  { id: 'pollinations', company: 'Pollinations', name: 'Pollinations', origin: 'builtin', noKey: true },
];
