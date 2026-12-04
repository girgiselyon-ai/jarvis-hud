import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.js';
import { checkJob, mediaJobs, mediaResults } from '../api/_lib/data/media.js';

test('the media collections are reached through the registry', () => {
  const db = fakeDb() as any;
  assert.equal(typeof mediaJobs(db).findOne, 'function');
  assert.equal(typeof mediaResults(db).insertOne, 'function');
});

test('a job row that fails its contract is still returned, and the problem is reported', () => {
  const bad: Array<{ id: string; errors: string[] }> = [];
  const row = checkJob(null as any, { _id: 'j1' }, (id, errors) => bad.push({ id, errors }));
  assert.equal(row?._id, 'j1');
  assert.equal(bad.length, 1);
  assert.match(bad[0].errors.join(' '), /state missing/);
});

test('a good job row passes without a warning, and a missing row is null', () => {
  let warned = 0;
  const row = checkJob(null as any, { _id: 'j2', state: 'SUCCEEDED' }, () => { warned += 1; });
  assert.equal(row?.state, 'SUCCEEDED');
  assert.equal(warned, 0);
  assert.equal(checkJob(null as any, null), null);
});
