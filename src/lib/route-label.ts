import { summarizeFallback } from './fallback-summary';

export interface RouteLike {
  requested?: string;
  resolved?: string;
  model?: string;
  reason?: string;
  fallback?: string;
}

/**
 * The one line under every answer. The fallback part is collapsed with the same helper the banner uses, so the
 * Route line says each provider once with a count instead of repeating the same skip for every attempt.
 */
export function routeLabelFor(route: RouteLike | null | undefined): string | undefined {
  if (!route) return undefined;
  const requested = route.requested === 'automatic' ? 'AUTO' : 'SET';
  const resolved = route.resolved === 'deep_thinking' ? 'DEEP' : 'STANDARD';
  const model = String(route.model ?? '').split('/').pop() ?? '';
  const fallback = route.fallback ? ` | FALLBACK: ${summarizeFallback(route.fallback).join(' . ')}` : '';
  return `${requested} > ${resolved} (${model}): ${route.reason ?? ''}${fallback}`;
}
