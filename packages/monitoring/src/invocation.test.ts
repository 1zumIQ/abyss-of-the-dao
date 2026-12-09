import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  INVOCATION_START_EVENT,
  markWorkflowStep,
  readInvocationFacts,
  runInvocation,
  runInvocationOperation,
} from '@daoyuan/monitoring/invocation';
import { traceOperation } from '@daoyuan/monitoring/tracing';

/** Start records written while `run` executes. */
async function startRecords(run: () => Promise<unknown>): Promise<unknown[]> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  try {
    await run();
    return log.mock.calls
      .map(([line]) => JSON.parse(String(line)) as { event?: unknown; invocation?: unknown })
      .filter((record) => record.event === INVOCATION_START_EVENT)
      .map((record) => record.invocation);
  } finally {
    log.mockRestore();
  }
}

/** A promise the test settles, standing for work still in flight. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('invocation identity', () => {
  it('announces a background invocation with its operation and work item', async () => {
    const records = await startRecords(() => runInvocation(
      { trigger: 'queue', operation: 'registry_metadata_delivery', workItemId: 'message-1', size: 1 },
      async () => undefined,
      { announce: true },
    ));

    expect(records).toEqual([expect.objectContaining({
      trigger: 'queue',
      operation: 'registry_metadata_delivery',
      workItemId: 'message-1',
      size: 1,
      isolateId: expect.stringMatching(/^[0-9a-f]{16}$/u),
    })]);
  });

  it('writes no start record for a fetch invocation', async () => {
    const records = await startRecords(() => runInvocation(
      { trigger: 'fetch', operation: 'request', path: '/workshop/api/registry/targets' },
      async () => undefined,
    ));

    expect(records).toEqual([]);
  });

  it('gives every invocation of one isolate the same isolate ID and a rising sequence', async () => {
    const first = await runInvocation({ trigger: 'rpc', operation: 'first' }, async () => readInvocationFacts());
    const second = await runInvocation({ trigger: 'rpc', operation: 'second' }, async () => readInvocationFacts());

    expect(second.isolateId).toBe(first.isolateId);
    expect(second.sequence).toBeGreaterThan(first.sequence!);
  });

  it('names the operation another invocation of the isolate is running', async () => {
    const heavy = gate();
    const running = gate();
    const background = runInvocation(
      { trigger: 'fetch', operation: 'request', path: '/workshop/api/registry/targets' },
      () => traceOperation('registry_index_read', async () => {
        running.open();
        await heavy.opened;
      }),
    );
    await running.opened;

    const facts = await runInvocation(
      { trigger: 'fetch', operation: 'request', path: '/workshop/api/drafts' },
      () => runInvocationOperation('site_rate_limit', async () => readInvocationFacts()),
    );
    heavy.open();
    await background;

    expect(facts).toMatchObject({
      path: '/workshop/api/drafts',
      activeOperations: ['site_rate_limit'],
      coResident: [{
        trigger: 'fetch',
        path: '/workshop/api/registry/targets',
        activeOperation: 'registry_index_read',
      }],
    });
  });

  it('stops listing an invocation once it has failed', async () => {
    await expect(runInvocation({ trigger: 'rpc', operation: 'failing' }, async () => {
      throw new TypeError('failed');
    })).rejects.toBeInstanceOf(TypeError);

    const facts = await runInvocation({ trigger: 'rpc', operation: 'after' }, async () => readInvocationFacts());

    expect(facts.coResident).toEqual([]);
  });

  it('drops an invocation the runtime ended without its cleanup once its trigger has run out', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-08T00:00:00Z'), toFake: ['Date'] });
    // Never settle, like invocations the runtime canceled.
    void runInvocation({ trigger: 'fetch', operation: 'canceled request' }, () => new Promise(() => undefined));
    void runInvocation({ trigger: 'workflow_step', operation: 'abandoned step' }, () => new Promise(() => undefined));
    const listed = await runInvocation({ trigger: 'rpc', operation: 'soon' }, async () => readInvocationFacts());

    vi.setSystemTime(Date.parse('2026-12-08T00:06:00Z'));
    const afterFetch = await runInvocation({ trigger: 'rpc', operation: 'later' }, async () => readInvocationFacts());
    vi.setSystemTime(Date.parse('2026-12-08T00:31:00Z'));
    const afterStep = await runInvocation({ trigger: 'rpc', operation: 'latest' }, async () => readInvocationFacts());

    expect(listed.coResident).toMatchObject([{ operation: 'abandoned step' }, { operation: 'canceled request' }]);
    expect(afterFetch.coResident).toMatchObject([{ operation: 'abandoned step' }]);
    expect(afterStep.coResident).toEqual([]);
  });

  it('lists the invocations running alongside before entries canceled invocations left', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-08T01:00:00Z'), toFake: ['Date'] });
    for (let index = 0; index < 12; index += 1) {
      // Still within their trigger's limit, so not yet dropped.
      void runInvocation({ trigger: 'workflow', operation: `abandoned run ${index}` }, () => new Promise(() => undefined));
    }
    vi.setSystemTime(Date.parse('2026-12-08T01:10:00Z'));
    const running = gate();
    const alongside = runInvocation(
      { trigger: 'fetch', path: '/workshop/api/registry/targets', operation: 'handle_request' },
      () => running.opened,
    );

    const facts = await runInvocation({ trigger: 'queue', operation: 'registry-metadata' }, async () => readInvocationFacts());
    running.open();
    await alongside;
    // Clear the leftovers for the cases after this one.
    vi.setSystemTime(Date.parse('2026-12-08T02:00:00Z'));
    await runInvocation({ trigger: 'rpc', operation: 'prune' }, async () => undefined);

    expect(facts.coResident).toHaveLength(8);
    expect(facts.coResident[0]).toMatchObject({ trigger: 'fetch', path: '/workshop/api/registry/targets', ageMs: 0 });
    expect(facts.coResident[1]).toMatchObject({ operation: 'abandoned run 11' });
    expect(facts.coResidentOmitted).toBe(5);
  });

  it('keeps record labels on one line', async () => {
    const facts = await runInvocation(
      { trigger: 'workflow', operation: 'publish\nasset', workItemId: 'x'.repeat(300) },
      async () => readInvocationFacts(),
    );

    expect(facts.operation).toBe('publish asset');
    expect(facts.workItemId).toHaveLength(201);
  });
});

describe('Workflow step identity', () => {
  it('announces each step attempt with its execution and attempt', async () => {
    const step = markWorkflowStep(
      { operation: 'prepare registry publication', executionId: 'publication-1', workItemId: 'release-1' },
      async (_context: { attempt: number }) => readInvocationFacts().operation,
    );
    let operation: string | undefined;

    const records = await startRecords(async () => {
      operation = await step({ attempt: 2 });
    });

    expect(operation).toBe('prepare registry publication');
    expect(records).toEqual([expect.objectContaining({
      trigger: 'workflow_step',
      operation: 'prepare registry publication',
      executionId: 'publication-1',
      workItemId: 'release-1',
      attempt: 2,
    })]);
  });
});
