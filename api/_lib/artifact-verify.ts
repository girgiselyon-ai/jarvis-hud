import crypto from 'node:crypto';

/**
 * A saved file counts as saved only when the stored bytes read back identical.
 * The write path stores a sha256, reads the record back and checks it here.
 */
export function sha256(data: string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export interface StoredArtifact { data?: string; size?: number; sha?: string }

/** True only when the record exists and its bytes, length and hash all match what was written. */
export function verifySavedArtifact(record: StoredArtifact | null | undefined, expected: { data: string; sha: string }): boolean {
  if (!record) return false;
  if (typeof record.data !== 'string') return false;
  if (record.data !== expected.data) return false;
  if (record.size !== expected.data.length) return false;
  if (record.sha !== expected.sha) return false;
  return sha256(record.data) === expected.sha;
}
