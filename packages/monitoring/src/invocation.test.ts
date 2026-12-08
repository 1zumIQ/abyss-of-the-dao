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

  it('drops an invocation the runtime ended without its cleanup after 30 minutes', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-08T00:00:00Z'), toFake: ['Date'] });
    // Never settles, like an invocation the runtime canceled.
    void runInvocation({ trigger: 'fetch', operation: 'canceled' }, () => new Promise(() => undefined));
    const listed = await runInvocation({ trigger: 'rpc', operation: 'soon' }, async () => readInvocationFacts());

    vi.setSystemTime(Date.parse('2026-12-08T00:31:00Z'));
    const later = await runInvocation({ trigger: 'rpc', operation: 'later' }, async () => readInvocationFacts());

    expect(listed.coResident).toMatchObject([{ operation: 'canceled' }]);
    expect(later.coResident).toEqual([]);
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
