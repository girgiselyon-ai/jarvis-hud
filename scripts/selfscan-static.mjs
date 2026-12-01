// Runs after the client build. On Vercel (or with --write) it writes the report into a generated module the API reads at scan time.
import fs from 'node:fs';
import { buildStatic } from './selfscan-lib.mjs';
const out = 'api/_lib/selfscan-static.generated.ts';
const write = !!process.env.VERCEL || process.argv.includes('--write');
const data = buildStatic(process.cwd(), { runAudit: !process.argv.includes('--no-audit') });
for (const h of data.bundle.hits) console.log('selfscan: bundle hit ->', h.kind, h.envName ? '| variable ' + h.envName + ' (' + h.length + ' chars)' : '', '| file', h.file, '| count', h.count);
if (write) {
  fs.writeFileSync(out, `// Written by scripts/selfscan-static.mjs during the build. Do not edit.\nexport const STATIC_SCAN: any = ${JSON.stringify(data, null, 1)};\n`);
  console.log('selfscan: wrote', out, '| routes', data.routes.length, '| bundle hits', data.bundle.hits.length, '| audit', data.audit.ran ? data.audit.total + ' vulnerabilities' : 'not run');
} else console.log('selfscan: checked (not written; pass --write). bundle hits', data.bundle.hits.length);
