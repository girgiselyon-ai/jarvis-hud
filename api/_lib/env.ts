/** Dev / staging / production separation for the data layer.
 *
 *  One deployment must never write into another environment's data. The stage comes from what the platform
 *  declares (`VERCEL_ENV`, which Vercel sets to production, preview or development on every deployment), then
 *  from `JARVIS_ENV` for a local run. With nothing declared the stage counts as PRODUCTION: a live deployment
 *  that lost its stage must never quietly switch to an empty database and look like lost data. A preview or a
 *  local run is told apart in the HUD, and it never reads or writes the production database name.
 *
 *  The name is a name only: no connection string, no key, no secret is read, returned or logged here.
 */

export type Stage = 'production' | 'preview' | 'development';

/** The production database name. Nothing but the production stage may use it. */
export const PROD_DB = 'jarvis';

export interface DataEnv {
  /** Which environment this process is. */
  stage: Stage;
  /** The database this process talks to. */
  dbName: string;
  /** True when this process is kept away from the production data. */
  isolated: boolean;
  /** True when an explicit name was refused because it was the production one. */
  forced: boolean;
  /** True when the name came from JARVIS_DB_NAME rather than the stage default. */
  override: boolean;
  /** What the HUD shows. */
  label: string;
}

const clean = (s: string): string => s.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);

const DEFAULT_DB: Record<Stage, string> = { production: PROD_DB, preview: 'jarvis_preview', development: 'jarvis_dev' };

const LABEL: Record<Stage, string> = {
  production: 'PRODUCTION DATA',
  preview: 'PREVIEW DATA - separate database',
  development: 'DEVELOPMENT DATA - separate database',
};

export function stageOf(env: Record<string, string | undefined>): Stage {
  const declared = String(env.VERCEL_ENV ?? env.JARVIS_ENV ?? '').trim().toLowerCase();
  if (declared === 'production') return 'production';
  if (declared === 'preview' || declared === 'staging') return 'preview';
  if (declared === 'development' || declared === 'dev' || declared === 'local') return 'development';
  return 'production';
}

export function resolveDataEnv(env: Record<string, string | undefined> = process.env as Record<string, string | undefined>): DataEnv {
  const stage = stageOf(env);
  const wanted = clean(String(env.JARVIS_DB_NAME ?? ''));
  const fallback = DEFAULT_DB[stage];
  let dbName = wanted || fallback;
  let forced = false;
  // A preview or a local run can never be pointed at the production database by a stray variable.
  if (stage !== 'production' && dbName === PROD_DB) {
    dbName = fallback;
    forced = true;
  }
  return { stage, dbName, isolated: dbName !== PROD_DB, forced, override: Boolean(wanted) && !forced, label: LABEL[stage] };
}
