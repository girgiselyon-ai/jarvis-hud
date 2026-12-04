/** The media collections, reached through the one registry. Jobs and their results are separate records, so a
 *  result can be large without the job row carrying it. */
import { collection } from './collections.js';
import { parseMediaJob } from './contracts.js';

type Doc = Record<string, any>;

export const mediaJobs = (db: any): any => collection(db, 'media_jobs').raw;
export const mediaResults = (db: any): any => collection(db, 'media_results').raw;

let warned = false;

/** A job row that fails its contract is still returned; the problem is written once per instance. */
export function checkJob(db: any, row: Doc | null, onBad: (id: string, errors: string[]) => void = () => {}): Doc | null {
  if (!row) return null;
  const parsed = parseMediaJob(row);
  if (!parsed.ok) {
    onBad(String(row._id ?? ''), parsed.errors);
    if (!warned) warned = true;
  }
  return row;
}
