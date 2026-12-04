import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PROD_DB, resolveDataEnv, stageOf } from '../api/_lib/env.ts';

const env = (o: Record<string, string | undefined>) => resolveDataEnv(o as any);

test('with nothing declared the stage counts as production, so a live deployment never comes up empty', () => {
  const e = env({});
  assert.equal(e.stage, 'production');
  assert.equal(e.dbName, PROD_DB);
  assert.equal(e.isolated, false);
  assert.match(e.label, /PRODUCTION/);
});

test('a preview and a local run get their own database, never the production one', () => {
  const preview = env({ VERCEL_ENV: 'preview' });
  assert.equal(preview.stage, 'preview');
  assert.equal(preview.dbName, 'jarvis_preview');
  assert.equal(preview.isolated, true);
  const dev = env({ JARVIS_ENV: 'development' });
  assert.equal(dev.stage, 'development');
  assert.equal(dev.dbName, 'jarvis_dev');
  assert.equal(dev.isolated, true);
  assert.equal(env({ VERCEL_ENV: 'staging' }).stage, 'preview');
});

test('a stray variable cannot point a preview at the production database', () => {
  const e = env({ VERCEL_ENV: 'preview', JARVIS_DB_NAME: PROD_DB });
  assert.equal(e.dbName, 'jarvis_preview');
  assert.equal(e.isolated, true);
  assert.equal(e.forced, true, 'the refusal is reported, not hidden');
  const d = env({ JARVIS_ENV: 'development', JARVIS_DB_NAME: 'jarvis' });
  assert.equal(d.dbName, 'jarvis_dev');
  assert.equal(d.forced, true);
});

test('an explicit separate name is used, cleaned to a safe database name', () => {
  const e = env({ VERCEL_ENV: 'preview', JARVIS_DB_NAME: 'Stage Two!' });
  assert.equal(e.dbName, 'stage_two');
  assert.equal(e.override, true);
  assert.equal(e.isolated, true);
  assert.equal(env({ JARVIS_DB_NAME: '   ' }).dbName, PROD_DB, 'an empty name falls back to the stage default');
});

test('the stage is read from what the platform declares first', () => {
  assert.equal(stageOf({ VERCEL_ENV: 'production', JARVIS_ENV: 'development' }), 'production');
  assert.equal(stageOf({ VERCEL_ENV: 'preview' }), 'preview');
  assert.equal(stageOf({ JARVIS_ENV: 'dev' }), 'development');
  assert.equal(stageOf({ JARVIS_ENV: 'nonsense' }), 'production');
});

test('the data layer takes its database name from the resolver and holds no hardcoded production name', () => {
  const db = fs.readFileSync(new URL('../api/_lib/db.ts', import.meta.url), 'utf8');
  assert.ok(db.includes('resolveDataEnv'), 'db.ts resolves the environment');
  assert.ok(!/\.db\('jarvis'\)/.test(db), 'no hardcoded production database in db.ts');
  const status = fs.readFileSync(new URL('../api/status.ts', import.meta.url), 'utf8');
  assert.ok(status.includes('resolveDataEnv'));
  assert.ok(!/MONGODB_URI/.test(status), 'the status answer never touches the connection string');
  assert.ok(/dbName/.test(status) && /isolated/.test(status), 'the status answer says which environment and whether it is separate');
});
