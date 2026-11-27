import { afterEach, expect, it, vi } from 'vitest';

import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import generate, { WIKI_GENERATION_PATH } from './generate';

const environment = { DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'test-operator-token-0123456789abcdef', HOME: '/nonexistent' };
const packageId = 'dlc:daoyuan.example';
const entry = '019b1022-8a8e-7a86-96e8-3d458ac37301';
const run13 = {
  release: { releaseId: '019b1022-8a8e-7a86-96e8-3d458ac3720a', version: '1.2.0' },
  fallback: false,
  entries: 13,
  kept: { human: 1, hidden: 0, newer_source: 2, unchanged_source: 0 },
  runId: null as string | null,
  lanes: [
    { lane: 0, groups: 1, entries: 12, workflowRunId: null as string | null },
    { lane: 1, groups: 1, entries: 1, workflowRunId: null },
  ],
};
const ready = {
  status: 'ready',
  packageId,
  model: 'anthropic:direct/writer@default',
  sdkRevision: 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8',
  runs: [run13],
};

function workshop(data: unknown, schemaVersion = 1) {
  const calls: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (raw: string, init?: RequestInit) => {
    expect(new URL(raw).pathname).toBe(WIKI_GENERATION_PATH);
    expect(init?.method).toBe('POST');
    calls.push(JSON.parse(String(init?.body)));
    return Response.json({ schemaVersion, data });
  }));
  return calls;
}

async function run(input: Readonly<Record<string, unknown>>) {
  const { context } = await createTestCapabilityContext({}, { environment });
  return generate.run(generate.input.parse({ target: 'preview', package: packageId, ...input }), context);
}

afterEach(() => vi.unstubAllGlobals());

it('plans with one call that starts nothing', async () => {
  const calls = workshop(ready);
  const result = await run({});
  expect(calls).toEqual([{ schemaVersion: 1, data: { packageId, apply: false } }]);
  expect(result).toMatchObject({
    status: 'passed',
    data: {
      applied: false,
      runs: [{ entries: 13, runId: null, kept: { human: 1 }, lanes: [{ entries: 12 }, { entries: 1 }] }],
    },
  });
});

it.each([
  ['the current Workshop', { human: 1, hidden: 0, newer_source: 2, unchanged_source: 4, in_progress: 3 }],
  // Production at main-cf 04a7cd8f5 predates the unchanged_source and in_progress reasons.
  ['a Workshop without the newer reasons', { human: 1, hidden: 0, newer_source: 2 }],
])('reports every kept reason %s sends', async (_workshop, kept) => {
  workshop({ ...ready, runs: [{ ...run13, kept }] });
  expect(await run({})).toMatchObject({ status: 'passed', data: { runs: [{ kept }] } });
});

it('reads a v2 refresh plan without a configured writer', async () => {
  workshop({ ...ready, model: null, sdkRevision: null }, 2);
  expect(await run({})).toMatchObject({ status: 'passed', data: { model: null, sdkRevision: null } });
});

it('rejects a generation response missing a baseline kept count', async () => {
  workshop({ ...ready, runs: [{ ...run13, kept: { human: 1, hidden: 0, in_progress: 3 } }] });
  await expect(run({})).rejects.toThrow('returned an unrecognized response');
});

it('starts the run for the named entries with --apply', async () => {
  const runId = '019b1022-8a8e-7a86-96e8-3d458ac37200';
  const calls = workshop({
    ...ready,
    runs: [{ ...run13, entries: 1, runId, lanes: [{ lane: 0, groups: 1, entries: 1, workflowRunId: `wiki-generation-${runId}-0` }] }],
  });
  const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac37303';
  const result = await run({ apply: true, entry: [entry], clientRequestId });
  expect(calls).toEqual([{ schemaVersion: 1, data: { packageId, entryIds: [entry], apply: true } }]);
  expect(new Headers(vi.mocked(fetch).mock.calls[0]?.[1]?.headers).get('Idempotency-Key')).toBe(clientRequestId);
  expect(result).toMatchObject({ status: 'passed', data: { applied: true, clientRequestId, runs: [{ runId }] } });
});

it('fails with the reason generation is unavailable', async () => {
  workshop({ status: 'unavailable', reason: 'settings_invalid', problems: ['agent.model'] });
  await expect(run({ apply: true })).rejects.toThrow('the WikiSummaryAgent settings are invalid (agent.model)');
});
