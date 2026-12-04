import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { metricsFor } from '../api/_lib/data/agent-metrics.js';

const agent = { id: 'developer', name: 'Developer' };

describe('agent metrics from the records', () => {
  it('counts outcomes, steps and refusals for that agent only', () => {
    const m = metricsFor(agent, [
      { agent: 'Developer', status: 'done', steps: [1, 2, 3], updatedAt: '2026-12-04T10:00:00Z' },
      { agent: 'developer', status: 'failed', steps: [1], updatedAt: '2026-12-04T11:00:00Z' },
      { agent: 'Developer', status: 'running', steps: [1], updatedAt: '2026-12-04T12:00:00Z' },
      { agent: 'Researcher', status: 'done', steps: [1], updatedAt: '2026-12-04T13:00:00Z' },
    ], [
      { type: 'agent_refused', target: 'developer', at: '2026-12-04T09:00:00Z' },
      { type: 'agent_refused', target: 'researcher', at: '2026-12-04T10:00:00Z' },
    ]);
    assert.deepEqual([m.runs, m.done, m.failed, m.running, m.steps, m.refusals], [3, 1, 1, 1, 5, 1]);
    assert.equal(m.lastRunAt, '2026-12-04T12:00:00Z');
    assert.equal(m.lastRefusalAt, '2026-12-04T09:00:00Z');
    assert.equal(m.failurePct, 50);
  });
  it('an agent that never ran shows zeros and nulls', () => {
    const m = metricsFor(agent, [{ agent: 'Researcher', status: 'done' }], []);
    assert.deepEqual([m.runs, m.steps, m.refusals], [0, 0, 0]);
    assert.equal(m.lastRunAt, null);
    assert.equal(m.failurePct, null);
  });
});
