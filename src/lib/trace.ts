/**
 * The live execution trace, mapped onto the cosmos.
 *
 * The trace itself comes from src/lib/activity.ts: the steps the app really ran while answering
 * (beginRun / addStep / endRun). A step's label names the thing it touched, so the pulse can land on
 * the planet that is actually working. A step that belongs to no planet stays at the star.
 * Nothing here invents a step: an unknown label maps to null and draws nothing.
 */
export function planetForStep(label: string): string | null {
  const l = String(label ?? '').toLowerCase();
  if (l.startsWith('tool:')) return 'tools';
  if (l.startsWith('memory recalled')) return 'memory';
  if (l.startsWith('route:') || l.startsWith('local brain') || l.startsWith('fallback')) return 'providers';
  if (l.startsWith('error')) return 'governance';
  return null;
}
