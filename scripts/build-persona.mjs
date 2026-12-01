// Generates src/lib/persona.ts from the EN blocks of docs/persona-draft.md.
// Run after editing the persona doc: node scripts/build-persona.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const doc = readFileSync(new URL('../docs/persona-draft.md', import.meta.url), 'utf8');
const body = doc.split('---').slice(1).join('---');
const sections = [];
const re = /## (.+?) \/ [^\n]+\n\nEN:\n([\s\S]*?)\n\nAR:\n/g;
let m;
while ((m = re.exec(body))) {
  const titleEn = m[1].trim();
  const en = m[2].split('\n').map((l) => l.trim()).filter(Boolean).join(' ');
  sections.push(`${titleEn}. ${en}`);
}
if (sections.length !== 6) throw new Error(`expected 6 persona sections, got ${sections.length}`);
const persona = sections.join(' ');
const words = persona.split(' ');
const lines = [];
let cur = '';
for (const w of words) {
  if ((cur + ' ' + w).length > 96) { lines.push(cur); cur = ''; }
  cur = cur ? `${cur} ${w}` : w;
}
if (cur) lines.push(cur);
const q = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const out = `/**
 * The approved JARVIS persona (approved by Elyon on 2026-12-01).
 * GENERATED from the EN blocks of docs/persona-draft.md - edit the doc, then run
 * \`node scripts/build-persona.mjs\` (drift is caught by tests/persona.test.ts).
 */
export const PERSONA_EN =
${lines.map((l, i) => `  ${q(l)}${i < lines.length - 1 ? " + ' ' +" : ';'}`).join('\n')}
`;
writeFileSync(new URL('../src/lib/persona.ts', import.meta.url), out);
console.log(`persona.ts regenerated: ${sections.length} sections, ${persona.length} chars`);
