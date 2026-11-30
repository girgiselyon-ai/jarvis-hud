import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sha256, verifySavedArtifact } from '../api/_lib/artifact-verify';

const data = 'hello, this is the saved file';
const sha = sha256(data);

test('a matching stored copy verifies', () => {
  assert.equal(verifySavedArtifact({ data, size: data.length, sha }, { data, sha }), true);
});

test('a missing record never verifies', () => {
  assert.equal(verifySavedArtifact(null, { data, sha }), false);
  assert.equal(verifySavedArtifact(undefined, { data, sha }), false);
  assert.equal(verifySavedArtifact({}, { data, sha }), false);
});

test('different bytes, wrong length or a wrong hash all fail', () => {
  assert.equal(verifySavedArtifact({ data: `${data}!`, size: data.length + 1, sha }, { data, sha }), false);
  assert.equal(verifySavedArtifact({ data, size: data.length + 1, sha }, { data, sha }), false);
  assert.equal(verifySavedArtifact({ data, size: data.length, sha: sha256('other') }, { data, sha }), false);
  assert.equal(verifySavedArtifact({ data, size: data.length }, { data, sha }), false);
});

test('the hash is stable and changes with the bytes', () => {
  assert.equal(sha256(data), sha);
  assert.notEqual(sha256(`${data} `), sha);
});
