/**
 * Memory layers: what a memory row actually is, and where it came from.
 *
 * `kind` says what sort of statement it is (a fact he stated, a preference, an instruction, something observed,
 * or the model's own inference). `trust` says who it came from. Only a row he stated himself may ever be read as
 * an instruction; anything else is background data, and an inference is never treated as a fact.
 */
type Doc = Record<string, any>;

export const MEMORY_KINDS = ['fact', 'preference', 'instruction', 'observation', 'inference'] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

export const MEMORY_TRUSTS = ['user', 'system', 'untrusted'] as const;
export type MemoryTrust = (typeof MEMORY_TRUSTS)[number];

const asKind = (v: unknown): MemoryKind | null => (MEMORY_KINDS as readonly string[]).includes(String(v)) ? (String(v) as MemoryKind) : null;
const asTrust = (v: unknown): MemoryTrust | null => (MEMORY_TRUSTS as readonly string[]).includes(String(v)) ? (String(v) as MemoryTrust) : null;

/** The kind a row carries. A row written before kinds existed is read by its source, never guessed as an instruction. */
export function kindOf(row: Doc | null): MemoryKind {
  const explicit = asKind(row?.kind);
  if (explicit) return explicit;
  const source = String(row?.source ?? '');
  if (source === 'model') return 'inference';
  if (source === 'user') return 'fact';
  return 'fact';
}

/** Who the row came from. Anything that is not the owner's own words is either system or untrusted. */
export function trustOf(row: Doc | null): MemoryTrust {
  const explicit = asTrust(row?.trust);
  if (explicit) return explicit;
  const source = String(row?.source ?? '');
  if (source === 'user') return 'user';
  if (source === 'model') return 'system';
  return 'untrusted';
}

/** True only for a statement the owner made himself that is not the model's inference. */
export const isOwnerStated = (row: Doc | null): boolean => trustOf(row) === 'user' && kindOf(row) !== 'inference';

/** One line for the prompt: the kind and the trust travel with the text, so the model can weigh it. */
export const describeMemory = (row: Doc): string => `${kindOf(row)}/${trustOf(row)}`;

/** The trust a new row gets from the source it was written by. */
export function trustForSource(source: string): MemoryTrust {
  if (source === 'user') return 'user';
  if (source === 'model') return 'system';
  return 'untrusted';
}

/** The kind a new row gets when the caller did not name one. */
export function kindForSource(source: string, named?: unknown): MemoryKind {
  const explicit = asKind(named);
  if (explicit) return explicit;
  return source === 'model' ? 'inference' : 'fact';
}
