// The owner could not find AGENT CEILINGS: it lived two tabs deep (HELPERS > REGISTRY > AGENTS). It is now its
// own tab under HELPERS, beside CREATE and REGISTRY, and the same block still shows on the REGISTRY agents tab.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const rd = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

test('agent ceilings are one click from HELPERS, not hidden inside the registry tabs', () => {
  // Every destination is rendered from SectionView now, so the panels are checked where they live.
  const app = rd('components/SectionView.tsx');
  const helpers = app.slice(app.indexOf("view === 'helpers'"), app.indexOf("view === 'tools'"));
  assert.match(helpers, /id: 'files', label: 'CREATE'/);
  assert.match(helpers, /id: 'registry', label: 'REGISTRY'/);
  assert.match(helpers, /id: 'ceilings', label: 'AGENT CEILINGS'/);
  assert.match(helpers, /node: <AgentCeilingsPanel \/>/);
  assert.match(app, /import \{ AgentCeilingsPanel \} from '\.\/AgentCeilingsPanel'/);
});

test('the registry agents tab shows the same ceilings block, from one component', () => {
  const reg = rd('components/RegistryPanel.tsx');
  assert.match(reg, /tab === 'agent' && <AgentCeilings \/>/);
  // No second copy of the ceiling editor: the save call lives only in the shared component.
  assert.doesNotMatch(reg, /agent_ceiling_set/);
  const panel = rd('components/AgentCeilingsPanel.tsx');
  assert.match(panel, /agent_ceiling_set/);
  assert.match(panel, /AGENT CEILINGS/);
  assert.match(panel, /AGENT SIGNALS/);
  assert.match(panel, /Every agent in the catalog/);
});

test('the ceilings block ends in the agents or a named error with RETRY, never a bare spinner', () => {
  const panel = rd('components/AgentCeilingsPanel.tsx');
  assert.match(panel, /RETRY/);
  assert.match(panel, /role="alert"/);
  assert.match(panel, /AbortSignal\.timeout\(15000\)/);
  assert.match(panel, /came back empty/);
  assert.match(panel, /could not be read/);
});
