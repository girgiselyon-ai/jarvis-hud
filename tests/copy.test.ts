import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COPY, EDITION, copyFor } from '../src/lib/copy.ts';

test('this build is the personal edition and keeps the owner tagline', () => {
  assert.equal(EDITION, 'personal');
  assert.equal(COPY.tagline, 'Elyon 936 & Instinct to serve humanity');
  assert.match(COPY.editionLabel, /Elyon/);
});

test('the public edition says nothing about a person or an account', () => {
  const pub = copyFor('public');
  const all = [pub.version, pub.editionLabel, pub.tagline, pub.footer].join(' ');
  assert.equal(/Elyon/i.test(all), false);
  assert.equal(/girgis/i.test(all), false);
  assert.equal(/@/.test(all), false);
  assert.equal(/\d{6,}/.test(all), false);
});

test('both editions carry the same version and the same promise', () => {
  const pub = copyFor('public');
  assert.equal(pub.version, COPY.version);
  assert.match(pub.tagline, /Instinct to serve humanity/);
});

test('the browser tab title comes from the same file in both editions', () => {
  assert.equal(COPY.title, 'JARVIS Elyon Edition // ' + COPY.version);
  const pub = copyFor('public');
  assert.equal(pub.title, 'JARVIS Edition // ' + pub.version);
  assert.equal(/Elyon/.test(pub.title), false);
});

test('public copy never claims a connection or a live provider', () => {
  const pub = copyFor('public');
  const all = [pub.editionLabel, pub.tagline, pub.footer].join(' ').toLowerCase();
  for (const word of ['connected', 'live', 'online', 'subscribed', 'paid']) assert.equal(all.includes(word), false, word);
});

test('official branding: personal carries Elyon Edition, public drops the name, both keep tagline and cycle', () => {
  assert.equal(COPY.brand, 'J.A.R.V.I.S 9.3.6 / Elyon Edition');
  assert.equal(COPY.brandTagline, 'Personal AI Operating System - One Brain. Multiple Intelligences. Unified Memory. Controlled Execution.');
  assert.equal(COPY.brandCycle, 'THINK \u2022 PLAN \u2022 EXECUTE \u2022 VERIFY \u2022 EVOLVE');
  const pub = copyFor('public');
  assert.equal(pub.brand, 'J.A.R.V.I.S 9.3.6');
  assert.ok(!/Elyon/.test(pub.brand));
  assert.equal(pub.brandTagline, COPY.brandTagline);
  assert.equal(pub.brandCycle, COPY.brandCycle);
});
